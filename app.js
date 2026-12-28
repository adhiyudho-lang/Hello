/* Adhi Whale Terminal: browser shell (live prices, header, navigation, chart sheet, alerts).
   Views live in home.js, brief.js (Event / ETF Analysis / Teknikal BTC), cycle.js, fund.js and whale.js. */
"use strict";
const { EX, STABLE, wib, usd, px, pct, esc, clamp, df } = WhaleEngine;
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
const UI = Object.assign({ sound: false, notif: false }, store.get("awt.ui", {}));
let FNG = null, BTC_TREND = { dir: "flat", note: "memuat" };
let VIEW = "home";
const okxCtVal = new Map();
const NOTCRYPTO = new Set();     // tokenized stocks and commodities (OKX instCategory), kept out of the crypto heatmap
let okxReady = false;
const { M, liqWin, onTick, onLiq } = WhaleEngine.create();
const isFut = mk => mk === "BF" || mk === "OF";

/* ============ small visual helpers ============ */
const LOGO_COLORS = ["#f7931a", "#627eea", "#14f195", "#e84142", "#2a5ada", "#c2a633", "#ff007a", "#00d1ff", "#8247e5", "#f0b90b"];
function logo(coin, size = "") {
  const c = String(coin).replace(/^1000+/, "").replace(/[^A-Za-z0-9]/g, "");
  const okx = `https://static.okx.com/cdn/oksupport/asset/currency/icon/${c.toLowerCase()}.png`;
  const bnb = `https://bin.bnbstatic.com/static/assets/logos/${c.toUpperCase()}.png`;
  return `<img class="logo ${size}" src="${okx}" data-alt="${bnb}" data-sym="${esc(c)}" alt="" loading="lazy" decoding="async">`;
}
function letterLogo(img) {
  const sym = img.dataset.sym || "?";
  let h = 0; for (const ch of sym) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const span = document.createElement("span");
  span.className = img.className;
  span.style.background = LOGO_COLORS[h % LOGO_COLORS.length];
  span.textContent = sym.slice(0, img.classList.contains("sm") ? 2 : 3);
  img.replaceWith(span);
}
// image errors don't bubble; catch them on the way down
document.addEventListener("error", e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.classList.contains("logo")) return;
  if (img.dataset.alt) { const a = img.dataset.alt; img.removeAttribute("data-alt"); img.src = a; }
  else letterLogo(img);
}, true);

const fngColor = v => v < 25 ? "#ea3943" : v < 45 ? "#f0883d" : v < 55 ? "#f3ba2f" : v < 75 ? "#93d14f" : "#16c784";
function bestRec(coin) {
  for (const mk of ["BF", "BS", "OF", "OS"]) { const r = M[mk].get(coin); if (r && r.p) return { mk, r }; }
  return null;
}

/* ============ data helpers ============ */
// HEAD = the repo's default branch, which is where the scheduled recorder commits its data
const REPO_RAW = "https://raw.githubusercontent.com/adhiyudho-lang/Hello/HEAD/";
const dayName = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", weekday: "short", day: "numeric", month: "short" });
const dLabel = d => dayName.format(new Date(d + "T12:00:00+07:00"));
async function fetchData(rel) {
  for (const url of [REPO_RAW + rel, rel + "?t=" + Date.now()]) {
    try { const r = await fetch(url, { cache: "no-store" }); if (r.ok) return await r.json(); } catch {}
  }
  throw new Error("Data tidak bisa dibuka: " + rel);
}
const CANDLES = new Map();
async function getJSON(url) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 10000);   // one hanging request must not block a view
  let r; try { r = await fetch(url, { cache: "no-store", signal: ac.signal }); } finally { clearTimeout(t); }
  if (!r.ok) throw new Error(url + " " + r.status);
  return r.json();
}
async function candles(mk, coin, tf, limit = 210) {
  const key = `${mk}:${coin}:${tf}:${limit}`, ttl = tf === "1m" ? 60000 : tf === "15m" ? 25000 : tf === "1d" ? 900000 : 240000;
  const hit = CANDLES.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.cs;
  const okxBar = { "1m": "1m", "15m": "15m", "1h": "1H", "4h": "4H", "1d": "1Dutc" }[tf];
  const bin = base => getJSON(`${base}?symbol=${coin}USDT&interval=${tf}&limit=${limit}`).then(k => k.map(x => ({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[7] })));
  const okxPage = (inst, n, after) => getJSON(`https://www.okx.com/api/v5/market/candles?instId=${inst}&bar=${okxBar}&limit=${n}${after ? "&after=" + after : ""}`).then(j => j.data.map(x => ({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[7] })).reverse());
  // OKX gives at most 300 candles per request: longer histories take a second page
  const okx = async inst => { const a = await okxPage(inst, Math.min(limit, 300)); return limit > 300 && a.length === 300 ? (await okxPage(inst, limit - 300, a[0].t).catch(() => [])).concat(a) : a; };
  const spot = () => bin("https://data-api.binance.vision/api/v3/klines");
  const fut = () => bin("https://fapi.binance.com/fapi/v1/klines"), os = () => okx(`${coin}-USDT`), of = () => okx(`${coin}-USDT-SWAP`);
  const order = mk === "BF" ? [["BF", fut], ["OF", of], ["BS", spot]] : mk === "BS" ? [["BS", spot], ["OS", os]] : mk === "OF" ? [["OF", of], ["BS", spot]] : [["OS", os], ["BS", spot]];
  for (const [src, f] of order) {
    try { const cs = await f(); if (cs.length >= Math.min(30, limit)) { cs.src = src; CANDLES.set(key, { at: Date.now(), cs }); return cs; } } catch {}
  }
  return hit ? hit.cs : null;
}

