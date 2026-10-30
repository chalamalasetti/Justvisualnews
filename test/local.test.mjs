import { test } from "node:test";
import assert from "node:assert/strict";
import handler, { validZip, parsePlace, parseForecast, parseAir, parseAlerts, parseBing, parseGoogle, mergeNews, unwrapBing, bigBingImage } from "../api/local.js";
import { clothing, umbrella, driving, thermostat, dosAndDonts, versusYesterday, peakUv, aqiLevel, comfort, clock } from "../public/local-advice.js";

// An Open-Meteo reply for yesterday, today and tomorrow, with every hour filled from `hour(day, h)`.
function openMeteo(hour, { now = "2026-10-30T09:00", daily = {} } = {}) {
  const dates = ["2026-10-29", "2026-10-30", "2026-10-31"];
  const hourly = { time: [] };
  dates.forEach((date, d) => {
    for (let h = 0; h < 24; h++) {
      const row = { is_day: h >= 7 && h < 18 ? 1 : 0, temperature_2m: 60, apparent_temperature: 60, precipitation_probability: 0, precipitation: 0, rain: 0, snowfall: 0, weather_code: 0, visibility: 30000, uv_index: 0, relative_humidity_2m: 50, dew_point_2m: 45, wind_speed_10m: 5, wind_gusts_10m: 10, ...hour(d, h) };
      hourly.time.push(`${date}T${String(h).padStart(2, "0")}:00`);
      for (const [k, v] of Object.entries(row)) (hourly[k] ??= []).push(v);
    }
  });
  const base = { weather_code: [0, 0, 0], temperature_2m_max: [70, 70, 70], temperature_2m_min: [50, 50, 50], apparent_temperature_max: [70, 70, 70], apparent_temperature_min: [50, 50, 50], sunrise: dates.map((d) => `${d}T07:21`), sunset: dates.map((d) => `${d}T18:04`), daylight_duration: [38000, 38000, 38000], uv_index_max: [3, 3, 3], precipitation_sum: [0, 0, 0], precipitation_probability_max: [0, 0, 0], wind_speed_10m_max: [10, 10, 10], wind_gusts_10m_max: [15, 15, 15] };
  return {
    timezone: "America/New_York",
    utc_offset_seconds: -14400,
    hourly_units: { visibility: "ft" },
    current: { time: now, temperature_2m: 60, apparent_temperature: 60, relative_humidity_2m: 50, dew_point_2m: 45, weather_code: 0, is_day: 1 },
    hourly,
    daily: { time: dates, ...base, ...daily },
  };
}

test("zip codes are five digits", () => {
  assert.ok(validZip("02139"));
  assert.ok(!validZip("2139"));
  assert.ok(!validZip("abcde"));
  assert.ok(!validZip(null));
});

test("zippopotam reply becomes a place", () => {
  const p = parsePlace("10001", { places: [{ "place name": "New York City", "state abbreviation": "NY", state: "New York", latitude: "40.7484", longitude: "-73.9967" }] });
  assert.deepEqual(p, { zip: "10001", city: "New York City", state: "NY", stateName: "New York", lat: 40.7484, lon: -73.9967 });
  assert.equal(parsePlace("00000", {}), null);
});

test("forecast folds into yesterday, today, tomorrow and miles", () => {
  const w = parseForecast(openMeteo(() => ({})));
  assert.equal(w.yesterday.date, "2026-10-29");
  assert.equal(w.today.date, "2026-10-30");
  assert.equal(w.tomorrow.date, "2026-10-31");
  assert.equal(w.hours.length, 72);
  assert.equal(w.hours[0].visibility, 5.68); // 30000 ft
  assert.equal(clock(w.today.sunrise), "7:21 AM");
  assert.equal(clock(w.today.sunset), "6:04 PM");
});

test("a mild dry day: light layer, no umbrella, good roads, windows open", () => {
  const w = parseForecast(openMeteo(() => ({})));
  assert.equal(clothing(w).line, "A sweater or light jacket");
  assert.equal(umbrella(w).need, "no");
  assert.equal(driving(w).level, 0);
  assert.equal(thermostat(w).mode, "Off");
  const { dos, donts } = dosAndDonts(w, { aqi: 20 }, []);
  assert.ok(dos.some((d) => /Good day to be outside/.test(d)));
  assert.ok(donts.length > 0);
});

test("rainy afternoon: umbrella, when, and flood warning", () => {
  const w = parseForecast(openMeteo((d, h) => (d === 1 && h >= 14 && h <= 18 ? { precipitation_probability: 80, precipitation: 0.1, rain: 0.1, weather_code: 63 } : {})));
  const u = umbrella(w);
  assert.equal(u.need, "yes");
  assert.equal(u.when, "2pm–6pm");
  assert.equal(u.chance, 80);
  assert.ok(dosAndDonts(w, null, []).donts.some((d) => /flooded/.test(d)));
});

test("morning fog makes roads a caution and recommends low beams", () => {
  const w = parseForecast(openMeteo((d, h) => (d === 1 && h >= 9 && h <= 10 ? { weather_code: 45, visibility: 2000 } : {})));
  const r = driving(w);
  assert.equal(r.fog, true);
  assert.equal(r.level, 1);
  assert.match(r.issues[0], /Fog around 9am–10am/);
  assert.ok(dosAndDonts(w, null, []).dos.some((d) => /low beams/.test(d)));
});

test("dense fog is hazardous", () => {
  const w = parseForecast(openMeteo((d, h) => (d === 1 && h === 10 ? { weather_code: 45, visibility: 600 } : {})));
  assert.equal(driving(w).level, 2);
});

