/* Event, ETF Analysis and Teknikal BTC tabs. All three read data/brief.json (written every weekday ~07:00 WIB by a
   Claude Routine via recorder/brief-build.cjs) and data/etf.json (spot ETF flows, refreshed by the recorder);
   ETF Analysis > Altcoin adds Adhi's framework scores (data/fundamental.json + fundamental-live.json).
   Tones: up = green, down = red, flat = grey, swing = amber. Uses helpers from app.js. */
"use strict";
const BF = { data: null, etf: null, fund: null, live: null, mkt: null, unl: null, cal: null, ev: null, tab: store.get("awt.bf", "ringkasan"), at: 0, charts: [], layers: Object.assign({ sr: true, fib: false, main: false, alt: false, ema: true, abc: true }, store.get("awt.bfLayers2", {})) };
const TONE_ICON = { up: "▲", down: "▼", flat: "■", swing: "⇅" };
const tchip = (tone, text) => `<span class="chip ${tone || "flat"}">${TONE_ICON[tone] || "■"} ${esc(text)}</span>`;
const idn = (v, d = 2) => (v > 0 ? "+" : "") + Number(v).toFixed(d).replace(".", ",") + "%";
const tPct = v => `<span class="num tone-${v > 0 ? "up" : v < 0 ? "down" : "flat"}">${v > 0 ? "▲" : v < 0 ? "▼" : "■"} ${idn(v)}</span>`;
const rp = n => Number(n).toLocaleString("id-ID", { maximumFractionDigits: 0 });
const mUsd = v => Math.abs(v) < 0.05 ? "0" : (v > 0 ? "+" : "−") + "$" + Math.abs(v).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " jt";
const fUsd = v => { const a = Math.abs(v); return Math.abs(v) < 5e4 ? "0" : (v > 0 ? "+" : "−") + "$" + (a >= 1e9 ? (a / 1e9).toLocaleString("id-ID", { maximumFractionDigits: 2 }) + " miliar" : (a / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " jt"); };

/* numbers in the brief are written Indonesian-style: "2.405" = 2405, "105,6" = 105.6, "74,9k" = 74900 */
function idNum(s) {
  s = String(s).trim();
  let k = 1;
  if (/k$/i.test(s)) { k = 1000; s = s.slice(0, -1); }
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const v = parseFloat(s) * k;
  return isFinite(v) ? v : null;
}
// "105,6–106,2 · 101,8" -> [{lo:105.6, hi:106.2}, {lo:101.8, hi:101.8}]
function idLevels(str) {
  return String(str || "").split("·").map(part => {
    const [a, b] = part.split(/[–-]/).map(x => idNum(x));
    return a == null ? null : { lo: Math.min(a, b ?? a), hi: Math.max(a, b ?? a) };
  }).filter(Boolean);
}

const BF_TABS = ["ringkasan", "etf", "altcoin"];
if (!BF_TABS.includes(BF.tab)) BF.tab = "ringkasan";
const BF_VIEW = { event: ["evHead", "evBody", "Event penting"], brief: ["bfHead", "bfBody", "ETF Analysis"], tech: ["tkHead", "tkBody", "Teknikal BTC"] };
let bfLoading = null;
async function loadBrief(force) {
  if (!force && BF.data && Date.now() - BF.at < 10 * 60000) return;
  if (bfLoading) return bfLoading;
  bfLoading = (async () => {
    const get = f => fetchData("data/" + f).catch(() => null);
    const [d, e, f, l, m, u, c] = await Promise.all(["brief.json", "etf.json", "fundamental.json", "fundamental-live.json", "market.json", "unlocks.json", "calendar.json"].map(get));
    if (d) { BF.data = d; BF.at = Date.now(); } BF.etf = e || BF.etf; BF.fund = f || BF.fund; BF.live = l || BF.live; BF.mkt = m || BF.mkt; BF.unl = u || BF.unl; BF.cal = c || BF.cal;
  })().finally(() => { bfLoading = null; });
  return bfLoading;
}
// market bias on Beranda, below the liquidation box
async function homeBias() {
  const el = $("homeBias"), show = () => { const D = BF.data; el.innerHTML = D ? `<div class="k">Bias pasar · brief ${esc(D.snapshot)}</div>${biasHTML(D.bias)}<p>${esc(D.bias.note)}</p>${briefStale(D) ? `<div class="foot" style="color:var(--warn)">Belum diperbarui. Update berikutnya hari kerja ±07.00 WIB.</div>` : ""}` : `<div class="k">Bias pasar</div><div class="foot">Memuat brief harian…</div>`; };
  show(); await loadBrief(); show();
}
async function openBrief(force) {
  if (force || !BF.data || Date.now() - BF.at > 10 * 60000) {
    if (!BF.data) for (const [h] of Object.values(BF_VIEW)) $(h).innerHTML = `<div class="empty">Memuat brief harian…</div>`;
    await loadBrief(force);
  }
  renderBrief();
}
function killCharts() { for (const c of BF.charts) { try { c.remove(); } catch {} } BF.charts = []; BF.btcSeries = null; }
function etfLastDate() {
  const a = BF.etf && BF.etf.assets && BF.etf.assets.BTC;
  return a && a.days.length ? a.days[a.days.length - 1].date : null;
}
// stale when the brief is older than the latest weekday 07:00 WIB (checked from 08:00)
function briefStale(D) {
  const w = new Date(Date.now() + 7 * 36e5); let due = new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate(), 8) - 7 * 36e5);
  while (due > Date.now() || [0, 6].includes(new Date(due.getTime() + 7 * 36e5).getUTCDay())) due = new Date(due - 864e5);
  return !D.syncedAt || Date.parse(D.syncedAt) < due.getTime() - 36e5;
}
function renderBrief() {
  const v = BF_VIEW[VIEW]; if (!v) return;
  killCharts();
  const [head, body, title] = v, D = BF.data;
  if (!D) {
    $(head).innerHTML = `<div class="empty">Brief belum bisa dibuka. Brief dibuat otomatis Senin–Jumat ±07.00 WIB.</div><div class="bf-tools"><button class="pri" data-bfreload>Muat ulang</button></div>`;
    $(body).innerHTML = ""; return;
  }
  const ld = etfLastDate();
  $(head).innerHTML = `
    <div class="bf-h1"><h1>${title}</h1><button class="copyb" data-bfreload>Muat ulang</button></div>
    ${briefStale(D) ? `<div class="bf-stale">Brief belum diperbarui sejak ${esc(D.snapshot)}. Update berikutnya hari kerja ±07.00 WIB.</div>` : ""}
    <div class="bf-meta"><span>Brief <b>${esc(D.snapshot)}</b></span>${VIEW === "brief" && ld ? `<span>Arus ETF s/d <b>${dLabel(ld)}</b></span>` : ""}</div>`;
  if (VIEW === "brief") for (const b of $("bfTabs").querySelectorAll("button")) b.setAttribute("aria-pressed", b.dataset.bf === BF.tab);
  const R = VIEW === "event" ? bfEvent : VIEW === "tech" ? bfTeknikal : { ringkasan: bfRingkasan, etf: bfEtf, altcoin: bfAltcoin }[BF.tab];
  try { $(body).innerHTML = R(D); }
  catch (e) { console.warn(e); $(body).innerHTML = `<div class="empty">Bagian ini tidak bisa ditampilkan karena format data berubah. Coba muat ulang.</div>`; return; }
  if (VIEW === "tech") mountBtcChart(D);
  if (VIEW === "event") evCenter();
  mountFlows();
  if (VIEW === "brief" && BF.tab === "altcoin") mountAltCharts(D);
}
$("bfTabs").addEventListener("click", e => { const b = e.target.closest("button[data-bf]"); if (!b) return; BF.tab = b.dataset.bf; store.set("awt.bf", BF.tab); renderBrief(); });
document.addEventListener("click", e => {
  if (e.target.closest("[data-bfreload]")) { openBrief(true); return; }
  const g = e.target.closest("[data-bfgo]");
  if (g) { BF.tab = g.dataset.bfgo; store.set("awt.bf", BF.tab); renderBrief(); window.scrollTo(0, 0); return; }
  const ly = e.target.closest("[data-layer]");
  if (ly) { BF.layers[ly.dataset.layer] = !BF.layers[ly.dataset.layer]; store.set("awt.bfLayers2", BF.layers); ly.setAttribute("aria-pressed", BF.layers[ly.dataset.layer]); if (BF.btcSeries) applyBtcLayers(); }
});

