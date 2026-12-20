// Bulletproof Multilingual Speech Engine (TTS + STT)
// Uses /api/tts MP3 audio (works for Telugu on EVERY OS/browser even without a te-IN voice pack),
// with automatic chunk preloading, real progress tracking, instant pause/resume,
// and clean fallback to native Web Speech API (ONLY when a true matching voice exists!).

const LANG_CODES = {
  en: ['en-IN', 'en-US', 'en-GB'],
  te: ['te-IN', 'te'],
  hi: ['hi-IN', 'hi'],
};

let activeAudio = null;
let audioQueue = [];
let audioChunkIndex = 0;
let audioTotalChars = 1;
let audioDoneChars = 0;
let progressTimer = null;
let isPaused = false;
let sessionId = 0;
let voicesCache = [];
let callbacksRef = {};

function loadVoices() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const list = window.speechSynthesis.getVoices();
  if (list && list.length) voicesCache = list;
  return voicesCache;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  loadVoices();
  window.speechSynthesis.onvoiceschanged = loadVoices;
}

export function pickVoice(lang = 'en') {
  const voices = loadVoices();
  if (!voices.length) return { voice: null, exact: false };
  const targets = LANG_CODES[lang] || LANG_CODES.en;

  for (const code of targets) {
    const exact = voices.find((v) => v.lang.toLowerCase() === code.toLowerCase());
    if (exact) return { voice: exact, exact: true };
  }
  const prefix = targets[0].split('-')[0].toLowerCase();
  const partial = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
  if (partial) return { voice: partial, exact: true };

  // Never assign an English voice to Telugu/Hindi Unicode text!
  if (lang !== 'en') return { voice: null, exact: false };

  const fallback =
    voices.find((v) => v.lang.toLowerCase().startsWith('en-in')) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
    voices[0];
  return { voice: fallback, exact: false };
}

function splitSpeechChunks(text, maxLen = 165) {
  const cleaned = String(text || '')
    .replace(/\*\*/g, '')
    .replace(/[•◆↗]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  const parts = cleaned.split(/(?<=[.!?।])\s+/);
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
        const subParts = part.split(/,\s+/);
        buf = '';
        for (const sp of subParts) {
          if ((buf + ', ' + sp).trim().length <= maxLen) {
            buf = buf ? `${buf}, ${sp}` : sp;
          } else {
            if (buf) chunks.push(buf);
            buf = sp.slice(0, maxLen);
          }
        }
      }
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

export function stopSpeaking() {
  sessionId += 1;
  if (progressTimer) {
    clearInterval(progressTimer);
    progressTimer = null;
  }
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.removeAttribute('src');
      activeAudio.load();
    } catch {}
    activeAudio = null;
  }
  audioQueue = [];
  audioChunkIndex = 0;
  isPaused = false;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function pauseSpeaking() {
  if (activeAudio && !activeAudio.paused) {
    activeAudio.pause();
    isPaused = true;
    return true;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
    window.speechSynthesis.pause();
    isPaused = true;
    return true;
  }
  return false;
}

export function resumeSpeaking() {
  if (activeAudio && activeAudio.paused && isPaused) {
    activeAudio.play().catch(() => {});
    isPaused = false;
    return true;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.paused) {
    window.speechSynthesis.resume();
    isPaused = false;
    return true;
  }
  return false;
}

export function getSpeechState() {
  const audioPlaying = activeAudio && !activeAudio.paused;
  const synthPlaying = typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking;
  return { speaking: Boolean(audioPlaying || synthPlaying), paused: isPaused };
}

function buildApiTtsUrl(lang, chunk) {
  return `/api/tts?lang=${encodeURIComponent(lang)}&text=${encodeURIComponent(chunk)}`;
}

function buildDirectTtsUrl(lang, chunk) {
  return `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(lang)}&client=tw-ob&q=${encodeURIComponent(chunk)}`;
}

