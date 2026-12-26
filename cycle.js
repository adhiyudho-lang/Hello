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
    return { n, capped: last - n < 199 };
  }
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
    $("cycleBox").innerHTML = `
    <div class="bf-grid two">
      <article class="bf-card glow t-${P.tone}"><div class="k">Fase saat ini</div><div class="bf-big tone-${P.tone}" style="font-family:var(--font-sans)">${P.name}</div>
        <p>${P.short}. Sudah ${r.since.capped ? "lebih dari " : ""}${r.since.n} hari.</p>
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
  }
  function spark(s) {
    const W = 600, H = 70, v = s.map(x => x[1]), lo = Math.min(...v), hi = Math.max(...v), X = i => 4 + (W - 8) * i / (v.length - 1), Y = x => 6 + (H - 12) * (1 - (x - lo) / (hi - lo || 1));
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="rollc" role="img" aria-label="Pasokan stablecoin 12 bulan"><path d="${v.map((x, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(x).toFixed(1)).join(" ")}" fill="none" stroke="#22d3ee" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><div class="foot" style="display:flex;justify-content:space-between"><span>${df.format(new Date(s[0][0]))} · ${short(v[0] * 1e6)}</span><span>kini · ${short(v[v.length - 1] * 1e6)}</span></div>`;
  }
  return { async open() { render(); HOME.load(); await load(); render(); } };
})();