/* ---------- shared chart helper ---------- */
function makeCandleChart(el, cs, height) {
  const chart = LightweightCharts.createChart(el, {
    autoSize: true, height,
    layout: { background: { color: "#0c1526" }, textColor: "#8a9bb8", fontFamily: "IBM Plex Mono, monospace", fontSize: 10 },
    grid: { vertLines: { color: "#132039" }, horzLines: { color: "#132039" } },
    rightPriceScale: { borderColor: "#1b2945" },
    timeScale: { borderColor: "#1b2945", tickMarkFormatter: t => df.format(new Date(t * 1000)) },
    localization: { locale: "id-ID", timeFormatter: t => df.format(new Date(t * 1000)) },
    handleScroll: { vertTouchDrag: false }, crosshair: { mode: 0 }
  });
  const last = cs[cs.length - 1].c, prec = last >= 1000 ? 0 : last >= 100 ? 2 : last >= 1 ? 3 : 4;
  const s = chart.addCandlestickSeries({ upColor: "#16c784", downColor: "#ea3943", borderVisible: false, wickUpColor: "#16c784", wickDownColor: "#ea3943", priceFormat: { type: "price", precision: prec, minMove: Math.pow(10, -prec) } });
  s.setData(cs.map(c => ({ time: Math.floor(c.t / 1000), open: c.o, high: c.h, low: c.l, close: c.c })));
  BF.charts.push(chart);
  return { chart, s };
}
const noLib = el => { el.innerHTML = `<div class="empty">Library chart gagal dimuat.</div>`; };