function playCloudAudioQueue(chunks, lang, mySession, callbacks) {
  audioQueue = chunks;
  audioChunkIndex = 0;
  audioTotalChars = Math.max(1, chunks.reduce((sum, c) => sum + c.length, 0));
  audioDoneChars = 0;
  callbacksRef = callbacks;

  const charsPerSec = lang === 'en' ? 14 : 10;
  const totalEstSec = Math.max(3, Math.ceil(audioTotalChars / charsPerSec));
  const startedAt = Date.now();
  let useDirect = false;

  if (callbacks.onStart) {
    callbacks.onStart({ hasNativeVoice: true, voiceName: `KK Neural (${lang.toUpperCase()})` });
  }

  function startNextChunk() {
    if (mySession !== sessionId) return;
    if (audioChunkIndex >= audioQueue.length) {
      if (progressTimer) {
        clearInterval(progressTimer);
        progressTimer = null;
      }
      if (callbacks.onProgress) callbacks.onProgress(100, totalEstSec, totalEstSec);
      activeAudio = null;
      if (callbacks.onEnd) callbacks.onEnd();
      return;
    }

    const chunk = audioQueue[audioChunkIndex];
    const url = useDirect ? buildDirectTtsUrl(lang, chunk) : buildApiTtsUrl(lang, chunk);
    const audio = new Audio();
    audio.referrerPolicy = 'no-referrer';
    audio.preload = 'auto';
    audio.src = url;
    activeAudio = audio;

    // Preload next chunk in background for seamless flow
    if (audioChunkIndex + 1 < audioQueue.length) {
      const nextChunk = audioQueue[audioChunkIndex + 1];
      const nextUrl = useDirect ? buildDirectTtsUrl(lang, nextChunk) : buildApiTtsUrl(lang, nextChunk);
      const preload = new Audio();
      preload.referrerPolicy = 'no-referrer';
      preload.preload = 'auto';
      preload.src = nextUrl;
    }

    if (progressTimer) clearInterval(progressTimer);
    progressTimer = setInterval(() => {
      if (mySession !== sessionId || isPaused) return;
      const chunkDur = audio.duration && isFinite(audio.duration) ? audio.duration : Math.max(1, chunk.length / charsPerSec);
      const chunkFrac = Math.min(1, (audio.currentTime || 0) / chunkDur);
      const done = audioDoneChars + chunk.length * chunkFrac;
      const pct = Math.min(99, (done / audioTotalChars) * 100);
      const elapsedSec = Math.floor((Date.now() - startedAt) / 1000);
      if (callbacks.onProgress) callbacks.onProgress(pct, Math.min(elapsedSec, totalEstSec), totalEstSec);
    }, 180);

    audio.onended = () => {
      if (mySession !== sessionId) return;
      audioDoneChars += chunk.length;
      audioChunkIndex += 1;
      startNextChunk();
    };

    audio.onerror = () => {
      if (mySession !== sessionId) return;
      if (!useDirect) {
        // Retry via direct public TTS audio stream if /api/tts isn't running
        useDirect = true;
        startNextChunk();
        return;
      }
      // Last resort: native Web Speech API if available
      if (progressTimer) {
        clearInterval(progressTimer);
        progressTimer = null;
      }
      activeAudio = null;
      playNativeSpeech(chunks.slice(audioChunkIndex).join(' '), lang, mySession, callbacks);
    };

    audio.play().catch((err) => {
      if (mySession !== sessionId) return;
      // Retry via direct or native if playback blocked/failed
      if (err && err.name === 'NotAllowedError') {
        if (callbacks.onEnd) callbacks.onEnd();
        return;
      }
      if (!useDirect) {
        useDirect = true;
        startNextChunk();
      } else {
        playNativeSpeech(chunks.slice(audioChunkIndex).join(' '), lang, mySession, callbacks);
      }
    });
  }

  startNextChunk();
}

