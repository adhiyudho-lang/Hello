/* Adhi Whale Terminal: formatters and the live market store.
   Used by index.html (browser) and recorder/record.cjs (GitHub Actions). */
(function (root) {
"use strict";
const EX = { BF: "Binance-Futures", BS: "Binance-Spot", OF: "OKX-Futures", OS: "OKX-Spot" };
const STABLE = new Set(["USDC","FDUSD","TUSD","DAI","USDP","BUSD","EUR","USDE","PYUSD","USD1","XUSD","AEUR","EURI","BFUSD","RLUSD","USDS","U"]);

const tf = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const df = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" });
const wib = t => tf.format(new Date(t)).replace(/:/g, ".") + " WIB";
function usd(v) {
  const a = Math.abs(v);
  if (a >= 1e9) return "$" + (v / 1e9).toFixed(2) + " miliar";
  if (a >= 1e6) return "$" + (v / 1e6).toFixed(2) + " juta";
  if (a >= 1e3) return "$" + (v / 1e3).toFixed(1) + " ribu";
  return "$" + v.toFixed(0);
}
function px(p) {
  if (!isFinite(p)) return "--";
  if (p >= 1000) return "$" + p.toLocaleString("en-US", { maximumFractionDigits: 1 });
  if (p >= 100) return "$" + p.toFixed(2);
  // drop trailing zeros but keep at least 2 decimals ($1.50, $0.5195)
  const d = p >= 1 ? 4 : Math.min(10, Math.max(4, 3 - Math.floor(Math.log10(p)) + 2));
  return "$" + p.toFixed(d).replace(/(\.\d\d\d*?)0+$/, "$1");
}
const pct = (v, d = 2) => (v >= 0 ? "+" : "") + (v * 100).toFixed(d) + "%";
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));


// M[market] : coin -> { p: last price, o: price 24h ago, q: 24h quote volume in USD }
function create() {
  const M = { BF: new Map(), BS: new Map(), OF: new Map(), OS: new Map() };
  const liqWin = [];              // liquidations of the last 60 minutes: { t, pos, v }
  function onTick(mk, coin, price, open, qv) {
    if (!coin || STABLE.has(coin) || !(price > 0)) return;
    const r = M[mk].get(coin);
    if (r) { r.p = price; r.o = open; r.q = qv; } else M[mk].set(coin, { p: price, o: open, q: qv });
  }
  function onLiq(pos, value, t) {
    if (!(value > 0)) return;
    liqWin.push({ t, pos, v: value });
    const cut = Date.now() - 3600e3;
    while (liqWin.length && liqWin[0].t < cut) liqWin.shift();
  }
  return { M, liqWin, onTick, onLiq };
}

const api = { EX, STABLE, wib, usd, px, pct, esc, clamp, df, create };
if (typeof module === "object" && module.exports) module.exports = api;
else root.WhaleEngine = api;
})(typeof self !== "undefined" ? self : this);
