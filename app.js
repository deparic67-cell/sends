/* ============================================================
   SENDS v2 — клиент мини-аппа.
   Все деньги, сделки и цены считает сервер (/api/v2/*).
   Клиент только показывает данные и рисует графики.
   ============================================================ */

const API_URL = "https://sends-api.deparic67.workers.dev";
const BOT_USERNAME = "rillsnotbot";
const SYNC_MS = 25000;
const MARKET_MS = 2800;
const LEADERS_TTL = 20000;
const REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const $ = (id) => document.getElementById(id);

const nfMoney = new Intl.NumberFormat("ru-RU", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});
const nfPct = new Intl.NumberFormat("ru-RU", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});
const nfQty = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 6 });
const nfDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" });
const nfShort = new Intl.DateTimeFormat("ru-RU", { month: "short" });
const nfDateTime = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit"
});

function money(cents) {
  const value = (Number(cents) || 0) / 100;
  return (value < 0 ? "-" : "") + "$" + nfMoney.format(Math.abs(value));
}

function shortMoney(cents) {
  const value = (Number(cents) || 0) / 100;
  if (value >= 1000000) return "$" + Math.round(value / 100000) / 10 + "M";
  if (value >= 1000) return "$" + Math.round(value / 1000) + "K";
  return "$" + Math.round(value);
}

// Крупные суммы в уведомлениях — без копеек: «+$1 000», а не «+$1 000,00».
function floaterMoney(cents) {
  const value = Math.abs(Number(cents) || 0) / 100;
  const digits = value >= 1000 ? 0 : 2;
  return (
    "$" +
    new Intl.NumberFormat("ru-RU", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    }).format(value)
  );
}

function pct(value) {
  const number = Number(value) || 0;
  const clean = Math.abs(number) < 0.005 ? 0 : number;
  // Огромные пампы турбо-мемов показываем как ×N, иначе строка не влезает.
  if (Math.abs(clean) >= 5000) {
    const times = Math.abs(1 + clean / 100);
    const text = times >= 1000 ? Math.round(times / 100) / 10 + "K" : Math.round(times);
    return (clean > 0 ? "×" : "−×") + text;
  }
  return (clean > 0 ? "+" : "") + nfPct.format(clean) + "%";
}

function qtyText(value) {
  return nfQty.format(Number(value) || 0);
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function classFor(value) {
  const number = Number(value) || 0;
  return number > 0.00001 ? "up" : number < -0.00001 ? "down" : "neutral";
}

function parseNumber(raw) {
  const normalized = String(raw == null ? "" : raw)
    .replace(/\s+/g, "")
    .replace(/,/g, ".");
  const value = Number(normalized);
  return Number.isFinite(value) ? value : NaN;
}

function shortMonth(date) {
  return nfShort.format(date).replace(/\.$/, "");
}

function tipDate(t, period) {
  const date = new Date(Number(t) || Date.now());
  const time = String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
  if (period === "15M" || period === "1H" || period === "6H" || period === "1D" || period === "1W") {
    return date.getDate() + " " + shortMonth(date) + ", " + time;
  }
  if (period === "ALL") {
    return date
      .toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" })
      .replace(/\s*г\.?$/, "")
      .replace(/\./g, "");
  }
  return date.getDate() + " " + shortMonth(date);
}

/* ---------------- Telegram ---------------- */

let tg = null;

function hashParams() {
  const out = {};
  const raw = String(location.hash || "").replace(/^#/, "");
  if (!raw) return out;
  try {
    const params = new URLSearchParams(raw);
    for (const [key, value] of params.entries()) out[key] = value;
  } catch (error) {}
  return out;
}

function initData() {
  if (tg && tg.initData) return tg.initData;
  return hashParams().tgWebAppData || "";
}

function hexToRgb(hex) {
  const value = String(hex || "").replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(value)) return null;
  const number = parseInt(value, 16);
  if (!Number.isFinite(number)) return null;
  return { r: (number >> 16) & 255, g: (number >> 8) & 255, b: number & 255 };
}

function rgbToHex(rgb) {
  return (
    "#" +
    [rgb.r, rgb.g, rgb.b]
      .map((part) => Math.max(0, Math.min(255, Math.round(part))).toString(16).padStart(2, "0"))
      .join("")
  );
}

function luminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return 1;
  return (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 255000;
}

function applyAccent(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return;
  const light = {
    r: rgb.r + (255 - rgb.r) * 0.22,
    g: rgb.g + (255 - rgb.g) * 0.22,
    b: rgb.b + (255 - rgb.b) * 0.22
  };
  const root = document.documentElement.style;
  root.setProperty("--accent", hex);
  root.setProperty("--accent-2", rgbToHex(light));
  root.setProperty("--accent-rgb", rgb.r + "," + rgb.g + "," + rgb.b);
  root.setProperty("--accent-ink", luminance(hex) > 0.55 ? "#101216" : "#ffffff");
}

function setupTelegram() {
  tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
  if (!tg) return;

  try {
    tg.ready();
    tg.expand();
  } catch (error) {}

  try {
    if (tg.setHeaderColor) tg.setHeaderColor("#050505");
    if (tg.setBackgroundColor) tg.setBackgroundColor("#050505");
    if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
  } catch (error) {}

  // Интерфейс строго чёрно-белый: цвет кнопок из темы Telegram игнорируем,
  // иначе синяя кнопка бота ломает всю монохромную картинку.

  if (tg.BackButton) {
    tg.BackButton.onClick(() => {
      if (isSheetOpen()) closeSheet();
      else if (isNameOpen()) closeName();
      else if (isSub(state.active)) go("more");
    });
  }
}

function haptic(kind) {
  if (!tg || !tg.HapticFeedback) return;
  try {
    if (kind === "success" || kind === "error" || kind === "warning") {
      tg.HapticFeedback.notificationOccurred(kind);
    } else {
      tg.HapticFeedback.impactOccurred(kind || "light");
    }
  } catch (error) {}
}

/* ---------------- API ---------------- */

class ApiError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

const ERROR_TEXT = {
  no_telegram: "Откройте игру через Telegram",
  network: "Сервер недоступен. Проверьте интернет.",
  bad_response: "Сервер ответил непонятно. Попробуйте позже.",
  initdata_required: "Нужен Telegram. Откройте игру из бота.",
  initdata_expired: "Сессия устарела. Откройте игру заново из Telegram.",
  initdata_bad_hash: "Не удалось проверить вход. Откройте игру из Telegram.",
  rate_limited: "Слишком часто. Подождите минуту.",
  insufficient_funds: "Недостаточно денег.",
  not_enough_shares: "Недостаточно бумаг.",
  no_position: "Этих бумаг у вас нет.",
  min_amount: "Минимальная сделка — $1.",
  too_small: "Слишком маленькая сделка.",
  asset_unavailable: "Цена этого инструмента сейчас недоступна.",
  bad_symbol: "Неизвестный инструмент.",
  bad_side: "Выберите покупку или продажу.",
  bad_qty: "Укажите количество.",
  trade_failed: "Сделка не прошла. Попробуйте ещё раз.",
  name_too_short: "Имя короче 2 символов.",
  name_too_long: "Имя длиннее 24 символов.",
  frame_locked: "Эта рамка ещё не открыта.",
  glow_locked: "Это свечение ещё не открыто.",
  not_registered: "Профиль ещё не создан. Откройте игру заново.",
  server_error: "Ошибка сервера. Попробуйте позже."
};

function errorText(error) {
  if (!error) return "Не получилось. Попробуйте ещё раз.";
  const message = String(error.message || "");
  if (/[а-яА-Я]/.test(message)) return message;
  return ERROR_TEXT[error.code] || "Не получилось. Попробуйте ещё раз.";
}

async function api(path, body) {
  const data = initData();
  if (!data) throw new ApiError("no_telegram", "Откройте игру через Telegram");

  let response;
  try {
    response = await fetch(API_URL + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Init-Data": data
      },
      body: JSON.stringify(body || {})
    });
  } catch (error) {
    throw new ApiError("network", "Сервер недоступен");
  }

  let payload;
  try {
    payload = await response.json();
  } catch (error) {
    throw new ApiError("bad_response", "");
  }

  if (!response.ok || !payload || !payload.ok) {
    throw new ApiError(
      (payload && payload.error) || "server_error",
      (payload && payload.message) || ""
    );
  }
  return payload;
}

/* ---------------- state ---------------- */

const state = {
  ready: false,
  active: "market",
  serverTime: 0,
  clockSkew: 0,
  assets: [],
  assetMap: {},
  quotes: {},
  cooldowns: {},
  wheel: null,
  wheelBusy: false,
  player: null,
  holdings: [],
  stockCents: 0,
  equityCents: 0,
  profitPct: 0,
  weekPct: 0,
  rank: 0,
  profitRank: 0,
  playersCount: 0,
  favorites: [],
  cosmetics: { frames: ["default"], glows: ["default"] },
  referral: null,
  quests: [],
  filter: "all",
  lastPrices: {},
  leaderKind: "balance",
  leaders: null,
  leadersAt: 0,
  leadersBusy: false,
  trades: [],
  tradesLoaded: false,
  tradesBusy: false,
  equity: { period: "1D", points: [], flat: false, loading: false, token: 0 },
  portfolio: { period: "1D", points: [], flat: false, loading: false, token: 0 },
  sheet: {
    open: false,
    symbol: "",
    side: "buy",
    period: "1D",
    points: [],
    loading: false,
    token: 0,
    unavailable: false,
    prevPrice: 0
  },
  busy: false,
  syncing: false,
  marketBusy: false,
  lastSync: 0,
  timers: []
};

function holdingFor(symbol) {
  return state.holdings.find((item) => item.symbol === symbol) || null;
}

function quoteFor(symbol) {
  return state.quotes[symbol] || null;
}

function isSub(name) {
  return ["profile", "shop", "friends", "favorites", "learn", "about", "wheel"].includes(name);
}

function serverNow() {
  return Date.now() + (state.clockSkew || 0);
}

function cooldownLeft(symbol) {
  const until = Number(state.cooldowns[symbol] || 0);
  return until > 0 ? Math.max(0, until - serverNow()) : 0;
}

function recomputeTotals() {
  if (!state.player) return;
  let stock = 0;
  state.holdings = state.holdings.map((holding) => {
    const quote = quoteFor(holding.symbol);
    const price = quote && quote.priceCents ? quote.priceCents : holding.priceCents || holding.avgPriceCents || 0;
    const value = Math.round(holding.qty * price);
    const cost = Math.round(holding.qty * holding.avgPriceCents);
    stock += value;
    return {
      ...holding,
      priceCents: price,
      valueCents: value,
      pnlCents: value - cost,
      pnlPct: cost > 0 ? Math.round(((value - cost) / cost) * 10000) / 100 : 0,
      stale: Boolean(quote && quote.stale),
      priceAvailable: Boolean(quote && quote.priceCents)
    };
  });
  state.stockCents = stock;
  state.equityCents = Number(state.player.cashCents || 0) + stock;
  const base = Number(state.player.baseCents || 10000);
  state.profitPct = base > 0 ? Math.round(((state.equityCents - base) / base) * 10000) / 100 : 0;
}