test("hot muggy day: cool to 78, heat dos and don'ts, high UV", () => {
  const hot = { temperature_2m: 94, apparent_temperature: 102, dew_point_2m: 72, uv_index: 9 };
  const body = openMeteo((d) => (d === 1 ? hot : {}), { daily: { temperature_2m_max: [88, 95, 90], apparent_temperature_max: [90, 104, 95], uv_index_max: [7, 9.3, 8] } });
  body.current.dew_point_2m = 72;
  const w = parseForecast(body);
  const th = thermostat(w);
  assert.deepEqual([th.mode, th.home, th.sleep, th.away], ["Cool", 78, 82, 85]);
  assert.ok(th.tips.some((t) => /dry mode/.test(t)));
  assert.equal(clothing(w).items.includes("🩳"), true);
  const { dos, donts } = dosAndDonts(w, null, []);
  assert.ok(dos.some((d) => /Drink water/.test(d)));
  assert.ok(donts.some((d) => /parked car/.test(d)));
  assert.equal(peakUv(w).label, "Very high");
});

test("cold day: heat to 68, coat, and versus yesterday", () => {
  const body = openMeteo((d) => (d === 0 ? { temperature_2m: 40 } : { temperature_2m: 30, apparent_temperature: 22 }), { daily: { temperature_2m_max: [45, 34, 36], temperature_2m_min: [30, 18, 20], apparent_temperature_min: [25, 10, 12] } });
  const w = parseForecast(body);
  assert.equal(thermostat(w).home, 68);
  assert.match(clothing(w).line, /Heavy coat/);
  const vs = versusYesterday(w);
  assert.equal(vs.now, -10);
  assert.match(vs.line, /10° cooler than this time yesterday/);
  assert.ok(dosAndDonts(w, null, []).dos.some((d) => /taps drip/.test(d)));
});

test("NWS alerts come first in the dos", () => {
  const alerts = parseAlerts({ features: [{ properties: { event: "Wind Advisory", severity: "Moderate", headline: "Wind Advisory until 6 PM", description: "Gusts to 50 mph", ends: "2026-10-30T18:00:00-04:00" } }] });
  assert.equal(alerts[0].event, "Wind Advisory");
  const w = parseForecast(openMeteo(() => ({})));
  assert.match(dosAndDonts(w, null, alerts).dos[0], /Wind Advisory/);
});

test("air quality: today's peak, EPA bands, no US pollen", () => {
  const air = parseAir({
    current: { time: "2026-10-30T09:00", us_aqi: 42, pm2_5: 8.26, ozone: 61.4 },
    hourly: { time: ["2026-10-30T08:00", "2026-10-30T15:00", "2026-10-31T15:00"], us_aqi: [30, 57, 120], grass_pollen: [null, null, null] },
  });
  assert.equal(air.aqi, 42);
  assert.equal(air.aqiMaxToday, 57);
  assert.equal(air.pm25, 8.3);
  assert.equal(air.pollen, null);
  assert.equal(aqiLevel(42).label, "Good");
  assert.equal(aqiLevel(120).label, "Unhealthy for sensitive groups");
  assert.equal(comfort(68).label, "Muggy");
});

test("Bing and Google news feeds parse and merge", () => {
  const bing = `<?xml version="1.0"?><rss xmlns:News="https://www.bing.com/news/search?q=x&amp;format=rss"><channel>
    <item><title>Library reopens downtown</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;aid=&amp;url=https%3a%2f%2fwww.localpaper.com%2fstory%2f1&amp;c=1</link>
    <pubDate>Thu, 29 Oct 2026 22:00:00 GMT</pubDate><News:Source>Local Paper</News:Source><News:Image>https://www.bing.com/th?id=OVFT.abc&amp;pid=News</News:Image></item>
  </channel></rss>`;
  const google = `<?xml version="1.0"?><rss><channel>
    <item><title>Library reopens downtown - Local Paper</title><link>https://news.google.com/rss/articles/AAA</link><pubDate>Thu, 29 Oct 2026 21:00:00 GMT</pubDate><source url="https://www.localpaper.com">Local Paper</source></item>
    <item><title>School board votes on new budget - City TV</title><link>https://news.google.com/rss/articles/BBB</link><pubDate>Thu, 29 Oct 2026 20:00:00 GMT</pubDate><source url="https://citytv.com">City TV</source></item>
    <item><title>Old story from last year - City TV</title><link>https://news.google.com/rss/articles/CCC</link><pubDate>Thu, 30 Oct 2025 20:00:00 GMT</pubDate><source url="https://citytv.com">City TV</source></item>
  </channel></rss>`;
  const b = parseBing(bing);
  assert.equal(b[0].link, "https://www.localpaper.com/story/1");
  assert.equal(b[0].source, "Local Paper");
  assert.equal(b[0].image, "https://www.bing.com/th?id=OVFT.abc&pid=News&w=800&h=450&c=7");
  const g = parseGoogle(google);
  assert.equal(g[1].title, "School board votes on new budget");
  assert.equal(g[1].site, "citytv.com");
  const merged = mergeNews([b, g], Date.parse("2026-10-30T09:00:00Z"));
  assert.deepEqual(merged.map((s) => s.title), ["Library reopens downtown", "School board votes on new budget"]);
  assert.equal(unwrapBing("https://example.com/x"), "https://example.com/x");
  assert.equal(bigBingImage(""), null);
});

test("local API turns away a bad zip without calling anyone", async () => {
  let status, body;
  const res = { writeHead: (s) => ((status = s), res), end: (b) => (body = JSON.parse(b)) };
  await handler({ url: "/api/local?zip=12" }, res);
  assert.equal(status, 400);
  assert.match(body.error, /5-digit/);
});
