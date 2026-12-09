import { createEngine } from "./game.js?v=20261209c";

/* ============================================================
   SENDS — виртуальная биржа для Telegram.
   Баланс, портфель и сделки — на сервере. Цены считаются локально
   по общей формуле и не требуют запросов.
   ============================================================ */

const API_URL = "https://sends-api.deparic67.workers.dev";
const START_CENTS = 10000;
const TICK_MS = 5000;

const $ = (id) => document.getElementById(id);

const nfMoney = new Intl.NumberFormat("ru-RU", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});
const nfPct = new Intl.NumberFormat("ru-RU", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});
const nfQty = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 4 });

const nfDate = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric"
});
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

function pct(value) {
  const number = Number(value) || 0;
  const clean = Math.abs(number) < 0.005 ? 0 : number;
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
  return value > 0.00001 ? "up" : value < -0.00001 ? "down" : "";
}

function parseNumber(raw) {
  const normalized = String(raw == null ? "" : raw)
    .replace(/\s+/g, "")
    .replace(",", ".");
  const value = Number(normalized);
  return Number.isFinite(value) ? value : NaN;
}

/* ---------- Telegram ---------- */

let tg = null;

function hashParams() {
  const out = {};
  const raw = String(location.hash || "").replace(/^#/, "");
  if (!raw) return out;
  const parts = raw.split("&");
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq);
    try {
      out[key] = decodeURIComponent(part.slice(eq + 1));
    } catch (error) {
      out[key] = part.slice(eq + 1);
    }
  }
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
    r: rgb.r + (255 - rgb.r) * 0.2,
    g: rgb.g + (255 - rgb.g) * 0.2,
    b: rgb.b + (255 - rgb.b) * 0.2
  };
  const root = document.documentElement.style;
  root.setProperty("--accent", hex);
  root.setProperty("--accent-2", rgbToHex(light));
  root.setProperty("--accent-rgb", `${rgb.r},${rgb.g},${rgb.b}`);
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
    if (tg.setHeaderColor) tg.setHeaderColor("#08090c");
    if (tg.setBackgroundColor) tg.setBackgroundColor("#08090c");
    if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
  } catch (error) {}

  const theme = tg.themeParams || {};
  let accent = theme.button_color || "";
  if (!accent) {
    const fromHash = hashParams().tgWebAppThemeParams;
    if (fromHash) {
      try {
        accent = JSON.parse(fromHash).button_color || "";
      } catch (error) {}
    }
  }
  if (/^#[0-9a-f]{6}$/i.test(accent)) applyAccent(accent);

  if (tg.BackButton) {
    tg.BackButton.onClick(() => {
      if (isRenameOpen()) closeRename();
      else if (isSheetOpen()) closeSheet();
    });
  }
}

/* ---------- API ---------- */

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
  name_too_short: "Имя короче 2 символов.",
  name_too_long: "Имя длиннее 24 символов.",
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

/* ---------- state ---------- */

const state = {
  ready: false,
  spec: null,
  specKey: "",
  engine: null,
  me: null,
  prices: {},
  step: -1,
  clockSkew: 0,
  active: "market",
  leaderKind: "balance",
  leaders: null,
  leadersAt: 0,
  leadersBusy: false,
  history: [],
  historyLoaded: false,
  sheet: { symbol: null, side: "buy", controlsKey: "" },
  busy: false,
  timer: null
};

function holdingFor(symbol) {
  if (!state.me) return null;
  return state.me.holdings.find((item) => item.symbol === symbol) || null;
}

function applyState(data) {
  if (!data || !data.spec || !data.player) return;

  const specKey = JSON.stringify(data.spec);
  if (!state.engine || state.specKey !== specKey) {
    state.spec = data.spec;
    state.specKey = specKey;
    state.engine = createEngine(data.spec);
  }

  state.me = data;
  state.clockSkew = Number(data.serverTime || Date.now()) - Date.now();
  state.step = -1;
  state.ready = true;
  recompute(true);
  hideBoot();
}

