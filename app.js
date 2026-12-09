(() => {
  "use strict";

  /* ============================================================
     SENDS — учебная мини-биржа для Telegram.
     Все компании и цены вымышлены. Реальных денег нет.
     ============================================================ */

  const STORAGE_KEY = "sends.miniapp.v1";
  const START_EQUITY = 1000;
  const TICK_MS = 3000;
  const HIST_MAX = 120;
  const FEED_DEFAULT = "Рынок открыт · цены обновляются каждые 3 секунды";

  const ASSETS = [
    { id: "NOVA", name: "Nova Grid", sector: "Энергия", price: 128.4, vol: 0.009, drift: 0.0004, tone: "#5b7f6a" },
    { id: "ORBIT", name: "Orbit Labs", sector: "Космос", price: 342.0, vol: 0.014, drift: 0.0007, tone: "#5a6b8c" },
    { id: "KITE", name: "Kite Mobility", sector: "Транспорт", price: 74.2, vol: 0.012, drift: 0.0002, tone: "#8c6a5a" },
    { id: "PULSE", name: "Pulse Health", sector: "Медицина", price: 56.8, vol: 0.008, drift: 0.0003, tone: "#7d6a8c" },
    { id: "FORGE", name: "Forge Steel", sector: "Индустрия", price: 198.6, vol: 0.010, drift: -0.0001, tone: "#6d7076" },
    { id: "VEGA", name: "Vega Media", sector: "Медиа", price: 41.9, vol: 0.011, drift: 0.0001, tone: "#a07a48" },
    { id: "HELIX", name: "Helix Bio", sector: "Биотех", price: 265.3, vol: 0.016, drift: 0.0006, tone: "#4f8377" },
    { id: "MINT", name: "Mint Pay", sector: "Финтех", price: 89.5, vol: 0.013, drift: 0.0005, tone: "#5c7d55" },
    { id: "DUNE", name: "Dune Retail", sector: "Ритейл", price: 33.4, vol: 0.009, drift: 0.0001, tone: "#9a6a4f" },
    { id: "ECHO", name: "Echo Sound", sector: "Музыка", price: 112.7, vol: 0.012, drift: 0.0002, tone: "#6a6f8f" }
  ];

  const CFG = {};
  for (const a of ASSETS) CFG[a.id] = a;

  const NEWS = [
    { id: "NOVA", text: "Nova Grid закрыла контракт на поставку энергии", d: 0.035 },
    { id: "ORBIT", text: "Orbit Labs перенесла запуск ракеты", d: -0.03 },
    { id: "KITE", text: "Kite Mobility показала новый самокат", d: 0.028 },
    { id: "PULSE", text: "Pulse Health получила патент на датчик", d: 0.04 },
    { id: "FORGE", text: "Forge Steel снизила прогноз на квартал", d: -0.035 },
    { id: "VEGA", text: "Vega Media анонсировала новый сериал", d: 0.025 },
    { id: "HELIX", text: "Helix Bio начала испытания препарата", d: 0.045 },
    { id: "MINT", text: "Mint Pay подключила крупный банк", d: 0.03 },
    { id: "DUNE", text: "Dune Retail закрывает часть точек", d: -0.04 },
    { id: "ECHO", text: "Echo Sound подписала известного артиста", d: 0.033 }
  ];

  let tg =
    window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;

  // SDK Telegram грузится отдельно и может появиться уже после старта игры.
  function refreshTg() {
    tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
  }

  /* ---------- formatting ---------- */

  const nf2 = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  const nf0 = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
  const nfQty = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 4 });
  const SND = '<span class="snd" aria-hidden="true">S</span>';

  const fmt2 = (n) => nf2.format(Number.isFinite(n) ? n : 0);
  const money = (n) => SND + fmt2(n);
  const signed = (n) => (Math.abs(n) < 0.005 ? 0 : n);
  const pct = (n) => {
    const value = Math.abs(n) < 0.005 ? 0 : n;
    return (value > 0 ? "+" : "") + fmt2(value) + "%";
  };
  const qtyFmt = (n) => nfQty.format(n);

  function signClass(el, value) {
    el.classList.toggle("up", value > 0.00005);
    el.classList.toggle("down", value < -0.00005);
  }

  function linePath(values, w, h, pad) {
    const n = values.length;
    if (!n) return "";
    if (n === 1) return `M${pad} ${h / 2}`;
    let min = Infinity;
    let max = -Infinity;
    for (const v of values) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const span = max - min || 1;
    const flat = max === min;
    const step = (w - pad * 2) / (n - 1);
    let d = "";
    for (let i = 0; i < n; i += 1) {
      const x = pad + i * step;
      const y = flat ? h / 2 : pad + (1 - (values[i] - min) / span) * (h - pad * 2);
      d += `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)} `;
    }
    return d.trim();
  }

  /* ---------- DOM ---------- */

  const $ = (id) => document.getElementById(id);
  const marketList = $("marketList");
  const holdList = $("holdList");
  const holdEmpty = $("holdEmpty");
  const holdCount = $("holdCount");
  const cashBig = $("cashBig");
  const equityValue = $("equityValue");
  const equityDelta = $("equityDelta");
  const cashValue = $("cashValue");
  const stockValue = $("stockValue");
  const heroSpark = $("heroSpark");
  const feedEl = $("feed");
  const feedText = $("feedText");
  const userName = $("userName");
  const sheet = $("sheet");
  const backdrop = $("backdrop");
  const sheetMark = $("sheetMark");
  const sheetName = $("sheetName");
  const sheetMeta = $("sheetMeta");
  const sheetPrice = $("sheetPrice");
  const sheetDelta = $("sheetDelta");
  const sheetPos = $("sheetPos");
  const amountInput = $("amountInput");
  const chips = $("chips");
  const tradeBtn = $("tradeBtn");
  const toastEl = $("toast");
  const resetBtn = $("resetBtn");
  const canvas = $("sheetChart");
  const marketPane = $("tab-market");
  const portfolioPane = $("tab-portfolio");

  /* ---------- simulation ---------- */

  let gaussSpare = null;

  function gauss() {
    if (gaussSpare !== null) {
      const spare = gaussSpare;
      gaussSpare = null;
      return spare;
    }
    let u = 0;
    let v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    const r = Math.sqrt(-2 * Math.log(u));
    gaussSpare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  }

  function seedHist(price, n = 48) {
    const out = [price];
    let value = price;
    for (let i = 1; i < n; i += 1) {
      value *= Math.exp((Math.random() - 0.5) * 0.014);
      out.unshift(value);
    }
    out[out.length - 1] = price;
    return out;
  }

  function freshState() {
    const assets = {};
    for (const a of ASSETS) {
      assets[a.id] = { price: a.price, base: a.price, hist: seedHist(a.price) };
    }
    return {
      v: 1,
      cash: START_EQUITY,
      holdings: {},
      assets,
      equityHist: seedHist(START_EQUITY),
      lastTick: Date.now(),
      news: null
    };
  }

  function normalize(data) {
    if (!data || data.v !== 1) return freshState();
    if (!Number.isFinite(data.cash) || data.cash < 0) data.cash = START_EQUITY;
    if (!data.holdings || typeof data.holdings !== "object") data.holdings = {};
    if (!data.assets || typeof data.assets !== "object") data.assets = {};

    for (const a of ASSETS) {
      const s = data.assets[a.id];
      if (!s || !Number.isFinite(s.price) || s.price <= 0) {
        data.assets[a.id] = { price: a.price, base: a.price, hist: seedHist(a.price) };
        continue;
      }
      if (!Array.isArray(s.hist) || s.hist.length < 2) s.hist = seedHist(s.price);
      if (!Number.isFinite(s.base) || s.base <= 0) s.base = a.price;
    }

    for (const id of Object.keys(data.holdings)) {
      const h = data.holdings[id];
      if (!CFG[id] || !h || !Number.isFinite(h.qty) || h.qty <= 1e-8) {
        delete data.holdings[id];
        continue;
      }
      if (!Number.isFinite(h.avg) || h.avg <= 0) h.avg = data.assets[id].price;
    }

    if (!Array.isArray(data.equityHist) || data.equityHist.length < 2) {
      data.equityHist = seedHist(START_EQUITY);
    }
    if (!Number.isFinite(data.lastTick)) data.lastTick = Date.now();
    return data;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return freshState();
      return normalize(JSON.parse(raw));
    } catch (err) {
      return freshState();
    }
  }

  let state = loadState();

  const save = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      /* приватный режим — просто играем без сохранения */
    }
  };

  function holdingsValue() {
    let total = 0;
    for (const id of Object.keys(state.holdings)) {
      const h = state.holdings[id];
      const s = state.assets[id];
      if (h && s) total += h.qty * s.price;
    }
    return total;
  }

  const totalEquity = () => state.cash + holdingsValue();

  function step(notify) {
    for (const a of ASSETS) {
      const s = state.assets[a.id];
      if (!s) continue;
      const shock = gauss() * a.vol;
      // Мягкое возвращение к базовой цене, чтобы курс не залипал у границ.
      const revert = Math.log(s.base / s.price) * 0.002;
      const next = s.price * Math.exp(a.drift + revert + shock);
      s.price = Math.min(s.base * 6, Math.max(s.base * 0.2, next));
      s.hist.push(s.price);
      if (s.hist.length > HIST_MAX) s.hist.shift();
    }

    if (notify && Math.random() < 0.05) applyNews();

    state.equityHist.push(totalEquity());
    if (state.equityHist.length > HIST_MAX) state.equityHist.shift();
  }

  function applyNews() {
    const item = NEWS[Math.floor(Math.random() * NEWS.length)];
    const s = state.assets[item.id];
    if (!s) return;
    s.price = Math.min(
      s.base * 6,
      Math.max(s.base * 0.2, s.price * (1 + item.d))
    );
    s.hist.push(s.price);
    if (s.hist.length > HIST_MAX) s.hist.shift();

    const change = item.d * 100;
    state.news = { id: item.id, text: item.text, change };
    feedText.textContent = `${item.text} · ${item.id} ${pct(change)}`;
    feedEl.classList.add("flash");
    clearTimeout(feedTimer);
    feedTimer = setTimeout(() => feedEl.classList.remove("flash"), 4500);
  }

  /* ---------- market list ---------- */

  const rowRefs = {};

  function renderMarket() {
    marketList.innerHTML = ASSETS.map((a) => {
      return `<button class="asset" type="button" data-id="${a.id}">
        <span class="mark" style="background:${a.tone}1f;color:${a.tone}">${a.id[0]}</span>
        <span class="asset-body">
          <span class="asset-name">${a.name}</span>
          <span class="asset-meta">${a.id} · ${a.sector}</span>
        </span>
        <svg class="spark" viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true">
          <path vector-effect="non-scaling-stroke"></path>
        </svg>
        <span class="asset-right">
          <span class="asset-price"></span>
          <span class="asset-change"></span>
        </span>
      </button>`;
    }).join("");

    for (const a of ASSETS) {
      const btn = marketList.querySelector(`[data-id="${a.id}"]`);
      if (!btn) continue;
      rowRefs[a.id] = {
        sparkEl: btn.querySelector(".spark"),
        spark: btn.querySelector(".spark path"),
        price: btn.querySelector(".asset-price"),
        change: btn.querySelector(".asset-change")
      };
      btn.addEventListener("click", () => openSheet(a.id));
    }
  }

  function updateMarket() {
    for (const a of ASSETS) {
      const ref = rowRefs[a.id];
      const s = state.assets[a.id];
      if (!ref || !s) continue;
      const change = (s.price / s.base - 1) * 100;
      ref.price.innerHTML = money(s.price);
      ref.change.textContent = pct(change);
      signClass(ref.change, change);
      ref.sparkEl.classList.toggle("down", change < 0);
      ref.spark.setAttribute("d", linePath(s.hist, 100, 26, 2));
    }
  }

  /* ---------- hero ---------- */

  function updateHero() {
    const equity = totalEquity();
    const change = (equity / START_EQUITY - 1) * 100;

    equityValue.innerHTML = money(equity);
    equityDelta.textContent = pct(change);
    signClass(equityDelta, change);

    cashValue.textContent = fmt2(state.cash);
    stockValue.textContent = fmt2(holdingsValue());

    heroSpark.classList.toggle("down", change < 0);
    heroSpark
      .querySelector("path")
      .setAttribute("d", linePath(state.equityHist, 100, 40, 2));
  }

  /* ---------- portfolio ---------- */

  let holdSignature = "";
  const holdRows = {};

  function renderPortfolio() {
    cashBig.innerHTML = money(state.cash);

    const ids = Object.keys(state.holdings).filter((id) => state.holdings[id]);
    const noun =
      ids.length % 10 === 1 && ids.length % 100 !== 11
        ? "акция"
        : ids.length % 10 >= 2 && ids.length % 10 <= 4 && (ids.length % 100 < 12 || ids.length % 100 > 14)
          ? "акции"
          : "акций";

    holdCount.textContent = ids.length ? `${ids.length} ${noun}` : "";
    holdEmpty.hidden = ids.length > 0;
    holdList.hidden = ids.length === 0;

    const signature = ids.slice().sort().join(",");
    if (signature !== holdSignature) {
      holdSignature = signature;
      for (const key of Object.keys(holdRows)) delete holdRows[key];

      if (!ids.length) {
        holdList.innerHTML = "";
      } else {
        holdList.innerHTML = ids
          .map((id) => {
            const a = CFG[id];
            return `<button class="hold" type="button" data-id="${id}">
              <span class="mark" style="background:${a.tone}1f;color:${a.tone}">${a.id[0]}</span>
              <span class="asset-body">
                <span class="asset-name">${a.name}</span>
                <span class="hold-qty"></span>
              </span>
              <span class="asset-right">
                <span class="asset-price"></span>
                <span class="pnl"></span>
              </span>
            </button>`;
          })
          .join("");

        for (const id of ids) {
          const btn = holdList.querySelector(`[data-id="${id}"]`);
          if (!btn) continue;
          holdRows[id] = {
            price: btn.querySelector(".asset-price"),
            pnl: btn.querySelector(".pnl"),
            qty: btn.querySelector(".hold-qty")
          };
          btn.addEventListener("click", () => openSheet(id));
        }
      }
    }

    for (const id of ids) {
      const ref = holdRows[id];
      const s = state.assets[id];
      const h = state.holdings[id];
      if (!ref || !s || !h) continue;

      const value = h.qty * s.price;
      const pnl = signed((s.price - h.avg) * h.qty);
      const pnlPct = h.avg > 0 ? (s.price / h.avg - 1) * 100 : 0;

      ref.price.innerHTML = money(value);
      ref.pnl.textContent = `${pnl > 0 ? "+" : ""}${fmt2(pnl)} · ${pct(pnlPct)}`;
      ref.pnl.className = `pnl ${pnl >= 0 ? "up" : "down"}`;
      ref.qty.textContent = `${qtyFmt(h.qty)} шт. · средняя ${fmt2(h.avg)}`;
    }
  }

  /* ---------- sheet ---------- */

  let selectedId = null;
  let side = "buy";
  let sheetOpen = false;
  let feedTimer = null;
  let toastTimer = null;
  let backBound = false;
  let resetArmed = false;
  let resetTimer = null;

  function parseAmount(raw) {
    const cleaned = String(raw || "").replace(/\s/g, "").replace(",", ".");
    const value = Number(cleaned);
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  function trimNum(value) {
    return String(Math.round(value * 100) / 100).replace(".", ",");
  }

  function shortMoney(value) {
    if (value >= 10) return nf0.format(value);
    return nf1.format(value);
  }

  function defaultAmount(kind) {
    if (!selectedId) return "";
    if (kind === "buy") {
      const value = Math.min(state.cash, 100);
      return value >= 1 ? trimNum(value) : "";
    }
    const h = state.holdings[selectedId];
    if (!h) return "";
    const value = h.qty * state.assets[selectedId].price * 0.25;
    return value >= 0.5 ? trimNum(value) : "";
  }

  function buildChips() {
    if (!selectedId) return;
    const h = state.holdings[selectedId];
    const base =
      side === "buy"
        ? state.cash
        : h
          ? h.qty * state.assets[selectedId].price
          : 0;

    const fractions = side === "buy" ? [0.1, 0.25, 0.5, 1] : [0.25, 0.5, 0.75, 1];
    const labels =
      side === "buy"
        ? [shortMoney(base * 0.1), shortMoney(base * 0.25), shortMoney(base * 0.5), "Всё"]
        : ["25%", "50%", "75%", "Всё"];

    chips.innerHTML = fractions
      .map(
        (fraction, index) =>
          `<button class="chip" type="button" data-fraction="${fraction}">${labels[index]}</button>`
      )
      .join("");

    for (const chip of chips.querySelectorAll(".chip")) {
      chip.addEventListener("click", () => {
        const fraction = Number(chip.dataset.fraction);
        const value = base * fraction;
        amountInput.value = value >= 0.01 ? trimNum(value) : "";
        refreshTradeLabel();
        haptic("light");
      });
    }
  }

  function refreshTradeLabel() {
    if (!selectedId) return;
    const amount = parseAmount(amountInput.value);
    const h = state.holdings[selectedId];
    const positionValue = h ? h.qty * state.assets[selectedId].price : 0;

    if (side === "buy") {
      tradeBtn.textContent = amount > 0 ? `Купить на ${fmt2(amount)} S` : "Купить";
    } else {
      tradeBtn.textContent = amount > 0 ? `Продать на ${fmt2(amount)} S` : "Продать";
    }

    tradeBtn.disabled = amount <= 0 || (side === "sell" && positionValue <= 0);
  }

  function setSide(next, silent) {
    side = next;
    for (const btn of document.querySelectorAll(".side-btn")) {
      btn.classList.toggle("active", btn.dataset.side === next);
    }
    tradeBtn.classList.toggle("sell", next === "sell");
    if (!silent) amountInput.value = defaultAmount(next);
    buildChips();
    refreshTradeLabel();
  }

  function renderPosition() {
    if (!selectedId) return;
    const h = state.holdings[selectedId];
    const s = state.assets[selectedId];

    if (!h || h.qty <= 1e-8) {
      sheetPos.hidden = true;
      sheetPos.innerHTML = "";
      return;
    }

    const pnl = signed((s.price - h.avg) * h.qty);

    sheetPos.hidden = false;
    sheetPos.innerHTML = `
      <div class="pos-cell">
        <span class="pos-k">В портфеле</span>
        <span class="pos-v">${qtyFmt(h.qty)} шт.</span>
      </div>
      <div class="pos-cell">
        <span class="pos-k">Средняя</span>
        <span class="pos-v">${fmt2(h.avg)}</span>
      </div>
      <div class="pos-cell">
        <span class="pos-k">Прибыль</span>
        <span class="pos-v ${pnl >= 0 ? "up" : "down"}">${pnl > 0 ? "+" : ""}${fmt2(pnl)}</span>
      </div>`;
  }

  function drawSheetChart() {
    if (!selectedId) return;
    const s = state.assets[selectedId];
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const data = s.hist;
    let min = Infinity;
    let max = -Infinity;
    for (const value of data) {
      if (value < min) min = value;
      if (value > max) max = value;
    }
    const span = max - min || 1;
    const flat = max === min;

    const padL = 4;
    const padR = 4;
    const padT = 12;
    const padB = 10;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const x = (i) => padL + (i * plotW) / (data.length - 1 || 1);
    const y = (value) =>
      flat ? padT + plotH / 2 : padT + (1 - (value - min) / span) * plotH;

    const up = s.price >= s.base;
    const lineColor = up ? "#1c7c58" : "#bd453b";
    const dark = document.documentElement.classList.contains("dark");
    const finalColor = dark ? (up ? "#4fbf8f" : "#e27066") : lineColor;

    // Мягкая заливка под графиком.
    const fill = ctx.createLinearGradient(0, padT, 0, height);
    fill.addColorStop(0, up ? "rgba(28,124,88,0.18)" : "rgba(189,69,59,0.16)");
    fill.addColorStop(1, up ? "rgba(28,124,88,0)" : "rgba(189,69,59,0)");

    ctx.beginPath();
    ctx.moveTo(x(0), y(data[0]));
    for (let i = 1; i < data.length; i += 1) ctx.lineTo(x(i), y(data[i]));
    ctx.lineTo(x(data.length - 1), height - padB);
    ctx.lineTo(x(0), height - padB);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();

    // Линия.
    ctx.beginPath();
    ctx.moveTo(x(0), y(data[0]));
    for (let i = 1; i < data.length; i += 1) ctx.lineTo(x(i), y(data[i]));
    ctx.strokeStyle = finalColor;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();

    // Точка на конце.
    const lastX = x(data.length - 1);
    const lastY = y(data[data.length - 1]);
    ctx.beginPath();
    ctx.arc(lastX, lastY, 3, 0, Math.PI * 2);
    ctx.fillStyle = finalColor;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(lastX, lastY, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = up ? "rgba(28,124,88,0.14)" : "rgba(189,69,59,0.13)";
    ctx.fill();
  }

  function updateSheet() {
    if (!selectedId) return;
    const s = state.assets[selectedId];
    const change = (s.price / s.base - 1) * 100;

    sheetPrice.innerHTML = money(s.price);
    sheetDelta.textContent = pct(change);
    signClass(sheetDelta, change);

    renderPosition();
    refreshTradeLabel();
    drawSheetChart();
  }

  function openSheet(id) {
    if (!state.assets[id]) return;
    selectedId = id;

    const a = CFG[id];
    sheetMark.textContent = a.id[0];
    sheetMark.style.background = `${a.tone}1f`;
    sheetMark.style.color = a.tone;
    sheetName.textContent = a.name;
    sheetMeta.textContent = `${a.id} · ${a.sector}`;

    setSide("buy", true);
    amountInput.value = defaultAmount("buy");
    buildChips();
    updateSheet();

    sheet.classList.add("open");
    sheet.setAttribute("aria-hidden", "false");
    backdrop.classList.add("show");
    document.body.classList.add("locked");
    sheetOpen = true;
    setSwipes(true);
    tgBack(true);

    requestAnimationFrame(drawSheetChart);
    haptic("light");
  }

  function closeSheet() {
    if (!sheetOpen) return;
    sheetOpen = false;
    sheet.classList.remove("open");
    sheet.setAttribute("aria-hidden", "true");
    backdrop.classList.remove("show");
    document.body.classList.remove("locked");
    setSwipes(false);
    tgBack(false);
  }

  function executeTrade() {
    if (!selectedId) return;
    const s = state.assets[selectedId];
    let amount = parseAmount(amountInput.value);

    if (amount <= 0) {
      toast("Введите сумму сделки");
      haptic("error");
      return;
    }

    if (side === "buy") {
      amount = Math.min(amount, state.cash);
      if (amount < 0.5) {
        toast("Недостаточно сендов");
        haptic("error");
        return;
      }

      const quantity = amount / s.price;
      const holding = state.holdings[selectedId] || { qty: 0, avg: 0 };
      const newQty = holding.qty + quantity;
      holding.avg = (holding.qty * holding.avg + amount) / newQty;
      holding.qty = newQty;
      state.holdings[selectedId] = holding;
      state.cash = Math.max(0, state.cash - amount);

      toast(`Куплено ${qtyFmt(quantity)} ${selectedId} · −${fmt2(amount)} S`);
      haptic("success");
    } else {
      const holding = state.holdings[selectedId];
      if (!holding) {
        toast("Нет позиции для продажи");
        haptic("error");
        return;
      }

      const positionValue = holding.qty * s.price;
      amount = Math.min(amount, positionValue);
      if (amount < 0.5) {
        toast("Слишком маленькая сумма");
        haptic("error");
        return;
      }

      // «Всё» и близкие к 100% суммы закрывают позицию целиком,
      // даже если цена успела измениться между выбором и сделкой.
      const sellAll = amount >= positionValue * 0.99;
      const quantity = sellAll
        ? holding.qty
        : Math.min(amount / s.price, holding.qty);
      const proceeds = quantity * s.price;

      holding.qty = Math.max(0, holding.qty - quantity);
      state.cash += proceeds;
      if (sellAll || holding.qty < 1e-6) delete state.holdings[selectedId];

      toast(`Продано ${qtyFmt(quantity)} ${selectedId} · +${fmt2(proceeds)} S`);
      haptic("success");
    }

    save();
    renderAll();
    updateSheet();

    if (side === "sell" && !state.holdings[selectedId]) setSide("buy", true);

    amountInput.value = defaultAmount(side);
    buildChips();
    refreshTradeLabel();
  }

  /* ---------- tabs / reset ---------- */

  function switchTab(name) {
    for (const tab of document.querySelectorAll(".tab")) {
      const active = tab.dataset.tab === name;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
    }
    marketPane.hidden = name !== "market";
    portfolioPane.hidden = name !== "portfolio";
    if (name === "portfolio") renderPortfolio();
    haptic("light");
  }

  function resetGame() {
    if (!resetArmed) {
      resetArmed = true;
      resetBtn.textContent = "Нажмите ещё раз";
      resetBtn.classList.add("armed");
      haptic("light");
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        resetArmed = false;
        resetBtn.textContent = "Начать заново";
        resetBtn.classList.remove("armed");
      }, 3000);
      return;
    }

    clearTimeout(resetTimer);
    resetArmed = false;
    resetBtn.textContent = "Начать заново";
    resetBtn.classList.remove("armed");

    state = freshState();
    save();
    closeSheet();
    renderAll();
    switchTab("market");
    toast("Новый старт · 1 000 S");
  }

  /* ---------- feedback ---------- */

  function toast(text, duration = 2400) {
    toastEl.textContent = text;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), duration);
  }

  function haptic(kind) {
    if (!tg || !tg.HapticFeedback) return;
    try {
      if (kind === "success") tg.HapticFeedback.notificationOccurred("success");
      else if (kind === "error") tg.HapticFeedback.notificationOccurred("error");
      else tg.HapticFeedback.impactOccurred("light");
    } catch (err) {
      /* старые клиенты */
    }
  }

  function tgBack(show) {
    if (!tg || !tg.BackButton) return;
    try {
      if (show) {
        if (!backBound) {
          tg.BackButton.onClick(closeSheet);
          backBound = true;
        }
        tg.BackButton.show();
      } else {
        tg.BackButton.hide();
      }
    } catch (err) {
      /* ignore */
    }
  }

  /* ---------- theme / telegram ---------- */

  function applyTheme() {
    const dark = tg
      ? tg.colorScheme === "dark"
      : window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.classList.toggle("dark", Boolean(dark));
  }

  function syncTelegramColors() {
    if (!tg) return;
    const dark = document.documentElement.classList.contains("dark");
    try {
      if (tg.setHeaderColor) tg.setHeaderColor(dark ? "#111210" : "#f2efe8");
      if (tg.setBackgroundColor) tg.setBackgroundColor(dark ? "#111210" : "#f2efe8");
    } catch (err) {
      /* ignore */
    }
  }

  let tgInited = false;

  function initTelegram() {
    if (!tg || tgInited) return;
    tgInited = true;
    try {
      document.documentElement.setAttribute(
        "data-tg",
        tg.platform || "unknown"
      );
      tg.ready();
      tg.expand();
      if (tg.onEvent) tg.onEvent("themeChanged", () => {
        applyTheme();
        syncTelegramColors();
        if (sheetOpen) drawSheetChart();
      });
    } catch (err) {
      /* ignore */
    }

    const user = tg.initDataUnsafe && tg.initDataUnsafe.user;
    if (user && user.first_name) userName.textContent = user.first_name;
    else if (user && user.username) userName.textContent = "@" + user.username;

    syncTelegramColors();
  }

  // Пока открыт нижний лист, свайп вниз не должен сворачивать всё приложение.
  function setSwipes(lock) {
    if (!tg) return;
    try {
      if (lock && tg.disableVerticalSwipes) tg.disableVerticalSwipes();
      else if (!lock && tg.enableVerticalSwipes) tg.enableVerticalSwipes();
    } catch (err) {
      /* старые клиенты */
    }
  }

  /* ---------- render all ---------- */

  function renderAll() {
    updateHero();
    updateMarket();
    renderPortfolio();
    feedText.textContent = state.news
      ? `${state.news.text} · ${state.news.id} ${pct(state.news.change)}`
      : FEED_DEFAULT;
  }

  function startClock() {
    setInterval(() => {
      step(true);
      state.lastTick = Date.now();
      save();
      renderAll();
      if (sheetOpen) updateSheet();
    }, TICK_MS);
  }

  function catchUp() {
    const elapsed = Date.now() - (state.lastTick || Date.now());
    const steps = Math.max(0, Math.min(160, Math.floor(elapsed / TICK_MS)));
    for (let i = 0; i < steps; i += 1) step(false);
    state.lastTick = Date.now();
    if (steps > 0) save();
  }

  /* ---------- wiring ---------- */

  applyTheme();
  initTelegram();

  // Если SDK Telegram подгрузился позже (медленный telegram.org), догоняем его.
  if (window.__tgSdkReady && typeof window.__tgSdkReady.then === "function") {
    window.__tgSdkReady.then(function () {
      refreshTg();
      applyTheme();
      initTelegram();
    });
  }

  catchUp();

  renderMarket();
  renderPortfolio();
  renderAll();

  for (const tab of document.querySelectorAll(".tab")) {
    tab.addEventListener("click", () => switchTab(tab.dataset.tab));
  }

  for (const btn of document.querySelectorAll(".side-btn")) {
    btn.addEventListener("click", () => {
      if (btn.dataset.side === side) return;
      setSide(btn.dataset.side, false);
      haptic("light");
    });
  }

  amountInput.addEventListener("input", refreshTradeLabel);
  amountInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      executeTrade();
    }
  });

  tradeBtn.addEventListener("click", executeTrade);
  $("sheetClose").addEventListener("click", closeSheet);
  backdrop.addEventListener("click", closeSheet);
  resetBtn.addEventListener("click", resetGame);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeSheet();
  });

  window.addEventListener("resize", () => {
    if (sheetOpen) drawSheetChart();
  });

  if (window.ResizeObserver) {
    new ResizeObserver(() => {
      if (sheetOpen) drawSheetChart();
    }).observe(canvas);
  }

  startClock();
})();
