import { TRANSLATIONS, TICKER_ITEMS, COMMUNITY_LINKS, FALLBACK_NEWS } from './translations.js';
import { speakText, stopSpeaking, pauseSpeaking, resumeSpeaking, createRecognizer } from './speech.js';
import { askKkAi } from './ai-engine.js';

const STORAGE_KEY = 'tradekk_lang';
const NEXT_BIG_EVENT_IST = Date.parse('2026-12-23T19:00:00+05:30');

let currentLang = (() => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && TRANSLATIONS[saved]) return saved;
  } catch {}
  return 'en'; // Primary theme is English
})();

let newsItems = [...FALLBACK_NEWS];
let newsLive = false;
let activeFilter = 'all';
let searchQuery = '';
let activeTrackId = null;
let autoBriefQueue = [];
let autoBriefActive = false;
let playerPaused = false;
let chatHistory = [];
let chatVoiceEnabled = true;
let recognizer = null;
let listeningMic = false;

// DOM refs
const $ = (sel) => document.querySelector(sel);
const heroEl = $('#hero');
const bubbleHeadEl = $('#bubbleHead');
const bubbleTextEl = $('#bubbleText');
const istClockEl = $('#istClock');
const countdownEl = $('#countdown');
const tickerTrackEl = $('#tickerTrack');
const dayListEl = $('#dayList');
const commGridEl = $('#commGrid');
const newsFilterRowEl = $('#newsFilterRow');
const globalNewsGridEl = $('#globalNewsGrid');
const newsSearchInputEl = $('#newsSearchInput');
const newsSourcePillEl = $('#newsSourcePill');
const newsSourceTextEl = $('#newsSourceText');
const newsUpdatedAtEl = $('#newsUpdatedAt');
const refreshNewsBtnEl = $('#refreshNewsBtn');
const readTopDealsBtnEl = $('#readTopDealsBtn');
const autoBriefBtnEl = $('#autoBriefBtn');

// Player refs
const playerEl = $('#player');
const pTitleEl = $('#pTitle');
const pSubEl = $('#pSub');
const pBarEl = $('#pBar');
const pToggleEl = $('#pToggle');
const pCloseEl = $('#pClose');

// Chat refs
const chatFabEl = $('#chatFab');
const chatDrawerEl = $('#chatDrawer');
const chatCloseBtnEl = $('#chatCloseBtn');
const chatClearBtnEl = $('#chatClearBtn');
const chatVoiceToggleEl = $('#chatVoiceToggle');
const chatEngineBadgeEl = $('#chatEngineBadge');
const chatStatusEl = $('#chatStatus');
const chatMessagesEl = $('#chatMessages');
const chatSuggestionsEl = $('#chatSuggestions');
const chatFormEl = $('#chatForm');
const chatInputEl = $('#chatInput');
const chatMicBtnEl = $('#chatMicBtn');
const heroAskAiBtnEl = $('#heroAskAiBtn');

function t() {
  return TRANSLATIONS[currentLang] || TRANSLATIONS.en;
}

