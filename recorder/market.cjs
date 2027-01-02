/* data/market.json for the "Siklus Pasar" tab: stablecoin supply (DefiLlama), BTC dominance (CoinPaprika),
   BTC peak and what BTC did historically after each cycle phase (Binance daily candles since Aug 2017).
   A failed source keeps its previous values; nothing is estimated. Run: node recorder/market.cjs */
"use strict";
const fs = require("fs");
const path = require("path");
const M = require("../market.js");
const OUT = path.join(__dirname, "..", "data", "market.json");
const FOUT = OUT.replace("market.json", "forecast.json");
// the forecast is made once a week (Saturday 07:00 WIB); a missed or failed run is caught up later
function forecastDue() { let at = 0; try { at = JSON.parse(fs.readFileSync(FOUT, "utf8")).at || 0; } catch {} return at < M.weekStart(Date.now()); }
async function get(url) {
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(30000) }); if (r.ok) return await r.json(); } catch {}
    await new Promise(r => setTimeout(r, 1500 * (i + 1)));
  }
  throw new Error("gagal " + url.split("?")[0]);
}
async function btcDaily() {
  const out = []; let from = Date.UTC(2017, 7, 17);
  for (let i = 0; i < 12; i++) {
    const k = await get(`https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=1000&startTime=${from}`);
    if (!k.length) break;
    out.push(...k.map(x => ({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[7] })));
    if (k.length < 1000) break;
    from = +k[k.length - 1][0] + M.D;
  }
  return M.closedDays(out, Date.now());
}
async function build() {
  let S = {}; try { S = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch {}
  const errs = [], step = async (name, fn) => { try { await fn(); } catch (e) { errs.push(name + ": " + e.message); } };
  await Promise.all([
    step("stablecoin", async () => {
      const d = (await get("https://stablecoins.llama.fi/stablecoincharts/all")).map(x => ({ t: +x.date * 1000, v: Object.values(x.totalCirculatingUSD).reduce((a, b) => a + b, 0) })), n = d.length - 1;
      if (n < 370) throw new Error("data kurang");
      const g = k => +(d[n].v / d[n - k].v - 1).toFixed(5);
      S.stable = { at: d[n].t, now: Math.round(d[n].v), d30: g(30), d90: g(90), d365: g(365), series: d.slice(-365).filter((_, i) => i % 7 === 0).map(x => [x.t, Math.round(x.v / 1e6)]) };
    }),
    step("dominance", async () => { const g = await get("https://api.coinpaprika.com/v1/global"); S.dominance = { at: Date.now(), pct: g.bitcoin_dominance_percentage, mcap: g.market_cap_usd }; }),
    // BTC closes since August 2011 (Bitstamp; Binance only starts in 2017) for the same-date comparison and the forecast
    step("sameDate", async () => {
      const px = new Map(), D = 86400, starts = []; for (let t = Date.UTC(2011, 7, 18) / 1000; t < Date.now() / 1000; t += 1000 * D) starts.push(t);
      for (const a of await Promise.all(starts.map(t => get(`https://www.bitstamp.net/api/v2/ohlc/btcusd/?step=86400&limit=1000&start=${t}`)))) for (const x of a.data.ohlc) px.set(new Date(x.timestamp * 1000).toISOString().slice(0, 10), +x.close);
      const r = M.sameDate(px, [...px.keys()].sort().pop()); if (!r || r.old.length < 3) throw new Error("riwayat kurang");
      S.yearPairs = r.pairs; delete r.pairs;
      S.sameDate = Object.assign({ at: Date.now() }, r);
      if (!forecastDue()) return;
      const f = M.forecast(px); if (f) fs.writeFileSync(FOUT, JSON.stringify(Object.assign({ at: Date.now() }, f))); else throw new Error("prediksi: riwayat kurang");
    }),
    // open interest per BTC option expiry (Deribit), in USD
    step("options", async () => {
      const r = (await get("https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option")).result, by = {}, MON = "JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC";
      for (const x of r) { const m = /^BTC-(\d+)([A-Z]{3})(\d\d)-/.exec(x.instrument_name); if (!m) continue; const d = `20${m[3]}-${String(MON.indexOf(m[2]) / 3 + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`; by[d] = (by[d] || 0) + x.open_interest * x.underlying_price; }
      for (const d in by) by[d] = Math.round(by[d]);
      if (Object.keys(by).length < 4) throw new Error("data kurang");
      S.options = { at: Date.now(), by };
    }),
    step("btc", async () => {
      const cs = await btcDaily(); if (cs.length < 1000) throw new Error("candle kurang");
      const top = cs.reduce((a, c) => (c.h > a.h ? c : a));
      S.btc = { at: Date.now(), from: cs[0].t, days: cs.length, ath: top.h, athAt: top.t, history: M.phaseHistory(cs) };
      S.cycle = M.cycles(cs); S.tech = M.emaSet(cs); S.wave = M.elliott(cs);
      S.regime = M.regime(cs, Date.now()) || S.regime;
    })
  ]);
  S.updated = Date.now(); S.errors = errs;
  fs.writeFileSync(OUT, JSON.stringify(S));
  return { S, errs };
}
module.exports = { build, btcDaily, forecastDue };
if (require.main === module) build().then(({ S, errs }) => { console.log("market:", errs.length ? errs.join("; ") : "ok", S.regime && S.regime.state); });
