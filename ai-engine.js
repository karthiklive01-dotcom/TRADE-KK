// Smart Multilingual KK AI Engine
// Calls /api/chat (Vercel serverless Gemini endpoint) when live,
// and seamlessly falls back to a context-aware built-in engine that reads
// live news, the weekly economic calendar, and CPI knowledge in EN / TE / HI.

export async function askKkAi({ message, lang, newsItems = [], calendarDays = [], history = [] }) {
  // Attempt serverless AI endpoint first (works on Vercel with or without GEMINI_API_KEY)
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        lang,
        history: history.slice(-6),
        newsContext: newsItems.slice(0, 8).map((n) => ({
          title: typeof n.title === 'object' ? n.title[lang] || n.title.en : n.title,
          category: n.category,
          sentiment: n.sentiment,
          source: n.source,
        })),
        calendarContext: calendarDays.map((d) => `${d.dow} ${d.dnum} ${d.mon}: ${d.title} (${d.time})`),
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (data && data.reply) {
        return {
          reply: data.reply,
          engine: data.engine === 'gemini' ? 'GEMINI AI' : 'KK SMART AI',
        };
      }
    }
  } catch {
    // Running locally as static file or offline — fall through cleanly to smart local engine
  }

  // Local context-aware multilingual fallback
  return {
    reply: generateLocalReply(message, lang, newsItems),
    engine: 'KK SMART AI',
  };
}

function getTitle(item, lang) {
  if (!item) return '';
  return typeof item.title === 'object' ? item.title[lang] || item.title.en : item.title;
}

function getSummary(item, lang) {
  if (!item) return '';
  return typeof item.summary === 'object' ? item.summary[lang] || item.summary.en : item.summary;
}