function getNested(obj, path) {
  return path.split('.').reduce((acc, k) => (acc && acc[k] !== undefined ? acc[k] : undefined), obj);
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatBotMarkdown(text = '') {
  return escapeHtml(text)
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br />');
}

function formatSecs(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

/* ===== Apply Language ===== */
function setLanguage(lang, { speakSwitch = false } = {}) {
  if (!TRANSLATIONS[lang]) return;
  currentLang = lang;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {}

  document.documentElement.lang = lang;
  document.body.setAttribute('data-lang', lang);

  const dict = t();
  document.title = dict.pageTitle;

  const logoSub = $('#logoSub');
  if (logoSub) logoSub.textContent = dict.logoSub;

  document.querySelectorAll('.lang-btn').forEach((btn) => {
    const active = btn.dataset.lang === lang;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  // Update all [data-i18n] nodes
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const val = getNested(dict, el.dataset.i18n);
    if (typeof val === 'string') el.textContent = val;
  });

  // Hero rich HTML
  const todayLabel = $('#todayLabel');
  if (todayLabel) todayLabel.textContent = dict.hero.todayPrefix;
  const heroTitle = $('#heroTitle');
  if (heroTitle) heroTitle.innerHTML = dict.hero.titleHtml;
  const heroLead = $('#heroLead');
  if (heroLead) heroLead.textContent = dict.hero.lead;

  bubbleHeadEl.textContent = dict.hero.bubbleHead;
  if (!activeTrackId) {
    bubbleTextEl.textContent = dict.hero.bubbleDefault;
  } else if (dict.scripts[activeTrackId]) {
    bubbleTextEl.textContent = dict.scripts[activeTrackId].text;
  }

  if (newsSearchInputEl) newsSearchInputEl.placeholder = dict.global.searchPlaceholder;
  if (chatInputEl) chatInputEl.placeholder = dict.chat.placeholder;
  if (chatStatusEl) chatStatusEl.textContent = dict.chat.status;
  if (newsSourceTextEl) {
    newsSourceTextEl.textContent = newsLive ? dict.global.livePill : dict.global.curatedPill;
  }

  renderDays();
  renderCommunity();
  renderNewsFilters();
  renderGlobalNews();
  renderChatSuggestions();
  updateCountdown();

  if (chatHistory.length === 0) {
    resetChatGreeting();
  }

  if (speakSwitch) {
    const announce =
      lang === 'te'
        ? 'భాష తెలుగుకి మార్చబడింది. ఇకపై నేను తెలుగులో మాట్లాడతాను.'
        : lang === 'hi'
        ? 'भाषा हिन्दी में बदल दी गई है। अब मैं हिन्दी में बोलूँगा।'
        : 'Language switched to English. I will now speak in English.';
    playSpeech(null, 'KK Robot', announce);
  }
}

/* ===== Render Ticker (TradingView Real-Time Tape) ===== */
function renderTicker() {
  const tapeHost = $('#tvTickerTape');
  if (!tapeHost) return;
  tapeHost.innerHTML = '';

  const widget = document.createElement('div');
  widget.className = 'tradingview-widget-container';
  widget.innerHTML = '<div class="tradingview-widget-container__widget"></div>';

  const script = document.createElement('script');
  script.type = 'text/javascript';
  script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-ticker-tape.js';
  script.async = true;
  script.textContent = JSON.stringify({
    symbols: [
      { proName: 'OANDA:XAUUSD', title: 'Gold' },
      { proName: 'BINANCE:BTCUSDT', title: 'Bitcoin' },
      { proName: 'BINANCE:ETHUSDT', title: 'Ethereum' },
      { proName: 'NASDAQ:NDX', title: 'Nasdaq 100' },
      { proName: 'AMEX:SPY', title: 'S&P 500' },
      { proName: 'FX_IDC:USDINR', title: 'USD/INR' },
      { proName: 'TVC:USOIL', title: 'Crude Oil' },
      { proName: 'TVC:SILVER', title: 'Silver' },
      { proName: 'AMEX:INDA', title: 'India ETF' },
    ],
    showSymbolLogo: true,
    isTransparent: true,
    displayMode: 'adaptive',
    colorTheme: 'dark',
    locale: 'en',
  });
  widget.appendChild(script);
  tapeHost.appendChild(widget);
}

/* ===== Real-Time TradingView Interactive Chart ===== */
let activeSymbol = 'OANDA:XAUUSD';
let activeInterval = '60';
const TF_LABELS = { '15': '15m', '60': '1H', '240': '4H', D: '1D', W: '1W' };

function mountLiveChart() {
  const container = $('#tvChartContainer');
  if (!container) return;
  container.innerHTML = '';

  const labelEl = $('#activeSymbolLabel');
  if (labelEl) {
    labelEl.textContent = `${activeSymbol} · ${TF_LABELS[activeInterval] || activeInterval}`;
  }

  const widget = document.createElement('div');
  widget.className = 'tradingview-widget-container';
  widget.style.height = '100%';
  widget.style.width = '100%';

  const inner = document.createElement('div');
  inner.className = 'tradingview-widget-container__widget';
  inner.style.height = '100%';
  inner.style.width = '100%';
  widget.appendChild(inner);

  const script = document.createElement('script');
  script.type = 'text/javascript';
  script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
  script.async = true;
  script.textContent = JSON.stringify({
    autosize: true,
    symbol: activeSymbol,
    interval: activeInterval,
    timezone: 'Asia/Kolkata',
    theme: 'dark',
    style: '1',
    locale: 'en',
    backgroundColor: '#080d18',
    gridColor: 'rgba(255, 255, 255, 0.05)',
    allow_symbol_change: true,
    hide_side_toolbar: false,
    calendar: false,
    support_host: 'https://www.tradingview.com',
  });
  widget.appendChild(script);
  container.appendChild(widget);
}

function initChartControls() {
  document.querySelectorAll('#chartSymbolTabs .sym-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#chartSymbolTabs .sym-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeSymbol = btn.dataset.sym;
      mountLiveChart();
    });
  });

  document.querySelectorAll('#chartTimeframeRow .tf-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#chartTimeframeRow .tf-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeInterval = btn.dataset.tf;
      mountLiveChart();
    });
  });

  mountLiveChart();
}

