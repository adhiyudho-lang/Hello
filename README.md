# Adhi Whale Terminal

Dashboard crypto pribadi: https://adhiyudho-lang.github.io/Hello/ (GitHub Pages, gratis, tanpa API key).
Hanya membaca data dan memberi notifikasi. Tidak pernah menempatkan order atau menyimpan kunci apa pun.

| Tab | Isi | File |
|---|---|---|
| Beranda | Fear & Greed, likuidasi, heatmap berdasarkan volume, volatilitas & korelasi BTC | `home.js` |
| Event | Kalender event dari brief harian | `brief.js` |
| ETF analysis | Ringkasan, Arus ETF, Altcoin | `brief.js` |
| Teknikal BTC | Candle harian, zona, skenario | `brief.js` |
| Siklus pasar | Fase BTC, kondisi pasar, seberapa murah, hasil historis per fase | `cycle.js` |
| Fundamental | Skor framework Adhi + angka live | `fund.js` |
| Whale | Posisi & aktivitas whale Hyperliquid | `whale.js`, `hl.js` |

Bersama: `app.js` (harga live, menu, chart), `engine.js` (format angka), `market.js` (semua hitungan, ada tesnya).

## Definisi hitungan

- **Volume harian**: sejak candle harian buka jam **07.00 WIB**, dari satu market dengan volume terbesar per coin.
  Dibanding hari sebelumnya **sampai menit yang sama**. Sebelum jam 08.00 WIB yang tampil adalah hari yang baru tutup.
- **Gerak harian** (volatilitas): rata-rata (tertinggi − terendah) ÷ harga buka per hari.
- **Korelasi & beta**: dari return harian terhadap BTC, candle yang sudah tutup, jendela 30/90/180 hari.
- **Fase siklus**: BTC di atas/bawah rata-rata 200 hari × jarak dari puncak (batas 50%).
- **Kondisi pasar 0–100**: tren BTC 35, coin di atas rata-rata 200 hari 25, arus ETF 20, stablecoin 20. Bobot adalah penilaian, belum diuji.
- **Fundamental**: 7 kriteria berbobot di `data/fundamental.json` (ditinjau manual); kriteria market cap mengikuti harga live.
  Unlock ≥ 10% supply beredar dalam 90 hari = TOLAK.

## Data

| File | Isi | Pembuat |
|---|---|---|
| `data/hl.json` | Whale Hyperliquid | `recorder/hl.cjs`, tiap 90 detik saat perekam berjalan |
| `data/market.json` | Stablecoin (DefiLlama), dominasi (CoinPaprika), riwayat fase (Binance) | `recorder/market.cjs`, tiap jam |
| `data/etf.json` | Arus ETF BTC/ETH/SOL (CoinMarketCap), penerbit BTC (bitbo.io) | `recorder/etf.cjs`, tiap jam |
| `data/fundamental-live.json` | Market cap, supply (CoinGecko), TVL, fee, pendapatan (DefiLlama) | `recorder/fundamental.cjs`, tiap 3 jam |
| `data/brief.json` | Brief harian Senin–Jumat ±07.00 WIB | Routine Claude + `recorder/brief-build.cjs` |

`.github/workflows/recorder.yml` menjalankan `recorder/record.cjs` dalam sesi 5,5 jam yang saling menyambung.
Jadwal GitHub tidak selalu tepat waktu, jadi jeda antar sesi masih bisa terjadi.

**Pantau wallet sendiri**: tab Whale → *Pantau & beri nama*, atau tambah file di `config/hl-watch/`. Ambang di `config/hl.json`.

**Telegram** (opsional): isi secret `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_CHAT_ID`, lalu jalankan workflow **Tes Telegram**.
Jenis notifikasi di `config/notify.json`: whale Hyperliquid dan perubahan rezim BTC.

**Tes**: `node --test tests/*.test.cjs`

Bukan nasihat keuangan.
