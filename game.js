// Цены — чистая функция от времени.
// Тот же алгоритм, что в server/src/game.js: клиент получает spec от API
// и считает цены сам, без запросов к серверу.

function seedHash(text) {
  let h = 0x811c9dc5;
  const value = String(text || "sends-v1");
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function mix32(value) {
  let x = value | 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  x ^= x >>> 16;
  return x >>> 0;
}

function hash3(a, b, c) {
  let h = 0x811c9dc5;
  h = mix32(h ^ (a | 0));
  h = mix32(h ^ (b | 0));
  h = mix32(h ^ (c | 0));
  return h >>> 0;
}

function unit(hash, assetIndex, tick) {
  return (hash3(hash, assetIndex, tick) + 0.5) / 4294967296;
}

function gauss(hash, assetIndex, tick) {
  const u1 = unit(hash, assetIndex, tick * 2);
  const u2 = unit(hash, assetIndex, tick * 2 + 1);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export function createEngine(spec) {
  const assets = Array.isArray(spec && spec.assets) ? spec.assets : [];
  const index = new Map();
  for (let i = 0; i < assets.length; i += 1) {
    index.set(assets[i].symbol, i);
  }

  const hash = seedHash(spec && spec.seed);
  const tickMs = Number(spec && spec.tickMs) || 5000;
  const windowSize = Number(spec && spec.window) || 64;
  const epochMs = Number(spec && spec.epochMs) || 0;

  function stepAt(nowMs) {
    const time = typeof nowMs === "number" ? nowMs : Date.now();
    const raw = Math.floor((time - epochMs) / tickMs);
    return raw < windowSize ? windowSize : raw;
  }

  function priceAt(symbol, step) {
    const i = index.get(symbol);
    if (i === undefined) return null;
    const asset = assets[i];
    let sum = 0;
    for (let k = 0; k < windowSize; k += 1) {
      sum += asset.vol * gauss(hash, i, step - k);
    }
    return Math.max(1, Math.round(asset.baseCents * Math.exp(sum)));
  }

  function pricesAt(step) {
    const out = {};
    for (let i = 0; i < assets.length; i += 1) {
      out[assets[i].symbol] = priceAt(assets[i].symbol, step);
    }
    return out;
  }

  function history(symbol, step, count) {
    const out = [];
    const total = Math.max(1, Math.min(120, Number(count) || 24));
    for (let i = total - 1; i >= 0; i -= 1) {
      out.push(priceAt(symbol, step - i));
    }
    return out;
  }

  return {
    assets,
    index,
    tickMs,
    windowSize,
    stepAt,
    priceAt,
    pricesAt,
    history
  };
}