/* ===== Render Weekly Important News ===== */
function renderDays() {
  const dict = t();
  dayListEl.innerHTML = dict.days
    .map((day) => {
      const cls = ['day', day.hot ? 'hot' : '', day.holiday ? 'holiday' : ''].filter(Boolean).join(' ');
      const badgeCls = day.impact === 'high' ? 'high' : day.impact === 'closed' ? 'closed' : 'medium';
      const metaHtml = day.meta.map((m) => `<span>· ${escapeHtml(m)}</span>`).join(' ');
      const liveHtml = day.liveUrl
        ? `<a class="live-chip" href="${day.liveUrl}" target="_blank" rel="noopener noreferrer"><span class="dot"></span>${escapeHtml(dict.week.liveChip)}</a>`
        : '';
      const isPlaying = activeTrackId === day.id;

      return `
        <article class="${cls}">
          <div class="date-block">
            <span class="dow">${escapeHtml(day.dow)}</span>
            <span class="dnum en">${escapeHtml(day.dnum)}</span>
            <span class="mon en">${escapeHtml(day.mon)}</span>
          </div>
          <div class="day-main">
            <h3>${escapeHtml(day.title)}</h3>
            <div class="day-meta">
              <span class="time">${escapeHtml(day.time)}</span>
              ${metaHtml}
            </div>
            <p class="day-desc">${escapeHtml(day.desc)}</p>
            ${liveHtml}
          </div>
          <div class="day-side">
            <span class="impact en ${badgeCls}">${escapeHtml(dict.week.badges[day.impact])}</span>
            <button type="button" class="play-btn ${isPlaying ? 'playing' : ''}" data-track="${day.id}">
              <span class="play-icon" aria-hidden="true">${isPlaying ? '❚❚' : '▶'}</span>
              <span>${escapeHtml(dict.week.explainBtn)}</span>
            </button>
          </div>
        </article>
      `;
    })
    .join('');

  bindTrackButtons();
}

/* ===== Render Community Grid ===== */
function renderCommunity() {
  const dict = t();
  commGridEl.innerHTML = COMMUNITY_LINKS.map(
    (c) => `
      <a class="comm-card" href="${c.url}" target="_blank" rel="noopener noreferrer">
        <div class="comm-icon ${c.iconClass}">${c.iconText}</div>
        <div class="comm-info">
          <div class="comm-lbl en">${escapeHtml(getNested(dict, c.labelKey))}</div>
          <div class="comm-val en">${escapeHtml(c.value)}</div>
        </div>
        <span class="comm-arrow">↗</span>
      </a>
    `
  ).join('');
}