function applyState(data) {
  if (!data || !data.player) return;

  if (Array.isArray(data.assets) && data.assets.length) {
    const map = {};
    for (const asset of data.assets) map[asset.symbol] = asset;
    state.assetMap = map;
    // Архивные (скрытые) инструменты нужны только для старых позиций в портфеле.
    state.assets = data.assets.filter((asset) => !asset.hidden);
  }
  if (data.quotes) state.quotes = data.quotes;
  if (typeof data.serverTime === "number") {
    state.serverTime = data.serverTime;
    state.clockSkew = data.serverTime - Date.now();
  }
  if (data.cooldowns && typeof data.cooldowns === "object") state.cooldowns = data.cooldowns;

  state.player = data.player;
  if (Array.isArray(data.holdings)) state.holdings = data.holdings;
  if (typeof data.stockCents === "number") state.stockCents = data.stockCents;
  if (typeof data.equityCents === "number") state.equityCents = data.equityCents;
  if (typeof data.profitPct === "number") state.profitPct = data.profitPct;
  if (typeof data.weekPct === "number") state.weekPct = data.weekPct;
  if (typeof data.rank === "number") state.rank = data.rank;
  if (typeof data.profitRank === "number") state.profitRank = data.profitRank;
  if (typeof data.playersCount === "number") state.playersCount = data.playersCount;
  if (Array.isArray(data.favorites)) state.favorites = data.favorites;
  if (data.cosmetics && Array.isArray(data.cosmetics.frames)) state.cosmetics = data.cosmetics;
  if (data.referral) state.referral = data.referral;
  if (Array.isArray(data.quests)) state.quests = data.quests;

  if (Array.isArray(data.autoClosed) && data.autoClosed.length) {
    const total = data.autoClosed.reduce((sum, item) => sum + Number(item.pnlCents || 0), 0);
    data.autoClosed.forEach((item) => floater(item, "auto"));
    haptic(total >= 0 ? "success" : "error");
  }

  recomputeTotals();
  state.ready = true;
  renderAll();
  hideBoot();
  hideOffline();
}

function applyQuotes(data) {
  if (!data || !data.quotes) return;
  const previous = state.lastPrices;
  state.quotes = data.quotes;
  const next = {};
  for (const [symbol, quote] of Object.entries(data.quotes)) {
    next[symbol] = quote && quote.priceCents ? quote.priceCents : 0;
  }
  state.lastPrices = next;
  if (typeof data.serverTime === "number") state.serverTime = data.serverTime;
  recomputeTotals();
  renderHero();
  // Обновляем только видимые списки: скрытые экраны не тратят кадры.
  if (screenActive("market") || state.sheet.open) {
    renderMarket();
    flashMarketPrices(previous);
  }
  if (screenActive("portfolio")) renderPortfolio();
  appendLiveEquity(state.equity, charts.equity);
  appendLiveEquity(state.portfolio, charts.portfolio);
  if (state.sheet.open) {
    renderSheet();
    flashSheetPrice();
    liveSheetTick();
  }
}

function appendLiveEquity(series, chart) {
  if (!series || !chart || !series.points.length) return;
  const grow = series.period === "15M" || series.period === "1H" || series.period === "6H";
  const point = { t: state.serverTime || Date.now(), p: state.equityCents };
  const points = series.points;
  const last = points[points.length - 1];
  if (!last) return;
  if (point.t <= Number(last.t)) {
    last.t = point.t;
    last.p = point.p;
  } else if (grow) {
    points.push(point);
    if (points.length > 420) points.shift();
  } else {
    last.t = point.t;
    last.p = point.p;
  }
  chart.appendLive(point, grow);
}

function flashMarketPrices(previous) {
  if (!previous) return;
  const rows = document.querySelectorAll("#assetList .asset-row");
  for (const row of rows) {
    const symbol = row.dataset.symbol;
    const before = previous[symbol];
    const quote = state.quotes[symbol];
    const after = quote && quote.priceCents;
    if (!before || !after || before === after) continue;
    const price = row.querySelector(".price b");
    if (!price) continue;
    price.classList.remove("tick-up", "tick-down");
    void price.offsetWidth;
    price.classList.add(after > before ? "tick-up" : "tick-down");
  }
}

function flashSheetPrice() {
  if (!state.sheet.open) return;
  const quote = quoteFor(state.sheet.symbol);
  const after = quote && quote.priceCents;
  if (!after) return;
  const before = state.sheet.prevPrice;
  state.sheet.prevPrice = after;
  if (!before || before === after) return;
  const price = $("sheetPrice");
  if (!price) return;
  price.classList.remove("tick-up", "tick-down");
  void price.offsetWidth;
  price.classList.add(after > before ? "tick-up" : "tick-down");
}

function liveSheetTick() {
  if (!state.sheet.open) return;
  const quote = quoteFor(state.sheet.symbol);
  if (!quote || !quote.priceCents) return;
  const period = state.sheet.period;
  const grow = period === "15M" || period === "1H" || period === "6H";
  const point = { t: state.serverTime || Date.now(), p: quote.priceCents };
  const points = state.sheet.points;
  if (points.length) {
    const last = points[points.length - 1];
    if (point.t <= Number(last.t)) {
      last.t = point.t;
      last.p = point.p;
    } else if (grow) {
      points.push(point);
      if (points.length > 420) points.shift();
    } else {
      last.t = point.t;
      last.p = point.p;
    }
  }
  charts.sheet && charts.sheet.appendLive(point, grow);
}

/* ---------------- charts ---------------- */

