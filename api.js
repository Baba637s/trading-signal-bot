export async function analyze({ symbol, timeframe, days }) {
  const res = await fetch("/.netlify/functions/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ symbol, timeframe, days })
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}