/* ============ chart sheet ============ */
let CH = null;
function openChart(ctx) {
  CH = Object.assign({ tf: store.get("awt.chtf", "15m") }, ctx);
  $("chLogo").innerHTML = logo(ctx.coin, "lg");
  $("chTitle").textContent = `${ctx.coin}/USDT`;
  $("chSub").textContent = `${EX[ctx.mk]} · ${isFut(ctx.mk) ? "Perpetual" : "Spot"}`;
  $("chTv").href = `https://www.tradingview.com/chart/?symbol=${ctx.mk[0] === "B" ? "BINANCE" : "OKX"}:${encodeURIComponent(ctx.coin)}USDT${isFut(ctx.mk) ? ".P" : ""}`;
  for (const b of $("chTf").querySelectorAll("button")) b.setAttribute("aria-pressed", b.dataset.tf === CH.tf);
  $("chStats").innerHTML = HOME.statsHTML(ctx.coin);
  $("chartSheet").hidden = false;
  document.body.style.overflow = "hidden";
  drawChart();
}
function closeChart() {
  $("chartSheet").hidden = true; document.body.style.overflow = "";
  if (CH && CH.chart) { CH.chart.remove(); CH.chart = null; }
  CH = null;
}
$("chClose").addEventListener("click", closeChart);
$("chartSheet").addEventListener("click", e => { if (e.target.id === "chartSheet") closeChart(); });
$("chTf").addEventListener("click", e => {
  const b = e.target.closest("button[data-tf]"); if (!b || !CH) return;
  CH.tf = b.dataset.tf; store.set("awt.chtf", CH.tf);
  for (const x of $("chTf").querySelectorAll("button")) x.setAttribute("aria-pressed", x === b);
  drawChart();
});
async function drawChart() {
  const box = $("chartBox"), ctx = CH;
  if (CH.chart) { CH.chart.remove(); CH.chart = null; }
  box.innerHTML = `<div class="empty">Memuat candle ${ctx.tf}…</div>`;
  const cs = await candles(ctx.mk, ctx.coin, ctx.tf, 300);
  if (CH !== ctx) return;
  if (!cs) { box.innerHTML = `<div class="empty">Candle ${esc(ctx.coin)} belum bisa diambil dari exchange.</div>`; return; }
  box.innerHTML = "";
  if (!window.LightweightCharts) { box.innerHTML = `<div class="empty">Library chart gagal dimuat. Cek koneksi lalu buka lagi.</div>`; return; }
  const chart = LightweightCharts.createChart(box, {
    autoSize: true,
    layout: { background: { color: "#0c1526" }, textColor: "#8a9bb8", fontFamily: "IBM Plex Mono, monospace", fontSize: 11 },
    grid: { vertLines: { color: "#132039" }, horzLines: { color: "#132039" } },
    rightPriceScale: { borderColor: "#1b2945" },
    timeScale: { borderColor: "#1b2945", timeVisible: true, secondsVisible: false, tickMarkFormatter: (t, type) => type < 3 ? df.format(new Date(t * 1000)) : wib(t * 1000).slice(0, 5) },
    crosshair: { mode: 0 },
    localization: { locale: "id-ID", timeFormatter: t => wib(t * 1000).replace(" WIB", "") }
  });
  CH.chart = chart;
  const prec = cs[cs.length - 1].c >= 100 ? 2 : cs[cs.length - 1].c >= 1 ? 4 : 6;
  const series = chart.addCandlestickSeries({ upColor: "#16c784", downColor: "#ea3943", borderVisible: false, wickUpColor: "#16c784", wickDownColor: "#ea3943", priceFormat: { type: "price", precision: prec, minMove: Math.pow(10, -prec) } });
  series.setData(cs.map(c => ({ time: Math.floor(c.t / 1000), open: c.o, high: c.h, low: c.l, close: c.c })));
  const closes = cs.map(c => c.c);
  const addEma = (n, color) => {
    const e = MARKET.ema(closes, n), s = chart.addLineSeries({ color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    s.setData(cs.map((c, i) => ({ time: Math.floor(c.t / 1000), value: e[i] })).slice(n));
  };
  addEma(5, "#f472b6"); addEma(20, "#f3ba2f"); if (cs.length > 200) addEma(200, "#a78bfa");
  const lines = [], add = (price, color, title, style = 0) => { if (price > 0) { series.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title }); lines.push([color, title]); } };
  const lv = levels(cs.slice(-150), closes[closes.length - 1]);
  lv.sup.forEach((v, i) => add(v, "#4f8cff", "S" + (i + 1), 2));
  lv.res.forEach((v, i) => add(v, "#f0883d", "R" + (i + 1), 2));
  // show the most recent ~90 candles; older ones are a swipe away
  chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, cs.length - 90), to: cs.length + 3 });
  $("chLegend").innerHTML = [["#f472b6", "EMA5"], ["#f3ba2f", "EMA20"], ...(cs.length > 200 ? [["#a78bfa", "EMA200"]] : []), ...lines].filter((v, i, a) => a.findIndex(y => y[1] === v[1]) === i)
    .map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join("");
}