function createChart(canvas, tip, options) {
  const opts = options || {};
  const chart = {
    canvas,
    tip,
    points: [],
    period: "1D",
    hover: -1,
    geom: null,
    animStart: 0,
    raf: 0,
    pending: 0,
    color: "accent",
    setData(points, period, color) {
      if (chart.raf) {
        cancelAnimationFrame(chart.raf);
        chart.raf = 0;
      }
      chart.points = Array.isArray(points) ? points.filter((p) => p && Number.isFinite(Number(p.t)) && Number.isFinite(Number(p.p))) : [];
      chart.period = period || chart.period;
      chart.color = color || "auto";
      chart.hover = -1;
      chart.animStart = REDUCED ? 0 : performance.now();
      if (chart.tip) chart.tip.classList.remove("show");
      if (opts.empty) opts.empty.hidden = chart.points.length > 1;
      if (opts.loading) opts.loading.hidden = true;
      chart.draw();
    },
    setLoading(on) {
      if (opts.loading) opts.loading.hidden = !on;
      if (on && opts.empty) opts.empty.hidden = true;
    },
    setEmpty(text) {
      if (opts.empty) {
        opts.empty.textContent = text;
        opts.empty.hidden = false;
      }
    },
    refresh() {
      chart.animStart = 0;
      chart.draw();
    },
    appendLive(point, grow) {
      if (!point || !Number.isFinite(Number(point.p)) || !chart.points.length) return;
      const t = Number(point.t) || Date.now();
      const p = Number(point.p);
      const points = chart.points;
      const last = points[points.length - 1];
      if (t <= Number(last.t)) {
        last.t = t;
        last.p = p;
      } else if (grow) {
        points.push({ t, p });
        if (points.length > 420) points.shift();
      } else {
        last.t = t;
        last.p = p;
      }
      chart.animStart = 0;
      chart.hover = -1;
      if (chart.tip) chart.tip.classList.remove("show");
      chart.draw();
    },
    draw() {
      if (!canvas || chart.pending) return;
      // Несколько вызовов за кадр схлопываются в одну отрисовку.
      chart.pending = requestAnimationFrame(() => {
        chart.pending = 0;
        chart.paint();
      });
    },
    paint() {
      const rect = canvas.getBoundingClientRect();
      const width = Math.floor(rect.width);
      const height = Math.floor(rect.height);
      if (width < 8 || height < 8) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const points = chart.points;
      if (!points.length) {
        chart.geom = null;
        return;
      }

      const padX = 2;
      const padTop = 10;
      const padBottom = 6;
      let min = Infinity;
      let max = -Infinity;
      for (const point of points) {
        const value = Number(point.p);
        if (value < min) min = value;
        if (value > max) max = value;
      }
      if (!Number.isFinite(min) || !Number.isFinite(max)) return;

      // Если разброс цен в десятки раз (мемы!), линейная шкала превращает
      // график в одну вертикальную палку — переключаемся на логарифмическую.
      const useLog = min > 0 && max / min > 14;
      let lo;
      let hi;
      if (useLog) {
        lo = Math.log(min);
        hi = Math.log(max);
      } else {
        if (max === min) {
          const shift = Math.max(1, Math.abs(max) * 0.003);
          min -= shift;
          max += shift;
        }
        lo = min;
        hi = max;
      }
      const span = hi - lo || 1;
      const plotW = width - padX * 2;
      const plotH = height - padTop - padBottom;

      const xAt = (index) => padX + (points.length === 1 ? plotW / 2 : (index / (points.length - 1)) * plotW);
      const yAt = (value) => {
        const raw = useLog ? Math.log(Math.max(1, Number(value))) : Number(value);
        return padTop + (1 - (raw - lo) / span) * plotH;
      };

      chart.geom = { width, height, padX, padTop, padBottom, min, max, lo, hi, useLog, plotW, plotH, xAt, yAt };

      // Сетка — очень тихая, чтобы не спорить с линией.
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.055)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 3; i += 1) {
        const y = padTop + (plotH * i) / 2;
        ctx.beginPath();
        ctx.moveTo(padX, y + 0.5);
        ctx.lineTo(width - padX, y + 0.5);
        ctx.stroke();
      }
      ctx.restore();

      const first = Number(points[0].p);
      const last = Number(points[points.length - 1].p);
      const tone =
        chart.color === "gold"
          ? "gold"
          : chart.color === "accent"
            ? "accent"
            : last >= first
              ? "up"
              : "down";
      const color =
        tone === "gold"
          ? "222,186,92"
          : tone === "up"
            ? "236,236,236"
            : tone === "down"
              ? "132,132,132"
              : "236,236,236";

      let progress = 1;
      if (!REDUCED && chart.animStart) {
        progress = Math.min(1, Math.max(0, (performance.now() - chart.animStart) / 480));
        progress = 1 - Math.pow(1 - progress, 3);
      }

      const count = Math.max(2, Math.round(points.length * progress));
      const visible = points.slice(0, count);

      const trace = (source) => {
        ctx.beginPath();
        ctx.moveTo(xAt(0), yAt(source[0].p));
        for (let i = 1; i < source.length; i += 1) {
          ctx.lineTo(xAt(i), yAt(source[i].p));
        }
      };

      // Заливка
      const gradient = ctx.createLinearGradient(0, padTop, 0, height);
      gradient.addColorStop(0, "rgba(" + color + ",0.3)");
      gradient.addColorStop(0.55, "rgba(" + color + ",0.07)");
      gradient.addColorStop(1, "rgba(" + color + ",0)");
      trace(visible);
      ctx.lineTo(xAt(visible.length - 1), height - padBottom);
      ctx.lineTo(xAt(0), height - padBottom);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();

      // Текущая цена — тонкая пунктирная линия уровня.
      const lastY = yAt(last);
      ctx.save();
      ctx.setLineDash([2, 6]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(" + color + ",0.32)";
      ctx.beginPath();
      ctx.moveTo(padX, lastY + 0.5);
      ctx.lineTo(width - padX, lastY + 0.5);
      ctx.stroke();
      ctx.restore();

      // Линия: сначала мягкое свечение, потом тонкий чёткий контур.
      ctx.save();
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      trace(visible);
      ctx.strokeStyle = "rgba(" + color + ",0.2)";
      ctx.lineWidth = 5;
      ctx.shadowColor = "rgba(" + color + ",0.65)";
      ctx.shadowBlur = 16;
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      trace(visible);
      ctx.strokeStyle = "rgb(" + color + ")";
      ctx.lineWidth = tone === "gold" ? 2 : 1.7;
      ctx.stroke();
      if (tone === "gold") {
        // Светлый блик поверх золотой линии — «перелив» на графике RISK.
        trace(visible);
        ctx.strokeStyle = "rgba(255,246,205,0.8)";
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
      ctx.restore();

      // Точка на конце — с мягким ореолом.
      const endX = xAt(visible.length - 1);
      const endY = yAt(visible[visible.length - 1].p);
      ctx.save();
      ctx.beginPath();
      ctx.arc(endX, endY, 5, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(" + color + ",0.18)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(endX, endY, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = "rgb(" + color + ")";
      ctx.shadowColor = "rgba(" + color + ",0.9)";
      ctx.shadowBlur = 12;
      ctx.fill();
      ctx.restore();

      // Перекрестие
      if (chart.hover >= 0 && chart.hover < points.length) {
        const hx = xAt(chart.hover);
        const hy = yAt(points[chart.hover].p);
        ctx.save();
        ctx.setLineDash([3, 4]);
        ctx.strokeStyle = "rgba(255,255,255,0.3)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, padTop - 3);
        ctx.lineTo(hx, height - padBottom);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(hx, hy, 4, 0, Math.PI * 2);
        ctx.fillStyle = "#0b0e15";
        ctx.strokeStyle = "rgba(" + color + ",1)";
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      if (progress < 1) {
        chart.pending = requestAnimationFrame(() => {
          chart.pending = 0;
          chart.paint();
        });
      } else {
        chart.animStart = 0;
      }
    },
    onMove(event) {
      if (!chart.points.length || !chart.geom) return;
      const rect = canvas.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
      const g = chart.geom;
      const ratio = g.plotW > 0 ? Math.max(0, Math.min(1, (x - g.padX) / g.plotW)) : 0;
      const index = Math.round(ratio * (chart.points.length - 1));
      if (index === chart.hover) return;
      chart.hover = index;
      chart.draw();

      if (!chart.tip) return;
      const point = chart.points[index];
      chart.tip.textContent = tipDate(point.t, chart.period) + " — " + money(point.p);
      chart.tip.classList.add("show");

      const tipRect = chart.tip.getBoundingClientRect();
      const pointX = g.xAt(index);
      const pointY = g.yAt(point.p);
      let left = pointX + 12;
      if (left + tipRect.width > rect.width - 6) left = pointX - tipRect.width - 12;
      if (left < 6) left = 6;
      let top = pointY - tipRect.height - 12;
      if (top < 4) top = Math.min(rect.height - tipRect.height - 4, pointY + 12);
      chart.tip.style.left = left + "px";
      chart.tip.style.top = Math.max(4, top) + "px";
      chart.tip.style.right = "auto";
    },
    onLeave() {
      chart.hover = -1;
      if (chart.tip) chart.tip.classList.remove("show");
      chart.draw();
    }
  };

  if (canvas) {
    canvas.addEventListener("pointermove", (event) => chart.onMove(event));
    canvas.addEventListener("pointerdown", (event) => chart.onMove(event));
    canvas.addEventListener("pointerleave", () => chart.onLeave());
    canvas.addEventListener("pointercancel", () => chart.onLeave());
  }

  if (typeof ResizeObserver === "function" && canvas) {
    const observer = new ResizeObserver(() => chart.draw());
    observer.observe(canvas);
  }

  return chart;
}

const charts = {};

/* ---------------- rendering helpers ---------------- */

function markClass(kind) {
  return kind === "meme" ? "meme" : kind === "game" ? "game" : kind === "risk" ? "risk" : "";
}

function sparkPath(quote) {
  if (!quote || !quote.priceCents) return "";
  const change = Number(quote.changePct) || 0;
  let seed = 0;
  const text = String(quote.symbol || "");
  for (let i = 0; i < text.length; i += 1) seed = (seed * 31 + text.charCodeAt(i)) | 0;
  const random = () => {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822519);
    seed = Math.imul(seed ^ (seed >>> 13), 3266489917);
    return ((seed ^ (seed >>> 16)) >>> 0) / 4294967296;
  };
  const count = 14;
  const start = Math.max(0.01, Math.min(20, 1 / (1 + change / 100)));
  const values = [];
  for (let i = 0; i < count; i += 1) {
    const base = start + (1 - start) * (i / (count - 1));
    const noise = (random() - 0.5) * 0.012 * (1 - i / count / 2);
    values.push(base + noise);
  }
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const span = max - min || 1;
  let path = "";
  for (let i = 0; i < values.length; i += 1) {
    const x = (i / (values.length - 1)) * 58;
    const y = 3 + (1 - (values[i] - min) / span) * 20;
    path += (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1) + " ";
  }
  return path.trim();
}

function rowAnimated(container) {
  return !container.dataset.ready ? "" : " no-anim";
}

function settleRows(container) {
  container.dataset.ready = "1";
}

function assetSubHtml(asset) {
  const quote = quoteFor(asset.symbol);
  const available = quote && quote.priceCents;
  const isRisk = asset.kind === "risk" || asset.gold;
  const locked = isRisk && !riskUnlocked();
  const parts = [asset.symbol, asset.sector];
  if (isRisk) parts.push(locked ? "🔒 нужен баланс $500 000" : "0,5% ×100 · 40% ноль");
  else if (asset.kind === "meme") parts.push("5% обнуление");
  else if (asset.kind === "game") parts.push("без обнуления");
  if (!available) parts.push("данные недоступны");
  else if (quote && quote.stale) parts.push("устарело");
  const cool = cooldownLeft(asset.symbol);
  if (cool > 0) parts.push(`<span data-cooldown="${state.cooldowns[asset.symbol]}">⏳ ${clockText(cool)}</span>`);
  return parts.map((part) => (part.indexOf("<") === 0 ? part : escapeHtml(part))).join(" · ");
}

function assetRow(asset, index, animate) {
  const quote = quoteFor(asset.symbol);
  const favorite = state.favorites.includes(asset.symbol);
  const available = quote && quote.priceCents;
  const change = quote ? Number(quote.changePct) || 0 : 0;
  const tone = classFor(change);
  const price = available ? money(quote.priceCents) : "—";
  const delta = available ? pct(change) : "—";
  const path = sparkPath(quote);
  const isRisk = asset.kind === "risk" || asset.gold;
  const locked = isRisk && !riskUnlocked();

  return `
    <div class="asset-row${isRisk ? " risk" : ""}${locked ? " locked" : ""}${animate}" data-symbol="${escapeHtml(asset.symbol)}" role="button" tabindex="0" style="--i:${index}">
      <span class="mark ${markClass(asset.kind)}">${escapeHtml(asset.symbol.slice(0, 1))}</span>
      <span class="row-main">
        <b>${escapeHtml(asset.name)}${isRisk ? '<i class="gold-tag">GOLD</i>' : ""}</b>
        <span class="row-sub">${assetSubHtml(asset)}</span>
      </span>
      <span class="spark ${isRisk ? "gold" : tone}">
        <svg viewBox="0 0 58 26" preserveAspectRatio="none" aria-hidden="true"><path d="${path}"></path></svg>
      </span>
      <span class="price">
        <b>${price}</b>
        <span class="delta ${tone}">${delta}</span>
      </span>
      <button class="star-btn ${favorite ? "on" : ""}" type="button" data-star="${escapeHtml(asset.symbol)}" aria-label="${favorite ? "Убрать из избранного" : "В избранное"}" aria-pressed="${favorite ? "true" : "false"}">${favorite ? "★" : "☆"}</button>
    </div>`;
}

function riskAsset() {
  return state.assets.find((asset) => asset.kind === "risk") || null;
}

function riskUnlockCents() {
  const asset = riskAsset();
  return Number(asset && asset.unlockCents) || 50000000;
}

function riskUnlocked() {
  // Сервер пускает в RISK по свободному балансу — клиент проверяет то же самое.
  return Number(state.player && state.player.cashCents) >= riskUnlockCents();
}

function screenActive(name) {
  const screen = $("screen-" + name);
  return Boolean(screen && screen.classList.contains("active"));
}

function renderHero() {
  if (!state.player) return;
  $("equityValue").textContent = money(state.equityCents);
  const delta = $("equityDelta");
  delta.textContent = pct(state.profitPct);
  delta.className = "pill " + classFor(state.profitPct);
  $("cashValue").textContent = money(state.player.cashCents);
  $("stockValue").textContent = money(state.stockCents);
}

let marketFilterButtons = null;

function marketFilterButtonsList() {
  if (!marketFilterButtons) {
    marketFilterButtons = Array.from(document.querySelectorAll("#marketFilters button"));
  }
  return marketFilterButtons;
}

function marketAssets() {
  const assets = state.assets;
  switch (state.filter) {
    case "fav":
      return assets.filter((asset) => state.favorites.includes(asset.symbol));
    case "low":
      return assets.filter((asset) => asset.kind === "meme" && !asset.hidden);
    case "stable":
      return assets.filter((asset) => asset.kind === "game" && !asset.hidden);
    case "risk":
      return assets.filter((asset) => asset.kind === "risk" && !asset.hidden);
    case "all":
      return assets;
    default:
      return assets.filter((asset) => asset.kind === state.filter);
  }
}

function marketEmptyHtml() {
  return state.filter === "fav"
    ? `<div class="empty"><div class="empty-icon">☆</div><div class="empty-title">Список пуст</div><div class="empty-sub">Нажмите звёздочку у актива на рынке.</div></div>`
    : `<div class="empty"><div class="empty-title">Ничего не найдено</div><div class="empty-sub">Попробуйте другой фильтр.</div></div>`;
}

function renderMarket() {
  const list = $("assetList");
  if (!list) return;

  for (const button of marketFilterButtonsList()) {
    const active = button.dataset.filter === state.filter;
    if (button.classList.contains("active") !== active) button.classList.toggle("active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
  }

  const hint = $("marketHint");
  if (state.filter === "low") hint.textContent = "5% шанс обнуления";
  else if (state.filter === "stable") hint.textContent = "без обнуления";
  else if (state.filter === "risk") hint.textContent = riskUnlocked() ? "×100 или ноль" : "нужен баланс $500 000";
  else if (state.filter === "fav") hint.textContent = state.favorites.length + " в избранном";
  else hint.textContent = state.assets.length + " инструментов";

  const assets = marketAssets();
  const signature = state.filter + "|" + assets.map((asset) => asset.symbol).join(",");
  if (list.dataset.sig !== signature || list.children.length !== assets.length) {
    // Состав списка изменился — пересобираем строки один раз.
    const animate = rowAnimated(list);
    list.dataset.sig = signature;
    list.innerHTML = assets.length
      ? assets.map((asset, index) => assetRow(asset, index, animate)).join("")
      : marketEmptyHtml();
  } else if (assets.length) {
    // Тот же список — обновляем только цифры, не трогая DOM-структуру.
    patchMarketRows(list, assets);
  }
  settleRows(list);
}

function patchMarketRows(list, assets) {
  const rows = list.children;
  for (let index = 0; index < assets.length; index += 1) {
    const asset = assets[index];
    const row = rows[index];
    if (!row || row.dataset.symbol !== asset.symbol) continue;

    const quote = quoteFor(asset.symbol);
    const available = quote && quote.priceCents;
    const change = quote ? Number(quote.changePct) || 0 : 0;
    const tone = classFor(change);
    const isRisk = asset.kind === "risk" || asset.gold;
    const locked = isRisk && !riskUnlocked();

    row.classList.toggle("locked", locked);
    row.classList.toggle("risk", isRisk);

    const priceNode = row.querySelector(".price b");
    const priceText = available ? money(quote.priceCents) : "—";
    if (priceNode && priceNode.textContent !== priceText) priceNode.textContent = priceText;

    const deltaNode = row.querySelector(".price .delta");
    if (deltaNode) {
      const deltaText = available ? pct(change) : "—";
      if (deltaNode.textContent !== deltaText) deltaNode.textContent = deltaText;
      const deltaClass = "delta " + tone;
      if (deltaNode.className !== deltaClass) deltaNode.className = deltaClass;
    }

    const spark = row.querySelector(".spark");
    if (spark) {
      const sparkClass = "spark " + (isRisk ? "gold" : tone);
      if (spark.className !== sparkClass) spark.className = sparkClass;
      const path = spark.querySelector("path");
      const shape = sparkPath(quote);
      if (path && path.getAttribute("d") !== shape) path.setAttribute("d", shape);
    }

    const sub = row.querySelector(".row-sub");
    if (sub) {
      const html = assetSubHtml(asset);
      if (sub.__html !== html) {
        sub.innerHTML = html;
        sub.__html = html;
      }
    }

    const favorite = state.favorites.includes(asset.symbol);
    const star = row.querySelector(".star-btn");
    if (star) {
      const starClass = favorite ? "star-btn on" : "star-btn";
      if (star.className !== starClass) star.className = starClass;
      const glyph = favorite ? "★" : "☆";
      if (star.textContent !== glyph) star.textContent = glyph;
      star.setAttribute("aria-pressed", favorite ? "true" : "false");
      star.setAttribute("aria-label", favorite ? "Убрать из избранного" : "В избранное");
    }
  }
}


function renderPortfolio() {
  if (!state.player) return;
  $("portfolioCash").textContent = money(state.player.cashCents);
  $("portfolioStock").textContent = money(state.stockCents);
  $("portfolioEquity").textContent = money(state.equityCents);
  const week = $("portfolioWeek");
  week.textContent = pct(state.weekPct);
  week.className = "pill " + classFor(state.weekPct);

  const holdings = state.holdings.filter((item) => item.qty > 0);
  $("holdCount").textContent = holdings.length ? holdings.length + " " + plural(holdings.length, "актив", "актива", "активов") : "";
  $("holdEmpty").hidden = holdings.length > 0;

  const list = $("holdList");
  const animate = rowAnimated(list);
  list.innerHTML = holdings
    .map((holding, index) => {
      const asset = state.assetMap[holding.symbol] || { name: holding.name, kind: holding.kind || "crypto", sector: "" };
      const tone = classFor(holding.pnlCents);
      return `
        <div class="asset-row${animate}" data-symbol="${escapeHtml(holding.symbol)}" role="button" tabindex="0" style="--i:${index}">
          <span class="mark ${markClass(asset.kind)}">${escapeHtml(holding.symbol.slice(0, 1))}</span>
          <span class="row-main">
            <b>${escapeHtml(asset.name || holding.name)}</b>
            <span class="row-sub">${qtyText(holding.qty)} ${escapeHtml(holding.symbol)} · средняя ${money(holding.avgPriceCents)}${asset.hidden ? " · архив" : ""}${holding.exitAt ? ` · <span class="timer" data-exit="${holding.exitAt}">⏳ ${clockText(holding.exitAt - serverNow())}</span>` : ""}</span>
          </span>
          <span class="spark"></span>
          <span class="price">
            <b>${money(holding.valueCents)}</b>
            <span class="delta ${tone}">${pct(holding.pnlPct)}</span>
          </span>
          <span></span>
        </div>`;
    })
    .join("");
  settleRows(list);
  renderTrades();
}

function plural(number, one, few, many) {
  const mod10 = number % 10;
  const mod100 = number % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function renderTrades() {
  const list = $("tradeList");
  if (!list) return;
  const trades = state.trades || [];
  $("tradeEmpty").hidden = trades.length > 0;
  const animate = rowAnimated(list);
  list.innerHTML = trades
    .map((trade, index) => {
      const buy = trade.side === "buy";
      return `
        <div class="trade-row${animate}" style="--i:${index}">
          <span class="side-dot ${buy ? "buy" : "sell"}">${buy ? "+" : "−"}</span>
          <span class="tr-main">
            <b>${buy ? "Купили" : "Продали"} ${qtyText(trade.qty)} ${escapeHtml(trade.symbol)}</b>
            <span class="row-sub">${money(trade.amountCents)} · ${nfDateTime.format(new Date(trade.createdAt))}</span>
          </span>
          <span class="tr-price">${money(trade.priceCents)}</span>
        </div>`;
    })
    .join("");
  settleRows(list);
}

function renderProfile() {
  if (!state.player) return;
  const player = state.player;
  const initial = (player.name || "?").slice(0, 1).toUpperCase();
  $("profileName").textContent = player.name;
  $("profileAvatar").textContent = initial;
  $("profileSince").textContent = player.createdAt ? "в игре с " + nfDate.format(new Date(player.createdAt)) : "в игре";

  $("pCash").textContent = money(player.cashCents);
  $("pStock").textContent = money(state.stockCents);
  $("pEquity").textContent = money(state.equityCents);
  $("pProfit").textContent = pct(state.profitPct);
  $("pProfit").className = classFor(state.profitPct);
  $("pWeek").textContent = pct(state.weekPct);
  $("pWeek").className = classFor(state.weekPct);
  $("pRank").textContent = state.rank > 0 ? "#" + state.rank : "—";
  $("pTrades").textContent = String(player.tradesCount || 0);
  $("pBase").textContent = money(player.baseCents || 10000);

  const done = state.quests.filter((quest) => quest.done).length;
  const friends = state.referral ? state.referral.rewarded : 0;
  const badges = [];
  if (done) badges.push("Задания: " + done + "/" + (state.quests.length || 6));
  if (state.rank > 0) badges.push("Место #" + state.rank);
  if (friends) badges.push("Друзей: " + friends);
  if (player.tradesCount > 0) badges.push("Сделок: " + player.tradesCount);
  $("profileBadges").innerHTML = badges.length
    ? badges.map((badge) => `<span class="badge-pill">${escapeHtml(badge)}</span>`).join("")
    : `<span class="badge-pill">Новичок</span>`;

  const toggle = $("hideToggle");
  toggle.classList.toggle("on", Boolean(player.hidden));
  toggle.setAttribute("aria-checked", player.hidden ? "true" : "false");

  renderCosmetics();
  applyLook();
}

function applyLook() {
  if (!state.player) return;
  const frame = state.player.frame || "default";
  const glow = state.player.glow || "default";
  const frameClasses = ["frame-default", "frame-neon", "frame-gold", "frame-ice"];
  const glowClasses = ["glow-default", "glow-green", "glow-blue", "glow-violet", "glow-sunset"];

  ["profileCard", "meCard"].forEach((id) => {
    const el = $(id);
    if (!el) return;
    el.classList.remove(...frameClasses, ...glowClasses);
    el.classList.add("frame-" + frame, "glow-" + glow);
  });
}

const FRAME_LABEL = { default: "Базовая", neon: "Неон", gold: "Золото", ice: "Лёд" };
const GLOW_LABEL = { default: "Без свечения", green: "Зелёное", blue: "Синее", violet: "Фиолетовое", sunset: "Закат" };

function renderCosmetics() {
  if (!state.player) return;
  const frames = ["default", "neon", "gold", "ice"];
  const glows = ["default", "green", "blue", "violet", "sunset"];
  const ownedFrames = state.cosmetics.frames || ["default"];
  const ownedGlows = state.cosmetics.glows || ["default"];

  const frameRow = $("frameRow");
  const animate = rowAnimated(frameRow);
  frameRow.innerHTML = frames
    .map((value) => {
      const owned = ownedFrames.includes(value);
      const active = (state.player.frame || "default") === value;
      return `<button class="cosmetic${active ? " active" : ""}${owned ? "" : " locked"}${animate}" type="button" data-frame="${value}" ${owned ? "" : "data-locked=\"1\""}>
        <span class="swatch f-${value}"></span>${FRAME_LABEL[value] || value}${owned ? "" : " 🔒"}
      </button>`;
    })
    .join("");
  settleRows(frameRow);

  const glowRow = $("glowRow");
  const animateGlow = rowAnimated(glowRow);
  glowRow.innerHTML = glows
    .map((value) => {
      const owned = ownedGlows.includes(value);
      const active = (state.player.glow || "default") === value;
      return `<button class="cosmetic${active ? " active" : ""}${owned ? "" : " locked"}${animateGlow}" type="button" data-glow="${value}" ${owned ? "" : "data-locked=\"1\""}>
        <span class="swatch g-${value}"></span>${GLOW_LABEL[value] || value}${owned ? "" : " 🔒"}
      </button>`;
    })
    .join("");
  settleRows(glowRow);
}

function renderMore() {
  if (!state.player) return;
  const initial = (state.player.name || "?").slice(0, 1).toUpperCase();
  $("meAvatar").textContent = initial;
  $("meName").textContent = state.player.name;
  $("meMeta").textContent =
    "Капитал " + money(state.equityCents) + " · " +
    (state.player.tradesCount || 0) + " " + plural(state.player.tradesCount || 0, "сделка", "сделки", "сделок");
  $("meRank").textContent = state.rank > 0 ? "#" + state.rank : "—";
  applyLook();
}

function renderShop() {
  if (!state.player) return;
  $("shopCash").textContent = money(state.player.cashCents);
}

function renderFriends() {
  if (!state.referral) {
    if (state.player) {
      $("refCode").textContent = state.player.refCode || "······";
    }
    return;
  }
  const ref = state.referral;
  $("refCode").textContent = ref.code || "······";
  const link = ref.appLink || ref.link || "";
  $("refLink").textContent = link || "Ссылка появится после создания профиля";
  $("refInvited").textContent = String(ref.invited || 0);
  $("refRewarded").textContent = String(ref.rewarded || 0);
  $("refEarned").textContent = money(ref.earnedCents || 0);
  $("refBonus").textContent = money(ref.bonusCents || 5000);
}

function renderQuests() {
  const list = $("questList");
  if (!list) return;
  const done = state.quests.filter((quest) => quest.done).length;
  $("questHint").textContent = done + " из " + (state.quests.length || 6);
  const animate = rowAnimated(list);
  list.innerHTML = state.quests
    .map((quest, index) => {
      const target = Number(quest.target) || 1;
      const progress = Math.max(0, Math.min(target, Number(quest.progress) || 0));
      const percent = target > 0 ? (progress / target) * 100 : 0;
      const isPct = quest.code.indexOf("profit") === 0;
      const progressText = isPct
        ? nfPct.format(progress) + " / " + nfPct.format(target) + "%"
        : qtyText(progress) + " / " + qtyText(target);
      const reward = quest.reward && quest.reward.kind === "frame"
        ? "Рамка «" + (FRAME_LABEL[quest.reward.value] || quest.reward.value) + "»"
        : "Свечение «" + (GLOW_LABEL[quest.reward ? quest.reward.value : ""] || "особое") + "»";
      return `
        <div class="quest${quest.done ? " done" : ""}${animate}" style="--i:${index}">
          <div class="quest-top">
            <span class="quest-title">${escapeHtml(quest.title)}</span>
            <span class="quest-reward">${escapeHtml(reward)}</span>
          </div>
          <div class="quest-bar"><i style="width:${percent > 0 ? Math.max(4, percent) : 0}%"></i></div>
          <div class="quest-foot">
            <span>${quest.done ? "Награда получена" : "Прогресс"}</span>
            <span class="${quest.done ? "ok" : ""}">${quest.done ? "готово" : escapeHtml(progressText)}</span>
          </div>
        </div>`;
    })
    .join("");
  settleRows(list);
}

function renderFavorites() {
  const list = $("favoriteList");
  if (!list) return;
  const assets = state.assets.filter((asset) => state.favorites.includes(asset.symbol));
  $("favoriteEmpty").hidden = assets.length > 0;
  const animate = rowAnimated(list);
  list.innerHTML = assets.map((asset, index) => assetRow(asset, index, animate)).join("");
  settleRows(list);
}

function renderLeaders() {
  const list = $("leaderList");
  if (!list) return;
  const kind = state.leaderKind;

  document.querySelectorAll("#leaderSeg button").forEach((button) => {
    const active = button.dataset.kind === kind;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
  });

  $("leadersHint").textContent = state.playersCount
    ? "топ-10 · " + state.playersCount + " " + plural(state.playersCount, "игрок", "игрока", "игроков")
    : "топ-10";

  if (!state.leaders) {
    list.innerHTML = `<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>`;
    $("youCard").innerHTML = "";
    return;
  }

  const rows = state.leaders[kind] || [];
  if (!rows.length) {
    list.innerHTML = `<div class="empty"><div class="empty-title">Пока никого нет</div><div class="empty-sub">Станьте первым в рейтинге.</div></div>`;
  } else {
    list.innerHTML = rows
      .map((row, index) => {
        const value = kind === "balance" ? money(row.equityCents) : kind === "weekly" ? pct(row.weekPct) : pct(row.profitPct);
        return `
          <div class="lead-row${row.me ? " me" : ""}" style="--i:${index}">
            <span class="rank">${index + 1}</span>
            <span class="lead-name">${escapeHtml(row.name)}${row.me ? '<i class="tag">вы</i>' : ""}</span>
            <span class="lead-value">${value}</span>
          </div>`;
      })
      .join("");
  }

  const you = state.leaders.you;
  if (you) {
    const rank = kind === "balance" ? you.balanceRank : kind === "weekly" ? you.weekRank : you.profitRank;
    const value = kind === "balance" ? money(you.equityCents) : kind === "weekly" ? pct(you.weekPct) : pct(you.profitPct);
    $("youCard").innerHTML = `
      <div class="card you">
        <div class="you-left">
          <span class="label">Ваше место</span>
          <b>${rank > 0 ? "#" + rank : "—"}</b>
        </div>
        <div class="you-right">
          <b>${value}</b>
          <span class="${classFor(kind === "weekly" ? you.weekPct : you.profitPct)}">${kind === "balance" ? pct(you.profitPct) : money(you.equityCents)}</span>
        </div>
      </div>`;
  } else {
    $("youCard").innerHTML = `
      <div class="card you hidden-note">
        <span>Вы скрыты из рейтинга. Включить показ можно в профиле.</span>
      </div>`;
  }
}

function renderAll() {
  if (!state.player) return;
  renderHero();
  renderMarket();
  renderPortfolio();
  renderProfile();
  renderMore();
  renderShop();
  renderFriends();
  renderQuests();
  renderFavorites();
  if (state.active === "leaders") renderLeaders();
  if (state.sheet.open) renderSheet();
}

/* ---------------- trade sheet ---------------- */

function isSheetOpen() {
  return $("tradeSheet").classList.contains("open");
}

function isNameOpen() {
  return $("nameSheet").classList.contains("open");
}

function syncBackButton() {
  if (!tg || !tg.BackButton) return;
  try {
    if (isSheetOpen() || isNameOpen() || isSub(state.active)) tg.BackButton.show();
    else tg.BackButton.hide();
  } catch (error) {}
}

function lockBody() {
  const open = isSheetOpen() || isNameOpen();
  document.body.classList.toggle("sheet-open", open);
  $("sheetBackdrop").classList.toggle("show", open);
}

function openSheet(symbol) {
  const asset = state.assetMap[symbol];
  if (!asset) return;

  state.sheet.open = true;
  state.sheet.symbol = symbol;
  state.sheet.side = "buy";
  state.sheet.period = asset.kind === "meme" ? "15M" : "1D";
  state.sheet.points = [];
  state.sheet.unavailable = false;
  state.sheet.prevPrice = 0;
  state.sheet.token += 1;
  $("amountInput").value = "";
  $("tradeError").hidden = true;

  syncPeriodButtons("sheetPeriods", state.sheet.period);
  const sheet = $("tradeSheet");
  sheet.classList.add("open");
  sheet.setAttribute("aria-hidden", "false");
  sheet.scrollTop = 0;
  lockBody();
  syncBackButton();
  renderSheet();
  charts.sheet && charts.sheet.refresh();
  loadSheetHistory(true);
  haptic("light");
}

function closeSheet() {
  const sheet = $("tradeSheet");
  sheet.classList.remove("open");
  sheet.setAttribute("aria-hidden", "true");
  state.sheet.open = false;
  state.sheet.symbol = "";
  state.sheet.prevPrice = 0;
  state.sheet.token += 1;
  $("tradeError").hidden = true;
  lockBody();
  syncBackButton();
}

function renderSheet() {
  if (!state.sheet.open) return;
  const symbol = state.sheet.symbol;
  const asset = state.assetMap[symbol];
  if (!asset) return;
  const quote = quoteFor(symbol);
  const price = quote && quote.priceCents ? quote.priceCents : null;
  const change = quote ? Number(quote.changePct) || 0 : 0;
  const tone = classFor(change);

  const isRisk = asset.kind === "risk" || asset.gold;
  const locked = isRisk && !riskUnlocked();
  const isMeme = asset.kind === "meme";
  $("tradeSheet").classList.toggle("risk", isRisk);
  $("sheetMark").textContent = symbol.slice(0, 1);
  $("sheetMark").className = "asset-mark" + (isRisk ? " risk" : "");
  $("sheetName").textContent = asset.name;
  $("sheetMeta").textContent = symbol + " · " + asset.sector;
  $("sheetPrice").textContent = price ? money(price) : "—";
  const delta = $("sheetDelta");
  delta.textContent = price ? pct(change) : "нет цены";
  delta.className = "delta " + tone;
  const turboNote = $("sheetTurbo");
  if (turboNote) {
    const live = holdingFor(symbol);
    const left = live && live.exitAt ? clockText(live.exitAt - serverNow()) : "";
    turboNote.hidden = false;
    turboNote.classList.toggle("gold", isRisk);
    turboNote.classList.remove("hot");
    if (isRisk) {
      turboNote.textContent = locked
        ? "🔒 RISK откроется, когда баланс достигнет " + money(riskUnlockCents()) + "."
        : "RISK: 0,5% шанс на ×100 и 40% шанс на полный ноль. Позиция закроется сама через " +
          (left || "45–180 с") + ".";
    } else if (isMeme) {
      turboNote.textContent =
        "🎲 Небольшой риск: позиция закроется сама через " +
        (left || "40–150 с") +
        " или на +100%/−50%. Есть 5% шанс потерять всё.";
    } else {
      turboNote.textContent =
        "🕒 Минимум риска: позиция закроется сама через " +
        (left || "40–150 с") +
        " или на +100%/−50%. Полного нуля здесь нет.";
    }
  }

  const holding = holdingFor(symbol);
  const position = $("sheetPos");
  const cool = cooldownLeft(symbol);
  if (holding && holding.qty > 0) {
    const left = holding.exitAt ? Math.max(0, holding.exitAt - serverNow()) : 0;
    position.innerHTML = `
      <span>У вас <b>${qtyText(holding.qty)}</b> ${escapeHtml(symbol)}</span>
      <span>${money(holding.valueCents)} · <i class="${classFor(holding.pnlPct)}">${pct(
        holding.pnlPct
      )}</i></span>
      ${holding.exitAt ? `<span class="auto-note">⏳ закроется сама через <b data-exit="${holding.exitAt}">${clockText(left)}</b></span>` : ""}`;
  } else if (cool > 0) {
    position.innerHTML = `<span class="auto-note">⏳ Пауза после автозакрытия: <b data-cooldown="${state.cooldowns[symbol]}">${clockText(cool)}</b></span>`;
  } else {
    position.innerHTML = `<span>У вас нет этого актива.</span>`;
  }

  document.querySelectorAll("#sideTabs button").forEach((button) => {
    const active = button.dataset.side === state.sheet.side;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
  });

  $("amountPrefix").textContent = state.sheet.side === "buy" ? "$" : "шт";
  $("amountInput").setAttribute(
    "aria-label",
    state.sheet.side === "buy" ? "Сумма покупки в долларах" : "Количество актива для продажи"
  );

  buildChips(holding);
  updateAction();
}

function clockText(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m + ":" + String(s).padStart(2, "0");
}

function waitText(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  if (total >= 3600) {
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    return h + " ч" + (m > 0 ? " " + m + " мин" : "");
  }
  return clockText(ms);
}

/* Раз в секунду обновляем таймеры позиций и пауз, не перерисовывая списки. */
function tickTimers() {
  if (!state.ready) return;
  let due = false;
  document.querySelectorAll("[data-exit]").forEach((el) => {
    const left = Number(el.dataset.exit) - serverNow();
    if (left <= 0) due = true;
    el.textContent = clockText(left);
  });
  // Событие риска (ковёр мема, ×100 или ноль у RISK) может случиться
  // раньше таймера — просим сервер закрыть позицию ровно в этот момент.
  if (!state.riskFired) state.riskFired = new Set();
  state.holdings.forEach((holding) => {
    if (!(holding.riskAt > 0) || holding.riskAt > serverNow()) return;
    const key = holding.symbol + ":" + holding.riskAt;
    if (state.riskFired.has(key)) return;
    state.riskFired.add(key);
    due = true;
  });
  document.querySelectorAll("[data-cooldown]").forEach((el) => {
    const left = Number(el.dataset.cooldown) - serverNow();
    el.textContent = clockText(left);
    if (left <= 0) {
      const note = el.closest(".auto-note");
      if (note) note.remove();
    }
  });
  if (due && !state.syncing) sync(true);
}

function tradeBlockReason() {
  const quote = quoteFor(state.sheet.symbol);
  if (!quote || !quote.priceCents) return "Цена сейчас недоступна";
  if (quote.tradable === false) return "Сделки недоступны";
  if (state.sheet.side === "buy" && cooldownLeft(state.sheet.symbol) > 0) {
    return "Пауза " + Math.ceil(cooldownLeft(state.sheet.symbol) / 1000) + " с";
  }
  const asset = state.assetMap[state.sheet.symbol];
  if (state.sheet.side === "buy" && asset && asset.hidden) return "Только продажа (архив)";
  if (state.sheet.side === "buy" && asset && asset.kind === "risk") {
    if (!riskUnlocked()) return "Нужен баланс " + money(riskUnlockCents());
    if (Number(state.player.cashCents) < minStakeCents()) return "Нужно " + money(minStakeCents()) + " свободных";
  }
  return "";
}

function maxStakeCents() {
  const asset = state.assetMap[state.sheet.symbol];
  if (asset && asset.kind === "risk") return Number(asset.maxStakeCents) || 200000000;
  return 500000;
}

function minStakeCents() {
  const asset = state.assetMap[state.sheet.symbol];
  if (asset && asset.kind === "risk") return Number(asset.minStakeCents) || 50000000;
  return 100;
}

function buildChips(holding) {
  const chips = $("chips");
  const asset = state.assetMap[state.sheet.symbol];
  const isRisk = Boolean(asset && asset.kind === "risk");
  if (state.sheet.side === "buy") {
    const cash = Math.min(Number(state.player && state.player.cashCents) || 0, maxStakeCents());
    const min = minStakeCents();
    const values = (isRisk ? [min, 100000000, 200000000] : [1000, 5000, 10000, 50000, 100000, 500000]).filter(
      (value) => value >= min && value <= cash
    );
    let html = values
      .map((value) => `<button class="chip" data-amount="${value}" type="button">${shortMoney(value)}</button>`)
      .join("");
    if (cash >= min) html += `<button class="chip" data-amount="${cash}" type="button">Макс</button>`;
    chips.innerHTML = html;
  } else if (holding && holding.qty > 0) {
    chips.innerHTML = [25, 50, 100]
      .map((part) => `<button class="chip" data-part="${part}" type="button">${part}%</button>`)
      .join("");
  } else {
    chips.innerHTML = "";
  }
}

function updateAction() {
  const input = $("amountInput");
  const button = $("tradeBtn");
  const error = $("tradeError");
  const estimate = $("estimate");
  if (!state.player) return;

  const symbol = state.sheet.symbol;
  const quote = quoteFor(symbol);
  const price = quote && quote.priceCents ? quote.priceCents : 0;
  const holding = holdingFor(symbol);
  const side = state.sheet.side;
  const blocked = tradeBlockReason();
  const hasHolding = Boolean(holding && holding.qty > 0);

  error.hidden = true;

  if (side === "buy") {
    const amount = Math.round(parseNumber(input.value) * 100);
    const cash = Number(state.player.cashCents) || 0;
    const asset = state.assetMap[symbol];
    const min = minStakeCents();
    const stake = Math.min(cash, maxStakeCents());
    button.textContent = amount >= min ? "Купить на " + money(amount) : "Купить";
    button.disabled = state.busy || blocked || stake < min || !(amount >= min) || amount > stake;
    if (blocked) button.textContent = blocked;
    else if (stake < min) button.textContent = "Недостаточно денег";
    else if (amount > stake) {
      button.textContent = "Максимум " + money(maxStakeCents()) + " в позицию";
    }
    if (price > 0 && amount >= min) {
      estimate.innerHTML = `Получите ≈ <b>${qtyText(amount / price)} ${escapeHtml(symbol)}</b> по ${money(price)}`;
    } else if (asset && asset.kind === "risk") {
      estimate.innerHTML = `Минимум — <b>${money(min)}</b>, максимум — <b>${money(maxStakeCents())}</b> в позицию.`;
    } else {
      estimate.innerHTML = `Мин. сумма — <b>$1</b>, макс. позиция — <b>$5 000</b>.`;
    }
  } else {
    const typed = parseNumber(input.value);
    const qty = Number.isFinite(typed) && typed > 0 ? Math.min(typed, holding ? holding.qty : 0) : holding ? holding.qty : 0;
    button.textContent = qty > 0 ? "Продать " + qtyText(qty) : "Продать всё";
    button.disabled = state.busy || blocked || !hasHolding;
    if (blocked) button.textContent = blocked;
    else if (!hasHolding) button.textContent = "Нет актива";
    if (qty > 0 && price > 0) {
      estimate.innerHTML = `Получите ≈ <b>${money(qty * price)}</b> · ${qtyText(qty)} ${escapeHtml(symbol)}`;
    } else {
      estimate.innerHTML = `Укажите количество или выберите <b>100%</b>.`;
    }
  }
}

async function executeTrade() {
  if (state.busy || !state.player || !state.sheet.open) return;
  const symbol = state.sheet.symbol;
  const side = state.sheet.side;
  const quote = quoteFor(symbol);
  if (!quote || !quote.priceCents) {
    showTradeError("Цена сейчас недоступна");
    return;
  }
  const blocked = tradeBlockReason();
  if (blocked) {
    showTradeError(blocked);
    return;
  }

  const holding = holdingFor(symbol);
  let body;
  if (side === "buy") {
    const amount = Math.round(parseNumber($("amountInput").value) * 100);
    const min = minStakeCents();
    if (!(amount >= min)) {
      showTradeError("Введите сумму от " + money(min));
      return;
    }
    if (amount > state.player.cashCents) {
      showTradeError("Недостаточно денег");
      return;
    }
    if (amount > maxStakeCents()) {
      showTradeError("Максимум " + money(maxStakeCents()) + " в одну позицию");
      return;
    }
    body = { symbol, side: "buy", amountCents: amount };
  } else {
    if (!holding || holding.qty <= 0) {
      showTradeError("Этого актива у вас нет");
      return;
    }
    const typed = parseNumber($("amountInput").value);
    const qty = Number.isFinite(typed) && typed > 0 ? Math.min(typed, holding.qty) : holding.qty;
    body = { symbol, side: "sell", qty };
  }

  const beforeQuests = new Set(state.quests.filter((quest) => quest.done).map((quest) => quest.code));
  const costCents = side === "sell" && holding ? Math.round(body.qty * holding.avgPriceCents) : 0;
  const soldCents = side === "sell" ? Math.round(body.qty * quote.priceCents) : 0;
  const profit = side === "sell" && holding ? soldCents > costCents : false;
  const bigWin = profit && costCents > 0 && soldCents >= costCents * 3;

  state.busy = true;
  $("tradeError").hidden = true;
  updateAction();
  try {
    const data = await api("/api/v2/trade", body);
    state.tradesLoaded = false;
    applyState(data);
    if (state.active === "portfolio") loadTrades();
    loadEquity(true);
    if (state.portfolio.points.length) loadPortfolio(true);

    const trade = data.trade || {};
    const done = side === "buy"
      ? "Куплено " + qtyText(trade.qty) + " " + symbol + " за " + money(trade.amountCents) +
        (trade.exitAt ? " · закроется через " + clockText(trade.exitAt - serverNow()) : "")
      : "Продано " + qtyText(trade.qty) + " " + symbol + " за " + money(trade.amountCents);
    toast(done, "ok");
    if (side === "sell") {
      floater(
        { symbol, pnlCents: Number(trade.amountCents || 0) - costCents },
        "sell"
      );
    }
    haptic("success");
    if (bigWin) celebrate(true);
    else if (profit) celebrate(false);

    const unlocked = (data.quests || []).filter((quest) => quest.done && !beforeQuests.has(quest.code));
    if (unlocked.length) {
      setTimeout(() => toast("Задание выполнено: " + unlocked[0].title, "ok"), 1100);
    }

    $("amountInput").value = "";
    renderSheet();
  } catch (error) {
    showTradeError(errorText(error));
    haptic("error");
  } finally {
    state.busy = false;
    if (state.sheet.open) updateAction();
  }
}

function showTradeError(text) {
  const box = $("tradeError");
  box.textContent = text;
  box.hidden = false;
}

/* ---------------- data loading ---------------- */

async function sync(silent) {
  if (state.syncing) return;
  if (!initData()) {
    showBootError(
      "Откройте игру через Telegram",
      "Кнопка «Играть» в боте откроет приложение с доступом к вашему профилю.",
      false
    );
    return;
  }

  state.syncing = true;
  try {
    const data = await api("/api/v2/state", {});
    applyState(data);
    state.lastSync = Date.now();
    if (!state.equity.points.length) loadEquity();
    if (!state.tradesLoaded && state.active === "portfolio") loadTrades();
  } catch (error) {
    if (!state.ready) {
      showBootError(errorText(error), "Проверьте интернет и попробуйте снова.", true);
    } else {
      showOffline();
      if (!silent) toast(errorText(error), "bad");
    }
  } finally {
    state.syncing = false;
  }
}

async function loadMarket(silent) {
  if (!state.ready || state.marketBusy) return;
  state.marketBusy = true;
  try {
    const data = await api("/api/v2/market", {});
    applyQuotes(data);
    hideOffline();
  } catch (error) {
    if (!silent) showOffline();
  } finally {
    state.marketBusy = false;
  }
}

async function loadEquity(force) {
  if (!state.ready) return;
  if (!force && state.equity.points.length) return;
  const token = ++state.equity.token;
  state.equity.loading = true;
  charts.equity && charts.equity.setLoading(true);
  try {
    const data = await api("/api/v2/equity", { period: state.equity.period });
    if (token !== state.equity.token) return;
    state.equity.points = data.points || [];
    state.equity.flat = Boolean(data.flat);
    if (typeof data.equityCents === "number") state.equityCents = data.equityCents;
    charts.equity && charts.equity.setData(state.equity.points, state.equity.period, "accent");
    if (!state.equity.points.length) charts.equity && charts.equity.setEmpty("История капитала пока недоступна");
  } catch (error) {
    if (token !== state.equity.token) return;
    charts.equity && charts.equity.setEmpty("Не удалось загрузить историю");
  } finally {
    if (token === state.equity.token) {
      state.equity.loading = false;
      charts.equity && charts.equity.setLoading(false);
    }
  }
}

async function loadPortfolio(force) {
  if (!state.ready) return;
  if (!force && state.portfolio.points.length) return;
  const token = ++state.portfolio.token;
  state.portfolio.loading = true;
  charts.portfolio && charts.portfolio.setLoading(true);
  try {
    const data = await api("/api/v2/equity", { period: state.portfolio.period });
    if (token !== state.portfolio.token) return;
    state.portfolio.points = data.points || [];
    state.portfolio.flat = Boolean(data.flat);
    charts.portfolio && charts.portfolio.setData(state.portfolio.points, state.portfolio.period, "accent");
    if (!state.portfolio.points.length) charts.portfolio && charts.portfolio.setEmpty("История пока недоступна");
  } catch (error) {
    if (token !== state.portfolio.token) return;
    charts.portfolio && charts.portfolio.setEmpty("Не удалось загрузить историю");
  } finally {
    if (token === state.portfolio.token) {
      state.portfolio.loading = false;
      charts.portfolio && charts.portfolio.setLoading(false);
    }
  }
}

async function loadSheetHistory(force) {
  if (!state.sheet.open) return;
  if (!force && state.sheet.points.length) return;
  const token = ++state.sheet.token;
  const symbol = state.sheet.symbol;
  const period = state.sheet.period;
  state.sheet.loading = true;
  state.sheet.unavailable = false;
  charts.sheet && charts.sheet.setLoading(true);
  if (charts.sheet && charts.sheet.tip) charts.sheet.tip.classList.remove("show");
  try {
    const data = await api("/api/v2/history", { symbol, period });
    if (token !== state.sheet.token || symbol !== state.sheet.symbol || period !== state.sheet.period) return;
    const points = data.points || [];
    state.sheet.points = points;
    state.sheet.unavailable = !points.length;
    const sheetAsset = state.assetMap[symbol];
    charts.sheet && charts.sheet.setData(points, period, sheetAsset && sheetAsset.kind === "risk" ? "gold" : "auto");
    if (!points.length) {
      charts.sheet && charts.sheet.setEmpty(data.unavailable ? "Данные по этому активу недоступны" : "Нет данных за этот период");
    }
  } catch (error) {
    if (token !== state.sheet.token) return;
    state.sheet.unavailable = true;
    charts.sheet && charts.sheet.setEmpty("Не удалось загрузить график");
  } finally {
    if (token === state.sheet.token) {
      state.sheet.loading = false;
      charts.sheet && charts.sheet.setLoading(false);
    }
  }
}

async function loadTrades() {
  if (!state.ready || state.tradesBusy) return;
  state.tradesBusy = true;
  try {
    const data = await api("/api/v2/trades", { limit: 20 });
    state.trades = data.trades || [];
    state.tradesLoaded = true;
    renderTrades();
  } catch (error) {
    state.trades = [];
  } finally {
    state.tradesBusy = false;
  }
}

async function loadLeaders(force) {
  if (!state.ready || state.leadersBusy) return;
  if (!force && state.leaders && Date.now() - state.leadersAt < LEADERS_TTL) {
    renderLeaders();
    return;
  }
  state.leadersBusy = true;
  try {
    const data = await api("/api/v2/leaders", {});
    state.leaders = data;
    state.leadersAt = Date.now();
    if (typeof data.playersCount === "number") state.playersCount = data.playersCount;
    renderLeaders();
  } catch (error) {
    if (state.active === "leaders") toast(errorText(error), "bad");
  } finally {
    state.leadersBusy = false;
  }
}

async function loadReferral() {
  if (!state.ready) return;
  try {
    const data = await api("/api/v2/referral", {});
    state.referral = {
      code: data.code,
      link: data.link,
      appLink: data.appLink,
      invited: data.invited,
      rewarded: data.rewarded,
      earnedCents: data.earnedCents,
      bonusCents: data.bonusCents
    };
    renderFriends();
  } catch (error) {}
}

async function loadQuests() {
  if (!state.ready) return;
  try {
    const data = await api("/api/v2/quests", {});
    if (Array.isArray(data.quests)) state.quests = data.quests;
    if (data.cosmetics) state.cosmetics = data.cosmetics;
    renderQuests();
    renderProfile();
  } catch (error) {}
}

/* ---------------- settings ---------------- */

async function saveSettings(patch, successText) {
  if (state.busy || !state.player) return false;
  state.busy = true;
  try {
    const data = await api("/api/v2/settings", patch);
    applyState(data);
    state.leaders = null;
    state.leadersAt = 0;
    if (state.active === "leaders") loadLeaders(true);
    if (successText) toast(successText, "ok");
    haptic("success");
    return true;
  } catch (error) {
    toast(errorText(error), "bad");
    haptic("error");
    return false;
  } finally {
    state.busy = false;
  }
}

async function toggleHidden() {
  if (!state.player) return;
  const next = !state.player.hidden;
  await saveSettings({ hidden: next }, next ? "Вы скрыты из рейтинга" : "Вас снова видно в рейтинге");
}

function openName() {
  if (!state.player) return;
  $("nameInput").value = state.player.name;
  $("nameSheet").classList.add("open");
  $("nameSheet").setAttribute("aria-hidden", "false");
  lockBody();
  syncBackButton();
  setTimeout(() => $("nameInput").focus(), 180);
}

function closeName() {
  $("nameSheet").classList.remove("open");
  $("nameSheet").setAttribute("aria-hidden", "true");
  lockBody();
  syncBackButton();
}

async function saveName() {
  if (state.busy || !state.player) return;
  const name = $("nameInput").value.trim().replace(/\s+/g, " ");
  if (name.length < 2) {
    toast("Имя короче 2 символов", "bad");
    return;
  }
  if (name.length > 24) {
    toast("Имя длиннее 24 символов", "bad");
    return;
  }
  const ok = await saveSettings({ displayName: name }, "Имя сохранено");
  if (ok) closeName();
}

async function toggleFavorite(symbol, on) {
  if (!state.ready || state.busy) return;
  const previous = state.favorites.slice();
  state.favorites = on
    ? Array.from(new Set(previous.concat(symbol)))
    : previous.filter((item) => item !== symbol);
  renderMarket();
  renderFavorites();
  if (state.sheet.open) renderSheet();
  haptic("light");

  try {
    const data = await api("/api/v2/favorites", { symbol, on });
    state.favorites = data.favorites || state.favorites;
    renderMarket();
    renderFavorites();
  } catch (error) {
    state.favorites = previous;
    renderMarket();
    renderFavorites();
    toast(errorText(error), "bad");
  }
}

/* ---------------- колесо фортуны ---------------- */

const WHEEL_COLORS = ["#2ee6b0", "#7c5cff", "#ffd166", "#ff5f7c", "#4cc9f0", "#b388ff"];

function buildWheelDisc(prizes) {
  const disc = $("wheelDisc");
  if (!disc || !prizes.length) return;
  const key = prizes.join(",");
  if (disc.dataset.built === key) return;
  disc.dataset.built = key;
  const n = prizes.length;
  const seg = 360 / n;
  const stops = prizes.map((_, i) => {
    const color = WHEEL_COLORS[i % WHEEL_COLORS.length];
    return color + " " + i * seg + "deg " + (i + 1) * seg + "deg";
  });
  disc.style.background = "conic-gradient(" + stops.join(",") + ")";
  disc.innerHTML = prizes
    .map(
      (cents, i) =>
        `<span class="wheel-label" style="--a:${i * seg + seg / 2}deg">$${Math.round(cents / 100)}</span>`
    )
    .join("");
}

function renderWheel() {
  const wheel = state.wheel;
  if (!wheel) return;
  buildWheelDisc(wheel.prizes || []);
  const left = Math.max(0, Number(wheel.nextAt || 0) - serverNow());
  const can = left <= 0;
  const button = $("spinBtn");
  if (button) {
    button.disabled = state.wheelBusy || !can;
    button.textContent = state.wheelBusy
      ? "Крутим…"
      : can
        ? "Крутить бесплатно"
        : "Следующая через " + waitText(left);
  }
  const note = $("wheelNote");
  if (note) {
    note.textContent = wheel.lastPrizeCents
      ? "Прошлый приз: " + money(wheel.lastPrizeCents) + " · всего выиграно " + money(wheel.totalCents || 0)
      : "Призы: $10 · $50 · $100 · $250 · $500 · $1000";
  }
}

async function loadWheel() {
  try {
    const data = await api("/api/v2/wheel", {});
    state.wheel = data;
    renderWheel();
  } catch (error) {
    toast(errorText(error), "bad");
  }
}

async function spinWheel() {
  if (state.wheelBusy) return;
  const wheel = state.wheel;
  const left = Math.max(0, Number(wheel && wheel.nextAt ? wheel.nextAt : 0) - serverNow());
  if (left > 0) return;

  state.wheelBusy = true;
  renderWheel();
  const disc = $("wheelDisc");
  try {
    const data = await api("/api/v2/wheel/spin", {});
    state.wheel = data;
    const prizes = data.prizes || [];
    const index = Math.max(0, prizes.indexOf(data.prizeCents));
    const seg = 360 / prizes.length;
    const current = Number(disc.dataset.rotation || 0);
    const desired = (360 - (index * seg + seg / 2)) % 360;
    const delta = 360 * 5 + ((desired - (current % 360)) + 360) % 360;
    const target = current + delta;
    disc.dataset.rotation = String(target);
    disc.style.transition = REDUCED ? "none" : "transform 2.6s cubic-bezier(.12,.78,.16,1)";
    disc.style.transform = "rotate(" + target + "deg)";
    haptic("light");
    const reveal = () => {
      applyState(data);
      state.wheel = data;
      toast("Приз: " + money(data.prizeCents), "ok");
      celebrate(true);
      haptic("success");
      renderWheel();
    };
    if (REDUCED) reveal();
    else setTimeout(reveal, 2700);
    const result = $("wheelResult");
    if (result) result.textContent = "Выпало: " + money(data.prizeCents);
  } catch (error) {
    toast(errorText(error), "bad");
    haptic("error");
  } finally {
    state.wheelBusy = false;
    renderWheel();
  }
}

/* ---------------- navigation ---------------- */

function syncPeriodButtons(id, period) {
  const box = $(id);
  if (!box) return;
  box.querySelectorAll("button").forEach((button) => {
    const active = button.dataset.period === period;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
  });
}

function go(name) {
  state.active = name;

  document.querySelectorAll(".screen").forEach((screen) => {
    screen.classList.toggle("active", screen.id === "screen-" + name);
  });

  const navName = isSub(name) ? "more" : name;
  document.querySelectorAll("#nav button").forEach((button) => {
    const active = button.dataset.screen === navName;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });

  window.scrollTo({ top: 0, behavior: REDUCED ? "auto" : "smooth" });
  haptic("light");
  syncBackButton();

  if (name === "market") {
    renderHero();
    renderMarket();
    setTimeout(() => charts.equity && charts.equity.refresh(), 60);
  }
  if (name === "portfolio") {
    renderPortfolio();
    if (!state.tradesLoaded) loadTrades();
    loadPortfolio();
    setTimeout(() => charts.portfolio && charts.portfolio.refresh(), 60);
  }
  if (name === "leaders") {
    renderLeaders();
    loadLeaders();
  }
  if (name === "quests") {
    renderQuests();
    loadQuests();
  }
  if (name === "profile") renderProfile();
  if (name === "shop") renderShop();
  if (name === "friends") {
    renderFriends();
    loadReferral();
  }
  if (name === "favorites") renderFavorites();
  if (name === "wheel") {
    renderWheel();
    loadWheel();
  }
}

/* ---------------- toast / floaters / boot / offline ---------------- */

let toastTimer = null;

const FLOATER_REASON = {
  profit: "цель +100%",
  loss: "стоп −50%",
  timer: "закрыто по таймеру",
  moon: "RISK ×100",
  zero: "RISK в ноль",
  rug: "мем обнулился"
};

/* Плавающее уведомление о закрытой сделке: вместо слова «долларов» —
   значок $ и крупная сумма. */
function floater(item, mode) {
  const box = $("floaters");
  if (!box || !item) return;
  const pnl = Number(item.pnlCents) || 0;
  const up = pnl >= 0;
  const reason = FLOATER_REASON[item.reason] || (mode === "sell" ? "сделка закрыта" : "автозакрытие");
  const node = document.createElement("div");
  node.className = "floater " + (up ? "up" : "down") + (item.symbol === "RISK" ? " gold" : "");
  node.innerHTML = `
    <span class="fl-ico" aria-hidden="true">$</span>
    <span class="fl-main">
      <b>${up ? "+" : "−"}${floaterMoney(pnl)}</b>
      <i>${escapeHtml(item.symbol || "")} · ${escapeHtml(reason)}</i>
    </span>`;
  box.appendChild(node);
  if (!REDUCED) requestAnimationFrame(() => node.classList.add("show"));
  else node.classList.add("show");
  setTimeout(() => {
    node.classList.remove("show");
    node.classList.add("out");
    setTimeout(() => node.remove(), 420);
  }, 3600);
  while (box.children.length > 3) box.firstElementChild.remove();
}

function toast(text, kind) {
  const box = $("toast");
  box.textContent = text;
  box.className = "toast show " + (kind === "bad" ? "bad" : kind === "ok" ? "ok" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    box.className = "toast";
  }, 2800);
}

function showBootError(title, text, retry) {
  $("bootTitle").textContent = title;
  $("bootText").textContent = text || "";
  $("bootRetry").hidden = !retry;
  $("bootBot").hidden = false;
  $("boot").classList.remove("hidden");
}

function hideBoot() {
  $("boot").classList.add("hidden");
}

function showOffline() {
  $("offlineBanner").hidden = false;
}

function hideOffline() {
  $("offlineBanner").hidden = true;
}

/* ---------------- effects ---------------- */

function celebrate(big) {
  if (REDUCED) return;
  const flash = $("flash");
  flash.classList.remove("bad");
  flash.classList.add("play");
  setTimeout(() => flash.classList.remove("play"), 750);

  const canvas = $("confetti");
  if (!canvas) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const colors = ["#35e0c0", "#8affdf", "#ffd76a", "#61a8ff", "#a68cff", "#3ce08d"];
  const particles = [];
  const count = big ? 190 : 90;
  for (let i = 0; i < count; i += 1) {
    const angle = (-Math.PI / 2) + (Math.random() - 0.5) * 2.4;
    const speed = 5 + Math.random() * 10;
    particles.push({
      x: width / 2 + (Math.random() - 0.5) * 160,
      y: height * 0.44,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 1,
      decay: 0.012 + Math.random() * 0.012,
      size: 3 + Math.random() * 5,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * Math.PI
    });
  }

  const started = performance.now();
  function frame(now) {
    const elapsed = now - started;
    ctx.clearRect(0, 0, width, height);
    let alive = false;
    for (const particle of particles) {
      if (particle.life <= 0) continue;
      alive = true;
      particle.vy += 0.22;
      particle.vx *= 0.992;
      particle.x += particle.vx;
      particle.y += particle.vy;
      particle.rot += 0.08;
      particle.life -= particle.decay;
      ctx.save();
      ctx.globalAlpha = Math.max(0, particle.life);
      ctx.translate(particle.x, particle.y);
      ctx.rotate(particle.rot);
      ctx.fillStyle = particle.color;
      ctx.fillRect(-particle.size / 2, -particle.size / 2, particle.size, particle.size * 0.55);
      ctx.restore();
    }
    if (alive && elapsed < 1800) requestAnimationFrame(frame);
    else ctx.clearRect(0, 0, width, height);
  }
  requestAnimationFrame(frame);
}

/* ---------------- copy / share ---------------- */

async function copyText(text) {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch (err) {
      return false;
    }
  }
}

async function copyRef() {
  const link = state.referral ? state.referral.appLink || state.referral.link : "";
  const ok = await copyText(link);
  toast(ok ? "Ссылка скопирована" : "Не удалось скопировать. Выделите ссылку вручную.", ok ? "ok" : "bad");
  haptic(ok ? "light" : "error");
}

function shareRef() {
  const link = state.referral ? state.referral.appLink || state.referral.link : "";
  if (!link) return;
  const url = "https://t.me/share/url?url=" + encodeURIComponent(link) + "&text=" + encodeURIComponent("Заходи в SENDS — учебная биржа в Telegram");
  if (tg && typeof tg.openTelegramLink === "function") {
    try {
      tg.openTelegramLink(url);
      return;
    } catch (error) {}
  }
  try {
    window.open(url, "_blank");
  } catch (error) {
    copyRef();
  }
}

function openShop() {
  const url = "https://t.me/" + BOT_USERNAME + "?start=shop";
  if (tg && typeof tg.openTelegramLink === "function") {
    try {
      tg.openTelegramLink(url);
      return;
    } catch (error) {}
  }
  try {
    window.open(url, "_blank");
  } catch (error) {
    toast("Откройте @" + BOT_USERNAME + " в Telegram", "bad");
  }
}

/* ---------------- wiring ---------------- */

function wire() {
  document.querySelectorAll("#nav button").forEach((button) => {
    button.addEventListener("click", () => go(button.dataset.screen));
  });

  document.querySelectorAll("[data-open]").forEach((button) => {
    button.addEventListener("click", () => go(button.dataset.open));
  });

  document.querySelectorAll("[data-back]").forEach((button) => {
    button.addEventListener("click", () => go(button.dataset.back));
  });

  const meCard = $("meCard");
  if (meCard) meCard.addEventListener("click", () => go("profile"));

  const spinBtn = $("spinBtn");
  if (spinBtn) spinBtn.addEventListener("click", spinWheel);

  $("toMarket").addEventListener("click", () => go("market"));
  $("favToMarket").addEventListener("click", () => go("market"));

  const assetList = $("assetList");
  assetList.addEventListener("click", (event) => {
    const star = event.target.closest("[data-star]");
    if (star) {
      event.stopPropagation();
      const symbol = star.dataset.star;
      toggleFavorite(symbol, !state.favorites.includes(symbol));
      return;
    }
    const row = event.target.closest("[data-symbol]");
    if (row) openSheet(row.dataset.symbol);
  });
  assetList.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (event.target.closest("[data-star]")) return;
    const row = event.target.closest("[data-symbol]");
    if (row) {
      event.preventDefault();
      openSheet(row.dataset.symbol);
    }
  });

  $("holdList").addEventListener("click", (event) => {
    const row = event.target.closest("[data-symbol]");
    if (row) openSheet(row.dataset.symbol);
  });
  $("favoriteList").addEventListener("click", (event) => {
    const star = event.target.closest("[data-star]");
    if (star) {
      event.stopPropagation();
      const symbol = star.dataset.star;
      toggleFavorite(symbol, !state.favorites.includes(symbol));
      return;
    }
    const row = event.target.closest("[data-symbol]");
    if (row) openSheet(row.dataset.symbol);
  });

  $("marketFilters").addEventListener("click", (event) => {
    const button = event.target.closest("[data-filter]");
    if (!button) return;
    state.filter = button.dataset.filter;
    haptic("light");
    renderMarket();
  });

  const periodMap = [
    ["equityPeriods", "equity", loadEquity],
    ["portfolioPeriods", "portfolio", loadPortfolio]
  ];
  for (const [id, key, loader] of periodMap) {
    const box = $(id);
    if (!box) continue;
    box.addEventListener("click", (event) => {
      const button = event.target.closest("[data-period]");
      if (!button) return;
      const period = button.dataset.period;
      if (!period || state[key].period === period) return;
      state[key].period = period;
      state[key].points = [];
      syncPeriodButtons(id, period);
      haptic("light");
      loader(true);
    });
  }

  $("sheetPeriods").addEventListener("click", (event) => {
    const button = event.target.closest("[data-period]");
    if (!button) return;
    const period = button.dataset.period;
    if (!period || state.sheet.period === period) return;
    state.sheet.period = period;
    state.sheet.points = [];
    syncPeriodButtons("sheetPeriods", period);
    haptic("light");
    loadSheetHistory(true);
  });

  $("sheetClose").addEventListener("click", closeSheet);
  $("sheetBackdrop").addEventListener("click", () => {
    if (isNameOpen()) closeName();
    else closeSheet();
  });

  document.querySelectorAll("#sideTabs button").forEach((button) => {
    button.addEventListener("click", () => {
      state.sheet.side = button.dataset.side === "sell" ? "sell" : "buy";
      $("amountInput").value = "";
      haptic("light");
      renderSheet();
    });
  });

  $("chips").addEventListener("click", (event) => {
    const chip = event.target.closest(".chip");
    if (!chip) return;
    const holding = holdingFor(state.sheet.symbol);
    if (chip.dataset.amount) {
      $("amountInput").value = String(Number(chip.dataset.amount) / 100);
    } else if (chip.dataset.part && holding) {
      const part = Number(chip.dataset.part) || 0;
      const qty = (holding.qty * part) / 100;
      $("amountInput").value = String(Math.round(qty * 1e6) / 1e6).replace(".", ",");
    }
    updateAction();
  });

  $("amountInput").addEventListener("input", updateAction);
  $("tradeBtn").addEventListener("click", executeTrade);

  $("leaderSeg").addEventListener("click", (event) => {
    const button = event.target.closest("[data-kind]");
    if (!button) return;
    state.leaderKind = button.dataset.kind;
    renderLeaders();
    haptic("light");
  });

  $("hideToggle").addEventListener("click", toggleHidden);
  $("editName").addEventListener("click", openName);
  $("nameCancel").addEventListener("click", closeName);
  $("nameSave").addEventListener("click", saveName);
  $("nameInput").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      saveName();
    }
  });

  $("frameRow").addEventListener("click", (event) => {
    const button = event.target.closest("[data-frame]");
    if (!button || !state.player) return;
    if (button.dataset.locked) {
      toast("Эта рамка откроется за задание", "bad");
      return;
    }
    const value = button.dataset.frame;
    if (value === state.player.frame) return;
    saveSettings({ frame: value }, "Рамка применена");
  });

  $("glowRow").addEventListener("click", (event) => {
    const button = event.target.closest("[data-glow]");
    if (!button || !state.player) return;
    if (button.dataset.locked) {
      toast("Это свечение откроется за задание", "bad");
      return;
    }
    const value = button.dataset.glow;
    if (value === state.player.glow) return;
    saveSettings({ glow: value }, "Свечение применено");
  });

  $("copyRef").addEventListener("click", copyRef);
  $("shareRef").addEventListener("click", shareRef);
  $("buyStars").addEventListener("click", () => {
    haptic("light");
    openShop();
  });

  $("refreshBtn").addEventListener("click", async () => {
    if (state.syncing) return;
    const button = $("refreshBtn");
    button.classList.add("spin");
    haptic("light");
    await Promise.all([sync(true), loadMarket(true)]);
    loadEquity(true);
    if (state.active === "portfolio") loadPortfolio(true);
    if (state.sheet.open) loadSheetHistory(true);
    setTimeout(() => button.classList.remove("spin"), 700);
  });

  $("offlineRetry").addEventListener("click", () => {
    hideOffline();
    sync(false);
  });

  $("bootRetry").addEventListener("click", () => {
    $("bootTitle").textContent = "Загружаем игру…";
    $("bootText").textContent = "Проверяем профиль и цены.";
    $("bootRetry").hidden = true;
    sync(false);
  });

  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (isNameOpen()) closeName();
    else if (isSheetOpen()) closeSheet();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.ready) {
      sync(true);
      loadMarket(true);
    }
  });
}

