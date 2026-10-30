// The sky over the reader, for the page's background tint and a one-line weather
// greeting. Location is Vercel's city-level guess from the request's IP address
// (x-vercel-ip-* headers); nothing is stored. Weather is Open-Meteo, free, no key.

const UA = "JustVisualNews/0.1 (+https://github.com/chalamalasetti/Justvisualnews)";

// Open-Meteo's WMO weather codes, grouped into the page's moods.
export function moodOf(code, isDay = true) {
  if (code == null) return isDay ? "sunny" : "starry";
  if (code <= 1) return isDay ? "sunny" : "starry";
  if (code <= 3) return "cloudy";
  if (code === 45 || code === 48) return "mist";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "rain";
}

const LINES = {
  sunny: "Sunny",
  starry: "Clear skies",
  cloudy: "Cloudy",
  mist: "Misty",
  rain: "Rainy",
  snow: "Snowy",
  storm: "Stormy",
};

const header = (req, name) => {
  const v = req.headers?.[name];
  if (!v) return null;
  try {
    return decodeURIComponent(Array.isArray(v) ? v[0] : v);
  } catch {
    return null;
  }
};

export async function skyFor({ lat, lon, city, country }, { fetchJson } = {}) {
  const url =
    "https://api.open-meteo.com/v1/forecast?" +
    new URLSearchParams({ latitude: lat, longitude: lon, current: "temperature_2m,weather_code,is_day", timezone: "auto" });
  const get = fetchJson ?? (async (u) => {
    const res = await fetch(u, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  });
  const body = await get(url);
  const c = body.current ?? {};
  const mood = moodOf(c.weather_code, c.is_day !== 0);
  const fahrenheit = country === "US" || country === "LR" || country === "MM";
  const t = c.temperature_2m;
  return {
    mood,
    label: LINES[mood],
    ...(city && { city }),
    ...(t != null && { temp: Math.round(fahrenheit ? t * 1.8 + 32 : t), unit: fahrenheit ? "°F" : "°C" }),
    isDay: c.is_day !== 0,
  };
}

export default async function handler(req, res) {
  const send = (status, body) => {
    // The answer depends on who is asking, so only the reader's browser may cache it.
    res.writeHead(status, { "content-type": "application/json", "cache-control": "private, max-age=1800" });
    res.end(JSON.stringify(body));
  };
  const lat = Number(header(req, "x-vercel-ip-latitude"));
  const lon = Number(header(req, "x-vercel-ip-longitude"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) return send(200, { mood: null });
  try {
    send(200, await skyFor({ lat, lon, city: header(req, "x-vercel-ip-city"), country: header(req, "x-vercel-ip-country") }));
  } catch {
    send(200, { mood: null });
  }
}