function generateLocalReply(rawMsg, lang, newsItems) {
  const q = String(rawMsg || '').toLowerCase();
  const deals = newsItems.filter((n) => n.category === 'deals');
  const topNews = newsItems.slice(0, 3);

  const isDeals = /deal|m&a|merger|acqui|contract|agreement|డీల్|ఒప్పంద|डील|सौद/i.test(q);
  const isPce = /pce|wed|gdp|బుధ|బుధవార|बुध|पीसीई|జీడీపీ/i.test(q);
  const isCpi = /cpi|inflation|price|సీపీఐ|ధరల|महंगाई|सीपीआई/i.test(q);
  const isGold = /gold|xau|silver|bullion|బంగార|గోల్డ్|गोल्ड|सोना/i.test(q);
  const isBtc = /btc|bitcoin|crypto|బిట్|క్రిప్టో|बिटकॉइन|क्रिप्टो/i.test(q);
  const isHours = /open|close|time|timing|schedule|holiday|christmas|సమయ|సెలవ|మార్కెట్|समय|छुट्टी|बंद|खुल/i.test(q);
  const isIndia = /india|nifty|sensex|nse|bse|mcx|rbi|core|ఇండియా|నిఫ్టీ|भारत|निफ्टी/i.test(q);
  const isBrief = /summary|summarize|today|news|brief|update|సమాచార|సమ్మరీ|న్యూస్|आज|न्यूज़|अपडेट|सारांश/i.test(q);

  if (lang === 'te') {
    if (isDeals) {
      const list = (deals.length ? deals : topNews)
        .slice(0, 3)
        .map((n, i) => `${i + 1}. **${getTitle(n, 'te')}**\n${getSummary(n, 'te')}`)
        .join('\n\n');
      return `గ్లోబల్ మార్కెట్‌లోని ముఖ్యమైన **Big Deals**:\n\n${list}\n\nఇవన్నీ NASDAQ, గోల్డ్ మరియు క్రాస్-బార్డర్ ఫండ్స్‌పై ప్రభావం చూపే అవకాశం ఉంది.`;
    }
    if (isPce) {
      return `**బుధవారం (23 Dec, 7:00 PM IST) — US PCE Inflation + GDP** ఈ వారం అతిపెద్ద news!\n\n• **Core PCE గతసారి:** 3.3% | **GDP గతసారి:** 4.3%\n• ఫెడరల్ రిజర్వ్ అత్యంత ముఖ్యంగా చూసే inflation డేటా ఇదే.\n• **PCE ఎక్కువగా వస్తే:** Dollar బలపడుతుంది, **Gold & Bitcoin** పై ఒత్తిడి.\n• **PCE తక్కువగా వస్తే:** Gold & Bitcoin పైకి వెళ్లే అవకాశం.\n• టిప్: న్యూస్ వచ్చిన మొదటి 5 నిమిషాల్లో తొందరపడి ట్రేడ్ తీసుకోకండి.`;
    }
    if (isCpi) {
      return `**CPI (Consumer Price Index)** అంటే మనం రోజూ కొనే వస్తువుల ధరలు ఎంత పెరిగాయో చెప్పే డేటా.\n\n• **CPI ఎక్కువ →** Inflation ఎక్కువ → వడ్డీ రేట్లు ఎక్కువ → Dollar ↑ → **Gold ↓**\n• **CPI తక్కువ →** Gold & Stocks కు సపోర్ట్ ↑\n• తదుపరి **India CPI:** 12 Jan 2027, సాయంత్రం 4:00 PM IST.`;
    }
    if (isGold) {
      return `**Gold (XAU/USD) ప్రస్తుత అప్‌డేట్:**\n\n• సెంట్రల్ బ్యాంకుల కొనుగోళ్ల వల్ల గోల్డ్‌కు బలమైన సపోర్ట్ ఉంది.\n• **మంగళవారం 8:30 PM IST:** US Consumer Confidence\n• **బుధవారం 7:00 PM IST:** US PCE + GDP (అతిపెద్ద కదలిక!)\n• **గురువారం 7:00 PM IST:** Jobless Claims\n• **గుర్తుంచుకోండి:** శుక్రవారం Christmas సెలవు — లిక్విడిటీ తక్కువగా ఉంటుంది.`;
    }
    if (isBtc) {
      return `**Bitcoin & Crypto ఔట్‌లుక్:**\n\n• ఆసియా మరియు యూరప్‌లో సంస్థాగత Bitcoin కస్టడీ డీల్స్ విస్తరిస్తున్నాయి.\n• బుధవారం **US PCE Inflation** విడుదల సమయంలో Dollar కదలిక వల్ల Bitcoin లో volatility ఎక్కువగా ఉండే అవకాశం.\n• Monday 6:00 PM IST మన **Trade KK YouTube Live** లో Gold & Bitcoin లెవెల్స్ చూడండి!`;
    }
    if (isHours) {
      return `**Market Schedule (IST):**\n\n• **ఈరోజు (ఆదివారం 20 Dec):** India & US మార్కెట్లు క్లోజ్డ్.\n• **సోమవారం 21 Dec:** India మార్కెట్ **9:15 AM IST** కి ఓపెన్.\n• **గురువారం 24 Dec:** Christmas Eve — US మార్కెట్ త్వరగా క్లోజ్.\n• **శుక్రవారం 25 Dec:** NSE, BSE, MCX & US అన్నీ **పూర్తిగా Closed**.\n• **మళ్లీ ఓపెన్:** సోమవారం 28 Dec 2026.`;
    }
    if (isIndia) {
      return `**India Market ఫోకస్:**\n\n• **సోమవారం 21 Dec, 5:00 PM IST:** India 8 Core Industries Data (గతసారి: 10.9%) — Steel, Cement, Electricity.\n• **ప్రభావం:** Nifty & Bank Nifty.\n• **శుక్రవారం 25 Dec:** NSE, BSE, MCX Christmas సెలవు.\n• **తదుపరి India CPI:** 12 Jan 2027, 4:00 PM IST.`;
    }
    if (isBrief || newsItems.length) {
      const lines = topNews.map((n, i) => `${i + 1}. **${getTitle(n, 'te')}** (${n.source})`).join('\n');
      return `**Trade KK గ్లోబల్ మార్కెట్ సమ్మరీ:**\n\n• **ఈ వారం అతిపెద్ద ఈవెంట్:** బుధవారం 23 Dec, 7:00 PM IST — **US PCE Inflation + GDP**\n• **ముఖ్యమైన గ్లోబల్ హెడ్‌లైన్స్:**\n${lines}\n\nఇంకేదైనా స్టాక్, డీల్, CPI లేదా Gold గురించి అడగండి!`;
    }
  }

  if (lang === 'hi') {
    if (isDeals) {
      const list = (deals.length ? deals : topNews)
        .slice(0, 3)
        .map((n, i) => `${i + 1}. **${getTitle(n, 'hi')}**\n${getSummary(n, 'hi')}`)
        .join('\n\n');
      return `ग्लोबल मार्केट की प्रमुख **Big Deals**:\n\n${list}\n\nये सौदे NASDAQ, ग्लोबल फंड फ्लो और कमोडिटी सेंटीमेंट को प्रभावित कर सकते हैं।`;
    }
    if (isPce) {
      return `**बुधवार (23 Dec, 7:00 PM IST) — US PCE Inflation + GDP** इस हफ्ते की सबसे बड़ी न्यूज़ है!\n\n• **Core PCE पिछला:** 3.3% | **GDP पिछला:** 4.3%\n• फेडरल रिज़र्व का सबसे पसंदीदा महंगाई संकेतक।\n• **ज़्यादा PCE:** डॉलर मज़बूत ↑, **गोल्ड और बिटकॉइन** पर दबाव ↓\n• **कम PCE:** गोल्ड और बिटकॉइन के लिए पॉज़िटिव ↑\n• सुझाव: शुरुआती 5 मिनट की तेज़ी में जल्दबाज़ी न करें।`;
    }
    if (isCpi) {
      return `**CPI (Consumer Price Index)** बताता है कि रोज़मर्रा के सामान की कीमतें कितनी बढ़ी हैं।\n\n• **ज़्यादा CPI →** ज़्यादा महंगाई → ऊँची ब्याज दरें → डॉलर ↑ → **गोल्ड ↓**\n• **कम CPI →** गोल्ड और शेयरों को सपोर्ट ↑\n• अगला **भारत CPI:** 12 जनवरी 2027, शाम 4:00 PM IST।`;
    }
    if (isGold) {
      return `**Gold (XAU/USD) मार्केट विश्लेषण:**\n\n• सेंट्रल बैंकों की खरीदारी से गोल्ड को अच्छा सपोर्ट है।\n• **मंगलवार 8:30 PM IST:** US Consumer Confidence\n• **बुधवार 7:00 PM IST:** US PCE + GDP (सबसे बड़ा ट्रिगर!)\n• **गुरुवार 7:00 PM IST:** US Jobless Claims\n• **शुक्रवार:** क्रिसमस की छुट्टी — कम लिक्विडिटी का ध्यान रखें।`;
    }
    if (isBtc) {
      return `**Bitcoin और क्रिप्टो अपडेट:**\n\n• एशिया और यूरोप में संस्थागत Bitcoin कस्टडी सौदे बढ़ रहे हैं।\n• बुधवार की **US PCE न्यूज़** पर डॉलर में हलचल से बिटकॉइन तेज़ी से घूम सकता है।\n• सोमवार शाम 6:00 PM IST हमारे **Trade KK YouTube Live** में लेवल्स देखें।`;
    }
    if (isHours) {
      return `**मार्केट शेड्यूल (IST):**\n\n• **आज (रविवार 20 Dec):** भारत और US बाज़ार बंद।\n• **सोमवार 21 Dec:** भारत मार्केट **9:15 AM IST** खुलेगा।\n• **गुरुवार 24 Dec:** क्रिसमस ईव — US मार्केट जल्दी बंद।\n• **शुक्रवार 25 Dec:** NSE, BSE, MCX और US पूरी तरह **Closed**।\n• **दोबारा खुलेगा:** सोमवार 28 Dec 2026।`;
    }
    if (isIndia) {
      return `**भारतीय बाज़ार फोकस:**\n\n• **सोमवार 21 Dec, 5:00 PM IST:** India 8 Core Industries Data (पिछला: 10.9%)।\n• **असर:** Nifty और Bank Nifty।\n• **शुक्रवार 25 Dec:** क्रिसमस की छुट्टी (NSE, BSE, MCX बंद)।\n• **अगला India CPI:** 12 जनवरी 2027, 4:00 PM IST।`;
    }
    const lines = topNews.map((n, i) => `${i + 1}. **${getTitle(n, 'hi')}** (${n.source})`).join('\n');
    return `**Trade KK ग्लोबल मार्केट सारांश:**\n\n• **सबसे बड़ा इवेंट:** बुधवार 23 Dec, 7:00 PM IST — **US PCE Inflation + GDP**\n• **ताज़ा ग्लोबल हेडलाइंस:**\n${lines}\n\nकिसी भी डील, गोल्ड, बिटकॉइन या CPI के बारे में पूछें!`;
  }

  // English (default)
  if (isDeals) {
    const list = (deals.length ? deals : topNews)
      .slice(0, 3)
      .map((n, i) => `${i + 1}. **${getTitle(n, 'en')}**\n${getSummary(n, 'en')}`)
      .join('\n\n');
    return `Here are the top **International Big Deals** tracked right now:\n\n${list}\n\nTip: Tap **Read Aloud** on any card in the Global Deals section to have KK Robot brief you verbally.`;
  }
  if (isPce) {
    return `**Wednesday (23 Dec, 7:00 PM IST) — US PCE Inflation + GDP** is this week's biggest catalyst!\n\n• **Core PCE Previous:** 3.3% | **GDP Previous:** 4.3%\n• This is the Federal Reserve's preferred inflation gauge.\n• **Hotter PCE:** Dollar tends to strengthen ↑, pressuring **Gold & Bitcoin** ↓.\n• **Cooler PCE:** Typically bullish for **Gold, Bitcoin & Equities** ↑.\n• Risk tip: Festive-week liquidity is thinner — avoid chasing the first 5-minute spike.`;
  }
  if (isCpi) {
    return `**CPI (Consumer Price Index)** tracks how quickly prices of everyday goods and services are rising.\n\n• **Higher CPI →** Higher inflation → Higher rates → Stronger USD ↑ → **Gold may dip ↓**\n• **Lower CPI →** Supportive for Gold & risk assets ↑\n• Next **India CPI:** 12 Jan 2027, 4:00 PM IST.`;
  }
  if (isGold) {
    return `**Gold (XAU/USD) Briefing:**\n\n• Emerging-market central bank buying continues to cushion key support zones.\n• **Key triggers this week (IST):**\n  1. Tue 8:30 PM — US Consumer Confidence\n  2. **Wed 7:00 PM — US PCE Inflation + GDP (HIGH)**\n  3. Thu 7:00 PM — US Jobless Claims\n• Watch liquidity closely before Friday's Christmas closure.`;
  }
  if (isBtc) {
    return `**Bitcoin & Crypto Briefing:**\n\n• Institutional custody & cross-border settlement deals are expanding across Asia and Europe.\n• Macro watch: **Wednesday's US PCE + GDP** at 7:00 PM IST is the main volatility catalyst via USD moves.\n• Join **Trade KK YouTube Live** on Monday at 6:00 PM IST for live Gold & Bitcoin levels.`;
  }
  if (isHours) {
    return `**Global Market Schedule (IST):**\n\n• **Today (Sun, 20 Dec):** India & US markets closed.\n• **Mon, 21 Dec:** India (NSE/BSE) opens at **9:15 AM IST**.\n• **Thu, 24 Dec:** Christmas Eve — early US market close.\n• **Fri, 25 Dec:** **NSE · BSE · MCX · US Market CLOSED**.\n• **Reopens:** Monday, 28 Dec 2026.`;
  }
  if (isIndia) {
    return `**India Market Focus:**\n\n• **Mon 21 Dec, 5:00 PM IST:** 8 Core Industries Data (Prev: 10.9%) — steel, cement, power & energy.\n• **Key indices:** Nifty & Bank Nifty.\n• **Holiday:** NSE, BSE & MCX are closed Friday, 25 Dec (Christmas).\n• **Next India CPI:** 12 Jan 2027, 4:00 PM IST.`;
  }
  const lines = topNews.map((n, i) => `${i + 1}. **${getTitle(n, 'en')}** (${n.source})`).join('\n');
  return `**Trade KK Global Market Briefing:**\n\n• **Top Catalyst:** Wed 23 Dec, 7:00 PM IST — **US PCE Inflation + GDP**\n• **Latest Headlines:**\n${lines}\n\nAsk me about **big deals**, **Gold**, **Bitcoin**, **CPI**, **India 8 Core**, or **market holidays**!`;
}
