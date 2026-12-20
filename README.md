# Trade KK — KARTHIK 09 (Live Charts, Global Deals & Multilingual AI Robot)

Modern obsidian-glass trading portal featuring real-time TradingView market graphs, auto-updating global market & M&A deals radar, weekly economic calendar (IST), CPI guide, speaking **KK Robot** (EN / తెలుగు / हिन्दी), and smart **KK AI** chatbot.

## Key Features
- **Real-Time Live Market Graph**: Interactive TradingView candlestick chart for Gold (`XAU/USD`), Bitcoin (`BTC/USDT`), Nasdaq 100, S&P 500, USD/INR, Crude Oil, India ETF (`INDA`), and Silver with `15m / 1H / 4H / 1D / 1W` timeframes.
- **Live Ticker Tape**: Continuous real-time prices across global markets.
- **Auto-Updating International News**: `/api/news` polls live RSS feeds (CNBC World, CNBC Economy, BBC Business, ET Markets) and auto-refreshes every 5 minutes (plus instantly when you reopen the tab or tap **Refresh**).
- **Neural Telugu / Hindi / English Voice**: `/api/tts` returns real MP3 audio so Telugu works on Windows, macOS, Android, and iOS even without a local voice pack.
- **Smart Multilingual KK AI Chatbot**: Context-aware market assistant with voice input & spoken replies; auto-upgrades to Google Gemini when `GEMINI_API_KEY` is added in Vercel.

## Deploy to Vercel (Free + Custom Domain like `traderkk.com`)
1. Go to **github.com/new**, create a repo named `trade-kk`, and upload all files from this folder (or push with Git once installed).
2. Go to **vercel.com/new** → import your `trade-kk` repository → click **Deploy** (zero build command needed).
3. *(Optional)* In **Vercel → Project Settings → Environment Variables**, add `GEMINI_API_KEY` to enable full Gemini AI reasoning inside KK AI.
4. *(Custom Domain)* In **Vercel → Project Settings → Domains**, add your domain (e.g. `traderkk.com` or `www.traderkk.com`) and copy the DNS A/CNAME records to your domain registrar.

## Local Preview
```bash
python server.py
```
Open `http://localhost:8787` (serves static UI + live `/api/news` + `/api/tts` Telugu/Hindi/English audio).
