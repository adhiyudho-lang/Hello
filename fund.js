/* Fundamental Altcoin: Adhi's 7-criteria framework (data/fundamental.json, reviewed scores) next to live numbers
   (data/fundamental-live.json: CoinGecko + DefiLlama, refreshed by the recorder). The market cap criterion follows
   the live market cap; red flags are computed from live data and known unlocks (market.js fundFlags). */
"use strict";
const FUND = (() => {
  const S = { F: null, L: null, at: 0, sort: store.get("awt.fdSort", "score"), open: new Set() };
  const { short, d1 } = HOME;
  const sp = v => (v == null || !isFinite(v) ? "--" : `<span class="${v >= 0 ? "up" : "down"}">${v > 0 ? "+" : v < 0 ? "−" : ""}${d1(Math.abs(v * 100), 0)}%</span>`);
  const VC = { "KANDIDAT KUAT": "buy", PANTAU: "neu", LEWATI: "dim", TOLAK: "sell" };
  const SORT = { score: ["Skor", r => r.tot], ps: ["Valuasi", r => (r.ps ? -r.ps : -1e12)], mcap: ["Market cap kecil", r => -(r.live ? r.live.mcap : 1e15)], d30: ["Harga 30 hari", r => (r.live ? r.live.d30 : -9)] };
  if (!SORT[S.sort]) S.sort = "score";
  async function load() {
    if (S.F && Date.now() - S.at < 10 * 60e3) return;
    const [F, L] = await Promise.all([fetchData("data/fundamental.json").catch(() => null), fetchData("data/fundamental-live.json").catch(() => null)]);
    if (F) { S.F = F; S.at = Date.now(); } if (L) S.L = L;
  }
  function rows() {
    return Object.keys(S.F.coins).map(sym => {
      const r = MARKET.fundTotal(S.F, sym, S.L), l = r.live;
      r.sym = sym; r.flags = MARKET.fundFlags(r, Date.now()); r.verdict = MARKET.fundVerdict(r, r.flags);
      r.ps = l && l.mcap && l.rev30 > 0 ? l.mcap / (l.rev30 * 365 / 30) : null;
      return r;
    }).sort((a, b) => SORT[S.sort][1](b) - SORT[S.sort][1](a));
  }
  const ratio = v => (v == null ? "N/A" : v >= 1000 ? "> 1.000×" : d1(v, 0) + "×");
  function card(r) {
    const l = r.live || {}, t = l.tvl, open = S.open.has(r.sym), u = r.c.unlock, ch = (a, b) => (a != null && b ? a / b - 1 : null);
    const kv = (k, v, s) => `<div><small>${k}</small><span>${v}</span>${s ? `<em>${s}</em>` : ""}</div>`;
    return `<article class="bf-card fd${r.verdict === "TOLAK" ? " rej" : ""}">
      <div class="fd-h">${logo(r.sym, "lg")}<div style="flex:1;min-width:0"><b>${esc(r.sym)}</b> <small>${esc(r.c.name || "")}</small><div><span class="chip ${VC[r.verdict]}">${r.verdict}</span></div></div><div class="fd-s"><b>${d1(r.tot, 2)}</b><small>dari 10</small></div></div>
      ${r.flags.length ? `<ul class="fd-f">${r.flags.map(f => `<li class="${f.reject ? "rej" : ""}">${f.reject ? "⛔" : "⚠"} ${esc(f.text)}</li>`).join("")}</ul>` : `<div class="foot">Tidak ada tanda bahaya dari data yang tersedia.</div>`}
      <div class="fd-kv">${kv("Market cap", l.mcap ? short(l.mcap) : "--", l.d30 == null ? "" : `harga 30h ${sp(l.d30)}`)}${kv("Pendapatan 30h", l.rev30 == null ? "N/A" : short(l.rev30), l.rev30 != null && l.revPrev ? `vs bulan lalu ${sp(ch(l.rev30, l.revPrev))}` : "")}${kv("Mcap / pendapatan", ratio(r.ps), "setahun, makin kecil makin murah")}${kv("TVL", t && t.now ? short(t.now) : "N/A", t && t.d90 ? `90h ${sp(ch(t.now, t.d90))}` : "")}</div>
      <button type="button" class="copyb" data-fdopen="${esc(r.sym)}" aria-expanded="${open}">${open ? "Tutup rincian" : "Rincian skor"}</button>
      ${open ? `<div class="fbars">${r.criteria.map(k => { const v = r.s[k.key] || 0; return `<div><span>${esc(k.name)} · ${k.w}%${k.key === "mcap" ? " (live)" : ""}</span><i><b style="width:${v * 10}%;background:${v >= 7 ? "var(--buy)" : v >= 5 ? "var(--warn)" : "var(--sell)"}"></b></i><em>${v}</em></div>`; }).join("")}</div>
        <p>${esc(r.c.note)}</p>${u ? `<div class="foot">Unlock: ${esc(u.note)}</div>` : ""}
        <div class="fd-kv">${kv("Supply beredar", l.fdv && l.mcap ? d1(l.mcap / l.fdv * 100, 0) + "%" : "--", "dari nilai penuh (FDV)")}${kv("Dari puncak harga", sp(l.ath))}${kv("Volume 24 jam", l.vol ? short(l.vol) : "--")}${kv("TVL setahun", t && t.y1 ? sp(ch(t.now, t.y1)) : "N/A")}</div>
        <div class="acts"><button type="button" class="pri" data-heat="BS|${esc(r.sym)}">Buka chart</button></div>` : ""}
    </article>`;
  }
  function render() {
    if (VIEW !== "fund") return;
    if (!S.F) { $("fundBox").innerHTML = `<article class="panel"><div class="empty">Memuat data fundamental…</div></article>`; return; }
    const rs = rows(), n = v => rs.filter(r => r.verdict === v).map(r => r.sym).join(", ") || "tidak ada", age = Math.floor((Date.now() - Date.parse(S.F.asOf)) / 864e5);
    $("fundBox").innerHTML = `
      <article class="panel glow"><div class="sec-h" style="margin:0 0 6px"><h2>Fundamental Altcoin</h2><small>${rs.length} coin fokus</small></div>
        <div class="fd-sum"><div><span class="chip buy">KANDIDAT KUAT</span> ${esc(n("KANDIDAT KUAT"))}</div><div><span class="chip neu">PANTAU</span> ${esc(n("PANTAU"))}</div><div><span class="chip sell">TOLAK</span> ${esc(n("TOLAK"))}</div></div>
        <div class="foot" style="margin-top:8px;color:var(--muted)">Skor ≥ 7,0 = kandidat kuat. Unlock ≥ 10% dari supply beredar dalam 90 hari = ditolak, berapa pun skornya. Skor ditinjau ${dLabel(S.F.asOf)}${age > 60 ? ` <b style="color:var(--warn)">(${age} hari lalu, perlu ditinjau ulang)</b>` : ""} · angka live ${S.L && S.L.updated ? dLabel(new Date(S.L.updated + 7 * 36e5).toISOString().slice(0, 10)) + " " + wib(S.L.updated) : "belum ada"}.</div></article>
      <div class="fbar" role="group" aria-label="Urutkan"><span class="k">Urutkan</span>${Object.keys(SORT).map(k => `<button type="button" class="fc" data-fdsort="${k}" aria-pressed="${k === S.sort}">${SORT[k][0]}</button>`).join("")}</div>
      <div class="bf-grid">${rs.map(card).join("")}</div>
      <details class="why bf-card"><summary>Sumber data (${S.F.sources.length})</summary><ul>${S.F.sources.map(([a, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(a)}</a></li>`).join("")}</ul></details>
      <p class="disclaimer">Analisis framework, bukan nasihat keuangan. N/A berarti sumber gratis tidak punya datanya, bukan nol. Altcoin bisa kehilangan seluruh nilainya.</p>`;
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-fdsort],[data-fdopen]"); if (!b) return;
    if (b.dataset.fdsort) { S.sort = b.dataset.fdsort; store.set("awt.fdSort", S.sort); }
    else { const k = b.dataset.fdopen; if (S.open.has(k)) S.open.delete(k); else S.open.add(k); }
    render();
  });
  return { async open() { render(); await load(); render(); } };
})();
