/* data/fundamental-live.json for the "Fundamental" tab: market cap / supply (CoinGecko), fees, revenue and
   TVL (DefiLlama) for every coin in data/fundamental.json. The reviewed framework scores stay in that file;
   this script only refreshes numbers. A failed request keeps the previous value of that coin, with its date. */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "data", "fundamental-live.json");
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url) {
  let err = "";
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(30000) }); if (r.ok) return await r.json(); err = "HTTP " + r.status; if (r.status === 400 || r.status === 404) break; } catch (e) { err = e.message; }
    await sleep(2500 * (i + 1));
  }
  throw new Error(err);
}
async function build() {
  const F = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "fundamental.json"), "utf8")); // re-read: the review may change while running
  const ALL = Object.assign({}, F.coins, F.monitor); // monitor = shown in Alts Monitor only, without a framework score
  let S = { coins: {} }; try { S = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch {}
  const errs = [], syms = Object.keys(ALL), at = Date.now();
  try {
    const ids = syms.map(s => ALL[s].src.gecko), rows = await get(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids.join(",")}&price_change_percentage=30d,1y`);
    for (const s of syms) {
      const x = rows.find(r => r.id === ALL[s].src.gecko); if (!x) { errs.push(s + ": tidak ada di CoinGecko"); continue; }
      S.coins[s] = Object.assign({}, S.coins[s], { at, price: x.current_price, mcap: x.market_cap, fdv: x.fully_diluted_valuation, circ: x.circulating_supply, vol: x.total_volume, ath: +(x.ath_change_percentage / 100).toFixed(4), d30: +((x.price_change_percentage_30d_in_currency || 0) / 100).toFixed(4) });
    }
  } catch (e) { errs.push("CoinGecko: " + e.message); }
  await Promise.all(syms.map(async s => {
    const src = ALL[s].src, c = (S.coins[s] = S.coins[s] || {});
    if (src.fees) try {
      const chart = async t => (await get(`https://api.llama.fi/summary/fees/${src.fees}?dataType=${t}`)).totalDataChart || [];
      const [fee, rev] = await Promise.all([chart("dailyFees"), chart("dailyRevenue")]), sum = (a, i, j) => Math.round(a.slice(i, j).reduce((x, y) => x + y[1], 0));
      Object.assign(c, { feeAt: at, fee30: sum(fee, -30), rev30: sum(rev, -30), revPrev: sum(rev, -60, -30), revYear: rev.length >= 330 ? sum(rev, -365) : null });
    } catch (e) { errs.push(s + " fee: " + e.message); }
    if (src.chain) try {
      const t = await get("https://api.llama.fi/v2/historicalChainTvl/" + encodeURIComponent(src.chain)), g = n => (t.length > n ? Math.round(t[t.length - 1 - n].tvl) : null);
      c.tvl = { at, now: g(0), d30: g(30), d90: g(90), y1: g(365) };
    } catch (e) { errs.push(s + " TVL: " + e.message); }
    if (src.protocol) try {
      const v = Math.round(await get("https://api.llama.fi/tvl/" + src.protocol));
      // the light endpoint has no history: fill it once from the heavy one, then keep our own daily points
      if ((c.tvlHist || []).length < 60) try {
        const full = (await get("https://api.llama.fi/protocol/" + src.protocol)).tvl || [];
        c.tvlHist = full.slice(-400).map(x => [new Date(x.date * 1000).toISOString().slice(0, 10), Math.round(x.totalLiquidityUSD)]);
      } catch {}
      const h = (c.tvlHist || []).filter(p => p[0] !== new Date(at).toISOString().slice(0, 10)).concat([[new Date(at).toISOString().slice(0, 10), v]]).slice(-400);
      const ago = n => { const p = h.find(x => at - Date.parse(x[0]) <= (n + 3) * 864e5 && at - Date.parse(x[0]) >= (n - 3) * 864e5); return p ? p[1] : null; };
      c.tvlHist = h; c.tvl = { at, now: v, d30: ago(30), d90: ago(90), y1: ago(365) };
    } catch (e) { errs.push(s + " TVL: " + e.message); }
  }));
  for (const s of Object.keys(S.coins)) if (!ALL[s]) delete S.coins[s];
  S.updated = at; S.errors = errs;
  fs.writeFileSync(OUT, JSON.stringify(S));
  return errs;
}
module.exports = { build };
if (require.main === module) build().then(e => console.log("fundamental:", e.length ? e.join("; ") : "ok"));