/* ===== Render Global News & Big Deals ===== */
function renderNewsFilters() {
  const dict = t();
  const keys = ['all', 'deals', 'us', 'india', 'commodities', 'crypto', 'central'];
  newsFilterRowEl.innerHTML = keys
    .map(
      (k) => `
      <button type="button" class="filter-chip ${activeFilter === k ? 'active' : ''}" data-filter="${k}" role="tab" aria-selected="${activeFilter === k}">
        ${escapeHtml(dict.global.filters[k])}
      </button>
    `
    )
    .join('');

  newsFilterRowEl.querySelectorAll('.filter-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter;
      renderNewsFilters();
      renderGlobalNews();
    });
  });
}

function getNewsTitle(item) {
  return typeof item.title === 'object' ? item.title[currentLang] || item.title.en : item.title;
}

function getNewsSummary(item) {
  return typeof item.summary === 'object' ? item.summary[currentLang] || item.summary.en : item.summary;
}

function renderGlobalNews() {
  const dict = t();
  const q = searchQuery.trim().toLowerCase();

  const filtered = newsItems.filter((item) => {
    if (activeFilter !== 'all' && item.category !== activeFilter) return false;
    if (!q) return true;
    const hay = `${getNewsTitle(item)} ${getNewsSummary(item)} ${item.source} ${(item.tags || []).join(' ')}`.toLowerCase();
    return hay.includes(q);
  });

  if (!filtered.length) {
    globalNewsGridEl.innerHTML = `<div class="news-empty">${escapeHtml(dict.global.empty)}</div>`;
    return;
  }

  globalNewsGridEl.innerHTML = filtered
    .map((item) => {
      const title = getNewsTitle(item);
      const summary = getNewsSummary(item);
      const catLabel = dict.global.filters[item.category] || item.category.toUpperCase();
      const sentLabel = dict.global.sentiments[item.sentiment] || 'NEUTRAL';
      const tagsHtml = (item.tags || []).map((tg) => `<span class="asset-tag en">${escapeHtml(tg)}</span>`).join('');

      return `
        <article class="news-card">
          <div class="news-card-top">
            <span class="news-cat ${item.category === 'deals' ? 'deal' : ''}">${escapeHtml(catLabel)}</span>
            <span class="sentiment ${item.sentiment}">${escapeHtml(sentLabel)}</span>
          </div>
          <h3>${escapeHtml(title)}</h3>
          <p>${escapeHtml(summary)}</p>
          <div class="news-tags">${tagsHtml}</div>
          <div class="news-meta en">
            <span>${escapeHtml(item.source)}</span>
            <span>${escapeHtml(item.timeAgo || 'Today')}</span>
          </div>
          <div class="news-actions">
            <button type="button" class="news-btn" data-read-id="${escapeHtml(item.id)}">🔊 ${escapeHtml(dict.global.readAloud)}</button>
            <button type="button" class="news-btn ai" data-ask-id="${escapeHtml(item.id)}">✦ ${escapeHtml(dict.global.askAi)}</button>
            <a class="news-btn link" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(dict.global.sourceLink)}</a>
          </div>
        </article>
      `;
    })
    .join('');

  globalNewsGridEl.querySelectorAll('[data-read-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = newsItems.find((n) => n.id === btn.dataset.readId);
      if (!item) return;
      autoBriefQueue = [];
      autoBriefActive = false;
      const speech = `${getNewsTitle(item)}. ${getNewsSummary(item)}`;
      playSpeech(null, item.source, speech);
    });
  });

  globalNewsGridEl.querySelectorAll('[data-ask-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = newsItems.find((n) => n.id === btn.dataset.askId);
      if (!item) return;
      openChat();
      const prompt =
        currentLang === 'te'
          ? `ఈ news ప్రభావం Gold, Bitcoin, Nifty పై ఎలా ఉంటుంది: "${getNewsTitle(item)}"`
          : currentLang === 'hi'
          ? `इस न्यूज़ का Gold, Bitcoin और Nifty पर क्या असर होगा: "${getNewsTitle(item)}"`
          : `Analyze the market impact of this story on Gold, Bitcoin, USD & equities: "${getNewsTitle(item)}"`;
      sendChatMessage(prompt);
    });
  });
}