/* ---------------- ticker ---------------- */

function startTicker() {
  if (state.timers.length) return;
  state.timers.push(
    setInterval(() => {
      if (document.visibilityState !== "visible" || !state.ready) return;
      // Цены нужны только рынку и открытой шторке — на остальных экранах не дёргаем сеть.
      if (screenActive("market") || state.sheet.open) loadMarket(true);
      if (Date.now() - state.lastSync > 60000) sync(true);
    }, MARKET_MS)
  );
  state.timers.push(
    setInterval(() => {
      if (document.visibilityState !== "visible" || !state.ready) return;
      if (state.active === "leaders" && Date.now() - state.leadersAt > LEADERS_TTL) loadLeaders(false);
      if (state.active === "wheel") renderWheel();
      tickTimers();
    }, 1000)
  );
}

/* ---------------- boot ---------------- */

async function boot() {
  charts.equity = createChart($("equityCanvas"), $("equityTip"), { empty: $("equityEmpty") });
  charts.portfolio = createChart($("portfolioCanvas"), $("portfolioTip"), {});
  charts.sheet = createChart($("sheetCanvas"), $("sheetTip"), { empty: $("sheetEmpty"), loading: $("sheetLoading") });

  wire();
  syncPeriodButtons("equityPeriods", state.equity.period);
  syncPeriodButtons("portfolioPeriods", state.portfolio.period);
  syncPeriodButtons("sheetPeriods", state.sheet.period);

  setupTelegram();
  const sdkReady = window.__tgSdkReady || Promise.resolve();

  if (!initData()) {
    await sdkReady;
    setupTelegram();
    showBootError(
      "Откройте игру через Telegram",
      "Кнопка «Играть» в боте откроет приложение с доступом к вашему профилю.",
      false
    );
    return;
  }

  // Профиль грузим сразу, не дожидаясь telegram-web-app.js: он может отвечать до 2,5 с.
  const firstSync = sync(false);
  await sdkReady;
  setupTelegram();
  await firstSync;
  if (state.ready) startTicker();
}

boot();
