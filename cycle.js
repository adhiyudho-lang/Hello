/* Siklus Pasar: when to be aggressive and when to hold back, for a multi-month spot plan.
   - Phase: BTC vs its 200-day average (trend) x distance from the all-time high (price level).
   - Condition score 0-100: BTC trend, share of coins above their 200-day average, BTC ETF flow, stablecoin supply.
   - Cheapness 0-100: distance from the peak and Fear & Greed.
   - Evidence: what BTC actually did after each phase since 2017 (data/market.json, built by the recorder).
   Weights are judgement calls, not optimised; the page says so. */
"use strict";
const CYCLE = (() => {
  const S = { m: null, f: null, etf: null, btc: null, at: 0, busy: false };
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
      const [m, f, etf, cs] = await Promise.all([fetchData("data/market.json").catch(() => null), fetchData("data/forecast.json").catch(() => null), fetchData("data/etf.json").catch(() => null), candles("BS", "BTC", "1d", 260)]);
      if (m) S.m = m; if (f) S.f = f; if (etf) S.etf = etf;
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
    const p = btcNow(), i = o => q.off.indexOf(o), H = [90, 180, 365], F = new Date(Date.parse(q.today) + 183 * 864e5).getUTCFullYear(), B = Y[Y.length - 1];
    const k = `<div class="k">BTC di tanggal yang sama · tiap 4 tahun</div>`, h3 = `<h3>${F} dibaca dengan ${olds(q, F).join(", ")}</h3>`, head = k + h3, intro = `<p>${B.bear} adalah tahun bear, sama seperti ${Y.slice(0, -1).map(x => x.bear).join(", ")}. Karena itu ${B.next} disejajarkan dengan tahun setelahnya: ${Y.slice(0, -1).map(x => x.next).join(", ")}.</p>
      ${full ? `<div class="tblw cmp-y"><table class="tbl hist"><thead><tr><th>Tahun bear</th><th class="n">Hasil</th><th class="n">Tahun berikutnya</th><th class="n">Hasil</th></tr></thead><tbody>${Y.map(x => `<tr${x === B ? ' class="on"' : ""}><td><b>${x.bear}</b></td><td class="n">${x.r == null ? "--" : pv(x.r)}</td><td class="n"><b>${x.next}</b></td><td class="n">${x.rn == null ? "?" : pv(x.rn)}</td></tr>`).join("")}</tbody></table></div>` : ""}
      ${S.f ? `<p>Model memperkirakan BTC setahun lagi di sekitar <b>${usd0(fc(365)[9] * p)}</b>. Peluang 80% ada di antara ${usd0(fc(365)[1] * p)} dan ${usd0(fc(365)[17] * p)}.</p>` : ""}`, chart = `<div class="legend">${q.old.map((x, k) => `<span><i style="background:${COL[k]};height:4px"></i>${x.year} → ${x.year + 1}</span>`).join("")}<span><i style="background:${COL[3]};height:4px"></i>${q.cur.year}</span>${S.f ? `<span><i style="height:0;border-top:3px dashed #5fdcf2;border-radius:0;width:20px"></i>Prediksi model</span><span><i style="background:${COL[3]}80;height:11px"></i>Peluang 50%</span><span><i style="background:${COL[3]}38;height:11px"></i>Peluang 80%</span>` : ""}</div><div class="fl" id="cyCmp"></div>`, rest = `<div class="tblw cmp-r"><table class="tbl hist"><thead><tr><th>Dari</th><th class="n">Harga</th><th class="n">+3 bln</th><th class="n">+6 bln</th><th class="n">+12 bln</th></tr></thead><tbody>${q.old.map(x => `<tr><td><b>${mShort.format(new Date(x.date))}</b></td><td class="n">$${n0(x.px)}<div class="foot">${sp(x.dd)}</div></td>${H.map(o => `<td class="n">${pv(x.v[i(o)] - 1)}</td>`).join("")}</tr>`).join("")}
      <tr class="on"><td><b>${mShort.format(new Date(q.today))}</b></td><td class="n">$${n0(p)}<div class="foot">${sp(q.cur.dd)}</div></td>${H.map(o => `<td class="n"><b>${S.f ? "±" + usd0(fc(o)[9] * p) : "--"}</b></td>`).join("")}</tr></tbody></table></div>
      <div class="foot">Angka kecil di bawah harga = jarak dari puncak saat itu. Baris terakhir = prediksi model.</div>
      <p><b>Hati-hati:</b> sebelum naik, harga sempat turun lagi dari tanggal ini: ${q.old.map(x => `${x.low > -0.005 ? "hampir tidak turun" : sp(x.low)}${x.lowAt ? ` (${mShort.format(new Date(x.lowAt))})` : ""}`).join(", ")}.</p>
      <div class="foot">Persen di atas grafik = perubahan dari tanggal yang sama dengan hari ini. Garis lama digeser supaya bertemu di harga hari ini, jadi yang dibandingkan adalah persentase geraknya. Siklus lama hanya ${q.old.length}: gambaran, bukan kepastian.</div>`;
    // compact mode: the chart fills a window of its own, the numbers follow in the next one
    const top = `${k}<div class="dp-h">${h3}${picker(q)}</div>`;
    return (FOLD.on() ? `<article class="bf-card cmp">${top}${chart}</article>` : `<article class="bf-card">${top}${intro}${chart}${rest}</article>`) + (S.f ? `<article class="bf-card fcc" id="cyFc" data-w="Prediksi ${F}"></article>` : "") + (FOLD.on() ? `<article class="bf-card cmpn">${head}${intro}${rest}</article>` : "");
  }
  // ---- forecast (MARKET.forecast, made by the recorder) ----
  // sel = chosen day, counted from today (negative = past, 5-day steps); holdPick = the calendar is open, do not redraw under it
  let sel = null, holdPick = 0, showDay = null, cmpH = 0;
  const DAY = 864e5, iso = t => new Date(t).toISOString().slice(0, 10), base = () => Date.parse(S.m.sameDate.today),
    // the forecast is a week's fixed path from the price on its own day; h counts from today and factors are vs the live price
    age = () => clamp(Math.round((base() - Date.parse(S.f.day)) / DAY), 0, 300), last = () => 365 - age(), fk = () => (S.f.px || S.m.sameDate.cur.px) / btcNow(), fc = h => { const k = fk(); return MARKET.fcAt(S.f, h + age()).map(v => v * k); }, above = (h, x) => MARKET.fcAbove(S.f, h + age(), x / fk()), pct = v => (v <= 0.05 ? "<5%" : v >= 0.95 ? ">95%" : Math.round(v * 100) + "%");
  const dS = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", day: "numeric", month: "short" });
  // quarter ends within the next 12 months
  const quarters = () => { const t = base(), y = new Date(t).getUTCFullYear(), a = []; for (const k of [y, y + 1]) for (const d of ["-03-31", "-06-30", "-09-30", "-12-31"]) { const h = Math.round((Date.parse(k + d) - t) / DAY); if (h >= 14 && h <= last()) a.push({ h, t: Date.parse(k + d) }); } return a.slice(0, 4); };
  const startDay = () => { const a = quarters(), e = a.find(x => iso(x.t).endsWith("-12-31")); return e ? e.h : last(); };
  const picker = () => (S.f ? `<div class="dp"><label><span>Tanggal</span><input type="date" min="${iso(base() + DAY)}" max="${iso(base() + last() * DAY)}" aria-label="Pilih tanggal prediksi"></label>${quarters().map(x => `<button type="button" data-fday="${x.h}">${dS.format(new Date(x.t))}</button>`).join("")}</div>` : "");
  function setDay(h) {
    sel = h;
    document.querySelectorAll(".dp input").forEach(e => { e.value = h > 0 ? iso(base() + h * DAY) : ""; }); document.querySelectorAll("[data-fday]").forEach(e => e.setAttribute("aria-pressed", +e.dataset.fday === h));
    if (showDay) showDay(h); drawFc();
  }
  function drawFc() {
    const el = $("cyFc"); if (!el || !S.f) return;
    const p = btcNow(), h = sel > 0 ? sel : startDay(), v = fc(h), day = new Date(base() + h * DAY), ath = S.m.btc ? S.m.btc.ath : null, up = above(h, 1), R = S.f.rep, T = S.f.trend;
    // range bar on a log scale, a little wider than the 80% range
    const a = Math.log(Math.min(v[1], 1) * 0.84), z = Math.log(Math.max(v[17], 1) * 1.19), X = x => ((Math.log(x) - a) / (z - a) * 100).toFixed(1), mark = (x, t, c = "") => `<span class="${c}" style="left:${X(x)}%">${t}</span>`;
    const all = [5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 100, 120, 150, 200, 250, 300, 400, 500, 700, 1000].map(x => x * 1e3).filter(x => x / p > v[0] && x / p < v[18]), st = Math.ceil(all.length / 7), lv = all.filter((_, i) => i % st === 0);
    const tile = (k, x, s) => `<div class="ms"><div class="k">${k}</div><div class="v">${x}</div><div class="s">${s}</div></div>`, er = x => Math.round((Math.exp(x) - 1) * 100) + "%", weak = R.filter(x => x.err > x.flat * 0.95).map(x => x.h).pop(), L = R[R.length - 1];
    el.innerHTML = `<div class="k">Prediksi · ${h} hari lagi · dihitung ${dS.format(new Date(S.f.at + 7 * 36e5))}, diperbarui tiap Sabtu 07.00 WIB</div><div class="dp-h"><h3>BTC pada ${dt.format(day)}</h3>${picker()}</div>
      <div class="fcb" role="img" aria-label="Harga tengah ${usd0(v[9] * p)}, peluang 50% antara ${usd0(v[4] * p)} dan ${usd0(v[14] * p)}, peluang 80% antara ${usd0(v[1] * p)} dan ${usd0(v[17] * p)}">
        <div class="t">${mark(v[1], usd0(v[1] * p))}${mark(v[4], usd0(v[4] * p), "m")}${mark(v[14], usd0(v[14] * p), "m")}${mark(v[17], usd0(v[17] * p))}</div>
        <div class="b"><i style="left:${X(v[1])}%;width:${X(v[17]) - X(v[1])}%"></i><i class="in" style="left:${X(v[4])}%;width:${X(v[14]) - X(v[4])}%"></i><u style="left:${X(v[9])}%"></u><s style="left:${X(1)}%"></s></div></div>
      <div class="legend"><span><i style="background:${COL[3]};height:11px"></i>Peluang 50%</span><span><i style="background:${COL[3]}55;height:11px"></i>Peluang 80%</span><span><i style="background:#5fdcf2;width:3px;height:13px"></i>Harga tengah</span><span><i style="background:#e7eef8;width:9px;height:9px;border-radius:50%"></i>Harga kini</span></div>
      <div class="mstats four">${tile("Harga tengah", "±" + usd0(v[9] * p), sp(v[9] - 1) + " dari harga kini")}${tile("Peluang naik", pct(up), `di atas ${usd0(p)}`)}${tile("Peluang turun >20%", pct(1 - above(h, 0.8)), `di bawah ${usd0(p * 0.8)}`)}${ath ? tile("Peluang rekor baru", pct(above(h, ath / p)), `di atas ${usd0(ath)}`) : ""}</div>
      <div class="fc2"><div><div class="k">Peluang di atas level ini</div><div class="lvl">${lv.map(x => { const q = above(h, x / p); return `<span>${usd0(x)}</span><i><b style="width:${Math.round(q * 100)}%"></b></i><em>${pct(q)}</em>`; }).join("")}</div></div>
      <div><div class="k">Sepanjang tahun</div><table class="tbl"><thead><tr><th>Tanggal</th><th class="n">Tengah</th><th class="n">Peluang 80%</th><th class="n">Naik</th></tr></thead><tbody>${quarters().map(x => { const w = fc(x.h), k = y => n0(y * p / 1e3); return `<tr${x.h === h ? ' class="hl"' : ""}><td>${dS.format(new Date(x.t))}</td><td class="n"><b>${usd0(w[9] * p)}</b></td><td class="n">$${k(w[1])}–${k(w[17])} rb</td><td class="n">${pct(above(x.h, 1))}</td></tr>`; }).join("")}</tbody></table></div></div>
      <div class="k">Rapor model · diuji mundur sejak 2015</div><table class="tbl rap"><thead><tr><th>Jarak</th><th class="n">Meleset rata-rata</th><th class="n">Garis lama</th><th class="n">Anggap harga tetap</th><th class="n">Arah benar</th><th class="n">Selalu tebak naik</th></tr></thead><tbody>${[30, 90, 180, 365].map(d => R.find(x => x.h === d)).filter(Boolean).map(x => `<tr><td>${{ 30: "1 bulan", 90: "3 bulan", 180: "6 bulan", 365: "12 bulan" }[x.h]}</td><td class="n"><b>${er(x.err)}</b></td><td class="n">${er(x.old)}</td><td class="n">${er(x.flat)}</td><td class="n"><b>${Math.round(x.hit * 100)}%</b></td><td class="n">${Math.round(x.up * 100)}%</td></tr>`).join("")}</tbody></table>
      <p class="fcn">${T.pct < 0.05 ? `<b>Hati-hati:</b> harga kini jauh di bawah tren jangka panjang (${usd0(T.px)}). Posisi serendah ini hanya terjadi di ${d1(T.pct * 100, 1)}% hari sejak 2011. Kalau tren itu sudah patah, prediksi ini terlalu optimistis. ` : ""}${weak ? `Di bawah ${weak} hari, model hampir tidak lebih baik dari menganggap harga tetap.` : ""}</p>
      <details class="why"><summary>Cara menghitungnya</summary><p>Rata-rata tiga perkiraan: tren harga jangka panjang, pola tanggal yang sama 4, 8, dan 12 tahun lalu, dan harga tetap. Rentangnya dari kesalahan nyata: sejak 2015, setiap 10 hari model diminta menebak hanya dengan data yang sudah ada saat itu. Rentang jarak jauh dilebarkan sampai ${Math.round(L.cov * 100)}% harga nyata masuk ke rentang 80%; tanpa itu hanya ${Math.round(L.raw * 100)}%. Uji 12 bulan saling tumpang tindih dan hanya setara sekitar ${Math.round(L.n * 10 / 365)} tahun terpisah, jadi angka peluang ini kasar. Bukan nasihat keuangan.</p></details>`;
    el.querySelectorAll(".dp input").forEach(e => { e.value = iso(base() + h * DAY); }); el.querySelectorAll("[data-fday]").forEach(e => e.setAttribute("aria-pressed", +e.dataset.fday === h));
  }
  document.addEventListener("change", e => { if (!e.target.matches(".dp input")) return; holdPick = 0; const h = Math.round((Date.parse(e.target.value) - base()) / DAY); setDay(h >= 1 && h <= last() ? h : startDay()); });
  document.addEventListener("click", e => { const b = e.target.closest("[data-fday]"); if (b) setDay(+b.dataset.fday); else if (e.target.matches(".dp input")) holdPick = Date.now(); });
  function drawCompare(again) {
    const el = $("cyCmp"), q = S.m && S.m.sameDate; if (!el || !q) return;
    const p = btcNow(), W = Math.max(260, el.clientWidth), H = FOLD.on() ? cmpH || 300 : 330, l = FOLD.two() ? 62 : 52, r = 10, t = 48, b = 26, F = S.f, fq = q.off.map(o => (F && o >= 0 && o <= last() ? fc(o) : null)), Ls = q.old.concat(q.cur), N = q.off.length, z = q.off.indexOf(0), all = Ls.flatMap(x => x.v).concat(fq.flatMap(v => (v ? [v[1], v[17]] : []))).filter(Boolean), lo = Math.log(Math.min(...all) * 0.93), hi = Math.log(Math.max(...all) * 1.06);
    const X = i => l + (W - l - r) * i / (N - 1), Y = v => t + (H - t - b) * (1 - (Math.log(v) - lo) / (hi - lo)), day = i => new Date(Date.parse(q.today) + q.off[i] * 864e5);
    const path = (v, from = 0) => { let on = false; return v.map((x, i) => { if (x == null || i < from) { on = false; return ""; } const c = (on ? "L" : "M") + X(i).toFixed(1) + " " + Y(x).toFixed(1); on = true; return c; }).join(""); };
    const band = (lo, hi) => { const a = fq.map((v, i) => (v ? { i, v } : null)).filter(Boolean), pt = k => o => X(o.i).toFixed(1) + " " + Y(o.v[k]).toFixed(1); return a.length ? "M" + a.map(pt(hi)).join("L") + "L" + a.slice().reverse().map(pt(lo)).join("L") + "Z" : ""; };
    let py = 1e9; const ticks = [1, 1.5, 2, 3, 4, 5, 7, 10, 15, 20, 30, 40, 50, 70, 100, 150, 200, 300, 400, 500, 700, 1000, 1500, 2000, 3000].map(k => k * 1e3).filter(v => Math.log(v / p) > lo && Math.log(v / p) < hi && (py - Y(v / p) >= 24 ? (py = Y(v / p), true) : false));
    // calendar-year bands: which past years each part of the chart is compared with
    const y0 = q.cur.year, xd = d => l + (W - l - r) * (clamp((Date.parse(d) - Date.parse(q.today)) / 864e5, q.off[0], q.off[N - 1]) - q.off[0]) / (q.off[N - 1] - q.off[0]);
    const bands = [y0 - 1, y0, y0 + 1].map(y => ({ y, a: xd(y + "-01-01"), z: xd(y + 1 + "-01-01") })).filter(k => k.z - k.a > 2), wide = W > 520;
    const mon = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", month: "short", year: "2-digit" }), xs = (W > 520 ? [-365, -270, -180, -90, 0, 90, 180, 270, 365] : [-365, -180, 0, 180, 365]).map(o => q.off.indexOf(o));
    el.innerHTML = `<div class="fl-r"></div><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="BTC di tanggal yang sama pada siklus 4 tahunan, dengan prediksi model 12 bulan">${bands.map(k => `<rect x="${k.a.toFixed(1)}" width="${(k.z - k.a).toFixed(1)}" y="0" height="${H - b}" fill="#fff" fill-opacity="${k.y % 2 ? 0.045 : 0.012}"/>${k.z - k.a > 112 ? `<text x="${((k.a + k.z) / 2).toFixed(1)}" y="15" text-anchor="middle" class="fx b" style="font-size:13px">${k.y} · ${role(k.y)}</text><text x="${((k.a + k.z) / 2).toFixed(1)}" y="31" text-anchor="middle" class="fx" style="font-family:var(--font-sans)">${wide ? "dibanding" : "vs"} ${olds(q, k.y).join(", ")}</text>` : ""}`).join("")}${ticks.map(v => `<line x1="${l}" x2="${W - r}" y1="${Y(v / p).toFixed(1)}" y2="${Y(v / p).toFixed(1)}" stroke="#1b2945"/><text x="${l - 6}" y="${(Y(v / p) + 4).toFixed(1)}" text-anchor="end" class="fx">$${n0(v / 1e3)} rb</text>`).join("")}
      ${xs.map((i, k) => `<text x="${X(i).toFixed(1)}" y="${H - 7}" text-anchor="${k === 0 ? "start" : k === xs.length - 1 ? "end" : "middle"}" class="fx">${mon.format(day(i))}</text>`).join("")}
      <path d="${band(1, 17)}" fill="${COL[3]}" fill-opacity=".17"/><path d="${band(4, 14)}" fill="${COL[3]}" fill-opacity=".3"/>
      ${q.old.map((x, k) => `<path d="${path(x.v)}" fill="none" stroke="${COL[k]}" stroke-width="1.3" stroke-linejoin="round" opacity=".7"/>`).join("")}
      <line x1="${X(z)}" x2="${X(z)}" y1="${t - 6}" y2="${H - b}" stroke="#8a9bb8" stroke-dasharray="2 3"/><text x="${X(z) - 6}" y="${H - b - 7}" text-anchor="end" class="fx b">hari ini</text>
      <path d="${path(q.cur.v)}" fill="none" stroke="${COL[3]}" stroke-width="3.2" stroke-linejoin="round"/>
      <path d="${path(fq.map(v => v && v[9]), z)}" fill="none" stroke="#5fdcf2" stroke-width="2.8" stroke-dasharray="7 5"/>
      <circle cx="${X(z)}" cy="${Y(1)}" r="4.5" fill="#e7eef8"/><line class="cur" y1="${t}" y2="${H - b}" stroke="#e7eef8"/></svg>`;
    const cur = el.querySelector(".cur"), out = el.querySelector(".fl-r"), chip = (c, k, v) => `<span><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${c};margin-right:5px"></i>${k} <b>${v}</b></span>`;
    // h = days from today; between two 5-day points of an old cycle the line is read by interpolation
    const pos = h => z + h / 5, val = (v, x) => { const i = Math.floor(x), w = x - i; return !w ? v[i] : v[i] && v[i + 1] ? v[i] * (1 - w) + v[i + 1] * w : null; };
    showDay = h => { const x = pos(h), cx = X(x), v = h > 0 && F ? fc(h) : null; cur.setAttribute("x1", cx); cur.setAttribute("x2", cx); out.innerHTML = `<b>${dt.format(new Date(base() + h * DAY))}</b>` + (h > 0 ? (v ? `<span>Tengah <b>±${usd0(v[9] * p)}</b></span><span>50%: <b>${usd0(v[4] * p)}–${usd0(v[14] * p)}</b></span><span>80%: ${usd0(v[1] * p)}–${usd0(v[17] * p)}</span>` : "") : chip(COL[3], q.cur.year, usd0(h ? q.cur.v[x] * q.cur.px : p))) + q.old.map((o, k) => { const y = val(o.v, x); return chip(COL[k], mShort.format(new Date(Date.parse(o.date) + h * DAY)), h ? (y ? sp(y - 1) : "--") : "$" + n0(o.px)); }).join(""); };
    if (sel == null || (F && sel > last())) sel = startDay(); setDay(sel);
    if (FOLD.on() && again !== true) { const h = clamp(FOLD.h() - (el.closest("article").offsetHeight - H), 260, 1000); if (Math.abs(h - H) > 3) { cmpH = h; return drawCompare(true); } }
    const mv = e => { const d = (clamp((e.clientX - el.getBoundingClientRect().left - l) / (W - l - r), 0, 1) * (N - 1) - z) * 5; setDay(d > 0 ? Math.min(Math.round(d), S.f ? last() : 365) : Math.round(d / 5) * 5 + 0); }, svg = el.querySelector("svg");
    svg.addEventListener("pointermove", mv); svg.addEventListener("pointerdown", mv);
  }
  document.addEventListener("fold", e => { if (e.detail === "cycle") drawCompare(); });
  document.addEventListener("foldsize", () => { if (VIEW === "cycle") drawCompare(); });
  let rz = null, rw = innerWidth; window.addEventListener("resize", () => { if (FOLD.on() || innerWidth === rw) return; rw = innerWidth; clearTimeout(rz); rz = setTimeout(() => drawCompare(), 200); });
  const word = s => (s >= 65 ? ["Mendukung", "up"] : s >= 40 ? ["Campuran", "swing"] : ["Lemah", "down"]);
  function render() {
    if (VIEW !== "cycle" || Date.now() - holdPick < 60e3) return;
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
