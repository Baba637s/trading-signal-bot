import { useState } from "react";
import { analyze } from "./api";

export default function App() {
  const [symbol, setSymbol] = useState("BTC/USDT");
  const [timeframe, setTimeframe] = useState("15m");
  const [days, setDays] = useState(7);
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  async function run() {
    setErr("");
    setLoading(true);
    setData(null);
    try {
      const out = await analyze({ symbol, timeframe, days: Number(days) });
      setData(out);
    } catch (e) {
      setErr(String(e.message || e));
    } finally {
      setLoading(false);
    }
  }

  const sig = data?.signal;

  return (
    <div style={{ maxWidth: 900, margin: "40px auto", fontFamily: "system-ui" }}>
      <h1>Trading Signal Analyzer</h1>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
        <div>
          <label>Symbol</label><br />
          <input value={symbol} onChange={e => setSymbol(e.target.value)} />
        </div>
        <div>
          <label>Timeframe</label><br />
          <select value={timeframe} onChange={e => setTimeframe(e.target.value)}>
            <option value="15m">15m</option>
            <option value="1h">1h</option>
            <option value="4h">4h</option>
            <option value="1d">1d</option>
          </select>
        </div>
        <div>
          <label>Days (History)</label><br />
          <input type="number" min="3" max="60" value={days} onChange={e => setDays(e.target.value)} />
        </div>
        <button onClick={run} disabled={loading}>
          {loading ? "Analysiere..." : "Analyse starten"}
        </button>
      </div>

      {err && <pre style={{ marginTop: 20, color: "crimson" }}>{err}</pre>}

      {sig && (
        <div style={{ marginTop: 24, padding: 16, border: "1px solid #ddd", borderRadius: 8 }}>
          <h2>
            Signal: {sig.side} ({data.meta.timeframe}) – Confidence: {sig.confidence}/100
          </h2>

          {sig.plan && (
            <ul>
              <li><b>Entry:</b> {sig.plan.entry}</li>
              <li><b>Target:</b> {sig.plan.target}</li>
              <li><b>Stop:</b> {sig.plan.stop}</li>
              <li><b>RR:</b> {sig.plan.rr?.toFixed?.(2)}</li>
            </ul>
          )}

          <h3>Begründung</h3>
          <ul>
            {sig.rationale.map((x, i) => <li key={i}>{x}</li>)}
          </ul>

          <h3>Indikatoren</h3>
          <pre>{JSON.stringify(data.market, null, 2)}</pre>

          <h3>News (Score: {data.news.newsScore})</h3>
          <ul>
            {data.news.items?.slice(0, 5).map((n, i) => (
              <li key={i}>
                <a href={n.url} target="_blank" rel="noreferrer">{n.title}</a>
                {n.source ? ` — ${n.source}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p style={{ marginTop: 24, color: "#555" }}>
        Hinweis: Das ist ein Analyse- und Signal-Tool, keine Gewinn-Garantie. Nutze konsequentes Risk-Management.
      </p>
    </div>
  );
}