async function fetchLiveNews() {
  refreshNewsBtnEl.classList.add('spinning');
  try {
    const res = await fetch('/api/news');
    if (res.ok) {
      const data = await res.json();
      if (data && Array.isArray(data.articles) && data.articles.length > 0) {
        // Merge live RSS stories with curated localized items so EN/TE/HI all feel rich
        newsItems = [...data.articles, ...FALLBACK_NEWS.slice(0, 3)];
        newsLive = true;
        newsSourceTextEl.textContent = t().global.livePill;
        const dt = new Date(data.updatedAt || Date.now());
        newsUpdatedAtEl.textContent =
          'Updated ' +
          dt.toLocaleTimeString('en-IN', {
            hour: 'numeric',
            minute: '2-digit',
            timeZone: 'Asia/Kolkata',
          }) +
          ' IST · Auto-updates every 5m';
        renderGlobalNews();
        return;
      }
    }
  } catch {
    // Graceful fallback when running locally without Vercel /api/news
  } finally {
    refreshNewsBtnEl.classList.remove('spinning');
  }

  newsLive = false;
  newsSourceTextEl.textContent = t().global.curatedPill;
  newsUpdatedAtEl.textContent = '20 Dec 2026';
  newsItems = [...FALLBACK_NEWS];
  renderGlobalNews();
}

/* ===== KK Robot Speech & Sticky Player ===== */
function clearPlayingUI() {
  heroEl.classList.remove('speaking');
  document.querySelectorAll('.play-btn').forEach((b) => {
    b.classList.remove('playing');
    const ic = b.querySelector('.play-icon');
    if (ic) ic.textContent = '▶';
  });
}

function playSpeech(trackId, title, text, { fromQueue = false } = {}) {
  if (!fromQueue) {
    autoBriefQueue = [];
    autoBriefActive = false;
  }

  clearPlayingUI();
  activeTrackId = trackId;
  playerPaused = false;

  const cleanDisplay = String(text || '')
    .replace(/\*\*/g, '')
    .replace(/\n{2,}/g, ' ')
    .replace(/\n/g, ' ')
    .trim();
  bubbleTextEl.textContent = cleanDisplay.length > 340 ? `${cleanDisplay.slice(0, 337)}…` : cleanDisplay;
  pTitleEl.textContent = title;
  pSubEl.textContent = t().player.explaining;
  pBarEl.style.width = '0%';
  pToggleEl.textContent = '❚❚';
  playerEl.classList.add('show');
  heroEl.classList.add('speaking');

  if (trackId) {
    document.querySelectorAll(`.play-btn[data-track="${trackId}"]`).forEach((b) => {
      b.classList.add('playing');
      const ic = b.querySelector('.play-icon');
      if (ic) ic.textContent = '❚❚';
    });
  }

  speakText(text, currentLang, {
    onStart: ({ hasNativeVoice }) => {
      if (!hasNativeVoice && currentLang !== 'en') {
        pSubEl.textContent = t().player.explaining + t().player.fallbackNote;
      }
    },
    onProgress: (pct, elapsed, total) => {
      pBarEl.style.width = `${pct}%`;
      const base = t().player.explaining;
      pSubEl.textContent = `${formatSecs(elapsed)} / ${formatSecs(total)} · ${base}`;
    },
    onEnd: () => {
      if (autoBriefActive && autoBriefQueue.length > 0) {
        const next = autoBriefQueue.shift();
        playSpeech(next.id, next.title, next.text, { fromQueue: true });
      } else {
        autoBriefActive = false;
        activeTrackId = null;
        clearPlayingUI();
        pToggleEl.textContent = '▶';
      }
    },
  });
}

