/* Beranda: market heatmap sized by trading volume, and volatility / correlation with BTC.
   Volume counts from the daily candle that opens at 07:00 WIB and is compared with the previous day up to
   the same minute (market.js dayVolume). Volatility and correlation use closed daily candles only.
   Every figure comes from one market per coin: the one with the largest 24h volume. */
"use strict";
const HOME = (() => {
  const born = Date.now(), N = 30, WINS = [30, 90, 180];
  const S = { coins: [], extra: [], vol: new Map(), day: new Map(), btc: null, at: 0, busy: false, drawAt: 0, prog: 0,
    win: store.get("awt.volWin", 90), big: store.get("awt.heatBig", true), sort: { k: "vol", dir: -1 }, sel: null, all: false, maUp: true };
  if (!WINS.includes(S.win)) S.win = 90;
  const short = v => { const a = Math.abs(v), f = (x, u) => "$" + (x >= 100 ? x.toFixed(0) : x.toFixed(1)).replace(".", ",") + " " + u; return a >= 1e9 ? f(v / 1e9, "mlr") : a >= 1e6 ? f(v / 1e6, "jt") : f(v / 1e3, "rb"); };
  const p0 = v => v >= 10 ? "×" + Math.round(v + 1) : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(0) + "%";
  const d1 = (v, n = 1) => v.toFixed(n).replace(".", ",").replace("-", "−");
  const tone = v => (v >= 0 ? "up" : "down");

  /* ---------- data ---------- */
  async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const x = items[i++]; try { await fn(x); } catch {} } })); }
  // closed daily candles, kept per device for the current trading day (they only change at 07:00 WIB)
  const dayKey = () => new Date(Date.now()).toISOString().slice(0, 10);
  try { for (const k of ["awt.daily", "awt.daily2"]) localStorage.removeItem(k); } catch {}   // older formats without the MA200 signals
  let disk = store.get("awt.daily3", null);
  if (!disk || disk.day !== dayKey()) disk = { day: dayKey(), c: {} };
  async function daily(mk, coin) {
    if (disk.day !== dayKey()) disk = { day: dayKey(), c: {} };
    const k = mk + coin, hit = disk.c[k];
    if (hit) return Object.assign(hit.r.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4] })), { ma: hit.s, sig: hit.g });
    const cs = await candles(mk, coin, "1d", 499); if (!cs) return null;
    // the long history is only needed to count the days since the last MA200 cross; the rest uses the last 214 days
    const all = MARKET.closedDays(cs, Date.now()), c = all.slice(-214), s = MARKET.maStreak(all), g = MARKET.maSignals(all);
    disk.c[k] = { r: c.map(x => [x.t, x.o, x.h, x.l, x.c]), s, g };
    return Object.assign(c, { ma: s, sig: g });
  }
  async function load() {
    if (S.busy || (S.vol.size && Date.now() - S.at < 5 * 60e3)) return;
    // wait until the exchanges have sent most pairs, otherwise large coins could be missing from the ranking
    const top = topCoins(N); if (!okxReady || top.length < 10 || (M.BF.size + M.BS.size < 300 && Date.now() - born < 10e3)) return;
    S.busy = true; S.coins = top; S.prog = 0;
    try {
      const btc = top.find(x => x.coin === "BTC") || { mk: "BS", coin: "BTC" };
      S.btc = (await daily(btc.mk, "BTC")) || S.btc;
      await pool(top, 6, async x => {
        const [h1, d] = await Promise.all([candles(x.mk, x.coin, "1h", 73), daily(x.mk, x.coin)]);
        const v = h1 && MARKET.dayVolume(h1, Date.now());
        if (v) S.vol.set(x.coin, Object.assign(v, { src: h1.src })); else S.vol.delete(x.coin);
        if (d) S.day.set(x.coin, d);
        S.prog++; if (S.prog % 6 === 0) draw();
      });
      // the owner's focus coins are checked against MA200 too, even when they are not among the most traded
      const has = new Set(top.map(x => x.coin)); S.extra = [...new Set([...FOCUS, "SUI", "WLD"])].filter(c => c !== "XAU" && !has.has(c) && bestRec(c));
      await pool(S.extra, 6, async c => { const d = await daily(bestRec(c).mk, c); if (d) S.day.set(c, d); });
      store.set("awt.daily3", disk);
      S.at = Date.now();
    } finally { S.busy = false; }
    draw(); drawRisk();
    if (VIEW === "cycle") CYCLE.open();
  }
  const statsOf = (coin, win = S.win) => { const d = S.day.get(coin); return d && S.btc ? MARKET.riskStats(d, S.btc, win) : null; };
  // share of the most traded coins above their 200-day average (needs 200 closed days)
  function breadth() {
    let up = 0, n = 0;
    for (const x of S.coins) { const d = S.day.get(x.coin); if (!d || d.length < 200) continue; n++; if (d[d.length - 1].c > MARKET.mean(d.slice(-200).map(c => c.c))) up++; }
    return n >= 10 ? { up, n, share: up / n } : null;
  }

  // distance of the price from the 200-day average; falls back to the last close if the scale differs (1000PEPE vs PEPE)
  function maDist(d, p) { if (!d || d.length < 200) return null; const m = MARKET.mean(d.slice(-200).map(c => c.c)), c = d[d.length - 1].c; return (p > c * 0.2 && p < c * 5 ? p : c) / m - 1; }
  const maOf = x => maDist(S.day.get(x.coin), x.r.p);

  /* ---------- heatmap ---------- */
  function draw() {
    if (VIEW !== "home" || !S.coins.length) return;
    S.drawAt = Date.now();
    const box = $("heat"), W = box.clientWidth, ready = S.at > 0 && S.vol.size > 0, miss = S.coins.length - S.coins.filter(x => S.vol.has(x.coin)).length; if (!W) return;
    const H = FOLD.two() ? Math.max(340, FOLD.h() - 136) : FOLD.on() ? Math.max(430, FOLD.h() - 150) : W < 900 ? 640 : 560, live = new Map(topCoins(120).map(x => [x.coin, x]));
    const items = S.coins.filter(x => S.big || (x.coin !== "BTC" && x.coin !== "ETH")).slice(0, W < 560 ? 22 : N).map(x => { const v = S.vol.get(x.coin), r = (live.get(x.coin) || x).r; return { it: x, r, v, value: ready ? (v ? v.vol : 0) : x.r.q }; });
    const one = [...S.vol.values()][0], closed = one && one.mode === "closed";
    $("heatNote").innerHTML = !ready ? `Menghitung volume harian ${S.prog}/${S.coins.length}… sementara ukuran memakai volume 24 jam.`
      : closed ? "Volume hari yang baru tutup jam 07.00 WIB, dibanding hari sebelumnya." : "Volume sejak 07.00 WIB, dibanding kemarin sampai jam yang sama.";
    if (ready && miss) $("heatNote").innerHTML += ` ${miss} coin tidak tampil karena data volumenya tidak ada.`;
    box.style.height = H + "px";
    box.innerHTML = MARKET.treemap(items, W, H).map(b => {
      const { it: x, r, v } = b, ma = maDist(S.day.get(x.coin), r.p), ch = r.p / r.o - 1, a = clamp(Math.abs(ch) / 0.08, 0.2, 0.85), w = b.w - 3, h = b.h - 3;
      const lv = w >= 165 && h >= 136 ? 4 : w >= 92 && h >= (w < 124 ? 118 : 104) ? 3 : w >= 56 && h >= 50 ? 2 : w >= 30 && h >= 20 ? 1 : 0, vc = v && v.chg != null ? v.chg : null;
      const lab = `${x.coin} price ${px(r.p)}, price 24 jam ${pct(ch)}${v ? `, volume ${short(v.vol)}${vc == null ? "" : ` (${p0(vc)})`}` : ""}${ma == null ? "" : `, ${p0(ma)} dari MA200`}`;
      return `<button class="tm tm${lv}" style="left:${b.x.toFixed(1)}px;top:${b.y.toFixed(1)}px;width:${Math.max(1, w).toFixed(1)}px;height:${Math.max(1, h).toFixed(1)}px;background:linear-gradient(160deg, rgba(${ch >= 0 ? "22,199,132" : "234,57,67"},${a.toFixed(2)}), rgba(12,21,38,.55))" data-heat="${x.mk}|${esc(x.coin)}" title="${esc(lab)}" aria-label="${esc(lab)}">
        ${lv && ma > 0 ? `<i class="up200" aria-hidden="true"></i>` : ""}${lv ? `<span class="t">${lv >= 3 ? logo(x.coin, "sm") : ""}${esc(x.coin)}</span>` : ""}${lv >= 3 ? `<span class="p"><small>Price</small> ${px(r.p)}</span>` : ""}${lv >= 2 ? `<span class="c"><small>${lv >= 3 || w >= 88 ? "Price" : "P"}</small> ${pct(ch, lv >= 3 ? 2 : 1)}</span>` : ""}
        ${lv >= 3 && v ? `<span class="v"><small>Vol</small> ${short(v.vol)}${vc == null ? "" : `${w < 124 ? "<br>" : " "}<b>${vc >= 0 ? "▲" : "▼"}${p0(vc).replace(/[+−]/, "")}</b>`}</span>` : ""}${lv === 2 && v && h >= 66 && w >= 84 ? `<span class="v"><small>Vol</small> ${short(v.vol)}</span>` : ""}${lv >= 3 && ma != null ? `<span class="v"><small>MA200</small> <b>${p0(ma)}</b></span>` : ""}</button>`;
    }).join("");
    drawMa(live);
  }
  // closed days on the current side of the MA200; a cross that happened today has no closed day yet
  const maDays = a => { const d = S.day.get(a.x.coin), m = d && d.ma; return !m ? "--" : m.up !== (a.d > 0) ? "hari ini" : m.days + (m.capped ? "+" : "") + " hari"; };
  // the three trading marks; a mark only shows while the live price is still on the matching side
  const SIG = {
    hold: ["Di atas >60 hari", "#16c784", `<path d="M1.5 12 6 7.5l3 2.5 5-6M10.5 4H14v3.5"/>`],
    golden: ["Golden cross", "#f3ba2f", `<path d="M1.5 12.5C6 12 9 8 14.5 2.5"/><path d="M1.5 6.5c5 0 8 1.5 13 3.5" opacity=".55"/><circle cx="8" cy="8.2" r="2.1" fill="#f3ba2f" stroke="none"/>`],
    brk: ["Tembus + volume", "#22d3ee", `<path d="M1.5 9h13" stroke-dasharray="2 2" opacity=".7"/><path d="M8 7V1.5M5.5 4 8 1.5 10.5 4M3.5 14.5v-2M8 14.5V11M12.5 14.5v-3"/>`]
  };
  const SIG_TXT = {
    hold: "Lebih dari 60 hari berturut-turut tutup di atas MA200. Tren naik sudah mapan.",
    golden: "MA50 baru memotong naik MA200, maksimal 14 hari lalu. Tren mulai berbalik naik.",
    brk: "Tutup di atas MA200 maks. 7 hari lalu, volume ≥ 1,5× rata-rata 20 hari."
  };
  const sigIcon = (k, t = SIG[k][0]) => `<svg class="sg" viewBox="0 0 16 16" role="img" aria-label="${t}" fill="none" stroke="${SIG[k][1]}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><title>${t}</title>${SIG[k][2]}</svg>`;
  const sigOf = a => { const g = (S.day.get(a.x.coin) || {}).sig; return g ? [a.d > 0 && g.hold && "hold", g.golden && "golden", a.d > 0 && g.brk && "brk"].filter(Boolean) : []; };
  function drawMa(live) {
    const all = S.coins.concat(S.extra.map(c => { const b = bestRec(c); return b && { coin: c, mk: b.mk, r: b.r }; }).filter(Boolean));
    const xs = all.map(x => ({ x, d: maOf(live.get(x.coin) || x) })).filter(a => a.d != null), up = xs.filter(a => a.d > 0).sort((a, b) => b.d - a.d), dn = xs.filter(a => a.d <= 0).sort((a, b) => b.d - a.d), list = S.maUp ? up : dn;
    if (!xs.length) { $("maBox").innerHTML = `<div class="empty">Menghitung posisi terhadap MA200…</div>`; return; }
    const mx = Math.max(...list.map(a => Math.abs(a.d)), 0.01);
    $("maBox").innerHTML = `<div class="sec-h" style="margin:0 0 8px"><h2>Di atas MA200 harian</h2><small>${up.length} dari ${xs.length} coin teramai + fokus (${d1(up.length / xs.length * 100, 0)}%)</small></div>
      <div class="seg" role="group" aria-label="Posisi terhadap MA200"><button type="button" data-ma="1" aria-pressed="${S.maUp}">Di atas (${up.length})</button><button type="button" data-ma="0" aria-pressed="${!S.maUp}">Di bawah (${dn.length})</button></div>
      <div class="mal${list.length > 12 ? " many" : ""}"><div class="mal-h"><span class="sgs">${Object.keys(SIG).map(k => `<span>${sigIcon(k)} ${SIG[k][0]} <b>${xs.filter(a => sigOf(a).includes(k)).length}</b></span>`).join("")}</span><span>jarak dari MA200 · lama di ${S.maUp ? "atas" : "bawah"}nya</span></div>${list.map(a => `<button type="button" data-heat="${a.x.mk}|${esc(a.x.coin)}">${logo(a.x.coin, "sm")}<b>${esc(a.x.coin)}</b><i><u style="width:${(Math.abs(a.d) / mx * 100).toFixed(1)}%;background:var(--${a.d > 0 ? "buy" : "sell"})"></u></i><span class="num ${tone(a.d)}">${p0(a.d)}</span><span class="num d">${maDays(a)}</span><em>${sigOf(a).map(k => sigIcon(k)).join("")}</em></button>`).join("") || `<div class="empty">Tidak ada.</div>`}</div>
      <div class="sgx">${Object.keys(SIG).map(k => `<div>${sigIcon(k)}<p><b style="color:${SIG[k][1]}">${SIG[k][0]}</b>${SIG_TXT[k]}</p></div>`).join("")}</div>
      <div class="foot">Ikon = kandidat untuk dicek, bukan sinyal beli. Tanda + = bisa lebih lama.${xs.length < all.length ? ` ${all.length - xs.length} coin belum punya riwayat 200 hari.` : ""}</div>`;
  }

  /* ---------- volatility & correlation ---------- */
  const strength = c => (c >= 0.8 ? "sangat kuat" : c >= 0.6 ? "kuat" : c >= 0.4 ? "sedang" : c >= 0.2 ? "lemah" : "hampir tidak ada");
  function rows() {
    return S.coins.map((x, i) => ({ coin: x.coin, mk: x.mk, v: S.vol.get(x.coin), s: statsOf(x.coin), q: x.r.q })).filter(r => r.v)
      .sort((a, b) => b.v.vol - a.v.vol).map((r, i) => Object.assign(r, { rank: i + 1 }));
  }
  function drawRisk() {
    if (VIEW !== "home") return;
    const all = rows(), has = all.filter(r => r.s), alt = has.filter(r => r.coin !== "BTC");
    if (has.length < 5) { $("riskMap").hidden = true; $("riskBox").innerHTML = `<article class="panel"><div class="empty">${S.busy || !S.at ? "Menghitung volatilitas dan korelasi…" : "Candle harian belum bisa diambil dari exchange."}</div></article>`; return; }
    const get = { rank: r => -r.rank, vol: r => r.v.vol, chg: r => r.v.chg, range: r => r.s && r.s.range, corr: r => r.s && r.s.corr, beta: r => r.s && r.s.beta }[S.sort.k];
    const list = all.slice().sort((a, b) => { const x = get(a), y = get(b); return x == null ? 1 : y == null ? -1 : (x - y) * S.sort.dir; });
    const avg = k => MARKET.mean(alt.map(r => r.s[k])), calm = alt.reduce((a, b) => (b.s.corr < a.s.corr ? b : a)), wild = alt.reduce((a, b) => (b.s.range > a.s.range ? b : a));
    const th = (k, t) => `<th${S.sort.k === k ? ` aria-sort="${S.sort.dir < 0 ? "descending" : "ascending"}"` : ""}><button type="button" data-rsort="${k}">${t}${S.sort.k === k ? (S.sort.dir < 0 ? " ▼" : " ▲") : ""}</button></th>`;
    const tile = (k, v, s) => `<div class="ms"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
    // compact mode: the risk map fills a window of its own (riskMap), tiles and table stay in riskBox
    const own = FOLD.on(), seg = `<div class="seg" role="group" aria-label="Jendela waktu">${WINS.map(w => `<button type="button" data-rwin="${w}" aria-pressed="${w === S.win}">${w} hari</button>`).join("")}</div>`, map = () => `<article class="panel"><div class="k">Peta risiko · ukuran titik = volume · ${own ? "geser atau ketuk titik" : "ketuk titik"}</div>${own ? `<div class="fl-r" id="mapR"></div>` : ""}${scatter(alt)}</article>`;
    $("riskMap").hidden = !own;
    if (own) {
      const box = $("riskMap"), put = () => { box.innerHTML = seg + map(); mapPick(alt); };
      put(); const h = clamp(FOLD.h() - (box.offsetHeight - (S.mapH || 300)), 240, 1000); if (Math.abs(h - (S.mapH || 300)) > 3) { S.mapH = h; put(); }
    }
    $("riskBox").innerHTML = `${seg}
      <div class="mstats four">${tile("Rerata gerak harian", d1(avg("range") * 100) + "%", `${alt.length} coin, tanpa BTC`)}${tile("Rerata korelasi", d1(avg("corr"), 2), strength(avg("corr")) + " dengan BTC")}${tile("Paling lepas dari BTC", esc(calm.coin), "korelasi " + d1(calm.s.corr, 2))}${tile("Paling bergejolak", esc(wild.coin), d1(wild.s.range * 100) + "% per hari")}</div>
      ${own ? "" : map()}
      <article class="panel" style="padding:6px 10px"><table class="tbl risk"><thead><tr>${th("rank", "#")}<th>Coin</th>${th("vol", "Volume")}${th("range", "Gerak harian")}${th("corr", "Korelasi")}</tr></thead><tbody>
        ${(S.all ? list : list.slice(0, 15)).map(row).join("")}</tbody></table>
        ${list.length > 15 ? `<button type="button" class="btn ghost morebtn" data-rall style="display:block;margin:10px auto 6px">${S.all ? "Ringkas" : `Tampilkan ${list.length - 15} coin lagi`}</button>` : ""}</article>
      <details class="why"><summary>Cara membaca</summary><ul><li><b>Gerak harian</b>: rata-rata jarak harga tertinggi ke terendah dalam satu hari, dibagi harga buka.</li><li><b>Korelasi</b>: 1 = selalu searah BTC, 0 = tidak berhubungan, negatif = cenderung berlawanan.</li><li><b>Beta</b>: besarnya gerak dibanding BTC. Beta 1,5 berarti saat BTC turun 10%, coin itu rata-rata ikut turun 15%.</li><li>Dihitung dari candle harian yang sudah tutup (07.00 WIB). Angka masa lalu, bukan ramalan.</li></ul></details>`;
  }
  // sliding or tapping on the map selects the nearest coin and shows its numbers above the map
  function mapPick(alt) {
    const svg = document.querySelector("#riskMap .scat"), out = $("mapR"); if (!svg) return;
    const dots = [...svg.querySelectorAll(".pt")].map(c => ({ c, r: alt.find(r => r.coin === c.dataset.c), x: +c.getAttribute("cx"), y: +c.getAttribute("cy"), q: +c.getAttribute("r") }));
    const lab = [...svg.querySelectorAll(".sl")], tip = svg.querySelector(".maptip");
    const show = (d, user) => {
      if (user) S.sel = d.r.coin;
      for (const o of dots) { o.c.classList.toggle("on", o === d); o.c.classList.toggle("off", o !== d); } for (const t of lab) t.classList.toggle("on", t.dataset.c === d.r.coin);
      tip.setAttribute("cx", d.x); tip.setAttribute("cy", d.y); tip.setAttribute("r", d.q + 5);
      const v = d.r.v; out.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px">${logo(d.r.coin, "sm")}<b>${esc(d.r.coin)}</b></span><span>Korelasi <b>${d1(d.r.s.corr, 2)}</b></span><span>Gerak harian <b>${d1(d.r.s.range * 100)}%</b></span><span>Volume <b>${short(v.vol)}</b>${v.chg == null ? "" : ` <b class="${tone(v.chg)}">${p0(v.chg)}</b>`}</span><button type="button" class="copyb" data-heat="${d.r.mk}|${esc(d.r.coin)}">Chart ›</button>`;
    };
    const near = e => { const b = svg.getBoundingClientRect(), k = svg.viewBox.baseVal.width / b.width, x = (e.clientX - b.left) * k, y = (e.clientY - b.top) * k; let m = null, best = 1e9; for (const d of dots) { const g = Math.hypot(d.x - x, d.y - y); if (g < best) { best = g; m = d; } } if (m) show(m, true); };
    svg.addEventListener("pointerdown", near); svg.addEventListener("pointermove", e => { if (e.pointerType !== "mouse" || e.buttons) near(e); });
    const d = dots.find(o => o.r.coin === S.sel) || dots.slice().sort((a, b) => b.r.v.vol - a.r.v.vol)[0]; if (d) show(d);
  }
  function row(r) {
    const open = S.sel === r.coin, s = r.s, c = s && s.corr;
    return `<tr data-rsel="${esc(r.coin)}" class="${open ? "on" : ""}"><td class="n">${r.rank}</td><td><button type="button" class="cn" aria-expanded="${open}">${logo(r.coin, "sm")}<b>${esc(r.coin)}</b></button></td><td class="n">${short(r.v.vol)}${r.v.chg == null ? "" : `<small class="${tone(r.v.chg)}">${p0(r.v.chg)}</small>`}</td><td class="n">${s ? d1(s.range * 100) + "%" : "--"}</td><td class="n">${s ? `<span class="cbar"><i style="width:${clamp(Math.abs(c), 0, 1) * 100}%"></i></span>${d1(c, 2)}` : "--"}</td></tr>${open ? `<tr class="det"><td colspan="5">${detail(r)}</td></tr>` : ""}`;
  }
  function detail(r) {
    const s = r.s; if (!s) return `<div class="foot">Riwayat harian ${esc(r.coin)} terlalu pendek untuk dihitung.</div>`;
    const d = S.day.get(r.coin), roll = r.coin === "BTC" ? [] : MARKET.rollingCorr(d, S.btc, 30, 120);
    let svg = "";
    if (roll.length > 5) {
      const W = 600, H = 90, X = i => 4 + (W - 8) * i / (roll.length - 1), Y = v => 8 + (H - 16) * (1 - (v + 0.2) / 1.2);
      svg = `<div class="k">Korelasi 30 hari bergulir · kini ${d1(roll[roll.length - 1].v, 2)}</div><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="rollc" role="img" aria-label="Korelasi 30 hari bergulir"><line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" stroke="#2a3a5a" vector-effect="non-scaling-stroke"/><line x1="0" x2="${W}" y1="${Y(1)}" y2="${Y(1)}" stroke="#1b2945" vector-effect="non-scaling-stroke"/><path d="${roll.map((p, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(clamp(p.v, -0.2, 1)).toFixed(1)).join(" ")}" fill="none" stroke="#22d3ee" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><div class="foot" style="display:flex;justify-content:space-between"><span>${df.format(new Date(roll[0].t))}</span><span>garis atas = 1, garis bawah = 0</span><span>${df.format(new Date(roll[roll.length - 1].t))}</span></div>`;
    }
    const fall = -s.beta * 10;
    return `<div class="rdet"><div class="lv"><div><small>Beta ke BTC</small><span>${d1(s.beta, 2)}</span></div><div><small>Volatilitas tahunan</small><span>${d1(s.volYear * 100, 0)}%</span></div><div><small>Volume kemarin (jam sama)</small><span>${short(r.v.prev)}</span></div></div><div class="foot">Volume dari ${esc(EX[r.v.src] || r.v.src)}.</div>
      ${r.coin === "BTC" ? "" : `<p>Saat BTC turun 10%, ${esc(r.coin)} rata-rata ${fall <= 0 ? "ikut turun" : "naik"} ±${d1(Math.abs(fall), 0)}%. Hubungannya ${strength(s.corr)}${s.corr < 0.4 ? ", jadi angka ini kurang bisa diandalkan" : ""}.</p>`}${svg}
      ${s.short ? `<div class="foot">Riwayat baru ${s.days} hari.</div>` : ""}<div class="acts"><button type="button" class="pri" data-heat="${r.mk}|${esc(r.coin)}">Buka chart</button></div></div>`;
  }
  function scatter(list) {
    const W = Math.max(300, (FOLD.on() ? $("riskMap") : $("riskBox")).clientWidth - (FOLD.on() ? 24 : 30)), H = FOLD.on() ? S.mapH || 300 : W < 560 ? 340 : 400, L = 38, B = 40, T = 12, R = 14, lo = Math.min(0, Math.floor(Math.min(...list.map(r => r.s.corr)) * 5) / 5), top = Math.ceil(Math.max(...list.map(r => r.s.range)) * 50 + .2) / 50;
    const X = c => L + (W - L - R) * (c - lo) / (1 - lo), Y = v => T + (H - T - B) * (1 - v / top), mx = Math.max(...list.map(r => r.v.vol)), rad = r => 5 + 17 * Math.sqrt(r.v.vol / mx);
    const xt = []; for (let c = lo; c <= 1.001; c += 0.2) xt.push(+c.toFixed(1));
    const yt = Array.from({ length: 5 }, (_, i) => top * i / 4), taken = [];
    const pts = list.slice().sort((a, b) => b.v.vol - a.v.vol).map(r => ({ r, x: X(r.s.corr), y: Y(r.s.range), q: rad(r) }));
    // label only where it does not collide with another label; every value stays available in the table
    for (const p of pts.slice().sort((a, b) => (b.r.coin === S.sel) - (a.r.coin === S.sel))) {
      const w = p.r.coin.length * 8 + 4;
      for (const [dx, dy, an] of [[p.q + 4, 5, "start"], [-p.q - 4, 5, "end"], [0, -p.q - 5, "middle"], [0, p.q + 16, "middle"]]) {
        const x0 = an === "start" ? p.x + dx : an === "end" ? p.x + dx - w : p.x - w / 2, b = [x0, p.y + dy - 14, x0 + w, p.y + dy + 3];
        if (b[0] < L || b[2] > W || b[1] < 0 || b[3] > H - B || taken.some(t => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1])) continue;
        taken.push(b); p.lab = `<text x="${(p.x + dx).toFixed(1)}" y="${(p.y + dy).toFixed(1)}" text-anchor="${an}" class="sl${p.r.coin === S.sel ? " on" : ""}" data-c="${esc(p.r.coin)}">${esc(p.r.coin)}</text>`; break;
      }
    }
    return `<svg viewBox="0 0 ${W} ${H}" class="scat" role="img" aria-label="Korelasi dengan BTC dan gerak harian tiap coin">
      ${yt.map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="g"/><text x="${L - 6}" y="${Y(v) + 5}" text-anchor="end" class="ax">${(v * 100).toFixed(0)}%</text>`).join("")}
      ${xt.map(c => `<text x="${X(c)}" y="${H - B + 20}" text-anchor="middle" class="ax">${d1(c)}</text>`).join("")}
      <text x="${W - R}" y="${H - 3}" text-anchor="end" class="ax">korelasi dengan BTC →</text><text x="${L}" y="${H - 3}" class="ax">↑ gerak harian</text>
      ${pts.map(p => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${p.q.toFixed(1)}" class="pt${p.r.coin === S.sel ? " on" : S.sel ? " off" : ""}" data-c="${esc(p.r.coin)}"/>`).join("")}${FOLD.on() ? `<circle class="maptip" fill="none" stroke="#e7eef8" stroke-width="1.5"/>` : ""}${pts.map(p => p.lab || "").join("")}
      ${pts.slice().reverse().map(p => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${Math.max(20, p.q).toFixed(1)}" fill="transparent" data-rsel="${esc(p.r.coin)}" style="cursor:pointer"><title>${esc(p.r.coin)}: korelasi ${d1(p.r.s.corr, 2)}, gerak harian ${d1(p.r.s.range * 100)}%, volume ${short(p.r.v.vol)}</title></circle>`).join("")}</svg>`;
  }

  /* ---------- chart sheet header ---------- */
  function statsHTML(coin) {
    const v = S.vol.get(coin), s = statsOf(coin), r = bestRec(coin), ma = r ? maDist(S.day.get(coin), r.r.p) : null, c = (k, x) => `<div><small>${k}</small><span>${x}</span></div>`;
    if (!v && !s) return "";
    return (v ? c(v.mode === "closed" ? "Volume hari lalu" : "Volume sejak 07.00", short(v.vol)) + c("Perubahan volume", v.chg == null ? "--" : `<span class="${tone(v.chg)}" style="display:inline">${p0(v.chg)}</span>`) : "") + (ma == null ? "" : c("Jarak dari MA200", `<span class="${tone(ma)}" style="display:inline">${p0(ma)}</span>`)) + (s ? c(`Gerak harian ${S.win}h`, d1(s.range * 100) + "%") + (coin === "BTC" ? "" : c("Korelasi · beta BTC", `${d1(s.corr, 2)} · ${d1(s.beta, 2)}`)) : "");
  }

  /* ---------- events ---------- */
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-rwin],[data-rsort],[data-rall],[data-rsel],[data-hbig],[data-ma]"); if (!b || e.target.closest("[data-heat]")) return;
    if (b.dataset.hbig) { S.big = b.dataset.hbig === "1"; store.set("awt.heatBig", S.big); syncBig(); return draw(); }
    if (b.dataset.ma) { S.maUp = b.dataset.ma === "1"; return draw(); }
    if (b.dataset.rwin) { S.win = +b.dataset.rwin; store.set("awt.volWin", S.win); }
    else if (b.dataset.rsort) { const k = b.dataset.rsort; S.sort = S.sort.k === k ? { k, dir: -S.sort.dir } : { k, dir: -1 }; }
    else if (b.dataset.rall !== undefined) S.all = !S.all;
    else { const fromMap = !!b.closest("svg"); if (fromMap && FOLD.on()) return; S.sel = S.sel === b.dataset.rsel && !fromMap ? null : b.dataset.rsel; if (fromMap && !S.all) S.all = rows().findIndex(r => r.coin === S.sel) >= 15 || S.sort.k !== "vol"; drawRisk(); if (fromMap) { const t = document.querySelector("tr.on"); if (t) t.scrollIntoView({ block: "center", behavior: "smooth" }); } return; }
    drawRisk();
  });
  const syncBig = () => { for (const b of document.querySelectorAll("[data-hbig]")) b.setAttribute("aria-pressed", String((b.dataset.hbig === "1") === S.big)); };
  document.addEventListener("foldsize", () => { if (VIEW === "home") { draw(); drawRisk(); } });
  let rz = null, rw = innerWidth; window.addEventListener("resize", () => { if (FOLD.on() && innerWidth === rw) return; rw = innerWidth; clearTimeout(rz); rz = setTimeout(() => { draw(); drawRisk(); }, 200); });
  syncBig();
  return {
    open() { draw(); drawRisk(); load(); homeBias(); },
    tick() { if (!S.at || Date.now() - S.drawAt > 5000) load(); if (Date.now() - S.drawAt > 5000) draw(); },
    load, daily, maDist, statsHTML, breadth, short, d1, ready: () => S.at > 0
  };
})();