function recompute(force) {
  if (!state.me || !state.engine) return;

  const now = Date.now() + state.clockSkew;
  const step = state.engine.stepAt(now);
  if (!force && step === state.step) return;
  state.step = step;
  state.prices = state.engine.pricesAt(step);

  const me = state.me;
  let stock = 0;
  for (const item of me.holdings) {
    const price = state.prices[item.symbol] || item.priceCents || 0;
    item.priceCents = price;
    item.valueCents = Math.round(item.qty * price);
    const cost = Math.round(item.qty * item.avgPriceCents);
    item.pnlCents = item.valueCents - cost;
    item.pnlPct = cost > 0 ? (item.pnlCents / cost) * 100 : 0;
    stock += item.valueCents;
  }
  me.stockCents = stock;
  me.equityCents = me.player.cashCents + stock;

  const base = START_CENTS + (me.player.depositsCents || 0);
  me.profitPct = base > 0 ? ((me.equityCents - base) / base) * 100 : 0;

  renderAll();
}

function changePct(symbol, ticks) {
  if (!state.engine) return 0;
  const now = state.prices[symbol];
  const prev = state.engine.priceAt(symbol, state.step - (ticks || 12));
  if (!now || !prev) return 0;
  return ((now - prev) / prev) * 100;
}

/* ---------- charts ---------- */

function linePath(values, width, height, pad) {
  const total = values.length;
  if (!total) return "";
  if (total === 1) return `M${pad} ${height / 2}`;

  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }

  const span = max - min || 1;
  const flat = max === min;
  const stepX = (width - pad * 2) / (total - 1);
  let path = "";

  for (let i = 0; i < total; i += 1) {
    const x = pad + i * stepX;
    const y = flat
      ? height / 2
      : pad + (1 - (values[i] - min) / span) * (height - pad * 2);
    path += `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)} `;
  }
  return path.trim();
}

function areaPath(values, width, height, pad) {
  const line = linePath(values, width, height, pad);
  if (!line) return "";
  return (
    line +
    ` L${(width - pad).toFixed(2)} ${(height - pad).toFixed(2)}` +
    ` L${pad} ${(height - pad).toFixed(2)} Z`
  );
}

function portfolioSeries(count) {
  if (!state.me || !state.engine) return [];
  const out = [];
  const total = Math.max(2, Math.min(80, count));
  for (let s = state.step - total + 1; s <= state.step; s += 1) {
    let value = state.me.player.cashCents;
    for (const item of state.me.holdings) {
      value += item.qty * state.engine.priceAt(item.symbol, s);
    }
    out.push(value);
  }
  return out;
}

function sparkFor(symbol) {
  const values = state.engine.history(symbol, state.step, 24);
  return linePath(values, 64, 26, 2);
}

/* ---------- rendering ---------- */

function renderAll() {
  if (!state.me) return;
  renderHero();
  renderMarket();
  renderPortfolio();
  renderProfile();
  if (state.active === "leaders") renderLeaders();
  if (state.sheet.symbol) renderSheet();
}

function renderHero() {
  const me = state.me;
  $("equityValue").textContent = money(me.equityCents);

  const delta = $("equityDelta");
  delta.textContent = pct(me.profitPct);
  delta.className = "pill " + classFor(me.profitPct);

  $("cashValue").textContent = money(me.player.cashCents);
  $("stockValue").textContent = money(me.stockCents);
  $("whoBtn").textContent = me.player.name;

  const chart = $("heroChart");
  chart.classList.toggle("down", me.profitPct < 0);

  const values = portfolioSeries(36);
  $("heroPath").setAttribute("d", linePath(values, 300, 64, 4));
  $("heroArea").setAttribute("d", areaPath(values, 300, 64, 4));
}

function assetRow(asset) {
  const price = state.prices[asset.symbol] || asset.baseCents;
  const change = changePct(asset.symbol, 12);
  const path = sparkFor(asset.symbol);
  const tone = classFor(change);

  return `
    <button class="row" data-symbol="${escapeHtml(asset.symbol)}" type="button">
      <span class="mark">${escapeHtml(asset.symbol.slice(0, 1))}</span>
      <span class="row-main">
        <b>${escapeHtml(asset.name)}</b>
        <span class="row-sub">${escapeHtml(asset.symbol)} · ${escapeHtml(asset.sector)}</span>
      </span>
      <span class="spark ${tone}">
        <svg viewBox="0 0 64 26" preserveAspectRatio="none" aria-hidden="true">
          <path d="${path}"></path>
        </svg>
      </span>
      <span class="price">
        <b>${money(price)}</b>
        <span class="delta ${tone}">${pct(change)}</span>
      </span>
    </button>`;
}