function bindTrackButtons() {
  document.querySelectorAll('[data-track]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.track;
      const script = t().scripts[id];
      if (!script) return;
      if (activeTrackId === id && !playerPaused) {
        stopSpeaking();
        activeTrackId = null;
        clearPlayingUI();
        pToggleEl.textContent = '▶';
        return;
      }
      playSpeech(id, script.title, script.text);
    };
  });
}

function startAutoBrief() {
  const dict = t();
  const dealItems = newsItems.filter((n) => n.category === 'deals').slice(0, 2);
  const queue = [
    { id: 'today', title: dict.scripts.today.title, text: dict.scripts.today.text },
    { id: 'wednesday', title: dict.scripts.wednesday.title, text: dict.scripts.wednesday.text },
    ...dealItems.map((d) => ({
      id: null,
      title: `${dict.player.briefPrefix}: ${d.source}`,
      text: `${getNewsTitle(d)}. ${getNewsSummary(d)}`,
    })),
  ];

  autoBriefQueue = queue.slice(1);
  autoBriefActive = true;
  playSpeech(queue[0].id, queue[0].title, queue[0].text, { fromQueue: true });
}

/* ===== Player Controls ===== */
pToggleEl.addEventListener('click', () => {
  if (!playerEl.classList.contains('show')) return;
  if (!playerPaused) {
    pauseSpeaking();
    playerPaused = true;
    heroEl.classList.remove('speaking');
    pToggleEl.textContent = '▶';
  } else {
    resumeSpeaking();
    playerPaused = false;
    heroEl.classList.add('speaking');
    pToggleEl.textContent = '❚❚';
  }
});

pCloseEl.addEventListener('click', () => {
  stopSpeaking();
  autoBriefQueue = [];
  autoBriefActive = false;
  activeTrackId = null;
  playerPaused = false;
  clearPlayingUI();
  playerEl.classList.remove('show');
});

autoBriefBtnEl.addEventListener('click', startAutoBrief);

readTopDealsBtnEl.addEventListener('click', () => {
  const deals = newsItems.filter((n) => n.category === 'deals').slice(0, 3);
  const list = deals.length ? deals : newsItems.slice(0, 3);
  const intro =
    currentLang === 'te'
      ? 'ఇవి గ్లోబల్ మార్కెట్‌లోని టాప్ బిగ్ డీల్స్.'
      : currentLang === 'hi'
      ? 'ये ग्लोबल मार्केट की टॉप बड़ी डील्स हैं।'
      : 'Here are the top international market deals.';
  const body = list.map((d, i) => `${i + 1}. ${getNewsTitle(d)}. ${getNewsSummary(d)}`).join(' ');
  playSpeech(null, t().global.readTopDeals, `${intro} ${body}`);
});

/* ===== Chatbot Drawer ===== */
function openChat() {
  chatDrawerEl.classList.add('open');
  chatDrawerEl.setAttribute('aria-hidden', 'false');
  setTimeout(() => chatInputEl.focus(), 180);
}

function closeChat() {
  chatDrawerEl.classList.remove('open');
  chatDrawerEl.setAttribute('aria-hidden', 'true');
}

function resetChatGreeting() {
  chatHistory = [];
  chatMessagesEl.innerHTML = '';
  appendMessage('bot', t().chat.greeting, { allowSpeak: true });
}

function renderChatSuggestions() {
  chatSuggestionsEl.innerHTML = t().chat.suggestions
    .map((s) => `<button type="button" class="sug-chip">${escapeHtml(s)}</button>`)
    .join('');

  chatSuggestionsEl.querySelectorAll('.sug-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      sendChatMessage(chip.textContent);
    });
  });
}

