// Vercel Serverless Function: /api/news
// Aggregates live international market news & big corporate deals from public RSS feeds,
// classifies category, sentiment, and affected assets, and returns clean JSON.

const RSS_FEEDS = [
  { url: 'https://www.cnbc.com/id/100727362/device/rss/rss.html', source: 'CNBC World', defaultCat: 'us' },
  { url: 'https://www.cnbc.com/id/20910258/device/rss/rss.html', source: 'CNBC Economy', defaultCat: 'central' },
  { url: 'https://feeds.bbci.co.uk/news/business/rss.xml', source: 'BBC Business', defaultCat: 'us' },
  { url: 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms', source: 'ET Markets', defaultCat: 'india' },
];

function decodeXml(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function classify(title, summary, defaultCat) {
  const text = `${title} ${summary}`.toLowerCase();

  let category = defaultCat;
  if (/deal|merger|acquir|acquisition|buyout|stake|joint venture|billion|ipo|partnership|contract|invests/i.test(text)) {
    category = 'deals';
  } else if (/bitcoin|crypto|ethereum|blockchain|token|binance|coinbase/i.test(text)) {
    category = 'crypto';
  } else if (/gold|silver|oil|crude|opec|commodity|gas|copper|bullion/i.test(text)) {
    category = 'commodities';
  } else if (/fed\b|federal reserve|rbi|ecb|boj|interest rate|inflation|cpi|pce|central bank|treasury|gdp/i.test(text)) {
    category = 'central';
  } else if (/india|nifty|sensex|nse|bse|rupee|mumbai|sebi|reliance|tata|infosys/i.test(text)) {
    category = 'india';
  }

  let sentiment = 'neutral';
  if (/surge|rally|jump|gain|record|boom|soar|beats|growth|bull|upgrade|cuts rate|rises/i.test(text)) {
    sentiment = 'bullish';
  } else if (/fall|drop|plunge|slump|fear|tariff|warn|cut|loss|decline|crash|inflation fears|selloff/i.test(text)) {
    sentiment = 'bearish';
  }

  const tags = [];
  if (/gold|bullion/i.test(text)) tags.push('GOLD');
  if (/oil|crude|opec/i.test(text)) tags.push('OIL');
  if (/bitcoin|btc|crypto/i.test(text)) tags.push('BTC');
  if (/nifty|sensex|india/i.test(text)) tags.push('NIFTY');
  if (/fed|fomc|powell|rate/i.test(text)) tags.push('FED');
  if (/cpi|pce|inflation/i.test(text)) tags.push('INFLATION');
  if (/dollar|usd|fx|forex/i.test(text)) tags.push('USD');
  if (/ai|chip|nvidia|semiconductor|tech/i.test(text)) tags.push('TECH');
  if (/deal|merger|acquir|buyout/i.test(text)) tags.push('M&A');
  if (!tags.length) tags.push(category.toUpperCase());

  return { category, sentiment, tags: tags.slice(0, 3) };
}

function timeAgo(dateStr) {
  const ts = Date.parse(dateStr);
  if (Number.isNaN(ts)) return 'Today';
  const mins = Math.max(1, Math.floor((Date.now() - ts) / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function parseRss(xml, feed) {
  const items = [];
  const matches = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
  for (const block of matches.slice(0, 6)) {
    const title = decodeXml((block.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
    const description = decodeXml((block.match(/<description[^>]*>([\s\S]*?)<\/description>/i) || [])[1] || '');
    const link = decodeXml((block.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1] || '');
    const pubDate = decodeXml((block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) || [])[1] || '');
    if (!title || title.length < 12) continue;

    const { category, sentiment, tags } = classify(title, description, feed.defaultCat);
    items.push({
      id: `${feed.source}-${Buffer.from(title).toString('base64').slice(0, 12)}`,
      title,
      summary: description.slice(0, 210) || title,
      source: feed.source,
      url: link || 'https://www.cnbc.com/world/',
      timeAgo: timeAgo(pubDate),
      publishedAt: pubDate,
      category,
      sentiment,
      tags,
    });
  }
  return items;
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    const results = await Promise.allSettled(
      RSS_FEEDS.map(async (feed) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          const r = await fetch(feed.url, {
            signal: controller.signal,
            headers: { 'User-Agent': 'TradeKK-NewsBot/1.0' },
          });
          if (!r.ok) return [];
          const xml = await r.text();
          return parseRss(xml, feed);
        } finally {
          clearTimeout(timer);
        }
      })
    );

    const seen = new Set();
    const articles = [];
    for (const r of results) {
      if (r.status === 'fulfilled') {
        for (const item of r.value) {
          const key = item.title.toLowerCase().slice(0, 48);
          if (!seen.has(key)) {
            seen.add(key);
            articles.push(item);
          }
        }
      }
    }

    // Prioritize big deals & macro first, max 12 items
    articles.sort((a, b) => (a.category === 'deals' ? -1 : b.category === 'deals' ? 1 : 0));

    return res.status(200).json({
      live: articles.length > 0,
      updatedAt: new Date().toISOString(),
      articles: articles.slice(0, 12),
    });
  } catch (err) {
    return res.status(200).json({
      live: false,
      updatedAt: new Date().toISOString(),
      articles: [],
      error: err?.message || 'Feed fetch failed',
    });
  }
}