function renderMarket() {
  if (!state.engine) return;
  const assets = state.engine.assets;
  const stocks = assets.filter((asset) => asset.kind === "stock");
  const currencies = assets.filter((asset) => asset.kind !== "stock");

  $("stockList").innerHTML = stocks.map(assetRow).join("");
  $("currencyList").innerHTML = currencies.map(assetRow).join("");
}

function renderPortfolio() {
  const me = state.me;
  $("cashBig").textContent = money(me.player.cashCents);
  $("stockBig").textContent = money(me.stockCents);

  const holdings = me.holdings.filter((item) => item.qty > 0);
  $("holdCount").textContent = holdings.length
    ? `${holdings.length} ${holdings.length === 1 ? "бумага" : "бумаги"}`
    : "";
  $("holdEmpty").hidden = holdings.length > 0;

  $("holdList").innerHTML = holdings
    .map((item) => {
      const asset = state.engine.assets[state.engine.index.get(item.symbol)];
      const tone = classFor(item.pnlCents);
      return `
        <button class="row" data-symbol="${escapeHtml(item.symbol)}" type="button">
          <span class="mark">${escapeHtml(item.symbol.slice(0, 1))}</span>
          <span class="row-main">
            <b>${escapeHtml((asset && asset.name) || item.symbol)}</b>
            <span class="row-sub">${qtyText(item.qty)} шт · средняя ${money(item.avgPriceCents)}</span>
          </span>
          <span class="price">
            <b>${money(item.valueCents)}</b>
            <span class="delta ${tone}">${pct(item.pnlPct)}</span>
          </span>
        </button>`;
    })
    .join("");

  renderHistory();

  const hidden = me.player.hidden;
  $("hideToggle").classList.toggle("on", hidden);
  $("hideToggle").setAttribute("aria-checked", hidden ? "true" : "false");
}

function renderHistory() {
  const list = $("tradeList");
  const trades = state.history;
  $("tradeEmpty").hidden = trades.length > 0;

  list.innerHTML = trades
    .map((trade) => {
      const buy = trade.side === "buy";
      return `
        <div class="trade-row">
          <span class="side-dot ${buy ? "buy" : "sell"}">${buy ? "+" : "−"}</span>
          <span class="tr-main">
            <b>${buy ? "Купили" : "Продали"} ${qtyText(trade.qty)} ${escapeHtml(trade.symbol)}</b>
            <span class="row-sub">${money(trade.amountCents)} · ${nfDateTime.format(new Date(trade.createdAt))}</span>
          </span>
          <span class="tr-price">${money(trade.priceCents)}</span>
        </div>`;
    })
    .join("");
}

function renderProfile() {
  const me = state.me;
  const player = me.player;

  $("pname").textContent = player.name;
  $("whoBtn").textContent = player.name;
  $("avatar").textContent = (player.name || "?").slice(0, 1).toUpperCase();
  $("psince").textContent = "в игре с " + nfDate.format(new Date(player.createdAt));

  $("pCash").textContent = money(player.cashCents);
  $("pStock").textContent = money(me.stockCents);
  $("pEquity").textContent = money(me.equityCents);
  $("pProfit").textContent = pct(me.profitPct);
  $("pProfit").className = classFor(me.profitPct);
  $("pRank").textContent = me.rank > 0 ? `#${me.rank}` : "—";
  $("pTrades").textContent = String(player.tradesCount || 0);

  $("hideToggle").classList.toggle("on", Boolean(player.hidden));
  $("hideToggle").setAttribute("aria-checked", player.hidden ? "true" : "false");
}