function appendMessage(role, text, { allowSpeak = false } = {}) {
  const div = document.createElement('div');
  div.className = `msg ${role}`;
  if (role === 'bot') {
    div.innerHTML = `
      <div>${formatBotMarkdown(text)}</div>
      ${
        allowSpeak
          ? `<div class="msg-actions"><span>KK AI</span><button type="button" class="msg-speak">🔊 ${escapeHtml(
              t().chat.speakReply
            )}</button></div>`
          : ''
      }
    `;
    const spBtn = div.querySelector('.msg-speak');
    if (spBtn) {
      spBtn.addEventListener('click', () => playSpeech(null, t().chat.title, text));
    }
  } else {
    div.textContent = text;
  }
  chatMessagesEl.appendChild(div);
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  return div;
}

async function sendChatMessage(text) {
  const clean = String(text || '').trim();
  if (!clean) return;

  chatInputEl.value = '';
  appendMessage('user', clean);
  chatHistory.push({ role: 'user', text: clean });

  // Typing indicator
  const typing = document.createElement('div');
  typing.className = 'msg bot';
  typing.innerHTML = '<div class="msg-typing"><span></span><span></span><span></span></div>';
  chatMessagesEl.appendChild(typing);
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;

  const { reply, engine } = await askKkAi({
    message: clean,
    lang: currentLang,
    newsItems,
    calendarDays: t().days,
    history: chatHistory,
  });

  typing.remove();
  chatEngineBadgeEl.textContent = engine;
  appendMessage('bot', reply, { allowSpeak: true });
  chatHistory.push({ role: 'assistant', text: reply });

  if (chatVoiceEnabled) {
    playSpeech(null, t().chat.title, reply);
  }
}

chatFabEl.addEventListener('click', () => {
  if (chatDrawerEl.classList.contains('open')) closeChat();
  else openChat();
});
heroAskAiBtnEl.addEventListener('click', openChat);
chatCloseBtnEl.addEventListener('click', closeChat);
chatClearBtnEl.addEventListener('click', () => {
  stopSpeaking();
  resetChatGreeting();
});
chatVoiceToggleEl.addEventListener('click', () => {
  chatVoiceEnabled = !chatVoiceEnabled;
  chatVoiceToggleEl.classList.toggle('active', chatVoiceEnabled);
  chatVoiceToggleEl.setAttribute('aria-pressed', chatVoiceEnabled ? 'true' : 'false');
  chatVoiceToggleEl.textContent = chatVoiceEnabled ? '🔊' : '🔇';
});
chatFormEl.addEventListener('submit', (e) => {
  e.preventDefault();
  sendChatMessage(chatInputEl.value);
});

// Voice Input (STT)
chatMicBtnEl.addEventListener('click', () => {
  if (listeningMic && recognizer) {
    recognizer.stop();
    return;
  }
  recognizer = createRecognizer(currentLang, {
    onResult: (transcript) => {
      chatInputEl.value = transcript;
      sendChatMessage(transcript);
    },
    onError: () => {
      listeningMic = false;
      chatMicBtnEl.classList.remove('listening');
    },
    onEnd: () => {
      listeningMic = false;
      chatMicBtnEl.classList.remove('listening');
    },
  });
  if (!recognizer) {
    appendMessage('bot', t().chat.voiceUnsupported);
    return;
  }
  listeningMic = true;
  chatMicBtnEl.classList.add('listening');
  try {
    recognizer.start();
  } catch {
    listeningMic = false;
    chatMicBtnEl.classList.remove('listening');
  }
});

/* ===== Live IST Clock & Countdown ===== */
function updateClock() {
  const now = new Date();
  const formatted = now.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
  istClockEl.textContent = `${formatted.toUpperCase()} IST`;
}

