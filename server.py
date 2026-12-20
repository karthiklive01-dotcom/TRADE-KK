"""Local preview server for Trade KK with built-in /api/tts and /api/news endpoints.
Serves static files plus real Telugu/Hindi/English MP3 audio and live RSS news so local testing matches Vercel."""

import datetime
import html
import http.server
import json
import re
import socketserver
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import os

PORT = 8787
ROOT = os.path.dirname(os.path.abspath(__file__))
ALLOWED_LANGS = {"te", "hi", "en"}

RSS_FEEDS = [
    ("https://www.cnbc.com/id/100727362/device/rss/rss.html", "CNBC World", "us"),
    ("https://www.cnbc.com/id/20910258/device/rss/rss.html", "CNBC Economy", "central"),
    ("https://feeds.bbci.co.uk/news/business/rss.xml", "BBC Business", "us"),
    ("https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms", "ET Markets", "india"),
]


def split_chunks(text, max_len=170):
    cleaned = re.sub(r"\s+", " ", text or "").strip()
    if not cleaned:
        return []
    if len(cleaned) <= max_len:
        return [cleaned]
    parts = re.split(r"(?<=[.!?।,;])\s+", cleaned)
    chunks, buf = [], ""
    for part in parts:
        candidate = (buf + " " + part).strip()
        if len(candidate) <= max_len:
            buf = candidate
        else:
            if buf:
                chunks.append(buf)
            buf = part[:max_len]
    if buf:
        chunks.append(buf)
    return chunks[:8]


def clean_text(raw):
    txt = html.unescape(raw or "")
    txt = re.sub(r"<[^>]+>", "", txt)
    return re.sub(r"\s+", " ", txt).strip()


def classify(title, summary, default_cat):
    text = f"{title} {summary}".lower()
    cat = default_cat
    if re.search(r"deal|merger|acquir|acquisition|buyout|stake|joint venture|billion|ipo|partnership|contract|invests", text):
        cat = "deals"
    elif re.search(r"bitcoin|crypto|ethereum|blockchain|token|binance|coinbase", text):
        cat = "crypto"
    elif re.search(r"gold|silver|oil|crude|opec|commodity|gas|copper|bullion", text):
        cat = "commodities"
    elif re.search(r"\bfed\b|federal reserve|rbi|ecb|boj|interest rate|inflation|cpi|pce|central bank|treasury|gdp", text):
        cat = "central"
    elif re.search(r"india|nifty|sensex|nse|bse|rupee|mumbai|sebi|reliance|tata|infosys", text):
        cat = "india"

    sentiment = "neutral"
    if re.search(r"surge|rally|jump|gain|record|boom|soar|beats|growth|bull|upgrade|cuts rate|rises", text):
        sentiment = "bullish"
    elif re.search(r"fall|drop|plunge|slump|fear|tariff|warn|cut|loss|decline|crash|selloff", text):
        sentiment = "bearish"

    tags = []
    for pat, label in [
        (r"gold|bullion", "GOLD"),
        (r"oil|crude|opec", "OIL"),
        (r"bitcoin|btc|crypto", "BTC"),
        (r"nifty|sensex|india", "NIFTY"),
        (r"fed|fomc|powell|rate", "FED"),
        (r"cpi|pce|inflation", "INFLATION"),
        (r"dollar|usd|fx|forex", "USD"),
        (r"ai|chip|nvidia|semiconductor|tech", "TECH"),
        (r"deal|merger|acquir|buyout", "M&A"),
    ]:
        if re.search(pat, text):
            tags.append(label)
    if not tags:
        tags.append(cat.upper())
    return cat, sentiment, tags[:3]


def fetch_rss_articles():
    articles = []
    seen = set()
    for url, source, default_cat in RSS_FEEDS:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "TradeKK-NewsBot/1.0"})
            with urllib.request.urlopen(req, timeout=5) as resp:
                xml_bytes = resp.read()
            root = ET.fromstring(xml_bytes)
            for item in root.findall(".//item")[:5]:
                title = clean_text(item.findtext("title"))
                desc = clean_text(item.findtext("description"))
                link = clean_text(item.findtext("link")) or url
                pub = clean_text(item.findtext("pubDate"))
                if not title or len(title) < 12:
                    continue
                key = title.lower()[:48]
                if key in seen:
                    continue
                seen.add(key)
                cat, sent, tags = classify(title, desc, default_cat)
                articles.append({
                    "id": f"{source}-{abs(hash(title)) % 100000}",
                    "title": title,
                    "summary": (desc[:210] if desc else title),
                    "source": source,
                    "url": link,
                    "timeAgo": pub[:16] if pub else "Today",
                    "category": cat,
                    "sentiment": sent,
                    "tags": tags,
                })
        except Exception:
            continue

    articles.sort(key=lambda a: 0 if a["category"] == "deals" else 1)
    return articles[:12]


class TradeKKHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/tts":
            return self.handle_tts(parsed)
        if parsed.path == "/api/news":
            return self.handle_news()
        return super().do_GET()

    def handle_news(self):
        articles = fetch_rss_articles()
        body = json.dumps({
            "live": len(articles) > 0,
            "updatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "articles": articles,
        }).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def handle_tts(self, parsed):
        qs = urllib.parse.parse_qs(parsed.query)
        lang = (qs.get("lang", ["te"])[0] or "te").lower()[:2]
        text = (qs.get("text", [""])[0] or "").strip()

        if lang not in ALLOWED_LANGS or not text:
            self.send_response(400)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"error":"Invalid lang or empty text"}')
            return

        try:
            audio_parts = []
            for chunk in split_chunks(text):
                q = urllib.parse.quote(chunk)
                url = f"https://translate.google.com/translate_tts?ie=UTF-8&tl={lang}&client=tw-ob&q={q}"
                req = urllib.request.Request(
                    url,
                    headers={
                        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                        "Referer": "https://translate.google.com/",
                    },
                )
                with urllib.request.urlopen(req, timeout=8) as resp:
                    audio_parts.append(resp.read())

            payload = b"".join(audio_parts)
            self.send_response(200)
            self.send_header("Content-Type", "audio/mpeg")
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "public, max-age=86400")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(payload)
        except Exception as exc:
            self.send_response(502)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"error": str(exc)}).encode("utf-8"))

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("", PORT), TradeKKHandler) as httpd:
        print(f"Trade KK preview server running at http://localhost:{PORT} (with /api/tts & /api/news)")
        httpd.serve_forever()
