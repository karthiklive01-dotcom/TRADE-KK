// Vercel Serverless Function: /api/tts
// Returns real neural-quality MP3 audio for Telugu (te), Hindi (hi), and English (en).
// Solves missing OS/browser Telugu voice packs on Windows, macOS, and mobile.

const ALLOWED_LANGS = new Set(['te', 'hi', 'en']);

function splitChunks(text, maxLen = 170) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  const parts = cleaned.split(/(?<=[.!?।,;])\s+/);
  const chunks = [];
  let buf = '';

  for (const part of parts) {
    if ((buf + ' ' + part).trim().length <= maxLen) {
      buf = (buf + ' ' + part).trim();
    } else {
      if (buf) chunks.push(buf);
      if (part.length <= maxLen) {
        buf = part;
      } else {
        // Hard wrap long single clause on word boundary
        const words = part.split(' ');
        buf = '';
        for (const w of words) {
          if ((buf + ' ' + w).trim().length <= maxLen) {
            buf = (buf + ' ' + w).trim();
          } else {
            if (buf) chunks.push(buf);
            buf = w.slice(0, maxLen);
          }
        }
      }
    }
  }
  if (buf) chunks.push(buf);
  return chunks.slice(0, 8);
}

async function fetchChunkMp3(lang, chunk) {
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(lang)}&client=tw-ob&q=${encodeURIComponent(chunk)}`;
  const r = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      Referer: 'https://translate.google.com/',
    },
  });
  if (!r.ok) throw new Error(`TTS upstream ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();

  const lang = String(req.query?.lang || 'te').toLowerCase().slice(0, 2);
  const text = String(req.query?.text || '').trim();

  if (!ALLOWED_LANGS.has(lang)) {
    return res.status(400).json({ error: 'Unsupported language. Use en, te, or hi.' });
  }
  if (!text) {
    return res.status(400).json({ error: 'Missing text parameter.' });
  }

  try {
    const chunks = splitChunks(text);
    const buffers = [];
    for (const chunk of chunks) {
      buffers.push(await fetchChunkMp3(lang, chunk));
    }
    const audio = Buffer.concat(buffers);

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', audio.length);
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
    return res.status(200).send(audio);
  } catch (err) {
    return res.status(502).json({ error: err?.message || 'TTS generation failed' });
  }
}
