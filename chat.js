// Vercel Serverless Function: /api/chat
// Uses Google Gemini API if GEMINI_API_KEY is configured in Vercel Environment Variables.
// Otherwise returns 204 so the frontend seamlessly uses its built-in smart multilingual engine.

const LANG_NAMES = {
  en: 'English',
  te: 'Telugu (తెలుగు)',
  hi: 'Hindi (हिन्दी)',
};

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(204).end();
  }

  try {
    const { message, lang = 'en', newsContext = [], calendarContext = [], history = [] } = req.body || {};
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'Missing message' });
    }

    const langLabel = LANG_NAMES[lang] || 'English';
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

    const newsText = newsContext.length
      ? newsContext.map((n, i) => `${i + 1}. [${n.category}/${n.sentiment}] ${n.title} (${n.source})`).join('\n')
      : 'No live RSS articles attached.';

    const calText = calendarContext.length
      ? calendarContext.join('\n')
      : 'Mon 21 Dec: India 8 Core Industries (5:00 PM IST); Tue 22 Dec: US Consumer Confidence (8:30 PM IST); Wed 23 Dec: US PCE Inflation + GDP (7:00 PM IST, HIGH IMPACT); Thu 24 Dec: US Jobless Claims (7:00 PM IST); Fri 25 Dec: Christmas Holiday.';

    const systemPrompt = [
      `You are KK AI, the smart multilingual market news & trading education assistant for Trade KK (KARTHIK 09).`,
      `CRITICAL RULE: Always reply strictly in ${langLabel}. Keep replies crisp, structured, easy to read aloud by text-to-speech, and under 140 words unless the user asks for more detail.`,
      `Focus on international market news, big corporate M&A deals, Gold (XAU/USD), Bitcoin, USD, Nifty/Bank Nifty, CPI/PCE/NFP/FOMC/RBI impact, and risk awareness.`,
      `Never give guaranteed profit claims or personalized financial advice — add a brief reminder only when relevant.`,
      `\nWeekly Economic Calendar (IST):\n${calText}`,
      `\nLatest International Headlines:\n${newsText}`,
    ].join('\n');

    const contents = [
      ...history.slice(-6).map((h) => ({
        role: h.role === 'user' ? 'user' : 'model',
        parts: [{ text: String(h.text || '') }],
      })),
      { role: 'user', parts: [{ text: message }] },
    ];

    const apiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: {
            temperature: 0.55,
            maxOutputTokens: 360,
          },
        }),
      }
    );

    if (!apiRes.ok) {
      return res.status(204).end();
    }

    const data = await apiRes.json();
    const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!reply) return res.status(204).end();

    return res.status(200).json({ reply, engine: 'gemini' });
  } catch {
    return res.status(204).end();
  }
}
