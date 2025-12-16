import ccxt from "ccxt";
import { EMA, RSI, ATR } from "technicalindicators";

const TF_TO_MS = {
  "15m": 15 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  "4h": 4 * 60 * 60 * 1000,
  "1d": 24 * 60 * 60 * 1000
};

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

// Sehr simple News-Scoring-Logik (Startpunkt). Später durch echtes Sentiment ersetzen.
function scoreNews(items = []) {
  const negative = ["hack", "exploit", "lawsuit", "ban", "sec", "crash", "outage"];
  const positive = ["etf", "approval", "partnership", "adoption", "upgrade", "integration"];

  let score = 0;
  for (const it of items) {
    const text = `${it.title || ""} ${it.description || ""}`.toLowerCase();
    for (const w of positive) if (text.includes(w)) score += 1;
    for (const w of negative) if (text.includes(w)) score -= 1;
  }
  return clamp(score, -10, 10);
}

function buildTradePlan({ lastClose, atr, side }) {
  // ATR-basiertes SL/TP (konservativer Startpunkt)
  // Daytrading 15m: typischerweise enger; Swing: weiter. Hier nur baseline.
  const riskATR = 1.5;   // Stop = 1.5 * ATR
  const rewardATR = 3.0; // Target = 3.0 * ATR (RR ~2:1)

  if (side === "BUY") {
    const entry = lastClose;
    const stop = lastClose - riskATR * atr;
    const target = lastClose + rewardATR * atr;
    return { entry, stop, target, rr: (target - entry) / (entry - stop) };
  } else if (side === "SELL") {
    const entry = lastClose;
    const stop = lastClose + riskATR * atr;
    const target = lastClose - rewardATR * atr;
    return { entry, stop, target, rr: (entry - target) / (stop - entry) };
  }
  return null;
}

function decideSignal({ emaFast, emaSlow, rsi, newsScore }) {
  // Beispiel-Regeln:
  // - Trendfilter: EMA20 über EMA50 = bullisch, darunter = bärisch
  // - RSI: nicht in extremes Overbought/oversold rein kaufen/verkaufen
  // - NewsScore beeinflusst Konfidenz
  let side = "HOLD";
  let rationale = [];

  if (emaFast > emaSlow && rsi < 70) {
    side = "BUY";
    rationale.push("Trend bullisch (EMA20 > EMA50)");
    if (rsi > 55) rationale.push("Momentum positiv (RSI > 55)");
  } else if (emaFast < emaSlow && rsi > 30) {
    side = "SELL";
    rationale.push("Trend bärisch (EMA20 < EMA50)");
    if (rsi < 45) rationale.push("Momentum negativ (RSI < 45)");
  } else {
    rationale.push("Kein klares Setup (Trend/Momentum uneindeutig)");
  }

  // Konfidenz grob
  let confidence = 50;
  if (side !== "HOLD") confidence += 10;
  if (side === "BUY" && rsi > 55) confidence += 10;
  if (side === "SELL" && rsi < 45) confidence += 10;
  confidence += newsScore * 2; // -20 .. +20
  confidence = clamp(confidence, 0, 100);

  if (newsScore >= 3) rationale.push("News leicht positiv");
  if (newsScore <= -3) rationale.push("News leicht negativ");

  return { side, confidence, rationale };
}

async function fetchNews({ query = "bitcoin", limit = 10 }) {
  // Option A: CryptoPanic (empfohlen für Crypto-News)
  // Du brauchst dafür einen API-Key in NETLIFY env: CRYPTOPANIC_TOKEN
  const token = process.env.CRYPTOPANIC_TOKEN;
  if (!token) return [];

  const url = new URL("https://cryptopanic.com/api/v1/posts/");
  url.searchParams.set("auth_token", token);
  url.searchParams.set("currencies", "BTC");
  url.searchParams.set("public", "true");

  const res = await fetch(url.toString());
  if (!res.ok) return [];
  const data = await res.json();
  const items = (data?.results || []).slice(0, limit).map(x => ({
    title: x.title,
    url: x.url,
    published_at: x.published_at,
    source: x?.source?.title
  }));
  return items;
}

export async function handler(event) {
  try {
    const { symbol = "BTC/USDT", timeframe = "15m", days = 7 } = JSON.parse(event.body || "{}");

    if (!TF_TO_MS[timeframe]) {
      return { statusCode: 400, body: JSON.stringify({ error: "Unsupported timeframe" }) };
    }

    // Exchange: Binance (Spot). Für Coinbase etc. austauschbar.
    const exchange = new ccxt.binance({ enableRateLimit: true });

    const msBack = days * 24 * 60 * 60 * 1000;
    const since = Date.now() - msBack;

    const ohlcv = await exchange.fetchOHLCV(symbol, timeframe, since, 500);
    if (!ohlcv || ohlcv.length < 60) {
      return { statusCode: 400, body: JSON.stringify({ error: "Not enough OHLCV data" }) };
    }

    const closes = ohlcv.map(c => c[4]);
    const highs = ohlcv.map(c => c[2]);
    const lows  = ohlcv.map(c => c[3]);

    const emaFastArr = EMA.calculate({ period: 20, values: closes });
    const emaSlowArr = EMA.calculate({ period: 50, values: closes });
    const rsiArr = RSI.calculate({ period: 14, values: closes });
    const atrArr = ATR.calculate({ period: 14, high: highs, low: lows, close: closes });

    const emaFast = emaFastArr[emaFastArr.length - 1];
    const emaSlow = emaSlowArr[emaSlowArr.length - 1];
    const rsi = rsiArr[rsiArr.length - 1];
    const atr = atrArr[atrArr.length - 1];
    const lastClose = closes[closes.length - 1];

    const news = await fetchNews({ query: "bitcoin", limit: 10 });
    const newsScore = scoreNews(news);

    const decision = decideSignal({ emaFast, emaSlow, rsi, newsScore });

    const plan = decision.side === "HOLD"
      ? null
      : buildTradePlan({ lastClose, atr, side: decision.side });

    const out = {
      meta: { symbol, timeframe, days, exchange: "binance" },
      market: { lastClose, atr, ema20: emaFast, ema50: emaSlow, rsi14: rsi },
      news: { newsScore, items: news },
      signal: {
        side: decision.side,
        confidence: decision.confidence,
        rationale: decision.rationale,
        plan
      }
    };

    return { statusCode: 200, body: JSON.stringify(out, null, 2) };
  } catch (e) {
    return { statusCode: 500, body: JSON.stringify({ error: e?.message || "Server error" }) };
  }
}