function updateCountdown() {
  const diff = Math.max(0, NEXT_BIG_EVENT_IST - Date.now());
  const units = t().count.units;
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  countdownEl.textContent =
    currentLang === 'en'
      ? `${d}${units.d} ${h}${units.h} ${m}${units.m} ${s}${units.s}`
      : `${d} ${units.d} ${h} ${units.h} ${m} ${units.m} ${s} ${units.s}`;
}

/* ===== Animated Candlestick Hero Canvas ===== */
function initCandleCanvas() {
  const canvas = $('#candleCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let w = 0;
  let h = 0;
  let candles = [];
  let offset = 0;

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = rect.width;
    h = rect.height;
    canvas.width = Math.max(1, Math.floor(w * dpr));
    canvas.height = Math.max(1, Math.floor(h * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const count = Math.ceil(w / 26) + 8;
    candles = [];
    let price = h * 0.54;
    for (let i = 0; i < count; i++) {
      const open = price;
      const delta = (Math.random() - 0.48) * 34;
      let close = Math.max(h * 0.18, Math.min(h * 0.84, open + delta));
      const high = Math.min(open, close) - Math.random() * 20;
      const low = Math.max(open, close) + Math.random() * 20;
      candles.push({ open, close, high, low, bull: close < open });
      price = close;
    }
  }

  function step() {
    ctx.clearRect(0, 0, w, h);
    offset -= 0.22;
    const spacing = 26;
    if (Math.abs(offset) >= spacing) {
      offset += spacing;
      candles.shift();
      const last = candles[candles.length - 1];
      const open = last.close;
      const delta = (Math.random() - 0.49) * 34;
      const close = Math.max(h * 0.18, Math.min(h * 0.84, open + delta));
      const high = Math.min(open, close) - Math.random() * 18;
      const low = Math.max(open, close) + Math.random() * 18;
      candles.push({ open, close, high, low, bull: close < open });
    }

    // Subtle moving line behind candles
    ctx.beginPath();
    candles.forEach((c, i) => {
      const x = i * spacing + offset + 6;
      const y = (c.open + c.close) / 2;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = 'rgba(245, 179, 1, 0.22)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    candles.forEach((c, i) => {
      const x = i * spacing + offset + 6;
      const color = c.bull ? 'rgba(18, 196, 139, 0.44)' : 'rgba(255, 70, 85, 0.38)';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, c.high);
      ctx.lineTo(x, c.low);
      ctx.stroke();

      const bodyY = Math.min(c.open, c.close);
      const bodyH = Math.max(3, Math.abs(c.close - c.open));
      ctx.fillStyle = color;
      ctx.fillRect(x - 5, bodyY, 10, bodyH);
    });

    requestAnimationFrame(step);
  }

  resize();
  window.addEventListener('resize', resize);
  requestAnimationFrame(step);
}

/* ===== Event Wiring ===== */
document.querySelectorAll('.lang-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    setLanguage(btn.dataset.lang, { speakSwitch: true });
  });
});

newsSearchInputEl.addEventListener('input', (e) => {
  searchQuery = e.target.value;
  renderGlobalNews();
});

refreshNewsBtnEl.addEventListener('click', fetchLiveNews);

/* ===== Init ===== */
renderTicker();
initChartControls();
setLanguage(currentLang, { speakSwitch: false });
updateClock();
updateCountdown();
setInterval(updateClock, 15000);
setInterval(updateCountdown, 1000);
initCandleCanvas();
fetchLiveNews();
// Auto-refresh live international news every 5 minutes (and when returning to the tab)
let lastNewsFetch = Date.now();
setInterval(() => {
  lastNewsFetch = Date.now();
  fetchLiveNews();
}, 5 * 60 * 1000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - lastNewsFetch > 3 * 60 * 1000) {
    lastNewsFetch = Date.now();
    fetchLiveNews();
  }
});