function playNativeSpeech(cleanText, lang, mySession, { onStart, onProgress, onEnd, onError } = {}) {
  if (!('speechSynthesis' in window)) {
    if (onStart) onStart({ hasNativeVoice: false, voiceName: 'Text mode' });
    if (onEnd) onEnd();
    return;
  }

  const { voice, exact } = pickVoice(lang);
  if (!exact && lang !== 'en') {
    // Truly no Telugu/Hindi voice installed — show clean text progress without silent failure
    if (onStart) onStart({ hasNativeVoice: false, voiceName: 'Text mode' });
    const estMs = Math.max(4000, (cleanText.length / 10) * 1000);
    const startTime = Date.now();
    progressTimer = setInterval(() => {
      if (mySession !== sessionId || isPaused) return;
      const pct = Math.min(100, ((Date.now() - startTime) / estMs) * 100);
      if (onProgress) onProgress(pct, Math.floor((Date.now() - startTime) / 1000), Math.ceil(estMs / 1000));
      if (pct >= 100) {
        clearInterval(progressTimer);
        progressTimer = null;
        if (onEnd) onEnd();
      }
    }, 200);
    return;
  }

  const charsPerSec = lang === 'en' ? 14 : 10;
  const estMs = Math.max(3500, (cleanText.length / charsPerSec) * 1000);
  const startTime = Date.now();

  const utter = new SpeechSynthesisUtterance(cleanText);
  utter.lang = (LANG_CODES[lang] || LANG_CODES.en)[0];
  if (voice) utter.voice = voice;
  utter.rate = lang === 'en' ? 0.98 : 0.94;
  utter.pitch = 1.02;

  utter.onstart = () => {
    if (mySession !== sessionId) return;
    if (onStart) onStart({ hasNativeVoice: true, voiceName: voice ? voice.name : utter.lang });
    progressTimer = setInterval(() => {
      if (mySession !== sessionId || isPaused) return;
      const elapsed = Date.now() - startTime;
      const pct = Math.min(97, (elapsed / estMs) * 100);
      if (onProgress) onProgress(pct, Math.floor(elapsed / 1000), Math.ceil(estMs / 1000));
    }, 200);
  };

  utter.onend = () => {
    if (mySession !== sessionId) return;
    if (progressTimer) {
      clearInterval(progressTimer);
      progressTimer = null;
    }
    if (onProgress) onProgress(100, Math.ceil(estMs / 1000), Math.ceil(estMs / 1000));
    if (onEnd) onEnd();
  };

  utter.onerror = (e) => {
    if (mySession !== sessionId) return;
    if (progressTimer) {
      clearInterval(progressTimer);
      progressTimer = null;
    }
    if (e.error === 'interrupted' || e.error === 'canceled') return;
    if (onError) onError(e);
    if (onEnd) onEnd();
  };

  window.speechSynthesis.speak(utter);
}

export function speakText(text, lang = 'en', callbacks = {}) {
  stopSpeaking();
  const mySession = sessionId;
  const chunks = splitSpeechChunks(text, 165);
  if (!chunks.length) {
    if (callbacks.onEnd) callbacks.onEnd();
    return;
  }

  // Always use real cloud MP3 audio for Telugu (and Hindi when no native voice),
  // so it sounds natural and works reliably on EVERY Windows/Mac/Android/iOS browser!
  const { exact } = pickVoice(lang);
  if (lang === 'te' || (lang === 'hi' && !exact)) {
    playCloudAudioQueue(chunks, lang, mySession, callbacks);
    return;
  }

  // For English (or Hindi with native voice), native Web Speech is instant;
  // fallback to cloud MP3 if native voice is missing
  if (exact && 'speechSynthesis' in window) {
    playNativeSpeech(chunks.join(' '), lang, mySession, callbacks);
  } else {
    playCloudAudioQueue(chunks, lang, mySession, callbacks);
  }
}

export function createRecognizer(lang = 'en', { onResult, onEnd, onError } = {}) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return null;
  const rec = new SR();
  rec.lang = (LANG_CODES[lang] || LANG_CODES.en)[0];
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.onresult = (event) => {
    const transcript = event.results?.[0]?.[0]?.transcript || '';
    if (transcript && onResult) onResult(transcript);
  };
  rec.onerror = (err) => {
    if (onError) onError(err);
  };
  rec.onend = () => {
    if (onEnd) onEnd();
  };
  return rec;
}
