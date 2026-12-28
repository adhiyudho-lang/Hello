/* Siklus Pasar: when to be aggressive and when to hold back, for a multi-month spot plan.
   - Phase: BTC vs its 200-day average (trend) x distance from the all-time high (price level).
   - Condition score 0-100: BTC trend, share of coins above their 200-day average, BTC ETF flow, stablecoin supply.
   - Cheapness 0-100: distance from the peak and Fear & Greed.
   - Evidence: what BTC actually did after each phase since 2017 (data/market.json, built by the recorder).
   Weights are judgement calls, not optimised; the page says so. */
"use strict";
const CYCLE = (() => {
  const S = { m: null, etf: null, btc: null, at: 0, busy: false };
  const { short, d1 } = HOME;
  const sp = (v, n = 0) => (v > 0 ? "+" : v < 0 ? "−" : "") + d1(Math.abs(v * 100), n) + "%";
  const PLAN = {
    accum: { title: "Cicil pelan, jangan sekaligus", items: ["Cicil BTC dan ETH dengan jadwal dan nominal tetap, bukan mengejar titik terendah.", "Altcoin hanya yang lolos tab Fundamental, dengan porsi kecil.", "Simpan kas: di fase Akumulasi 2018 dan 2022, BTC masih sempat turun 61% dan 55% dari harga awal fase.", "Siapkan horizon minimal 12 bulan. Untuk 3 bulan ke depan data tidak memberi keunggulan."] },
    recover: { title: "Secara historis waktu terbaik menambah posisi", items: ["Jalankan rencana cicil penuh; tambah porsi saat koreksi ke rata-rata 200 hari.", "Altcoin berkualitas boleh mulai ditambah bertahap.", "Tetap spot; jangan mengejar coin yang sudah naik tajam."] },
    bull: { title: "Tahan, ambil untung bertahap", items: ["Pertahankan posisi inti; hindari menambah besar di harga dekat puncak.", "Jual sebagian altcoin saat naik tajam atau Fear & Greed di atas 75.", "Kalau BTC tutup di bawah rata-rata 200 hari, kurangi risiko."] },
    decline: { title: "Bertahan dulu", items: ["Tunda pembelian besar: secara historis ini fase dengan hasil 12 bulan terburuk.", "Kurangi altcoin yang fundamentalnya lemah.", "Kumpulkan kas untuk fase Akumulasi."] }
  };
  async function load() {
    if (S.busy || (S.at && Date.now() - S.at < 10 * 60e3)) return;
    S.busy = true;
    try {
      const [m, etf, cs] = await Promise.all([fetchData("data/market.json").catch(() => null), fetchData("data/etf.json").catch(() => null), candles("BS", "BTC", "1d", 260)]);
      if (m) S.m = m; if (etf) S.etf = etf;
      if (cs) S.btc = MARKET.closedDays(cs, Date.now());
      if (S.btc) S.at = Date.now();
    } finally { S.busy = false; }
  }
  function calc() {
    const c = S.btc; if (!c || c.length < 200) return null;
    const cl = c.map(x => x.c), i = cl.length - 1, live = bestRec("BTC"), p = live ? live.r.p : cl[i];
    const ma = MARKET.mean(cl.slice(-200)), e50 = MARKET.ema(cl, 50), ath = Math.max(S.m && S.m.btc ? S.m.btc.ath : 0, ...c.map(x => x.h), p), dd = 1 - p / ath;
    const b = HOME.breadth(), em = S.etf ? etfMetrics("BTC", S.etf) : null, st = S.m && S.m.stable, fresh = t => Date.now() - t < 7 * 864e5;
    const cond = MARKET.conditionScore({ dist200: p / ma - 1, ema50Up: e50[i] > e50[i - 5], breadth: b && b.share, etf: em && fresh(Date.parse(em.last.date)) ? em.score : null, stable30: st && fresh(st.at) ? st.d30 : null });
    return { p, ma, dist: p / ma - 1, up: e50[i] > e50[i - 5], ath, dd, b, em, st, cond, val: MARKET.valueScore(dd, FNG ? FNG.value : null), phase: MARKET.phaseOf(p > ma, dd), since: since(c, ath) };
  }
  // days in the current phase (from closed candles)
  function since(c, ath) {
    const cl = c.map(x => x.c), last = cl.length - 1, at = i => MARKET.phaseOf(cl[i] > MARKET.mean(cl.slice(i - 199, i + 1)), 1 - cl[i] / ath);
    let n = 0; const cur = at(last); for (let i = last; i >= 199 && at(i) === cur; i--) n++;
    return { n, cur, capped: last - n < 199 };
  }
  /* ---------- day counters and the same-date comparison of Bitcoin cycles ---------- */
  const dt = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }), mShort = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", month: "short", year: "numeric" }), mY = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", month: "long", year: "numeric" });
  const n0 = v => Math.round(v).toLocaleString("id-ID"), COL = ["#d55181", "#c98a00", "#8f7bea", "#0fa3bf"];
  const lens = () => S.m && S.m.cycle;
  const today = c => Math.max(c.day, Math.floor((Date.now() - c.peak.t) / 864e5));
  // days in the phase: the recorder has the full history, the browser only the last 60 days
  function phaseDays(r) { const c = lens(); if (r.since.cur !== r.phase) return { n: 1 }; if (c && c.phase.key === r.phase) return { n: Math.max(r.since.capped ? 0 : r.since.n, c.phase.n + Math.max(0, Math.round((S.btc[S.btc.length - 1].t - c.at) / 864e5))) }; return r.since; }
  // progress ring: day n of about est; ticks mark other days on the same scale
  function ring(n, est, col, ticks = []) {
    const R = 52, C = 2 * Math.PI * R, f = Math.min(1, n / est), pt = (d, r) => { const a = 2 * Math.PI * d / est - Math.PI / 2; return (64 + r * Math.cos(a)).toFixed(1) + " " + (64 + r * Math.sin(a)).toFixed(1); };
    return `<svg viewBox="0 0 128 128" class="cyr" role="img" aria-label="Hari ${n} dari sekitar ${est}"><circle cx="64" cy="64" r="${R}" fill="none" stroke="#1b2945" stroke-width="11"/><circle cx="64" cy="64" r="${R}" fill="none" stroke="${col}" stroke-width="11" stroke-linecap="round" stroke-dasharray="${(f * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 64 64)"/>${ticks.map(d => `<path d="M${pt(d, 44)}L${pt(d, 60)}" stroke="#e7eef8" stroke-width="2.5"/>`).join("")}<text x="64" y="47" text-anchor="middle" class="a">HARI KE</text><text x="64" y="73" text-anchor="middle" class="b">${n0(n)}</text><text x="64" y="90" text-anchor="middle" class="a">dari ±${n0(est)}</text></svg>`;
  }
  function counters(r) {
    const c = lens(); if (!c || !c.est) return "";
    const day = today(c), cur = c.list[c.list.length - 1], old = c.list.slice(0, -1), P = MARKET.PHASES[r.phase], q = c.phases[r.phase], pd = phaseDays(r), col = { up: "var(--buy)", down: "var(--sell)", swing: "var(--warn)" }[P.tone] || "var(--glow)", lows = old.map(x => x.low.day);
    return `<article class="bf-card glow"><div class="k">Sudah berapa hari?</div><div class="cyg">
      <div class="cy">${ring(day, c.est, "var(--glow)", lows)}<div><b>Siklus penuh · ${Math.round(day / c.est * 100)}%</b><p>Dihitung dari puncak ${dt.format(new Date(c.peak.t))} sampai perkiraan puncak berikutnya, sekitar <b>${mY.format(new Date(c.peak.t + c.est * 864e5))}</b>.</p><p class="foot">Garis putih = hari harga terendah siklus lalu (hari ${lows.join(" dan ")}). Siklus ini terendah sejauh ini di hari ${cur.low.day}.</p></div></div>
      <div class="cy">${q ? ring(pd.n, q.med, col) : ""}<div><b class="tone-${P.tone}">Fase ${P.name}${q ? ` · ${pd.n > q.med ? "lewat estimasi" : Math.round(pd.n / q.med * 100) + "%"}` : ""}</b><p>${q ? `Lama tengah fase ini dulu ${q.med} hari, tetapi sangat bervariasi: ${q.lo} sampai ${q.hi} hari.` : `Sudah ${pd.n} hari. Belum ada contoh sebelumnya.`}</p><p class="foot">${q ? `Dari ${q.n} fase yang bertahan minimal 14 hari sejak 2018.` : ""}</p></div></div></div>
      <div class="foot">Estimasi siklus hanya dari ${old.length} siklus (${old.map(x => n0(x.len)).join(" dan ")} hari), jadi ini gambaran, bukan ramalan.</div></article>`;
  }
  // BTC on this calendar date vs the same date 4, 8 and 12 years ago, with the projection those cycles imply
  const usd0 = v => "$" + (v >= 1e5 ? n0(v / 1e3) + " rb" : v >= 1e3 ? d1(v / 1e3) + " rb" : n0(v)), pv = v => `<span class="tone-${v >= 0 ? "up" : "down"}">${sp(v)}</span>`;
  const btcNow = () => { const b = bestRec("BTC"), q = S.m.sameDate; return b ? b.r.p : q.cur.px; };
  const role = y => MARKET.YEAR_ROLE[y % 4], olds = (q, y) => q.old.map(x => y - (q.cur.year - x.year));
  function compareCard() {
    const q = S.m && S.m.sameDate; if (!q) return "";
    // yearly results can be missing for a while when an older recorder wrote the file: keep the card, drop the table
    const full = S.m.yearPairs, by = q.cur.year - ((q.cur.year - 2) % 4), Y = full || [12, 8, 4, 0].map(k => ({ bear: by - k, next: by - k + 1 }));
    const p = btcNow(), i = o => q.off.indexOf(o), H = [90, 180, 365], e = q.proj[i(365)], F = new Date(Date.parse(q.today) + 183 * 864e5).getUTCFullYear(), B = Y[Y.length - 1];
    const head = `<div class="k">BTC di tanggal yang sama · tiap 4 tahun</div><h3>${F} dibaca dengan ${olds(q, F).join(", ")}</h3>`, intro = `<p>${B.bear} adalah tahun bear, sama seperti ${Y.slice(0, -1).map(x => x.bear).join(", ")}. Karena itu ${B.next} disejajarkan dengan tahun setelahnya: ${Y.slice(0, -1).map(x => x.next).join(", ")}.</p>
      ${full ? `<div class="tblw cmp-y"><table class="tbl hist"><thead><tr><th>Tahun bear</th><th class="n">Hasil</th><th class="n">Tahun berikutnya</th><th class="n">Hasil</th></tr></thead><tbody>${Y.map(x => `<tr${x === B ? ' class="on"' : ""}><td><b>${x.bear}</b></td><td class="n">${x.r == null ? "--" : pv(x.r)}</td><td class="n"><b>${x.next}</b></td><td class="n">${x.rn == null ? "?" : pv(x.rn)}</td></tr>`).join("")}</tbody></table></div>` : ""}
      <p>Kalau mengikuti siklus lama, BTC setahun lagi ada di sekitar <b>${usd0(e.mid * p)}</b>, dengan rentang ${usd0(e.lo * p)} sampai ${usd0(e.hi * p)}.</p>`, chart = `<div class="legend">${q.old.map((x, k) => `<span><i style="background:${COL[k]};height:4px"></i>${x.year} → ${x.year + 1}</span>`).join("")}<span><i style="background:${COL[3]};height:4px"></i>${q.cur.year}</span><span><i style="height:0;border-top:3px dashed ${COL[3]};border-radius:0;width:20px"></i>Proyeksi tengah</span><span><i style="background:${COL[3]}40;height:11px"></i>Rentang</span></div><div class="fl" id="cyCmp"></div>`, rest = `<div class="tblw cmp-r"><table class="tbl hist"><thead><tr><th>Dari</th><th class="n">Harga</th><th class="n">+3 bln</th><th class="n">+6 bln</th><th class="n">+12 bln</th></tr></thead><tbody>${q.old.map(x => `<tr><td><b>${mShort.format(new Date(x.date))}</b></td><td class="n">$${n0(x.px)}<div class="foot">${sp(x.dd)}</div></td>${H.map(o => `<td class="n">${pv(x.v[i(o)] - 1)}</td>`).join("")}</tr>`).join("")}
      <tr class="on"><td><b>${mShort.format(new Date(q.today))}</b></td><td class="n">$${n0(p)}<div class="foot">${sp(q.cur.dd)}</div></td>${H.map(o => `<td class="n"><b>±${usd0(q.proj[i(o)].mid * p)}</b></td>`).join("")}</tr></tbody></table></div>
      <div class="foot">Angka kecil di bawah harga = jarak dari puncak saat itu. Baris terakhir = proyeksi tengah.</div>
      <p><b>Hati-hati:</b> sebelum naik, harga sempat turun lagi dari tanggal ini: ${q.old.map(x => `${x.low > -0.005 ? "hampir tidak turun" : sp(x.low)}${x.lowAt ? ` (${mShort.format(new Date(x.lowAt))})` : ""}`).join(", ")}.</p>
      <div class="foot">Persen di atas grafik = perubahan dari tanggal yang sama dengan hari ini. Garis lama digeser supaya bertemu di harga hari ini, jadi yang dibandingkan adalah persentase geraknya. Proyeksi hanya dari ${q.old.length} siklus: gambaran, bukan ramalan.</div>`;
    // compact mode: the chart fills a window of its own, the numbers follow in the next one
    return FOLD.on() ? `<article class="bf-card cmp">${head}${chart}</article><article class="bf-card cmpn">${head}${intro}${rest}</article>` : `<article class="bf-card">${head}${intro}${chart}${rest}</article>`;
  }
  let picked = null, cmpH = 0; // last touched day and the chart height that fills the window
  function drawCompare(again) {
    const el = $("cyCmp"), q = S.m && S.m.sameDate; if (!el || !q) return;
    const p = btcNow(), W = Math.max(260, el.clientWidth), H = FOLD.on() ? cmpH || 300 : 330, l = FOLD.two() ? 62 : 52, r = 10, t = 48, b = 26, Ls = q.old.concat(q.cur), N = q.off.length, z = q.off.indexOf(0), all = Ls.flatMap(x => x.v).filter(Boolean), lo = Math.log(Math.min(...all) * 0.93), hi = Math.log(Math.max(...all) * 1.06);
    const X = i => l + (W - l - r) * i / (N - 1), Y = v => t + (H - t - b) * (1 - (Math.log(v) - lo) / (hi - lo)), day = i => new Date(Date.parse(q.today) + q.off[i] * 864e5);
    const path = (v, from = 0) => { let on = false; return v.map((x, i) => { if (x == null || i < from) { on = false; return ""; } const c = (on ? "L" : "M") + X(i).toFixed(1) + " " + Y(x).toFixed(1); on = true; return c; }).join(""); };
    const pr = q.proj.map((x, i) => (x && i >= z ? { i, x } : null)).filter(Boolean), band = "M" + pr.map(o => X(o.i).toFixed(1) + " " + Y(o.x.hi).toFixed(1)).join("L") + "L" + pr.slice().reverse().map(o => X(o.i).toFixed(1) + " " + Y(o.x.lo).toFixed(1)).join("L") + "Z";
    let py = 1e9; const ticks = [1, 1.5, 2, 3, 4, 5, 7, 10, 15, 20, 30, 40, 50, 70, 100, 150, 200, 300, 400, 500, 700, 1000, 1500, 2000, 3000].map(k => k * 1e3).filter(v => Math.log(v / p) > lo && Math.log(v / p) < hi && (py - Y(v / p) >= 24 ? (py = Y(v / p), true) : false));
    // calendar-year bands: which past years each part of the chart is compared with
    const y0 = q.cur.year, xd = d => l + (W - l - r) * (clamp((Date.parse(d) - Date.parse(q.today)) / 864e5, q.off[0], q.off[N - 1]) - q.off[0]) / (q.off[N - 1] - q.off[0]);
    const bands = [y0 - 1, y0, y0 + 1].map(y => ({ y, a: xd(y + "-01-01"), z: xd(y + 1 + "-01-01") })).filter(k => k.z - k.a > 2), wide = W > 520;
    const mon = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", month: "short", year: "2-digit" }), xs = (W > 520 ? [-365, -270, -180, -90, 0, 90, 180, 270, 365] : [-365, -180, 0, 180, 365]).map(o => q.off.indexOf(o));
    el.innerHTML = `<div class="fl-r"></div><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="BTC di tanggal yang sama pada siklus 4 tahunan, dengan proyeksi 12 bulan">${bands.map(k => `<rect x="${k.a.toFixed(1)}" width="${(k.z - k.a).toFixed(1)}" y="0" height="${H - b}" fill="#fff" fill-opacity="${k.y % 2 ? 0.045 : 0.012}"/>${k.z - k.a > 112 ? `<text x="${((k.a + k.z) / 2).toFixed(1)}" y="15" text-anchor="middle" class="fx b" style="font-size:13px">${k.y} · ${role(k.y)}</text><text x="${((k.a + k.z) / 2).toFixed(1)}" y="31" text-anchor="middle" class="fx" style="font-family:var(--font-sans)">${wide ? "dibanding" : "vs"} ${olds(q, k.y).join(", ")}</text>` : ""}`).join("")}${ticks.map(v => `<line x1="${l}" x2="${W - r}" y1="${Y(v / p).toFixed(1)}" y2="${Y(v / p).toFixed(1)}" stroke="#1b2945"/><text x="${l - 6}" y="${(Y(v / p) + 4).toFixed(1)}" text-anchor="end" class="fx">$${n0(v / 1e3)} rb</text>`).join("")}
      ${xs.map((i, k) => `<text x="${X(i).toFixed(1)}" y="${H - 7}" text-anchor="${k === 0 ? "start" : k === xs.length - 1 ? "end" : "middle"}" class="fx">${mon.format(day(i))}</text>`).join("")}
      <path d="${band}" fill="${COL[3]}" fill-opacity=".2"/>
      ${q.old.map((x, k) => `<path d="${path(x.v)}" fill="none" stroke="${COL[k]}" stroke-width="1.6" stroke-linejoin="round" opacity=".85"/>`).join("")}
      <line x1="${X(z)}" x2="${X(z)}" y1="${t - 6}" y2="${H - b}" stroke="#8a9bb8" stroke-dasharray="2 3"/><text x="${X(z) - 6}" y="${H - b - 7}" text-anchor="end" class="fx b">hari ini</text>
      <path d="${path(q.cur.v)}" fill="none" stroke="${COL[3]}" stroke-width="3.2" stroke-linejoin="round"/>
      <path d="${path(q.proj.map(x => x && x.mid), z)}" fill="none" stroke="#5fdcf2" stroke-width="2.8" stroke-dasharray="7 5"/>
      <circle cx="${X(z)}" cy="${Y(1)}" r="4.5" fill="#e7eef8"/><line class="cur" y1="${t}" y2="${H - b}" stroke="#e7eef8"/></svg>`;
    const cur = el.querySelector(".cur"), out = el.querySelector(".fl-r"), chip = (c, k, v) => `<span><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${c};margin-right:5px"></i>${k} <b>${v}</b></span>`;
    const pick = i => { picked = i; cur.setAttribute("x1", X(i)); cur.setAttribute("x2", X(i)); const x = q.proj[i], f = i > z; out.innerHTML = `<b>${dt.format(day(i))}</b>` + (f ? `<span>Proyeksi <b>±${usd0(x.mid * p)}</b> (${usd0(x.lo * p)}–${usd0(x.hi * p)})</span>` : chip(COL[3], q.cur.year, usd0(i === z ? p : q.cur.v[i] * q.cur.px))) + q.old.map((o, k) => chip(COL[k], mShort.format(new Date(Date.parse(o.date) + q.off[i] * 864e5)), i === z ? "$" + n0(o.px) : sp(o.v[i] - 1))).join(""); };
    pick(picked == null || picked >= N ? N - 1 : picked);
    if (FOLD.on() && again !== true) { const h = clamp(FOLD.h() - (el.closest("article").offsetHeight - H), 260, 1000); if (Math.abs(h - H) > 3) { cmpH = h; return drawCompare(true); } }
    const mv = e => pick(clamp(Math.round((e.clientX - el.getBoundingClientRect().left - l) / (W - l - r) * (N - 1)), 0, N - 1)), svg = el.querySelector("svg");
    svg.addEventListener("pointermove", mv); svg.addEventListener("pointerdown", mv);
  }
  document.addEventListener("fold", e => { if (e.detail === "cycle") drawCompare(); });
  document.addEventListener("foldsize", () => { if (VIEW === "cycle") drawCompare(); });
  let rz = null, rw = innerWidth; window.addEventListener("resize", () => { if (FOLD.on() || innerWidth === rw) return; rw = innerWidth; clearTimeout(rz); rz = setTimeout(() => drawCompare(), 200); });
  const word = s => (s >= 65 ? ["Mendukung", "up"] : s >= 40 ? ["Campuran", "swing"] : ["Lemah", "down"]);
  function render() {
    if (VIEW !== "cycle") return;
    const r = calc();
    if (!r) { $("cycleBox").innerHTML = `<article class="panel"><div class="empty">${S.busy ? "Menghitung siklus pasar…" : "Candle BTC belum bisa diambil. Coba buka lagi sebentar."}</div></article>`; return; }
    const P = MARKET.PHASES[r.phase], plan = PLAN[r.phase], h = S.m && S.m.btc && S.m.btc.history, w = r.cond.score == null ? null : word(r.cond.score);
    const cell = k => { const q = MARKET.PHASES[k]; return `<div class="ph ${q.tone}${k === r.phase ? " on" : ""}"${k === r.phase ? ' aria-current="true"' : ""}><b>${q.name}</b><small>${q.short}</small></div>`; };
    const tile = (k, v, s) => `<div class="ms"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
    const det = { trend: `${sp(r.dist)} dari rata-rata 200 hari, EMA50 ${r.up ? "naik" : "turun"}`, breadth: r.b ? `${r.b.up} dari ${r.b.n} coin teramai` : "menghitung…", etf: r.em ? `30 hari ${r.em.f30 >= 0 ? "+" : "−"}${short(Math.abs(r.em.f30))}` : "data tidak tersedia", stable: r.st ? `${sp(r.st.d30, 1)} dalam 30 hari` : "data tidak tersedia" };
    const f = (x, k) => (x ? `<td class="n ${k === "med" ? (x.med >= 0 ? "tone-up" : "tone-down") : ""}">${k === "med" ? sp(x.med) : Math.round(x.win * 100) + "%"}</td>` : `<td class="n">--</td>`);
    $("cycleBox").innerHTML = `${counters(r)}${compareCard()}
    <div class="bf-grid two">
      <article class="bf-card glow t-${P.tone}"><div class="k">Fase saat ini</div><div class="bf-big tone-${P.tone}" style="font-family:var(--font-sans)">${P.name}</div>
        <p>${P.short}.</p>
        <div class="phm" role="group" aria-label="Peta fase">${cell("recover")}${cell("bull")}${cell("accum")}${cell("decline")}</div>
        <div class="foot">Atas: BTC di atas rata-rata 200 hari. Kiri: harga ≥ 50% di bawah puncak.</div></article>
      <article class="bf-card"><div class="k">Yang dilakukan di fase ini</div><h3>${plan.title}</h3><ul>${plan.items.map(x => `<li>${x}</li>`).join("")}</ul></article>
    </div>
    <div class="mstats four">${tile("Harga BTC", px(r.p), `${sp(r.dist)} dari rata-rata 200 hari`)}${tile("Dari puncak", "−" + d1(r.dd * 100, 0) + "%", `puncak ${px(r.ath)}`)}${tile("Dominasi BTC", S.m && S.m.dominance ? d1(S.m.dominance.pct) + "%" : "--", "porsi dari total pasar")}${tile("Stablecoin", r.st ? short(r.st.now) : "--", r.st ? `${sp(r.st.d90, 1)} dalam 90 hari` : "uang siap beli")}</div>
    <div class="bf-grid two">
      <article class="bf-card"><div style="display:flex;align-items:center;gap:14px">${r.cond.score == null ? "" : bigRing(r.cond.score)}<div><div class="k">Kondisi pasar</div><b class="tone-${w ? w[1] : "flat"}" style="font-size:18px">${w ? w[0] : "Data belum cukup"}</b><div class="foot">0 = semua melemah, 100 = semua mendukung${r.cond.coverage < 100 ? ` · data ${r.cond.coverage}%` : ""}</div></div></div>
        <div class="cbars">${r.cond.parts.map(x => `<div><span>${x.name} <small>bobot ${x.w}%</small></span><em>${x.score == null ? "N/A" : x.score}</em><i><b style="width:${x.score || 0}%;background:${x.score == null ? "transparent" : x.score >= 65 ? "var(--buy)" : x.score >= 40 ? "var(--warn)" : "var(--sell)"}"></b></i><small class="d">${det[x.key]}</small></div>`).join("")}</div></article>
      <article class="bf-card"><div style="display:flex;align-items:center;gap:14px"><div class="bf-big">${r.val}</div><div><div class="k">Seberapa murah</div><b style="font-size:18px">${r.val >= 65 ? "Murah" : r.val >= 40 ? "Sedang" : "Mahal"}</b><div class="foot">100 = sangat murah dan pasar takut</div></div></div>
        <div class="rng"><div class="track" style="height:10px;background:linear-gradient(90deg,#22314f,#22d3ee)"><span class="dot" style="left:${r.val}%"></span></div><div class="ends"><span>Mahal</span><span>Murah</span></div></div>
        <p>Dari jarak ke puncak (60%) dan Fear &amp; Greed ${FNG ? FNG.value : "--"} (40%). Murah tidak berarti sudah berhenti turun, jadi baca bersama fase di atas.</p>
        ${r.st ? `<div class="k">Pasokan stablecoin · 12 bulan</div>${spark(r.st.series)}` : ""}</article>
    </div>
    ${h ? `<article class="bf-card"><div class="k">Yang terjadi setelah tiap fase · BTC sejak ${new Date(S.m.btc.from).getFullYear()}</div>
      <div class="tblw"><table class="tbl hist"><thead><tr><th rowspan="2">Fase</th><th colspan="2">3 bulan</th><th colspan="2">6 bulan</th><th colspan="2">12 bulan</th></tr><tr><th>Median</th><th>Naik</th><th>Median</th><th>Naik</th><th>Median</th><th>Naik</th></tr></thead><tbody>
      ${["accum", "recover", "bull", "decline"].map(k => { const x = h[k]; return `<tr class="${k === r.phase ? "on" : ""}"><td><b class="tone-${MARKET.PHASES[k].tone}">${MARKET.PHASES[k].name}</b></td>${[90, 180, 365].map(d => f(x.f[d], "med") + f(x.f[d], "win")).join("")}</tr>`; }).join("")}</tbody></table></div>
      ${h[r.phase].f[365] ? `<p>Untuk fase ${P.name}, 80% hasil 12 bulan ada di antara ${sp(h[r.phase].f[365].lo)} dan ${sp(h[r.phase].f[365].hi)}.</p>` : ""}
      <div class="foot">Median = hasil tengah, Naik = porsi hari yang berakhir untung. Hari-harinya saling tumpang tindih dan praktis hanya berasal dari 2–3 siklus, jadi ini petunjuk, bukan bukti kuat.</div></article>` : ""}
    <p class="disclaimer">Bobot skor adalah penilaian, belum diuji sebagai strategi. Bukan nasihat keuangan.</p>`;
    drawCompare();
  }
  function spark(s) {
    const W = 600, H = 70, v = s.map(x => x[1]), lo = Math.min(...v), hi = Math.max(...v), X = i => 4 + (W - 8) * i / (v.length - 1), Y = x => 6 + (H - 12) * (1 - (x - lo) / (hi - lo || 1));
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="rollc" role="img" aria-label="Pasokan stablecoin 12 bulan"><path d="${v.map((x, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(x).toFixed(1)).join(" ")}" fill="none" stroke="#22d3ee" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><div class="foot" style="display:flex;justify-content:space-between"><span>${df.format(new Date(s[0][0]))} · ${short(v[0] * 1e6)}</span><span>kini · ${short(v[v.length - 1] * 1e6)}</span></div>`;
  }
  return { async open() { render(); const h = HOME.load(); await load(); render(); await h; if (HOME.breadth()) render(); } };
})();
