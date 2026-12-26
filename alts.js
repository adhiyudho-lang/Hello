/* Alts Monitor: price performance, distance from the 200-day average, TVL and revenue, and token releases of the
   next 12 months for Adhi's focus coins plus SUI and WLD. Prices come from exchange candles (live), TVL / revenue
   from data/fundamental-live.json, unlocks from data/unlocks.json. Framework scores stay in the Fundamental tab. */
"use strict";
const ALTS = (() => {
  const S = { L: null, U: null, F: null, at: 0, px: new Map(), busy: false, sort: { k: "d30", dir: -1 }, coin: "ALL", sel: null };
  const { short, d1 } = HOME, D = 864e5;
  const sp = (v, n = 0) => (v == null || !isFinite(v) ? "--" : (v => `<span class="${v > 0 ? "up" : v < 0 ? "down" : ""}">${v > 0 ? "+" : v < 0 ? "−" : ""}${d1(Math.abs(v), n)}%</span>`)(+(v * 100).toFixed(n)));
  const num = v => (v >= 1e9 ? d1(v / 1e9, 2) + " miliar" : v >= 1e6 ? d1(v / 1e6) + " juta" : v >= 1e3 ? d1(v / 1e3, 0) + " ribu" : d1(v, 0));
  const ch = (a, b) => (a != null && b ? a / b - 1 : null);
  const mon = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", month: "short" }), full = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }), monY = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", month: "long", year: "numeric" });
  const coins = () => (S.F ? [...Object.keys(S.F.coins), ...Object.keys(S.F.monitor || {})] : []);
  async function load() {
    if (S.busy || (S.at && Date.now() - S.at < 5 * 60e3)) return;
    S.busy = true;
    try {
      const get = f => fetchData("data/" + f).catch(() => null), [F, L, U] = await Promise.all([get("fundamental.json"), get("fundamental-live.json"), get("unlocks.json")]);
      if (F) S.F = F; if (L) S.L = L; if (U) S.U = U;
      render();
      await Promise.all(coins().map(async s => { try { const r = bestRec(s), c = await HOME.daily(r ? r.mk : "BS", s); if (c && c.length) S.px.set(s, c); } catch {} }));
      if (S.F && S.px.size) S.at = Date.now();
    } finally { S.busy = false; }
  }
  function row(s) {
    const c = S.px.get(s), l = (S.L && S.L.coins[s]) || {}, live = bestRec(s), n = c ? c.length : 0, p = live ? live.r.p : n ? c[n - 1].c : l.price, t = l.tvl || {};
    const ago = k => (n >= k ? p / c[n - k].c - 1 : null);
    return { s, p, d7: ago(7), d30: ago(30), d90: ago(90), ma: HOME.maDist(c, p), tvl: t.now, t30: ch(t.now, t.d30), t90: ch(t.now, t.d90), rev: l.rev30, revCh: ch(l.rev30, l.revPrev), circ: l.circ };
  }
  /* ---------- unlock timeline: one lane per coin, 12 months; dot size = share of circulating supply ---------- */
  function unlocks(rows) {
    const U = S.U; if (!U) return `<div class="empty">Jadwal unlock belum tersedia.</div>`;
    const now = new Date(), months = Array.from({ length: 13 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1)).toISOString().slice(0, 7));
    const circ = Object.fromEntries(rows.map(r => [r.s, r.circ]));
    const list = coins().filter(s => U.coins[s]).map(s => {
      const u = U.coins[s], ev = u.events.filter(e => e.month ? e.date.slice(0, 7) >= months[0] : Date.parse(e.date) >= Date.now() - D).map((e, i) => Object.assign({ s, i, u, share: e.tokens && circ[s] ? e.tokens / circ[s] : null, past: false }, e));
      return { s, u, ev, sum: ev.reduce((a, e) => a + (e.share || 0), 0), open: ev.some(e => e.tokens == null) };
    }).sort((a, b) => b.sum - a.sum || b.ev.length - a.ev.length);
    const all = list.flatMap(x => x.ev), big = all.filter(e => e.share != null && !e.month).sort((a, b) => b.share - a.share)[0], sel = all.find(e => e.s + e.date === S.sel) || big || all[0];
    const dot = e => { const r = e.share == null ? 13 : clamp(6 + Math.sqrt(e.share * 100) * 4.2, 8, 30), on = sel && e.s + e.date === sel.s + sel.date, cls = e.share == null ? "q" : e.share >= 0.1 ? "hi" : e.share >= 0.01 ? "md" : "lo"; return `<button type="button" class="ul-d${on ? " on" : ""}" data-ul="${e.s + e.date}" aria-label="${e.s} ${when(e)}"><i class="${cls}${e.month ? " lin" : ""}" style="width:${r.toFixed(0)}px;height:${r.toFixed(0)}px"></i></button>`; };
    const shown = S.coin === "ALL" ? list : list.filter(x => x.s === S.coin);
    const lanes = shown.map(x => `<div class="ul-r"><div class="ul-n">${logo(x.s, "sm")}<b>${x.s}</b></div>${x.ev.length ? months.map(m => `<div class="ul-c">${x.ev.filter(e => e.date.slice(0, 7) === m).map(dot).join("")}</div>`).join("") : `<div class="ul-x">${x.u.kind === "unscheduled" ? "tidak ada jadwal resmi" : "tidak ada unlock tersisa"}</div>`}</div>`).join("");
    const next = all.filter(e => !e.month && e.tokens).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
    return `<div class="fbar" role="group" aria-label="Pilih coin"><button type="button" class="fc" data-ulc="ALL" aria-pressed="${S.coin === "ALL"}">Semua</button>${list.map(x => `<button type="button" class="fc" data-ulc="${x.s}" aria-pressed="${S.coin === x.s}">${x.s}</button>`).join("")}</div>
      <div class="ul-w"><div class="ul"><div class="ul-r ul-h"><div class="ul-n"></div>${months.map((m, i) => `<div class="ul-c">${mon.format(new Date(m + "-01"))}${i === 0 || m.endsWith("-01") ? `<small>${m.slice(0, 4)}</small>` : ""}</div>`).join("")}</div>${lanes}</div></div>
      <div class="legend"><span><i class="dt hi"></i>≥ 10% dari yang beredar</span><span><i class="dt md"></i>1–10%</span><span><i class="dt lo"></i>&lt; 1%</span><span><i class="dt q"></i>tanggal pasti, jumlah belum diumumkan</span><span><i class="dt lo lin"></i>menetes tiap hari (total sebulan)</span></div>
      ${sel && S.coin === "ALL" || (sel && sel.s === S.coin) ? card(sel) : S.coin !== "ALL" ? note(list.find(x => x.s === S.coin)) : ""}
      ${S.coin === "ALL" && next.length ? `<div class="k">Unlock terdekat</div><table class="tbl"><tbody>${next.map(e => `<tr data-ul="${e.s + e.date}" style="cursor:pointer"><td><b>${e.s}</b></td><td>${full.format(new Date(e.date))}</td><td class="n">${e.est ? "±" : ""}${num(e.tokens)}</td><td class="n">${pc(e.share)}</td></tr>`).join("")}</tbody></table>` : ""}
      <details class="why"><summary>Total 12 bulan per coin</summary><table class="tbl"><tbody>${list.map(x => `<tr><td><b>${x.s}</b></td><td class="n">${x.sum ? pc(x.sum) + (x.open ? "+" : "") : x.u.kind === "unscheduled" ? "tidak terjadwal" : "0"}</td><td>${esc(x.u.note)}</td></tr>`).join("")}</tbody></table></details>`;
  }
  const pc = v => (v == null ? "?" : v < 0.001 ? "< 0,1%" : d1(v * 100, v < 0.1 ? 1 : 0) + "%");
  const when = e => (e.month ? monY.format(new Date(e.date)) : full.format(new Date(e.date)));
  const note = x => (x ? `<div class="ul-s"><b>${x.s}</b><p>${esc(x.u.note)}</p><a href="${esc(x.u.src)}" target="_blank" rel="noopener">Sumber ›</a></div>` : "");
  function card(e) {
    const n = Math.ceil((Date.parse(e.date) - Date.now()) / D), r = row(e.s);
    return `<div class="ul-s">${logo(e.s)}<div><b>${e.s} · ${when(e)}</b> ${e.month ? "" : `<span class="chip ${n <= 30 ? "swing" : "flat"}">${n <= 0 ? "hari ini" : n + " hari lagi"}</span>`}
      <div class="num">${e.tokens == null ? "Jumlah belum diumumkan" : `${e.est ? "perkiraan ±" : ""}${num(e.tokens)} ${e.s}${r.p ? ` ≈ ${short(e.tokens * r.p)}` : ""}${e.share == null ? "" : ` · ${pc(e.share)} dari yang beredar`}`}</div>
      <p>${esc(e.u.note)}</p><a href="${esc(e.u.src)}" target="_blank" rel="noopener">Sumber ›</a></div></div>`;
  }
  function render() {
    if (VIEW !== "alts") return;
    if (!S.F) { $("altsBox").innerHTML = `<article class="panel"><div class="empty">${S.busy ? "Memuat Alts Monitor…" : "Data belum bisa dibuka. Coba lagi sebentar."}</div></article>`; return; }
    const rows = coins().map(row), k = S.sort.k, list = rows.slice().sort((a, b) => { const x = a[k], y = b[k]; return x == null ? 1 : y == null ? -1 : (x - y) * S.sort.dir; });
    const th = (key, t) => `<th${k === key ? ` aria-sort="${S.sort.dir < 0 ? "descending" : "ascending"}"` : ""}><button type="button" data-asort="${key}">${t}${k === key ? (S.sort.dir < 0 ? " ▼" : " ▲") : ""}</button></th>`;
    const cn = r => { const b = bestRec(r.s); return `<td><button type="button" class="cn" data-heat="${b ? b.mk : "BS"}|${esc(r.s)}" aria-label="Buka chart ${esc(r.s)}">${logo(r.s, "sm")}<b>${esc(r.s)}</b></button></td>`; };
    const above = rows.filter(r => r.ma != null && r.ma > 0), known = rows.filter(r => r.ma != null).length;
    $("altsBox").innerHTML = `
      <article class="panel glow"><div class="sec-h" style="margin:0 0 4px"><h2>Alts Monitor</h2><small>${rows.length} coin · ketuk judul kolom untuk urutkan</small></div>
        <div class="k" style="margin-top:8px">Performa harga</div>
        <table class="tbl risk al"><thead><tr><th>Coin</th><th>Harga</th>${th("d7", "7 hari")}${th("d30", "30 hari")}${th("d90", "90 hari")}${th("ma", "vs MA200")}</tr></thead><tbody>${list.map(r => `<tr>${cn(r)}<td class="n">${r.p ? px(r.p) : "--"}</td><td class="n">${sp(r.d7)}</td><td class="n">${sp(r.d30)}</td><td class="n">${sp(r.d90)}</td><td class="n">${sp(r.ma)}</td></tr>`).join("")}</tbody></table>
        <div class="foot" style="margin-top:8px">${known ? `${above.length} dari ${known} coin di atas MA200 (rata-rata harga 200 hari)${above.length ? ": " + above.map(r => r.s).join(", ") : ""}. ` : ""}Ketuk nama coin untuk chart.</div></article>
      <article class="panel"><div class="sec-h" style="margin:0 0 4px"><h2>TVL &amp; pendapatan</h2><small>${S.L && S.L.updated ? dLabel(new Date(S.L.updated + 7 * 36e5).toISOString().slice(0, 10)) + " " + wib(S.L.updated) : ""}</small></div>
        <div class="tvlx"><b>Apa itu TVL?</b><p><b>Total Value Locked</b> = total uang yang dititipkan orang di aplikasi pada jaringan coin itu, misalnya untuk dipinjamkan atau staking. Mirip total simpanan nasabah di bank.</p>
          <ul><li><b>Naik</b>: makin banyak orang percaya dan memakai jaringannya.</li><li><b>Turun</b>: orang menarik uangnya. Lebih buruk lagi kalau turunnya lebih dalam dari harga coin-nya.</li><li>TVL dihitung dalam dolar, jadi ikut turun saat harga crypto turun. Bandingkan dengan kolom harga.</li></ul></div>
        <table class="tbl risk al"><thead><tr><th>Coin</th>${th("tvl", "TVL")}${th("t30", "30 hari")}${th("t90", "90 hari")}${th("rev", "Pendapatan 30h")}${th("revCh", "vs bulan lalu")}</tr></thead><tbody>${list.map(r => `<tr>${cn(r)}<td class="n">${r.tvl ? short(r.tvl) : "N/A"}</td><td class="n">${sp(r.t30)}</td><td class="n">${sp(r.t90)}</td><td class="n">${r.rev == null ? "N/A" : r.rev < 1e4 ? "< $10 rb" : short(r.rev)}</td><td class="n">${r.rev < 1e4 ? "--" : sp(r.revCh)}</td></tr>`).join("")}</tbody></table>
        <div class="foot" style="margin-top:8px">N/A = tidak tersedia di DefiLlama, bukan nol. TVL TAO hanya dari dTAO. Pendapatan SUI kecil karena DefiLlama hanya menghitung biaya penyimpanan; gas masuk ke validator.</div></article>
      <article class="panel"><div class="sec-h" style="margin:0 0 8px"><h2>Jadwal unlock 12 bulan</h2><small>ketuk titik untuk rincian</small></div>
        <p class="foot" style="margin:0 0 10px;color:var(--muted)">Unlock = token yang tadinya terkunci menjadi bisa dijual. Makin besar titiknya, makin besar potensi tekanan jual.</p>${unlocks(rows)}</article>
      <p class="disclaimer">Jadwal unlock dari DefiLlama, Tokenomist, dan pengumuman tim; bisa berubah. Bukan nasihat keuangan.</p>`;
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-asort],[data-ul],[data-ulc]"); if (!b) return;
    const w = document.querySelector(".ul-w"), x = w ? w.scrollLeft : 0;
    if (b.dataset.asort) S.sort = S.sort.k === b.dataset.asort ? { k: b.dataset.asort, dir: -S.sort.dir } : { k: b.dataset.asort, dir: -1 };
    else if (b.dataset.ulc) { S.coin = b.dataset.ulc; S.sel = null; if (S.coin !== "ALL") { const u = S.U.coins[S.coin].events[0]; if (u) S.sel = S.coin + u.date; } }
    else S.sel = b.dataset.ul;
    render(); const n = document.querySelector(".ul-w"); if (n) n.scrollLeft = x;
  });
  return { async open() { render(); await load(); render(); } };
})();