function levels(cs, price) {
  const piv = [];
  for (let i = 3; i < cs.length - 3; i++) {
    let hi = true, lo = true;
    for (let j = i - 3; j <= i + 3; j++) { if (cs[j].h > cs[i].h) hi = false; if (cs[j].l < cs[i].l) lo = false; }
    if (hi) piv.push(cs[i].h); if (lo) piv.push(cs[i].l);
  }
  piv.sort((a, b) => a - b);
  const zones = [];
  for (const p of piv) { const z = zones[zones.length - 1]; if (z && p / z.avg - 1 < 0.004) { z.sum += p; z.n++; z.avg = z.sum / z.n; } else zones.push({ sum: p, n: 1, avg: p }); }
  const lv = zones.map(z => z.avg);
  return { sup: lv.filter(x => x < price * 0.999).reverse().slice(0, 2), res: lv.filter(x => x > price * 1.001).slice(0, 2) };
}

/* ============ alerts ============ */
let actx = null;
function beep(up) {
  if (!UI.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = up ? 880 : 440; o.type = "sine";
    g.gain.setValueAtTime(0.15, actx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + 0.35);
    o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.36);
  } catch {}
}
function notify(title, body, tag) {
  if (UI.notif && "Notification" in window && Notification.permission === "granted") {
    try { new Notification(title, { body, tag, icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%23060b16'/%3E%3Cpath d='M10 36c6-12 22-16 34-10 4-6 8-8 12-8-2 4-3 8-2 12-6 14-28 20-44 6z' fill='%2322d3ee'/%3E%3C/svg%3E" }); } catch {}
  }
}

/* ============ connections ============ */
const status = { bf: 0, bs: 0, okx: 0 };
function setStatus(k, ok) {
  status[k] = ok;
  const d = document.querySelector(`#srcDots [data-src="${k}"]`);
  if (d) { d.classList.toggle("ok", ok === 1); d.classList.toggle("err", ok === -1); }
  $("liveDot").classList.toggle("off", !Object.values(status).some(v => v === 1));
}
function wsConnect(name, urls, onOpen, onMsg) {
  let i = 0, delay = 1000, ws;
  const go = () => {
    const url = urls[i % urls.length];
    try { ws = new WebSocket(url); } catch { i++; return setTimeout(go, delay); }
    let opened = false;
    ws.onopen = () => { opened = true; delay = 1000; setStatus(name, 1); onOpen(ws); };
    ws.onmessage = e => { try { onMsg(e.data, ws); } catch (err) { console.warn(name, err); } };
    ws.onclose = () => { setStatus(name, -1); if (!opened) i++; delay = Math.min(delay * 2, 30000); setTimeout(go, delay); };
    ws.onerror = () => { try { ws.close(); } catch {} };
  };
  go();
}
const coinOf = sym => sym.endsWith("USDT") ? sym.slice(0, -4) : null;

wsConnect("bf", ["wss://fstream.binance.com/market/stream?streams=!forceOrder@arr/!miniTicker@arr"], () => {}, raw => {
  const m = JSON.parse(raw); if (!m.data) return;
  const d = m.data, st = m.stream || "";
  if (st.startsWith("!miniTicker")) {
    for (const x of d) { const c = coinOf(x.s); if (c) onTick("BF", c, +x.c, +x.o, +x.q); }
  } else if (d.e === "forceOrder") {
    const o = d.o, c = coinOf(o.s); if (!c) return;
    const price = +o.ap || +o.p, qty = +o.z || +o.q;
    onLiq(o.S === "SELL" ? "LONG" : "SHORT", price * qty, +o.T || d.E);
  }
});
wsConnect("bs", ["wss://stream.binance.com:9443/stream?streams=!miniTicker@arr", "wss://data-stream.binance.vision/stream?streams=!miniTicker@arr"], () => {}, raw => {
  const m = JSON.parse(raw); if (!m.data) return;
  const d = m.data;
  if (Array.isArray(d)) {
    for (const x of d) { const c = coinOf(x.s); if (c) onTick("BS", c, +x.c, +x.o, +x.q); }
  }
});
let okxPing = null;
wsConnect("okx", ["wss://ws.okx.com:8443/ws/v5/public", "wss://wsaws.okx.com:8443/ws/v5/public"], ws => {
  ws.send(JSON.stringify({ op: "subscribe", args: [{ channel: "liquidation-orders", instType: "SWAP" }] }));
  clearInterval(okxPing); okxPing = setInterval(() => { try { ws.send("ping"); } catch {} }, 25000);
}, raw => {
  if (raw === "pong") return;
  const m = JSON.parse(raw);
  if (!m.data || !m.arg || m.arg.channel !== "liquidation-orders") return;
  for (const it of m.data) {
    if (!/-USDT-SWAP$/.test(it.instId)) continue;
    const ct = okxCtVal.get(it.instId);
    if (!ct) continue;
    for (const dt of it.details || []) {
      const price = +dt.bkPx, value = +dt.sz * ct * price;
      const pos = dt.posSide === "long" ? "LONG" : dt.posSide === "short" ? "SHORT" : (dt.side === "sell" ? "LONG" : "SHORT");
      onLiq(pos, value, +dt.ts);
    }
  }
});
async function okxInstruments() {
  try {
    const j = await getJSON("https://www.okx.com/api/v5/public/instruments?instType=SWAP");
    for (const x of j.data) if (x.ctType === "linear") okxCtVal.set(x.instId, +x.ctVal * (+x.ctMult || 1));
    const cat = (...k) => j.data.filter(x => k.includes(x.instCategory)).map(x => x.instId.split("-")[0]), crypto = new Set(cat("1"));
    for (const c of cat("3", "4")) if (!crypto.has(c)) NOTCRYPTO.add(c);
  } catch (e) { console.warn(e); setTimeout(okxInstruments, 30000); }

}
async function okxTickers() {
  try {
    const [sp, sw] = await Promise.all([getJSON("https://www.okx.com/api/v5/market/tickers?instType=SPOT"), getJSON("https://www.okx.com/api/v5/market/tickers?instType=SWAP")]);
    for (const x of sp.data) if (/-USDT$/.test(x.instId)) onTick("OS", x.instId.split("-")[0], +x.last, +x.open24h, +x.volCcy24h);
    for (const x of sw.data) if (/-USDT-SWAP$/.test(x.instId)) onTick("OF", x.instId.split("-")[0], +x.last, +x.open24h, +x.volCcy24h * +x.last);
    if (status.okx !== 1) setStatus("okx", 1);
  } catch (e) { console.warn(e); }
}
async function loadBtcTrend() {
  for (const u of ["https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=60", "https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=60"]) {
    try {
      const closes = (await getJSON(u)).map(x => +x[4]);
      const emas = MARKET.ema(closes, 20);
      const p = closes[closes.length - 1], e = emas[emas.length - 1], ePrev = emas[emas.length - 4];
      const dir = p > e * 1.002 && e > ePrev ? "up" : p < e * 0.998 && e < ePrev ? "down" : "flat";
      BTC_TREND = { dir, note: dir === "up" ? "naik, di atas EMA20" : dir === "down" ? "turun, di bawah EMA20" : "sideways" };
      return;
    } catch {}
  }
}

/* ============ Fear & Greed hero ============ */
const FNG_ID = { "Extreme Fear": "Ketakutan Ekstrem", "Fear": "Ketakutan", "Neutral": "Netral", "Greed": "Keserakahan", "Extreme Greed": "Keserakahan Ekstrem" };
async function loadFng() {
  try {
    const j = await getJSON("https://api.alternative.me/fng/?limit=31");
    const d = j.data.map(x => ({ v: +x.value, label: FNG_ID[x.value_classification] || x.value_classification, t: +x.timestamp * 1000, next: +x.time_until_update || 0 }));
    FNG = { value: d[0].v, label: d[0].label, hist: d, next: d[0].next };
    renderFng();
    if (VIEW === "cycle") CYCLE.open();
  } catch (e) {
    if (!FNG) $("fngHero").innerHTML = `<div class="empty">Tidak bisa memuat Fear &amp; Greed dari alternative.me. Mencoba lagi dalam 1 menit.</div>`;
    setTimeout(loadFng, 60000);
  }
}
function fngAdvice(v) {
  if (v < 25) return "<b>Ketakutan ekstrem.</b> Banyak yang panik jual. Spot: zona cicil beli coin berkualitas. Futures: hindari SHORT baru, pantulan tajam sering terjadi.";
  if (v < 45) return "<b>Ketakutan.</b> Pasar hati-hati. Cicil spot bertahap boleh, futures pakai leverage kecil dan tunggu konfirmasi tren.";
  if (v < 55) return "<b>Netral.</b> Sentimen tidak memberi keunggulan. Ikuti rencana DCA, jangan ubah porsi karena sentimen.";
  if (v < 75) return "<b>Keserakahan.</b> Tren cenderung naik tapi mulai ramai. LONG searah tren boleh dengan stop ketat; jangan kejar coin yang sudah pump besar.";
  return "<b>Keserakahan ekstrem.</b> Euforia, risiko koreksi tinggi. Ambil sebagian profit, kurangi leverage, jangan buka LONG baru di coin yang sudah naik banyak.";
}
function renderFng() {
  const f = FNG, v = f.value, h = f.hist, col = fngColor(v);
  const cx = 110, cy = 104, R = 86;
  const pt = (val, r) => { const a = Math.PI * (1 - val / 100); return [cx + r * Math.cos(a), cy - r * Math.sin(a)]; };
  const arc = (a, b, color) => { const [x1, y1] = pt(a, R), [x2, y2] = pt(b, R); return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} A${R} ${R} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" stroke="${color}" stroke-width="14" fill="none" stroke-linecap="butt"/>`; };
  const [nx, ny] = pt(v, R - 22);
  const [kx, ky] = pt(v, R);
  const at = i => (h[i] ? h[i].v : null);
  const cmp = (lbl, x) => `<span>${lbl} <b style="color:${x == null ? "var(--muted)" : fngColor(x)}">${x == null ? "--" : x}</b></span>`;
  const pts = h.slice().reverse(), W = 300, H = 56;
  const xs = i => 2 + (W - 4) * i / Math.max(1, pts.length - 1), ys = val => H - 4 - (H - 8) * val / 100;
  const line = pts.map((p, i) => `${i ? "L" : "M"}${xs(i).toFixed(1)} ${ys(p.v).toFixed(1)}`).join(" ");
  $("fngHero").innerHTML = `
  <div class="k">Fear &amp; Greed Index · sentimen pasar</div>
  <div class="hero-row" style="margin-top:6px">
    <svg class="gauge" viewBox="0 0 220 122" role="img" aria-label="Fear and Greed ${v}">
      <defs><filter id="gl" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter></defs>
      ${arc(0, 25, "#ea3943")}${arc(25, 45, "#f0883d")}${arc(45, 55, "#f3ba2f")}${arc(55, 75, "#93d14f")}${arc(75, 100, "#16c784")}
      <circle cx="${kx.toFixed(1)}" cy="${ky.toFixed(1)}" r="9" fill="${col}" filter="url(#gl)" opacity=".9"/>
      <circle cx="${kx.toFixed(1)}" cy="${ky.toFixed(1)}" r="6" fill="#fff"/>
      <line x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="#e7eef8" stroke-width="3" stroke-linecap="round"/>
      <circle cx="${cx}" cy="${cy}" r="6" fill="#e7eef8"/>
      <text x="18" y="120" fill="#8a9bb8" font-size="10">Takut</text><text x="202" y="120" fill="#8a9bb8" font-size="10" text-anchor="end">Serakah</text>
    </svg>
    <div>
      <div class="fng-v" style="color:${col};text-shadow:0 0 24px ${col}66">${v}</div>
      <div class="fng-l" style="color:${col}">${f.label}</div>
      <div class="fng-cmp">${cmp("Kemarin", at(1))}${cmp("7h", at(7))}${cmp("30h", at(30))}</div>
    </div>
  </div>
  <svg class="spark30" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Riwayat 30 hari">
    <line x1="0" x2="${W}" y1="${ys(50)}" y2="${ys(50)}" stroke="#1b2945" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/>
    <path d="${line} L${xs(pts.length - 1)} ${H} L${xs(0)} ${H} Z" fill="${col}" fill-opacity=".12"/>
    <path d="${line}" fill="none" stroke="${col}" stroke-width="2" vector-effect="non-scaling-stroke"/>
  </svg>
  <div class="foot" style="display:flex;justify-content:space-between"><span>${df.format(new Date(pts[0].t))}</span><span>30 hari · alternative.me</span><span>${df.format(new Date(pts[pts.length - 1].t))}</span></div>
  <div class="fng-note">${fngAdvice(v)}</div>`;
}

/* ============ header, ticker, home ============ */
function topCoins(n) {
  const best = new Map();
  for (const mk of ["BF", "BS", "OF", "OS"]) for (const [c, r] of M[mk]) {
    if (STABLE.has(c) || NOTCRYPTO.has(c) || !r.p || !r.o) continue;
    const k = c.replace(/^1000+(?=[A-Z])/, ""), b = best.get(k); // 1000PEPE (Binance Futures) and PEPE are one coin
    if (!b || r.q > b.r.q) best.set(k, { mk, coin: c, r });
  }
  return [...best.values()].sort((a, b) => b.r.q - a.r.q).slice(0, n);
}
// coins Adhi follows; XAU = gold perpetual (Binance Futures), OKX XAUT as fallback
const FOCUS = ["BTC", "ETH", "SOL", "HYPE", "LINK", "TAO", "ONDO", "INJ", "PENDLE", "NEAR", "XAU"];
function focusCoins() {
  const out = [];
  for (const c of FOCUS) {
    let b = bestRec(c);
    if (!b && c === "XAU") { const r = M.OS.get("XAUT") || M.OF.get("XAUT"); if (r && r.p) b = { mk: M.OS.get("XAUT") ? "OS" : "OF", r }; }
    if (b && b.r.o) out.push({ mk: b.mk, coin: c, r: b.r });
  }
  return out;
}
let tickerKey = "";
function renderTicker() {
  const top = focusCoins();
  if (!top.length) return;
  const label = c => c === "XAU" ? "XAU/USDT" : c;
  const items = top.map(x => { const ch = x.r.p / x.r.o - 1; return `<button class="tk" data-heat="${x.mk}|${esc(x.coin === "XAU" && x.mk[0] === "O" ? "XAUT" : x.coin)}">${logo(x.coin === "XAU" ? "XAUT" : x.coin, "sm")}<b>${label(x.coin)}</b><span class="num">${px(x.r.p)}</span><span class="num ${ch >= 0 ? "up" : "down"}">${pct(ch)}</span></button>`; }).join("");
  const key = top.map(x => x.coin).join();
  const track = $("ticker");
  if (key !== tickerKey) { track.innerHTML = items + items; tickerKey = key; return; }
  // update numbers in place so the marquee keeps scrolling smoothly
  const btns = track.querySelectorAll(".tk");
  top.forEach((x, i) => {
    const ch = x.r.p / x.r.o - 1;
    for (const b of [btns[i], btns[i + top.length]]) {
      if (!b) continue;
      const n = b.querySelectorAll(".num");
      n[0].textContent = px(x.r.p); n[1].textContent = pct(ch); n[1].className = "num " + (ch >= 0 ? "up" : "down");
    }
  });
}
// Beranda: where the BTC price sits in its 24-hour range, and how its volume changed
const BD = { m15: null, h1: null, d1: null, at: 0, busy: false, tried: false };
async function loadBtcDay() {
  const b = bestRec("BTC"); if (!b || BD.busy || Date.now() - BD.at < 60000) return;
  BD.busy = true;
  try {
    // one market for all three, so range and volume describe the same thing
    const [m, h, d] = await Promise.all([candles(b.mk, "BTC", "15m", 97), candles(b.mk, "BTC", "1h", 50), candles(b.mk, "BTC", "1d", 62)]);
    Object.assign(BD, { m15: m, h1: h, d1: d });
  } finally { BD.at = Date.now(); BD.busy = false; BD.tried = true; }
}
const vol1 = v => (v == null ? `<b>--</b>` : `<b class="${v >= 0 ? "up" : "down"}">${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(0)}%</b>`);
function renderBtcDay() {
  loadBtcDay();
  const b = bestRec("BTC"), now = Date.now(), r = b && BD.m15 && MARKET.range24(BD.m15, b.r.p, now), el = $("btcDay");
  if (!r) { if (BD.tried && b) el.innerHTML = `<div class="k">Range Bitcoin · 24 jam</div><div class="foot">Data range belum bisa dimuat. Dicoba lagi tiap menit.</div>`; return; }
  const usd0 = v => "$" + Math.round(v).toLocaleString("en-US");
  const bar = n => `<div class="track" role="img" data-r="${n}"><span class="pin"></span></div><div class="ends" data-e="${n}"></div>`;
  if (!el.querySelector(".pin")) el.innerHTML = `<div class="k">Range Bitcoin · 24 jam</div><div class="bias"><div class="now"></div>${bar(1)}<div class="m30"><span class="k">Range Bitcoin · 30 hari</span><b data-w="30"></b></div>${bar(30)}<div class="vols"></div></div>`;
  const q = s => el.querySelector(s);
  // word and colour for the place in the range, then the pin and both ends
  const put = (n, x) => {
    if (!x) { q(`[data-e="${n}"]`).textContent = "Data belum tersedia"; q(`[data-r="${n}"] .pin`).style.display = "none"; return ""; }
    const pos = Math.round(x.pos * 100), [t, c] = pos <= 20 ? ["Dekat low", "sell"] : pos >= 80 ? ["Dekat high", "buy"] : ["Di tengah range", "warn"], pin = q(`[data-r="${n}"] .pin`);
    pin.style.display = ""; pin.style.left = clamp(pos, 0, 100) + "%"; q(`[data-r="${n}"]`).setAttribute("aria-label", `Harga di ${pos}% dari range`);
    q(`[data-e="${n}"]`).innerHTML = `<span class="tone-down">◀ Low ${usd0(x.lo)}</span><span class="tone-up">High ${usd0(x.hi)} ▶</span>`;
    return `<span style="color:var(--${c})">${t}</span>`;
  };
  q(".now").innerHTML = `${usd0(b.r.p)} ${put(1, r)}`;
  q('[data-w="30"]').innerHTML = put(30, BD.d1 && MARKET.rangeDays(BD.d1, 30, b.r.p, now, r));
  q(".vols").innerHTML = `Volume<span>1D ${vol1(BD.h1 && MARKET.volRolling(BD.h1, MARKET.D, now))}</span><span>7D ${vol1(BD.d1 && MARKET.volDays(BD.d1, 7, now))}</span><span>30D ${vol1(BD.d1 && MARKET.volDays(BD.d1, 30, now))}</span>`;
  q(".vols").title = "Dibanding periode sebelumnya yang sama panjang: 24 jam, 7 hari dan 30 hari penuh";
}
function renderStats() {
  renderBtcDay();
  const set = (c, idv, ids) => {
    const b = bestRec(c);
    if (!b) return;
    const ch = b.r.o ? b.r.p / b.r.o - 1 : 0;
    $(idv).textContent = px(b.r.p);
    $(ids).innerHTML = `<span class="${ch >= 0 ? "up" : "down"}">${pct(ch)}</span> · ${EX[b.mk]}`;
  };
  set("BTC", "msBtc", "msBtcS"); set("ETH", "msEth", "msEthS");
  const tr = BTC_TREND;
  $("msTrend").innerHTML = `<span class="${tr.dir === "up" ? "up" : tr.dir === "down" ? "down" : "flat"}">${tr.dir === "up" ? "▲ Naik" : tr.dir === "down" ? "▼ Turun" : "■ Sideways"}</span>`;
  const n = M.BF.size + M.BS.size + M.OF.size + M.OS.size;
  $("msMarkets").textContent = n;
  $("msMarketsS").textContent = `BF ${M.BF.size} · BS ${M.BS.size} · OKX ${M.OF.size + M.OS.size}`;
  const now = Date.now(); let L = 0, S = 0;
  for (const x of liqWin) if (x.t >= now - 3600000) { if (x.pos === "LONG") L += x.v; else S += x.v; }
  $("msLiq").innerHTML = `<span class="up">${usd(L)}</span> <span style="color:var(--faint)">/</span> <span class="down">${usd(S)}</span>`;
  const t = L + S || 1;
  $("msLiqL").style.width = (L / t * 100) + "%"; $("msLiqS").style.width = (S / t * 100) + "%";
}

/* ============ controls ============ */
function saveUI() { store.set("awt.ui", { sound: UI.sound, notif: UI.notif }); }
function syncToggles() { $("btnSound").setAttribute("aria-pressed", UI.sound); $("btnNotif").setAttribute("aria-pressed", UI.notif); }
$("btnSound").addEventListener("click", () => { UI.sound = !UI.sound; if (UI.sound) beep(true); syncToggles(); saveUI(); toast(UI.sound ? "Bunyi aktif untuk aktivitas whale" : "Bunyi dimatikan"); });
$("btnNotif").addEventListener("click", async () => {
  if (!("Notification" in window)) return toast("Browser ini tidak mendukung notifikasi. Di iPhone, buka dari ikon Home Screen.");
  if (!UI.notif) {
    const p = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (p !== "granted") return toast("Izin notifikasi ditolak. Aktifkan dari pengaturan browser.");
    UI.notif = true; toast("Notifikasi aktif untuk aktivitas whale");
  } else { UI.notif = false; toast("Notifikasi dimatikan"); }
  syncToggles(); saveUI();
});
syncToggles();
const closeSet = () => { $("setSheet").hidden = true; document.body.style.overflow = ""; };
$("btnSettings").addEventListener("click", () => { $("setSheet").hidden = false; document.body.style.overflow = "hidden"; });
$("setClose").addEventListener("click", closeSet);
$("setSheet").addEventListener("click", e => { if (e.target.id === "setSheet") closeSet(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") { closeSet(); if (CH) closeChart(); } });
$("setForm").addEventListener("submit", e => { e.preventDefault(); closeSet(); toast("Pengaturan disimpan"); });
let toastT = null;
function toast(msg) {
  let el = document.querySelector(".toast");
  if (!el) { el = document.createElement("div"); el.className = "toast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => (el.hidden = true), 3000);
}
document.addEventListener("click", e => {
  const ht = e.target.closest("[data-heat]");
  if (ht) { const [mk, coin] = ht.dataset.heat.split("|"); openChart({ mk, coin }); return; }
  const go = e.target.closest("[data-go]");
  if (go) showView(go.dataset.go);
});

/* ============ navigation ============ */
const VIEWS = { home: "", event: "event", brief: "etf", tech: "teknikal", cycle: "siklus", fund: "fundamental", alts: "alts", whale: "whale" };
function showView(v) {
  VIEW = v;
  for (const k in VIEWS) $("v-" + k).hidden = k !== v;
  for (const b of document.querySelectorAll(".nb")) { if (b.dataset.view === v) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }
  try { history.replaceState(null, "", VIEWS[v] ? "#" + VIEWS[v] : location.pathname); } catch {}
  window.scrollTo(0, 0);
  ({ home: () => HOME.open(), event: () => openBrief(), brief: () => openBrief(), tech: () => openBrief(), cycle: () => CYCLE.open(), fund: () => FUND.open(), alts: () => ALTS.open(), whale: () => HLW.open() })[v]();
  FOLD.chips();
}
document.querySelectorAll(".nb").forEach(b => b.addEventListener("click", () => showView(b.dataset.view)));

/* ============ loops & boot (called from index.html once every view script is loaded) ============ */
function boot() {
  // leftovers of the removed signal / IKUT / history features
  try { for (const k of ["awt.hist", "awt.cfg", "awt.wac", "awt.wacSeen", "awt.wacRem", "awt.ikF", "awt.flow", "awt.flowN"]) localStorage.removeItem(k); } catch {}
  const dayF = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "short", year: "numeric" });
  setInterval(() => { $("clock").innerHTML = `<span>${dayF.format(new Date())}</span> <span>${wib(Date.now())}</span>`; renderTicker(); if (VIEW === "home") { renderStats(); HOME.tick(); } }, 1000);
  showView(Object.keys(VIEWS).find(k => VIEWS[k] && "#" + VIEWS[k] === location.hash) || (location.hash === "#brief" ? "brief" : "home"));
  loadFng(); setInterval(loadFng, 30 * 60000);
  loadBtcTrend(); setInterval(loadBtcTrend, 5 * 60000);
  okxInstruments().then(okxTickers).finally(() => { okxReady = true; }); setInterval(okxTickers, 10000);
}