/* ---------- ETF / ETP accumulation model ---------- */
function etfMetrics(sym, etf = BF.etf) {
  const a = etf && etf.assets && etf.assets[sym];
  if (!a || a.days.length < 5) return null;
  const d = a.days, last = d[d.length - 1], t0 = Date.parse(last.date);
  const since = n => d.filter(x => Date.parse(x.date) > t0 - n * 86400e3);
  const sum = n => since(n).reduce((s, x) => s + x.flow, 0);
  const priceAgo = n => { let p = d[0].price; for (const x of d) if (Date.parse(x.date) <= t0 - n * 86400e3) p = x.price; return p; };
  const prev = d[d.length - 2];
  const m = {
    sym, days: d, last,
    f1: last.flow, f7: sum(7), f30: sum(30),
    p1: prev ? last.price / prev.price - 1 : 0, p7: last.price / priceAgo(7) - 1, p30: last.price / priceAgo(30) - 1
  };
  const recent = d.slice(-60), avg = recent.reduce((s, x) => s + Math.abs(x.flow), 0) / recent.length || 1;
  // score 1-100 for a 2-3 year accumulation horizon: sustained net inflow pushes it up,
  // inflow while price falls (institutions buying the dip) adds more, outflow into strength subtracts
  let sc = 50 + 25 * clamp(m.f30 / (avg * 20), -1, 1) + 15 * clamp(m.f7 / (avg * 5), -1, 1);
  if (m.f30 > 0 && m.p30 <= 0) sc += 10;
  if (m.f30 < 0 && m.p30 >= 0) sc -= 10;
  if (m.p30 < -0.1) sc += 5;
  m.score = Math.round(clamp(sc, 1, 100));
  m.phase = m.f30 > 0 ? (m.p30 > 0 ? "acc" : "hidden") : (m.p30 > 0 ? "risk" : "dist");
  return m;
}
const PHASE = {
  acc: { label: "Akumulasi", tone: "up", why: "Dana institusi masuk dan harga ikut naik." },
  hidden: { label: "Akumulasi tersembunyi", tone: "up", why: "Dana institusi masuk walau harga turun/datar: ada yang mengumpulkan di harga murah." },
  risk: { label: "Risiko distribusi", tone: "swing", why: "Harga naik tapi dana keluar: rally kurang didukung institusi." },
  dist: { label: "Distribusi", tone: "down", why: "Dana keluar dan harga turun: institusi sedang mengurangi." }
};
function etfAdvice(sc) {
  if (sc >= 70) return "Saatnya akumulasi bertahap (DCA mingguan) untuk horizon 2–3 tahun.";
  if (sc >= 55) return "Cicil pelan-pelan; arus institusi mulai mendukung.";
  if (sc >= 40) return "Netral: lanjutkan DCA rutin kecil, jangan tambah besar.";
  if (sc >= 25) return "Tahan posisi, tunda pembelian besar sampai arus ETF berbalik masuk.";
  return "Jangan tambah dulu; institusi sedang keluar. Tunggu outflow mereda.";
}
function bigRing(score, size = 84) {
  const r = 32, c = 2 * Math.PI * r, col = score >= 70 ? "#16c784" : score >= 55 ? "#93d14f" : score >= 40 ? "#f3ba2f" : score >= 25 ? "#f0883d" : "#ea3943";
  return `<svg width="${size}" height="${size}" viewBox="0 0 80 80" role="img" aria-label="Skor ${score} dari 100" style="flex:none"><circle cx="40" cy="40" r="${r}" fill="none" stroke="#1b2945" stroke-width="8"/><circle cx="40" cy="40" r="${r}" fill="none" stroke="${col}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${(score / 100 * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 40 40)" style="filter:drop-shadow(0 0 6px ${col}88)"/><text x="40" y="44" text-anchor="middle" font-size="20" font-weight="700" fill="#e7eef8" font-family="IBM Plex Mono, monospace">${score}</text><text x="40" y="58" text-anchor="middle" font-size="8" fill="#8a9bb8">/100</text></svg>`;
}
/* price line and daily flow bars: two panels, each with its own labelled scale, sharing the date axis */
function niceTicks(lo, hi, n) {
  const raw = (hi - lo) / n || 1, m = Math.pow(10, Math.floor(Math.log10(raw))), st = [1, 2, 2.5, 5, 10].find(k => k * m >= raw) * m, out = [];
  for (let v = Math.ceil(lo / st) * st; v <= hi + st * 1e-6; v += st) out.push(+v.toPrecision(12)); return out;
}
const flowAx = v => { const a = Math.abs(v); return (v > 0 ? "+" : v < 0 ? "−" : "") + (a >= 1e9 ? "$" + idn1(a / 1e9) + " mlr" : a ? "$" + idn1(a / 1e6) + " jt" : "0"); };
const idn1 = v => v.toLocaleString("id-ID", { maximumFractionDigits: 1 }), pxAx = v => "$" + v.toLocaleString("id-ID", { maximumFractionDigits: v < 10 ? 2 : v < 1000 ? 1 : 0 });
document.addEventListener("fold", e => { if (e.detail === "brief") mountFlows(); });
function mountFlows() { for (const el of document.querySelectorAll("[data-flow]")) flowChart(el, el.dataset.flow); }
function flowChart(el, sym) {
  const m = etfMetrics(sym), W = Math.max(260, el.clientWidth); if (!m) return;
  const d = m.days.slice(-30), L = 58, R = 6, k = FOLD.on() ? 0.8 : 1, pT = 10, pH = 130 * k, fT = pT + pH + 30, fH = 110 * k, H = fT + fH + 24, bw = (W - L - R) / d.length;
  let lo = Math.min(...d.map(x => x.price)), hi = Math.max(...d.map(x => x.price)); const pad = (hi - lo || hi * .02) * .08; lo -= pad; hi += pad;
  const fmx = Math.max(1e6, ...d.map(x => x.flow)) * 1.05, fmn = Math.min(-1e6, ...d.map(x => x.flow)) * 1.05;
  const X = i => L + bw * (i + .5), PY = v => pT + pH * (1 - (v - lo) / (hi - lo)), FY = v => fT + fH * (1 - (v - fmn) / (fmx - fmn)), z = FY(0);
  const grid = (ts, Y, f) => ts.map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${v === 0 ? "#3a4d72" : "#1b2945"}"/><text x="${L - 6}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end" class="fx">${f(v)}</text>`).join("");
  const every = Math.ceil(d.length / Math.floor((W - L) / 58)), dd = x => x.date.slice(8) + "/" + x.date.slice(5, 7);
  el.innerHTML = `<div class="fl-r" aria-live="polite"></div><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Harga ${sym} dan arus ETF harian 30 hari bursa">
    <text x="${L}" y="${pT - 1}" class="fx b">Harga ${sym} (USD)</text>${grid(niceTicks(lo, hi, 4), PY, pxAx)}
    <path d="${d.map((x, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + PY(x.price).toFixed(1)).join("")}" fill="none" stroke="#22d3ee" stroke-width="2"/>
    <circle cx="${X(d.length - 1)}" cy="${PY(d[d.length - 1].price)}" r="4" fill="#22d3ee"/>
    <text x="${L}" y="${fT - 8}" class="fx b">Arus ETF per hari (USD)</text>${grid(niceTicks(fmn, fmx, 4), FY, flowAx)}
    ${d.map((x, i) => { const y = FY(x.flow); return `<rect x="${(X(i) - bw * .34).toFixed(1)}" width="${(bw * .68).toFixed(1)}" y="${Math.min(y, z).toFixed(1)}" height="${Math.max(1, Math.abs(y - z)).toFixed(1)}" rx="1.5" fill="${x.flow >= 0 ? "#16c784" : "#ea3943"}"/>`; }).join("")}
    ${d.map((x, i) => ((d.length - 1 - i) % every === 0 ? `<text x="${X(i).toFixed(1)}" y="${H - 6}" text-anchor="${i === d.length - 1 ? "end" : "middle"}" class="fx">${dd(x)}</text>` : "")).join("")}
    <line class="cur" y1="${pT}" y2="${fT + fH}" stroke="#8a9bb8"/></svg>`;
  const cur = el.querySelector(".cur"), out = el.querySelector(".fl-r");
  const pick = i => { const x = d[i]; cur.setAttribute("x1", X(i)); cur.setAttribute("x2", X(i)); out.innerHTML = `<b>${dLabel(x.date)}</b><span>Harga <b>${pxAx(x.price)}</b></span><span>Arus <b class="tone-${x.flow > 0 ? "up" : x.flow < 0 ? "down" : "flat"}">${fUsd(x.flow)}</b></span>`; };
  pick(d.length - 1);
  const move = e => pick(clamp(Math.floor((e.clientX - el.getBoundingClientRect().left - L) / bw), 0, d.length - 1));
  const svg = el.querySelector("svg"); svg.addEventListener("pointermove", move); svg.addEventListener("pointerdown", move);
}
let flowRz = null, flowW = innerWidth; // phones fire resize when the address bar hides: only a new width matters
window.addEventListener("resize", () => { if (innerWidth === flowW) return; flowW = innerWidth; clearTimeout(flowRz); flowRz = setTimeout(mountFlows, 200); });
function etfCard(m) {
  const ph = PHASE[m.phase];
  const row = (k, f, p) => `<tr><td>${k}</td><td class="n tone-${f > 0 ? "up" : f < 0 ? "down" : "flat"}">${fUsd(f)}</td><td class="n">${tPct(p * 100)}</td></tr>`;
  return `<article class="bf-card etf t-${ph.tone}">
    <div style="display:flex;align-items:center;gap:12px">${logo(m.sym, "lg")}<div style="flex:1;min-width:0"><b style="font-size:17px">${m.sym} ETF/ETP</b><div style="margin-top:4px">${tchip(ph.tone, ph.label)}</div></div>${bigRing(m.score)}</div>
    <p>${ph.why}</p>
    <div class="fl" data-flow="${m.sym}"></div>
    <div class="legend"><span><i style="background:#16c784"></i>Inflow</span><span><i style="background:#ea3943"></i>Outflow</span><span><i style="background:#22d3ee"></i>Harga ${m.sym}</span><span>${m.days.slice(-30).length} hari bursa · geser jari di grafik untuk angka per hari</span></div>
    <table class="tbl"><thead><tr><th>Periode</th><th style="text-align:right">Arus ETF</th><th style="text-align:right">Harga</th></tr></thead><tbody>
      ${row("24 jam", m.f1, m.p1)}${row("7 hari", m.f7, m.p7)}${row("30 hari", m.f30, m.p30)}
    </tbody></table>
    <div class="lane ${m.score >= 55 ? "up" : m.score < 40 ? "down" : ""}" style="${m.score >= 40 && m.score < 55 ? "background:var(--warn-bg)" : ""}"><em>Saran 2–3 thn</em><span>${etfAdvice(m.score)}</span></div>
  </article>`;
}
function bfEtf() {
  const ms = ["BTC", "ETH", "SOL"].map(x => etfMetrics(x)).filter(Boolean);
  if (!ms.length) return `<div class="empty">Data arus ETF belum tersedia. Perekam GitHub Actions mengambilnya dari CoinMarketCap setiap jam.</div>`;
  const iss = BF.etf.issuers && BF.etf.issuers.BTC;
  let issHtml = "";
  if (iss && iss.days.length) {
    const days = iss.days.slice(-30), last = days[days.length - 1], sums = {};
    for (const d of days) for (const f in d.by) sums[f] = (sums[f] || 0) + d.by[f];
    const rows = Object.entries(sums).filter(([, v]) => Math.abs(v) >= 0.05).sort((a, b) => b[1] - a[1]);
    issHtml = `<article class="bf-card"><div class="k">ETF Bitcoin per penerbit · ${days.length} hari bursa</div>
      <table class="tbl"><thead><tr><th>ETF</th><th style="text-align:right">Total</th><th style="text-align:right">${dLabel(last.date)}</th></tr></thead><tbody>
      ${rows.map(([f, v]) => `<tr><td><b>${esc(f)}</b></td><td class="n tone-${v >= 0 ? "up" : "down"}">${mUsd(v)}</td><td class="n tone-${(last.by[f] || 0) > 0 ? "up" : (last.by[f] || 0) < 0 ? "down" : "flat"}">${last.by[f] == null ? "--" : mUsd(last.by[f])}</td></tr>`).join("")}
      </tbody></table><div class="foot">Sumber bitbo.io</div></article>`;
  }
  return `<div class="bf-grid">${ms.map(etfCard).join("")}</div>
  ${issHtml}
  <article class="bf-card"><div class="k">Cara membaca skor (1–100)</div>
    <ul>
      <li><b class="tone-up">Akumulasi</b>: arus 30 hari masuk dan harga naik.</li>
      <li><b class="tone-up">Akumulasi tersembunyi</b>: arus masuk saat harga turun. Biasanya peluang terbaik untuk horizon 2–3 tahun.</li>
      <li><b class="tone-swing">Risiko distribusi</b>: harga naik tapi dana keluar.</li>
      <li><b class="tone-down">Distribusi</b>: dana keluar dan harga turun.</li>
      <li>Skor menimbang besar arus 30 hari dan 7 hari dibanding rata-rata 60 hari, plus bonus/penalti selisih arah arus vs harga. ≥70 akumulasi, 55–69 cicil pelan, 40–54 netral, &lt;40 tahan/tunda.</li>
    </ul>
    <div class="foot">Sumber arus harian: CoinMarketCap ETF (BTC, ETH, SOL) · update ${BF.etf.updated ? wib(BF.etf.updated) : "--"}. Bukan nasihat keuangan.</div>
  </article>`;
}

/* ---------- Ringkasan ---------- */
function biasHTML(b) {
  const pos = clamp((b.score + 100) / 2, 0, 100), tone = b.score > 15 ? "up" : b.score < -15 ? "down" : "flat";
  return `<div class="bias">
    <div style="display:flex;align-items:baseline;gap:10px"><span class="bf-big tone-${tone}" style="font-size:28px">${b.score > 0 ? "+" : ""}${b.score}</span><b class="tone-${tone}" style="font-size:16px">${esc(b.label)}</b></div>
    <div class="track" role="img" aria-label="Bias ${b.score} dari -100 sampai 100"><span class="pin" style="left:${pos}%"></span></div>
    <div class="ends"><span class="tone-down">◀ Short −100</span><span>0</span><span class="tone-up">Long +100 ▶</span></div>
  </div>`;
}
function bfRingkasan(D) {
  const B = D.btc, pos = clamp((B.price - B.lo50) / (B.hi50 - B.lo50) * 100, 0, 100);
  const ms = ["BTC", "ETH", "SOL"].map(x => etfMetrics(x)).filter(Boolean);
  return `<div class="bf-grid">
    <article class="bf-card glow">
      <div style="display:flex;align-items:center;gap:10px">${logo("BTC", "lg")}<div><b style="font-size:16px">Bitcoin</b><div class="foot">Harga snapshot</div></div></div>
      <div class="bf-big">$${rp(B.price)}</div>
      <div style="display:flex;gap:14px;font-size:13px"><span><span class="k">7H</span> ${tPct(B.d7)}</span><span><span class="k">30H</span> ${tPct(B.d30)}</span></div>
      <div class="rng"><div class="k">Posisi di range 50 hari</div><div class="track"><span class="dot" style="left:${pos}%"></span></div><div class="ends"><span>Low ${rp(B.lo50)}</span><span>High ${rp(B.hi50)}</span></div></div>
    </article>
    ${ms.length ? `<article class="bf-card"><div class="k">Skor akumulasi ETF · 2–3 tahun</div>
      ${ms.map(m => `<div style="display:flex;align-items:center;gap:10px">${logo(m.sym, "sm")}<b style="width:38px">${m.sym}</b><span class="chip ${PHASE[m.phase].tone}" style="flex:1;justify-content:center">${PHASE[m.phase].label}</span><b class="num" style="width:32px;text-align:right">${m.score}</b></div>`).join("")}
      <button class="copyb" data-bfgo="etf">Lihat arus ETF ›</button></article>` : ""}
  </div>
  <div class="bf-grid">${(D.summary || []).map(s => `<article class="bf-card t-${s.tone}"><h3><span class="tone-${s.tone}">${TONE_ICON[s.tone] || "■"}</span>${esc(s.title)}</h3><p>${esc(s.text)}</p></article>`).join("")}</div>
  ${D.risk && D.risk.length ? `<div class="risk-box"><h3>⚠ Catatan risiko</h3><ul>${D.risk.map(r => `<li>${esc(r)}</li>`).join("")}</ul></div>` : ""}
  ${srcHTML(D)}`;
}
const srcHTML = D => (D.sources && D.sources.length ? `<details class="why bf-card"><summary>Sumber data &amp; berita (${D.sources.length})</summary><ul>${D.sources.map(([t, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join("")}</ul></details>` : "");

/* ---------- Event: horizontal timeline, one tappable node per event, details below ---------- */
const EV_DAY = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", weekday: "short" }), EV_DM = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", day: "numeric", month: "short" });
// what each kind of big event is and how crypto usually reacts
const EV_KIND = {
  fomc: { ic: "🏛️", short: "FOMC", scope: "Semua coin", title: () => "Keputusan suku bunga The Fed (FOMC)", detail: e => "Bank sentral AS mengumumkan suku bunga, disusul konferensi pers 30 menit kemudian." + (e.proj ? " Kali ini juga ada proyeksi suku bunga ke depan, jadi dampaknya lebih besar." : ""), up: "Suku bunga turun atau nadanya longgar: crypto biasanya naik.", down: "Suku bunga ditahan lebih lama atau naik: crypto biasanya turun." },
  cpi: { ic: "📊", short: "CPI", scope: "Semua coin", title: e => `Inflasi AS (CPI) ${e.ref || ""}`, detail: () => "Data inflasi utama AS. Menentukan arah suku bunga, jadi sering menggerakkan BTC dalam hitungan menit.", up: "Inflasi di bawah perkiraan: peluang suku bunga turun, crypto terdorong naik.", down: "Inflasi di atas perkiraan: suku bunga tinggi lebih lama, crypto tertekan." },
  pce: { ic: "📊", short: "PCE", scope: "Semua coin", title: e => `Inflasi AS (PCE) ${e.ref || ""}`, detail: () => "Ukuran inflasi yang dijadikan patokan oleh The Fed.", up: "PCE di bawah perkiraan: mendukung penurunan suku bunga.", down: "PCE di atas perkiraan: menunda penurunan suku bunga." },
  nfp: { ic: "👷", short: "NFP", scope: "Semua coin", title: e => `Data tenaga kerja AS (NFP) ${e.ref || ""}`, detail: () => "Jumlah pekerjaan baru dan tingkat pengangguran AS.", up: "Sedikit di bawah perkiraan: peluang suku bunga turun naik.", down: "Jauh di atas perkiraan: suku bunga tinggi lebih lama. Jauh di bawah: takut resesi. Keduanya menekan crypto." },
  boj: { ic: "🏦", short: "BoJ", scope: "Semua coin", title: () => "Keputusan suku bunga Bank of Japan", detail: () => "Banyak investor meminjam yen murah untuk membeli aset berisiko. Kenaikan bunga Jepang bisa memaksa mereka menjual, seperti Agustus 2024.", up: "Suku bunga ditahan: tekanan jual mereda.", down: "Suku bunga naik mendadak: yen menguat, risiko jual serentak." },
  expiry: { ic: "⏳", short: "Expiry", scope: "BTC", title: e => `Expiry opsi BTC ${e.q ? "kuartalan" : "bulanan"}`, detail: e => { const v = BF.mkt && BF.mkt.options && BF.mkt.options.by[e.day]; return `Kontrak opsi ${v ? `senilai ±$${idn1(v / 1e9)} miliar ` : ""}di Deribit berakhir jam 15.00 WIB. Harga sering bergejolak di sekitar jam itu.`; }, up: "Setelah expiry, harga lebih bebas bergerak naik kalau trennya sudah naik.", down: "Kalau tren masih turun, tekanan jual bisa berlanjut setelah expiry." },
  upgrade: { ic: "🚀", short: "Upgrade" }, unlock: { ic: "🔓", short: "Unlock" }
};
const EV_AHEAD = 100;
function evList(D) {
  const today = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10), n = d => Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
  const ev = MARKET.bigEvents((BF.cal && BF.cal.events) || [], (D && D.events) || []);
  // unlocks of portfolio coins from 1% of the circulating supply
  if (BF.unl && BF.live) for (const s of MARKET.PORTO) for (const u of (BF.unl.coins[s] || { events: [] }).events) {
    const c = BF.live.coins[s], share = u.tokens && c && c.circ ? u.tokens / c.circ : 0;
    if (!u.month && share >= 0.01) ev.push({ kind: "unlock", day: u.date, short: s, time: "—", scope: s, tone: "down", title: `Unlock ${s}: ${(share * 100).toFixed(0)}% dari yang beredar`, detail: BF.unl.coins[s].note, down: "Pemilik token bisa mulai menjual. Tekanan sering sudah terasa beberapa hari sebelumnya." });
  }
  return ev.map(e => { const k = EV_KIND[e.kind], own = !!e.title; return Object.assign({}, e, { n: n(e.day), ic: k.ic, short: e.kind === "unlock" || e.kind === "upgrade" ? e.scope : k.short, scope: k.scope || e.scope, tone: e.tone || "swing", title: e.title || k.title(e), detail: own ? e.detail : k.detail(e), up: own ? e.up : k.up, down: own ? e.down : k.down }); })
    .filter(e => e.n >= -7 && e.n <= EV_AHEAD).sort((a, b) => a.day.localeCompare(b.day) || String(a.time).localeCompare(String(b.time)));
}
const evLeft = n => (n < 0 ? "sudah lewat" : n === 0 ? "hari ini" : n === 1 ? "besok" : n + " hari lagi");
const EV_MON = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", month: "long", year: "numeric" });
function bfEvent(D) {
  const ev = evList(D); if (!ev.length) return `<article class="panel"><div class="empty">Tidak ada event besar dalam ${EV_AHEAD} hari ke depan.</div></article>`;
  let i = ev.findIndex(e => e.kind + e.day === BF.ev); if (i < 0) i = ev.findIndex(e => e.n >= 0); if (i < 0) i = ev.length - 1;
  const e = ev[i], past = e.n < 0, id = k => (ev[k] ? ev[k].kind + ev[k].day : "");
  const node = (x, k) => { const mon = !k || ev[k - 1].day.slice(0, 7) !== x.day.slice(0, 7), gap = k ? Math.round((Date.parse(x.day) - Date.parse(ev[k - 1].day)) / 864e5) : 0; return `${k ? `<div class="tl-g">${gap > 1 ? `<small>${gap} hari</small>` : ""}</div>` : ""}<div class="tl-c"><span class="tl-m">${mon ? EV_MON.format(new Date(x.day)) : ""}</span><button type="button" class="tl-n t-${x.tone}${x.n < 0 ? " past" : ""}" data-ev="${id(k)}" aria-pressed="${k === i}"><span class="d">${EV_DAY.format(new Date(x.day))}</span><b>${EV_DM.format(new Date(x.day))}</b><i>${x.ic}</i><span class="s">${esc(x.short)}</span><small>${evLeft(x.n)}</small></button></div>`; };
  const src = BF.cal ? `<details class="why"><summary>Event apa saja yang ditampilkan?</summary><p>Hanya yang berdampak besar: suku bunga The Fed dan Bank of Japan, inflasi AS (CPI, PCE), data tenaga kerja AS, expiry opsi BTC bulanan, serta upgrade besar dan unlock minimal 1% untuk coin porto (${MARKET.PORTO.join(", ")}).</p><p>Jadwal dicek ${dLabel(BF.cal.asOf)}: ${BF.cal.sources.map(s => `<a href="${esc(s[1])}" target="_blank" rel="noopener">${esc(s[0])}</a>`).join(", ")}. Tanggal bisa berubah.</p></details>` : "";
  return `<article class="panel"><div class="k" style="margin-bottom:8px">Event besar ${EV_AHEAD} hari ke depan · geser dan ketuk</div><div class="tl" id="evTl">${ev.map(node).join("")}</div></article>
  <article class="bf-card glow t-${e.tone}${past ? " past" : ""}">
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="when">${EV_DAY.format(new Date(e.day))} ${EV_DM.format(new Date(e.day))} · ${!e.time || e.time === "—" ? "sepanjang hari" : (e.approx ? "±" : "") + esc(e.time) + " WIB"}</span><span class="chip ${past ? "dim" : e.n <= 1 ? "swing" : "flat"}">${evLeft(e.n)}</span><span class="chip dim" style="margin-left:auto">${esc(e.scope)}</span></div>
    <h3><span aria-hidden="true">${e.ic}</span> ${esc(e.title)}</h3><p>${esc(e.detail)}</p>
    ${e.up || e.down ? `<div class="scn">${e.up ? `<div class="up"><b>▲ Skenario hijau</b> · ${esc(e.up)}</div>` : ""}${e.down ? `<div class="down"><b>▼ Skenario merah</b> · ${esc(e.down)}</div>` : ""}</div>` : ""}
    <div class="acts">${e.kind === "unlock" ? `<button type="button" data-go="alts">Lihat jadwal unlock ›</button>` : ""}<button type="button" data-ev="${id(i - 1)}" ${i ? "" : "disabled"}>‹ Sebelumnya</button><button type="button" class="pri" data-ev="${id(i + 1)}" ${i < ev.length - 1 ? "" : "disabled"}>Berikutnya ›</button></div>
  </article>${src}`;
}
function evCenter() { const t = $("evTl"), n = t && t.querySelector('[aria-pressed="true"]'); if (n) t.scrollLeft = n.getBoundingClientRect().left - t.getBoundingClientRect().left + t.scrollLeft - (t.clientWidth - n.offsetWidth) / 2; }
document.addEventListener("click", e => { const b = e.target.closest("[data-ev]"); if (b && !b.disabled) { BF.ev = b.dataset.ev; renderBrief(); } });

/* ---------- BTC trend (EMA20/50/200) and the current Elliott A-B-C position (market.js elliott) ---------- */
function emaCard() {
  const T = BF.mkt && BF.mkt.tech; if (!T) return "";
  const lv = bestRec("BTC"), p = lv ? lv.r.p : T.close, ups = T.ema.filter(e => p > e.v).length, e = n => T.ema.find(x => x.n === n).v;
  const order = e(20) > e(50) && e(50) > e(200) ? "EMA20 > EMA50 > EMA200: susunan tren naik." : e(20) < e(50) && e(50) < e(200) ? "EMA20 < EMA50 < EMA200: susunan tren turun." : "Susunan EMA campuran: tren belum jelas.";
  const NAME = { 20: "tren pendek", 50: "tren menengah", 200: "tren panjang" }, DIR = { up: "naik", down: "turun", flat: "datar" };
  return `<article class="bf-card"><div class="k">EMA harian</div><table class="tbl"><tbody>${T.ema.map(x => { const d = p / x.v - 1, t = d >= 0 ? "up" : "down"; return `<tr><td><b>EMA${x.n}</b><div class="foot">${NAME[x.n]}</div></td><td class="n">$${rp(x.v)}<div class="foot">garisnya ${DIR[x.dir]}</div></td><td class="n tone-${t}">${TONE_ICON[t]} harga ${idn(d * 100)}</td></tr>`; }).join("")}</tbody></table><p>${order} Harga di atas ${ups} dari 3 EMA.</p><div class="foot">Dari candle harian Binance yang sudah tutup, dibanding harga sekarang.</div></article>`;
}
function waveCard() {
  const w = BF.mkt && BF.mkt.wave, T = BF.mkt && BF.mkt.tech; if (!w || !T) return "";
  const lv = bestRec("BTC"), p = lv ? lv.r.p : T.close, e200 = T.ema.find(x => x.n === 200).v, st = MARKET.waveNow(w, p, e200), dt = x => df.format(new Date(x.t)), k = v => "$" + rp(v), pc = (a, b) => idn((b / a - 1) * 100);
  if (st === "none") return `<article class="bf-card"><div class="k">Elliott wave saat ini</div><h3>Bukan koreksi A-B-C</h3><p>Harga masih kurang dari 20% di bawah puncak ${k(w.peak.px)}, jadi belum ada koreksi besar untuk dihitung.</p></article>`;
  const inv = w.c && w.c.px, t38 = w.c && w.c.px + 0.382 * (w.b.px - w.c.px), eq = w.b && w.a && w.b.px * (w.a.px / w.peak.px);
  const V = {
    A: ["A", "Gelombang A", "down", `BTC masih turun dari puncak dan belum pernah memantul ≥ 25%. Biasanya setelah A selesai ada pantulan besar (gelombang B).`],
    B: ["B", "Gelombang B (pantulan)", "swing", `BTC sedang memantul dari dasar A. Pantulan B sering terlihat seperti tren naik baru, padahal biasanya masih diikuti penurunan gelombang C.`],
    "C-run": ["C", "Gelombang C, masih turun", "down", `BTC baru menembus dasar sebelumnya. Gelombang C belum selesai.`],
    "C-maybe": ["C", "Gelombang C, belum pasti selesai", "swing", `Gelombang C sudah menyentuh ${k(inv)} dan harga memantul ${pc(inv, p)} dari sana, tetapi belum ada bukti bahwa penurunannya selesai.`],
    "C-done": ["C", "Gelombang C kemungkinan selesai", "up", `Harga sudah merebut kembali 38% dari penurunan C dan berada di atas EMA200. Koreksi A-B-C kemungkinan besar sudah selesai.`]
  }[st];
  const step = (n, a, b, t) => `<div class="wv${V[0] === n ? " on" : ""}"><b>${n}</b><span>${b ? `${k(a.px)} → ${k(b.px)}` : "belum terbentuk"}</span><em class="tone-${t}">${b ? pc(a.px, b.px) : "--"}</em><small>${b ? `${dt(a)} – ${dt(b)}` : ""}</small></div>`;
  return `<article class="bf-card glow t-${V[2]}"><div class="k">Elliott wave saat ini · koreksi besar dari puncak ${k(w.peak.px)}</div><h3><span class="tone-${V[2]}">${TONE_ICON[V[2]]}</span>${V[1]}</h3><p>${V[3]}</p>
    <div class="wvs">${step("A", w.peak, w.a, "down")}${step("B", w.a, w.b, "up")}${step("C", w.b || w.a, w.c, "down")}</div>
    ${w.c ? `<ul><li><b>Panjang gelombang:</b> C (${pc(w.b.px, w.c.px)}) ${Math.abs(w.c.px / eq - 1) < 0.08 ? "hampir sama panjang dengan" : w.c.px > eq ? "lebih pendek dari" : "lebih panjang dari"} A (${pc(w.peak.px, w.a.px)}). ${Math.abs(w.c.px / eq - 1) < 0.08 ? `C yang sepanjang A (±${k(eq)}) adalah titik selesai yang umum.` : `C yang sepanjang A jatuh di ±${k(eq)}.`}</li>
      <li><b>C dianggap selesai</b> kalau harga naik di atas ${k(Math.max(t38, e200))} (38% penurunan C di ${k(t38)}, EMA200 di ${k(e200)}).</li><li><b>C berlanjut turun</b> kalau harga tutup di bawah ${k(inv)}.</li><li><b>Hitungan lain:</b> seluruh penurunan dari puncak bisa juga baru gelombang A yang lebih besar. Kalau begitu, pantulan sekarang adalah awal B dan masih ada C lagi setelahnya.</li></ul>` : ""}
    <div class="foot">Dihitung otomatis dengan aturan tetap: B = pantulan terbesar (≥ 25%) sebelum titik terendah sejak puncak. Hitungan Elliott subyektif; analis lain bisa punya hitungan berbeda.</div></article>`;
}

/* ---------- Teknikal BTC: one candle chart with S/R, Fibonacci and both Elliott counts ---------- */
// pull key prices out of the Elliott scenario text, labelled with the wave/target word before them
function elliottLevels(sc, price) {
  const out = [];
  const KEYS = [[/Target(?: W\d)?:?\s*$/, () => "Target"], [/W([1-5])\s*$/, m => "W" + m[1]], [/\b([ABC])\s*$/, m => m[1]], [/low sementara\s*$/, () => "W4 low"], [/ATH\s*$/, () => "ATH"],
    [/Target[^\d]*$/, () => "Target"], [/Konfirmasi[^\d]*$/, () => "Konfirmasi"], [/(Batal|harian)[^\d]*<\s*$/, () => "Batal"]];
  for (const t of sc.items) {
    const re = /\d{2,3}(?:\.\d{3}|,\dk|k)/g;
    let m, prevEnd = 0, prevLabel = null;
    while ((m = re.exec(t))) {
      const v = idNum(m[0]);
      const before = t.slice(Math.max(0, m.index - 24), m.index), gap = t.slice(prevEnd, m.index);
      prevEnd = m.index + m[0].length;
      let label = null;
      for (const [rx, fn] of KEYS) { const k = rx.exec(before); if (k) { label = fn(k); break; } }
      if (!label && prevLabel === "Target" && /^\s*(→|lalu|,)\s*$/.test(gap)) label = "Target";
      if (!label && /^\s*(→)\s*$/.test(gap) && out.length) label = null;
      if (!label && /^[^\d]*$/.test(t.slice(0, m.index)) && /→|Rally|Hitungan/.test(t)) label = "Awal";
      prevLabel = label;
      if (!v || v < price * 0.6 || v > price * 1.4) continue;
      const dup = out.find(o => Math.abs(o.v - v) / v < 0.002);
      if (!dup) out.push({ v, label: label || "Level" });
      else if (dup.label === "Level" && label) dup.label = label;
    }
  }
  return out;
}
const chartH = () => (FOLD.on() ? clamp(FOLD.h() - 235, 220, 400) : 400);
function bfTeknikal(D) {
  const B = D.btc;
  const zs = B.zones.slice().sort((a, b) => b.hi - a.hi);
  const chip = (k, t) => `<button class="fc" data-layer="${k}" aria-pressed="${!!BF.layers[k]}">${t}</button>`;
  const stat = (k, v) => `<div class="ms"><div class="k">${k}</div><div class="v" style="font-size:16px">${v}</div></div>`;
  const sc = s => `<article class="bf-card t-${s.tone}"><h3><span class="tone-${s.tone}">${TONE_ICON[s.tone]}</span>${esc(s.title)}</h3><ul>${s.items.map(t => `<li>${esc(t)}</li>`).join("")}</ul></article>`;
  return `<div class="mstats" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))">${stat("Harga", "$" + rp(B.price))}${stat("7 hari", tPct(B.d7))}${stat("30 hari", tPct(B.d30))}${stat("High 50H", rp(B.hi50))}${stat("Low 50H", rp(B.lo50))}</div>
  <article class="bf-card glow">
    <div class="k">BTC/USDT · candle harian · semua level kunci</div>
    <div class="fbar">${chip("ema", "EMA 20/50/200")}${chip("abc", "Gelombang A-B-C")}${chip("sr", "Support & resistance")}${chip("fib", "Fibonacci")}${chip("main", "Skenario utama")}${chip("alt", "Skenario alternatif")}</div>
    <div id="bfBtcChart" style="height:${chartH()}px;border-radius:12px;overflow:hidden;background:var(--panel)"><div class="empty">Memuat candle BTC…</div></div>
    <div class="legend"><span><i style="background:#22d3ee"></i>EMA20</span><span><i style="background:#f3ba2f"></i>EMA50</span><span><i style="background:#a78bfa"></i>EMA200</span><span><i style="background:#e7eef8"></i>Gelombang A-B-C</span><span><i style="background:#16c784"></i>Support</span><span><i style="background:#ea3943"></i>Resistance</span></div>
  </article>
  <div class="bf-grid two">${waveCard()}${emaCard()}</div>
  <article class="bf-card"><div class="k">Penjelasan level (atas → bawah)</div>
    <table class="tbl"><tbody>
      ${zs.filter(z => z.side === "down").map(z => `<tr><td><b class="tone-down">${esc(z.label)}</b></td><td class="n tone-down">${z.lo === z.hi ? rp(z.lo) : rp(z.lo) + "–" + rp(z.hi)}</td><td>Resistance · ${esc(z.basis)}</td></tr>`).join("")}
      <tr><td><b style="color:var(--glow)">Kini</b></td><td class="n" style="color:var(--glow)">${rp(B.price)}</td><td>Harga snapshot</td></tr>
      ${zs.filter(z => z.side === "up").map(z => `<tr><td><b class="tone-up">${esc(z.label)}</b></td><td class="n tone-up">${z.lo === z.hi ? rp(z.lo) : rp(z.lo) + "–" + rp(z.hi)}</td><td>Support · ${esc(z.basis)}</td></tr>`).join("")}
    </tbody></table>
  </article>
  <div class="bf-grid">${sc(B.main)}${sc(B.alt)}</div>
  <div class="bf-grid">
    <article class="bf-card"><div class="k">Fibonacci</div><table class="tbl"><tbody>${B.fib.map(f => `<tr><td>${esc(f.name)}</td><td class="n tone-${f.role}">${esc(f.lv)}</td><td class="tone-${f.role}">${esc(f.fn)}</td></tr>`).join("")}</tbody></table></article>
  </div>`;
}
async function mountBtcChart(D) {
  const el = $("bfBtcChart");
  const cs = await candles("BS", "BTC", "1d", 500);
  if (!el.isConnected) return;
  if (!cs) { el.innerHTML = `<div class="empty">Candle BTC belum bisa diambil.</div>`; return; }
  if (!window.LightweightCharts) return noLib(el);
  el.innerHTML = "";
  const { chart, s } = makeCandleChart(el, cs, chartH());
  BF.btcSeries = s; BF.btcLines = [];
  const B = D.btc, groups = { sr: [], fib: [], main: [], alt: [] };
  for (const z of B.zones) {
    const col = z.side === "up" ? "#16c784" : "#ea3943";
    groups.sr.push({ price: z.hi, color: col, title: z.label, lineWidth: 2, lineStyle: 0 });
    if (z.hi !== z.lo) groups.sr.push({ price: z.lo, color: col, title: "", lineWidth: 2, lineStyle: 0, axisLabelVisible: false });
  }
  for (const f of B.fib) { const v = idNum(f.lv); if (v) groups.fib.push({ price: v, color: "#a78bfa", title: "Fib " + f.name.split(" ")[0], lineWidth: 1, lineStyle: 2 }); }
  for (const l of elliottLevels(B.main, B.price)) groups.main.push({ price: l.v, color: "#22d3ee", title: l.label, lineWidth: 1, lineStyle: 1 });
  for (const l of elliottLevels(B.alt, B.price)) groups.alt.push({ price: l.v, color: "#f3ba2f", title: "Alt " + l.label, lineWidth: 1, lineStyle: 1 });
  BF.btcGroups = groups;
  const time = c => Math.floor(c.t / 1000), cl = cs.map(c => c.c), opt = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
  BF.btcEma = [[20, "#22d3ee"], [50, "#f3ba2f"], [200, "#a78bfa"]].map(([n, color]) => { const l = chart.addLineSeries(Object.assign({ color, lineWidth: 2 }, opt)), e = MARKET.ema(cl, n); l.setData(cs.map((c, i) => ({ time: time(c), value: e[i] })).slice(n)); return l; });
  const w = BF.mkt && BF.mkt.wave, pts = w ? [["Puncak", w.peak, 1], ["A", w.a, 0], ["B", w.b, 1], ["C", w.c, 0]].filter(x => x[1] && x[1].t >= cs[0].t) : [];
  BF.btcAbc = null;
  if (pts.length > 1) {
    const l = BF.btcAbc = chart.addLineSeries(Object.assign({ color: "#e7eef8", lineWidth: 2, lineStyle: 2 }, opt));
    l.setData(pts.map(([, q]) => ({ time: Math.floor(q.t / 1000), value: q.px })));
    l.setMarkers(pts.map(([n, q, top]) => ({ time: Math.floor(q.t / 1000), position: top ? "aboveBar" : "belowBar", shape: "circle", color: "#e7eef8", text: n })));
  }
  applyBtcLayers();
  chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, cs.length - (BF.btcAbc && BF.layers.abc ? 200 : 120)), to: cs.length + 4 });
}
function applyBtcLayers() {
  for (const l of BF.btcLines || []) { try { BF.btcSeries.removePriceLine(l); } catch {} }
  for (const l of BF.btcEma || []) l.applyOptions({ visible: !!BF.layers.ema });
  if (BF.btcAbc) BF.btcAbc.applyOptions({ visible: !!BF.layers.abc });
  BF.btcLines = [];
  for (const k in BF.btcGroups) if (BF.layers[k]) for (const o of BF.btcGroups[k]) BF.btcLines.push(BF.btcSeries.createPriceLine(Object.assign({ axisLabelVisible: true }, o)));
}

/* ---------- Altcoin: candle chart + 2-year recommendation per token ---------- */
function fundScore(sym) {
  const r = MARKET.fundTotal(BF.fund, sym, BF.live); if (!r) return null;
  r.flags = MARKET.fundFlags(r, Date.now()); r.reject = r.flags.some(f => f.reject);
  return r;
}
function twoYear(t, D) {
  const f = fundScore(t.sym), act = (D.actions || []).find(a => a.sym === t.sym);
  const pos = clamp((t.p - t.lo50) / (t.hi50 - t.lo50), 0, 1);
  const a = act ? act.action : "";
  let tech = 50 + (/ADD/.test(a) ? 20 : /WAIT/.test(a) ? 0 : -5) + (1 - pos) * 20 + (t.tone === "up" ? 5 : t.tone === "down" ? -10 : 0);
  tech = clamp(tech, 0, 100);
  const fs = f ? f.tot : 6;
  const score = Math.round(clamp(fs * 10 * 0.7 + tech * 0.3, 1, 100));
  let verdict = f && f.reject ? "HINDARI" : score >= 65 && fs >= 6.5 ? "MASUK" : fs < 6 || score < 45 ? "HINDARI" : "TAHAN";
  const why = verdict === "MASUK" ? "Cicil bertahap selama 2 tahun (DCA), utamakan beli di zona support."
    : verdict === "TAHAN" ? "Pegang posisi yang ada; tambah hanya di support kuat atau setelah fundamental membaik."
    : "Jangan tambah posisi; kalau ingin tetap punya, cukup porsi kecil.";
  return { f, act, pos, tech: Math.round(tech), score, verdict, why };
}
const VCOL = { MASUK: "var(--buy)", TAHAN: "var(--warn)", HINDARI: "var(--sell)" };
function bfAltcoin(D) {
  return `<div class="foot" style="color:var(--muted)">Rekomendasi 2 tahun = 70% skor fundamental (framework Adhi, ${esc((BF.fund && BF.fund.asOf) || "--")}) + 30% teknikal (rencana aksi, posisi di range 50 hari, tren). MASUK ≥ 65 dengan fundamental ≥ 6,5 · HINDARI bila fundamental &lt; 6.</div>
  <div class="alt-list">${D.tokens.map(t => {
    const r = twoYear(t, D), f = r.f;
    return `<article class="bf-card alt-row t-${t.tone}">
      <div class="alt-main">
        <div style="display:flex;align-items:center;gap:10px">${logo(t.sym)}<div style="flex:1;min-width:0"><b style="font-size:16px">${esc(t.sym)}</b> <span class="chip dim">${esc(t.bucket)}</span><div style="display:flex;gap:12px;font-size:12.5px;margin-top:2px"><span><span class="k">7H</span> ${tPct(t.d7)}</span><span><span class="k">30H</span> ${tPct(t.d30)}</span></div></div><span class="num" style="font-size:16px;font-weight:600">$${esc(t.price)}</span></div>
        <div class="alt-chart" data-altchart="${esc(t.sym)}" style="height:${FOLD.on() ? 210 : 240}px;border-radius:12px;overflow:hidden;background:var(--panel)"><div class="empty">Memuat candle…</div></div>
        <div class="lane up"><em>▲ Support</em><span class="num">${esc(t.sup)}</span></div>
        <div class="lane down"><em>▼ Resistance</em><span class="num">${esc(t.res)}</span></div>
        <div class="foot">Tren: <span class="tone-${t.tone}">${TONE_ICON[t.tone]} ${esc(t.trend)}</span> · posisi ${Math.round(r.pos * 100)}% dari range 50 hari</div>
      </div>
      <aside class="alt-side">
        <div class="k">Rekomendasi investasi 2 tahun</div>
        <div style="display:flex;align-items:center;gap:12px">${bigRing(r.score, 76)}<div><div class="verdict" style="color:${VCOL[r.verdict]};border-color:${VCOL[r.verdict]}">${r.verdict}</div><div class="foot" style="margin-top:4px">${esc(r.why)}</div></div></div>
        ${f ? `<div class="k" style="margin-top:4px">Fundamental ${f.tot.toFixed(2).replace(".", ",")} / 10</div>
        <div class="fbars">${f.criteria.map(k => { const v = f.s[k.key] || 0; return `<div><span>${esc(k.name)}</span><i><b style="width:${v * 10}%;background:${v >= 7 ? "var(--buy)" : v >= 5 ? "var(--warn)" : "var(--sell)"}"></b></i><em>${v}</em></div>`; }).join("")}</div>
        <p style="font-size:12px">${esc(f.c.note)}</p>${f.flags.length ? `<div class="foot" style="color:var(--warn)">${f.flags.map(x => (x.reject ? "⛔ " : "⚠ ") + esc(x.text)).join("<br>")}</div>` : ""}<button class="copyb" data-go="fund">Rincian di tab Fundamental ›</button>` : `<div class="foot">Skor fundamental belum ada untuk ${esc(t.sym)}.</div>`}
        ${r.act ? `<div class="foot">Aksi brief: <b style="color:var(--fg)">${esc(r.act.action)}</b> · invalidasi ${esc(r.act.inval)}</div>` : ""}
      </aside>
    </article>`;
  }).join("")}</div>
  ${BF.fund && BF.fund.sources ? `<details class="why bf-card"><summary>Sumber skor fundamental</summary><ul>${BF.fund.sources.map(([a, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(a)}</a></li>`).join("")}</ul></details>` : ""}
  <div class="foot">Analisis framework, bukan nasihat keuangan. Kripto sangat volatil dan bisa kehilangan seluruh modal.</div>`;
}
function mountAltCharts(D) {
  const els = [...document.querySelectorAll("[data-altchart]")];
  const draw = async el => {
    const t = D.tokens.find(x => x.sym === el.dataset.altchart);
    const cs = await candles("BS", t.sym, "1d", 150);
    if (!el.isConnected) return;
    if (!cs) { el.innerHTML = `<div class="empty">Candle ${esc(t.sym)} belum bisa diambil.</div>`; return; }
    if (!window.LightweightCharts) return noLib(el);
    el.innerHTML = "";
    const { chart, s } = makeCandleChart(el, cs, FOLD.on() ? 210 : 240);
    idLevels(t.sup).forEach((z, i) => { s.createPriceLine({ price: z.hi, color: "#16c784", lineWidth: 2, lineStyle: 0, axisLabelVisible: true, title: "S" + (i + 1) }); if (z.lo !== z.hi) s.createPriceLine({ price: z.lo, color: "#16c784", lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: "" }); });
    idLevels(t.res).forEach((z, i) => { s.createPriceLine({ price: z.lo, color: "#ea3943", lineWidth: 2, lineStyle: 0, axisLabelVisible: true, title: "R" + (i + 1) }); if (z.lo !== z.hi) s.createPriceLine({ price: z.hi, color: "#ea3943", lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: "" }); });
    const act = (D.actions || []).find(a => a.sym === t.sym), inv = act && idNum(String(act.inval).replace(/[<>\s]/g, ""));
    if (inv) s.createPriceLine({ price: inv, color: "#f0883d", lineWidth: 1, lineStyle: 1, axisLabelVisible: true, title: "Invalidasi" });
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, cs.length - 90), to: cs.length + 3 });
  };
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); draw(e.target); } }, { rootMargin: "300px" });
    els.forEach(el => io.observe(el));
  } else els.forEach(draw);
}