function renderLeaders() {
  const hint = $("leadersHint");
  const list = $("leaderList");
  const kind = state.leaderKind;

  document.querySelectorAll("#leadSeg button").forEach((button) => {
    const active = button.dataset.kind === kind;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
  });

  hint.textContent = kind === "balance" ? "топ-10 по капиталу" : "топ-10 по прибыли";

  if (!state.leaders) {
    list.innerHTML = `<div class="row skeleton"><span class="row-main"><b>Загружаем рейтинг…</b><span class="row-sub">Это займёт секунду</span></span></div>`;
    $("youCard").innerHTML = "";
    return;
  }

  const rows = (kind === "balance" ? state.leaders.balance : state.leaders.traders) || [];
  if (!rows.length) {
    list.innerHTML = `<div class="empty"><div class="empty-title">Пока никого нет</div><div class="empty-sub">Станьте первым в рейтинге.</div></div>`;
  } else {
    list.innerHTML = rows
      .map((row, index) => {
        const value = kind === "balance" ? money(row.equityCents) : pct(row.profitPct);
        return `
          <div class="lead-row ${row.me ? "me" : ""}">
            <span class="rank">${index + 1}</span>
            <span class="lead-name">${escapeHtml(row.name)}${row.me ? '<i class="tag">вы</i>' : ""}</span>
            <span class="lead-value">${value}</span>
          </div>`;
      })
      .join("");
  }

  const you = state.leaders.you;
  if (you) {
    const rank = kind === "balance" ? you.balanceRank : you.traderRank;
    $("youCard").innerHTML = `
      <div class="card you">
        <div class="you-left">
          <span class="label">Ваше место</span>
          <b>${rank > 0 ? `#${rank}` : "—"}</b>
        </div>
        <div class="you-right">
          <b>${money(you.equityCents)}</b>
          <span class="${classFor(you.profitPct)}">${pct(you.profitPct)}</span>
        </div>
      </div>`;
  } else {
    $("youCard").innerHTML = `
      <div class="card you hidden-note">
        <span>Вы скрыты из рейтинга. Включить показ можно в профиле.</span>
      </div>`;
  }
}

/* ---------- trade sheet ---------- */

function isSheetOpen() {
  return $("sheet").classList.contains("open");
}

function isRenameOpen() {
  return $("renameSheet").classList.contains("open");
}

function syncBackButton() {
  if (!tg || !tg.BackButton) return;
  try {
    if (isSheetOpen() || isRenameOpen()) tg.BackButton.show();
    else tg.BackButton.hide();
  } catch (error) {}
}

function lockBody() {
  document.body.classList.toggle("sheet-open", isSheetOpen() || isRenameOpen());
  $("backdrop").classList.toggle("show", isSheetOpen() || isRenameOpen());
}

function openSheet(symbol) {
  const asset = state.engine && state.engine.assets[state.engine.index.get(symbol)];
  if (!asset) return;

  state.sheet.symbol = symbol;
  state.sheet.side = "buy";
  state.sheet.controlsKey = "";
  $("amountInput").value = "";

  const sheet = $("sheet");
  sheet.classList.add("open");
  sheet.setAttribute("aria-hidden", "false");
  lockBody();
  syncBackButton();
  renderSheet(true);
}

function closeSheet() {
  const sheet = $("sheet");
  sheet.classList.remove("open");
  sheet.setAttribute("aria-hidden", "true");
  state.sheet.symbol = null;
  state.sheet.controlsKey = "";
  lockBody();
  syncBackButton();
}

function sheetControlsKey() {
  return state.sheet.symbol + ":" + state.sheet.side;
}

function renderSheet(forceControls) {
  const symbol = state.sheet.symbol;
  if (!symbol || !state.engine) return;

  const index = state.engine.index.get(symbol);
  const asset = state.engine.assets[index];
  const price = state.prices[symbol] || asset.baseCents;
  const change = changePct(symbol, 12);
  const tone = classFor(change);

  $("sheetMark").textContent = symbol.slice(0, 1);
  $("sheetName").textContent = asset.name;
  $("sheetMeta").textContent = `${symbol} · ${asset.sector}`;
  $("sheetPrice").textContent = money(price);

  const delta = $("sheetDelta");
  delta.textContent = pct(change);
  delta.className = "delta " + tone;

  const chart = document.querySelector(".sheet-chart");
  if (chart) chart.classList.toggle("down", change < 0);

  const values = state.engine.history(symbol, state.step, 40);
  $("sheetPath").setAttribute("d", linePath(values, 300, 90, 4));
  $("sheetArea").setAttribute("d", areaPath(values, 300, 90, 4));

  const holding = holdingFor(symbol);
  const position = $("sheetPos");
  if (holding && holding.qty > 0) {
    const pnlTone = classFor(holding.pnlCents);
    position.innerHTML = `
      <span>У вас <b>${qtyText(holding.qty)}</b> шт.</span>
      <span>${money(holding.valueCents)} · <i class="${pnlTone}">${pct(holding.pnlPct)}</i></span>`;
  } else {
    position.innerHTML = `<span>У вас нет этой бумаги.</span>`;
  }

  document.querySelectorAll("#sideTabs button").forEach((button) => {
    const active = button.dataset.side === state.sheet.side;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
  });

  $("amountPrefix").textContent = state.sheet.side === "buy" ? "$" : "шт";
  $("amountInput").setAttribute(
    "aria-label",
    state.sheet.side === "buy" ? "Сумма покупки в долларах" : "Количество бумаг для продажи"
  );

  const key = sheetControlsKey();
  if (forceControls || state.sheet.controlsKey !== key) {
    state.sheet.controlsKey = key;
    buildChips(holding);
  }

  updateAction(holding);
}

function buildChips(holding) {
  const chips = $("chips");
  if (state.sheet.side === "buy") {
    const cash = state.me.player.cashCents;
    const presets = [1000, 2500, 5000, 10000].filter((value) => value <= cash);
    let html = presets
      .map((value) => `<button class="chip" data-amount="${value}" type="button">$${value / 100}</button>`)
      .join("");
    if (cash >= 100) {
      html += `<button class="chip" data-amount="${cash}" type="button">Макс</button>`;
    }
    chips.innerHTML = html;
  } else {
    chips.innerHTML = [25, 50, 100]
      .map((part) => `<button class="chip" data-part="${part}" type="button">${part}%</button>`)
      .join("");
  }
}

function updateAction(holding) {
  const input = $("amountInput");
  const button = $("tradeBtn");
  const side = state.sheet.side;
  const hasHolding = Boolean(holding && holding.qty > 0);

  if (!state.me) {
    button.disabled = true;
    return;
  }

  if (side === "buy") {
    const amount = Math.round(parseNumber(input.value) * 100);
    const cash = state.me.player.cashCents;
    button.textContent = amount >= 100 ? `Купить на ${money(amount)}` : "Купить";
    button.disabled = state.busy || cash < 100;
    if (cash < 100) button.textContent = "Недостаточно денег";
  } else {
    const qty = parseNumber(input.value);
    button.textContent =
      Number.isFinite(qty) && qty > 0 ? `Продать ${qtyText(qty)}` : "Продать всё";
    button.disabled = state.busy || !hasHolding;
    if (!hasHolding) button.textContent = "Нет бумаг";
  }
}

async function executeTrade() {
  if (state.busy || !state.me) return;

  const symbol = state.sheet.symbol;
  if (!symbol) return;
  const holding = holdingFor(symbol);
  const side = state.sheet.side;

  let body;
  if (side === "buy") {
    const amount = Math.round(parseNumber($("amountInput").value) * 100);
    if (!Number.isFinite(amount) || amount < 100) {
      toast("Введите сумму от $1", "bad");
      return;
    }
    if (amount > state.me.player.cashCents) {
      toast("Недостаточно денег", "bad");
      return;
    }
    body = { symbol, side: "buy", amountCents: amount };
  } else {
    if (!holding || holding.qty <= 0) {
      toast("Этих бумаг у вас нет", "bad");
      return;
    }
    const typed = parseNumber($("amountInput").value);
    const qty = Number.isFinite(typed) && typed > 0 ? Math.min(typed, holding.qty) : holding.qty;
    body = { symbol, side: "sell", qty };
  }

  state.busy = true;
  updateAction(holding);
  try {
    const data = await api("/api/trade", body);
    applyState(data);
    state.historyLoaded = false;
    if (state.active === "portfolio") loadHistory();

    const trade = data.trade || {};
    const done = side === "buy"
      ? `Куплено ${qtyText(trade.qty)} ${symbol} за ${money(trade.amountCents)}`
      : `Продано ${qtyText(trade.qty)} ${symbol} за ${money(trade.amountCents)}`;
    toast(done, "ok");
    haptic("success");
  } catch (error) {
    toast(errorText(error), "bad");
    haptic("error");
  } finally {
    state.busy = false;
    renderSheet();
  }
}

/* ---------- leaders / history ---------- */

async function loadLeaders(force) {
  if (!state.me || state.leadersBusy) return;
  if (!force && Date.now() - state.leadersAt < 15000) return;

  state.leadersBusy = true;
  try {
    const data = await api("/api/leaders", {});
    state.leaders = data;
    state.leadersAt = Date.now();
    renderLeaders();
  } catch (error) {
    if (state.active === "leaders") toast(errorText(error), "bad");
  } finally {
    state.leadersBusy = false;
  }
}

async function loadHistory() {
  if (!state.me) return;
  try {
    const data = await api("/api/history", { limit: 12 });
    state.history = Array.isArray(data.trades) ? data.trades : [];
    state.historyLoaded = true;
    renderHistory();
  } catch (error) {
    state.history = [];
    renderHistory();
  }
}

/* ---------- settings ---------- */

async function toggleHidden() {
  if (state.busy || !state.me) return;
  const next = !state.me.player.hidden;
  state.busy = true;
  try {
    const data = await api("/api/settings", { hidden: next });
    applyState(data);
    state.leaders = null;
    state.leadersAt = 0;
    if (state.active === "leaders") loadLeaders(true);
    toast(next ? "Вы скрыты из рейтинга" : "Вас снова видно в рейтинге", "ok");
  } catch (error) {
    toast(errorText(error), "bad");
  } finally {
    state.busy = false;
  }
}

function openRename() {
  if (!state.me) return;
  $("nameInput").value = state.me.player.name;
  $("renameSheet").classList.add("open");
  $("renameSheet").setAttribute("aria-hidden", "false");
  lockBody();
  syncBackButton();
  setTimeout(() => $("nameInput").focus(), 180);
}

function closeRename() {
  $("renameSheet").classList.remove("open");
  $("renameSheet").setAttribute("aria-hidden", "true");
  lockBody();
  syncBackButton();
}

async function saveName() {
  if (state.busy || !state.me) return;
  const name = $("nameInput").value.trim().replace(/\s+/g, " ");

  if (name.length < 2) {
    toast("Имя короче 2 символов", "bad");
    return;
  }
  if (name.length > 24) {
    toast("Имя длиннее 24 символов", "bad");
    return;
  }

  state.busy = true;
  try {
    const data = await api("/api/settings", { displayName: name });
    applyState(data);
    state.leaders = null;
    state.leadersAt = 0;
    closeRename();
    toast("Имя сохранено", "ok");
  } catch (error) {
    toast(errorText(error), "bad");
  } finally {
    state.busy = false;
  }
}

/* ---------- navigation ---------- */

function go(name) {
  state.active = name;

  document.querySelectorAll(".screen").forEach((screen) => {
    screen.classList.toggle("active", screen.id === "screen-" + name);
  });
  document.querySelectorAll(".nav button").forEach((button) => {
    const active = button.dataset.screen === name;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });

  window.scrollTo({ top: 0, behavior: "smooth" });
  haptic("light");

  if (name === "leaders") {
    renderLeaders();
    loadLeaders(false);
  }
  if (name === "portfolio") {
    renderPortfolio();
    if (!state.historyLoaded) loadHistory();
  }
  if (name === "profile") renderProfile();
}

/* ---------- toast / boot ---------- */

let toastTimer = null;

function toast(text, kind) {
  const box = $("toast");
  box.textContent = text;
  box.className = "toast show " + (kind === "bad" ? "bad" : kind === "ok" ? "ok" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    box.className = "toast";
  }, 2600);
}

function haptic(kind) {
  if (!tg || !tg.HapticFeedback) return;
  try {
    if (kind === "success" || kind === "error") {
      tg.HapticFeedback.notificationOccurred(kind);
    } else {
      tg.HapticFeedback.impactOccurred(kind || "light");
    }
  } catch (error) {}
}

function showBootError(title, text, retry) {
  $("bootTitle").textContent = title;
  $("bootText").textContent = text || "";
  $("bootRetry").hidden = !retry;
  $("boot").classList.remove("hidden");
}

function hideBoot() {
  $("boot").classList.add("hidden");
}

/* ---------- sync ---------- */

let syncBusy = false;

async function sync(silent) {
  if (syncBusy) return;
  syncBusy = true;

  if (!initData()) {
    showBootError(
      "Откройте игру через Telegram",
      "Кнопка «Играть» в боте откроет приложение с доступом к вашему профилю.",
      false
    );
    syncBusy = false;
    return;
  }

  try {
    const data = await api("/api/me");
    applyState(data);
    state.historyLoaded = false;
  } catch (error) {
    if (!state.ready) {
      showBootError(errorText(error), "Проверьте интернет и попробуйте снова.", true);
    } else if (!silent) {
      toast(errorText(error), "bad");
    }
  } finally {
    syncBusy = false;
  }
}

function startTicker() {
  if (state.timer) return;

  state.timer = setInterval(() => {
    if (!state.me) return;
    recompute(false);
    if (state.active === "leaders" && Date.now() - state.leadersAt > 25000) {
      loadLeaders(false);
    }
  }, 1000);

  setInterval(() => {
    if (document.visibilityState === "visible") sync(true);
  }, 30000);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") sync(true);
  });
}

/* ---------- wiring ---------- */

function wire() {
  document.querySelectorAll(".nav button").forEach((button) => {
    button.addEventListener("click", () => go(button.dataset.screen));
  });

  $("whoBtn").addEventListener("click", () => go("profile"));
  $("toMarket").addEventListener("click", () => go("market"));

  ["stockList", "currencyList", "holdList"].forEach((id) => {
    $(id).addEventListener("click", (event) => {
      const row = event.target.closest("[data-symbol]");
      if (row) openSheet(row.dataset.symbol);
    });
  });

  $("sheetClose").addEventListener("click", closeSheet);
  $("backdrop").addEventListener("click", () => {
    if (isRenameOpen()) closeRename();
    else closeSheet();
  });

  document.querySelectorAll("#sideTabs button").forEach((button) => {
    button.addEventListener("click", () => {
      state.sheet.side = button.dataset.side === "sell" ? "sell" : "buy";
      state.sheet.controlsKey = "";
      $("amountInput").value = "";
      renderSheet(true);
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
    updateAction(holding);
  });

  $("amountInput").addEventListener("input", () => {
    updateAction(holdingFor(state.sheet.symbol));
  });

  $("tradeBtn").addEventListener("click", executeTrade);

  document.querySelectorAll("#leadSeg button").forEach((button) => {
    button.addEventListener("click", () => {
      state.leaderKind = button.dataset.kind === "profit" ? "profit" : "balance";
      renderLeaders();
    });
  });

  $("hideToggle").addEventListener("click", toggleHidden);
  $("editName").addEventListener("click", openRename);
  $("nameCancel").addEventListener("click", closeRename);
  $("nameSave").addEventListener("click", saveName);
  $("nameInput").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      saveName();
    }
  });

  $("bootRetry").addEventListener("click", () => {
    showBootError("Загружаем…", "Считаем цены и проверяем профиль.", false);
    sync(false);
  });

  $("buyStars").addEventListener("click", () => {
    toast("Покупка звёздами скоро откроется", "bad");
  });

  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (isRenameOpen()) closeRename();
    else if (isSheetOpen()) closeSheet();
  });
}

/* ---------- boot ---------- */

async function boot() {
  wire();
  setupTelegram();

  await (window.__tgSdkReady || Promise.resolve());
  setupTelegram();

  if (!initData()) {
    showBootError(
      "Откройте игру через Telegram",
      "Кнопка «Играть» в боте откроет приложение с доступом к вашему профилю.",
      false
    );
    return;
  }

  await sync(false);
  if (state.ready) startTicker();
}

boot();
