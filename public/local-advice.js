// Turns the raw forecast from /api/local into plain advice: what to wear, whether
// to take an umbrella, how the roads look, where to set the thermostat, and a
// short list of dos and don'ts. Pure functions, so the tests can run them too.
// Temperatures are °F, wind mph, rain inches, visibility miles.

// WMO weather codes, as Open-Meteo reports them.
const WMO = {
  0: ["☀️", "Clear"], 1: ["🌤️", "Mostly clear"], 2: ["⛅", "Partly cloudy"], 3: ["☁️", "Overcast"],
  45: ["🌫️", "Fog"], 48: ["🌫️", "Freezing fog"],
  51: ["🌦️", "Light drizzle"], 53: ["🌦️", "Drizzle"], 55: ["🌧️", "Heavy drizzle"],
  56: ["🌧️", "Freezing drizzle"], 57: ["🌧️", "Freezing drizzle"],
  61: ["🌦️", "Light rain"], 63: ["🌧️", "Rain"], 65: ["🌧️", "Heavy rain"],
  66: ["🧊", "Freezing rain"], 67: ["🧊", "Freezing rain"],
  71: ["🌨️", "Light snow"], 73: ["🌨️", "Snow"], 75: ["❄️", "Heavy snow"], 77: ["🌨️", "Snow grains"],
  80: ["🌦️", "Showers"], 81: ["🌧️", "Showers"], 82: ["⛈️", "Violent showers"],
  85: ["🌨️", "Snow showers"], 86: ["❄️", "Heavy snow showers"],
  95: ["⛈️", "Thunderstorms"], 96: ["⛈️", "Thunderstorms with hail"], 99: ["⛈️", "Thunderstorms with hail"],
};
export const sky = (code, isDay = 1) => {
  const [icon, label] = WMO[code] ?? ["🌡️", "—"];
  return { icon: !isDay && code <= 1 ? "🌙" : icon, label };
};

const RAIN = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);
const SNOW = new Set([71, 73, 75, 77, 85, 86]);
const ICE = new Set([48, 56, 57, 66, 67]);
const FOG = new Set([45, 48]);
const STORM = new Set([95, 96, 99]);

const hourOf = (iso) => Number(iso.slice(11, 13));
export const clock = (iso) => {
  if (!iso) return "—";
  const h = hourOf(iso);
  const m = iso.slice(14, 16);
  return `${h % 12 || 12}:${m} ${h < 12 ? "AM" : "PM"}`;
};
const shortHour = (iso) => {
  const h = hourOf(iso);
  return `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;
};
const max = (rows, k) => rows.reduce((m, r) => (r[k] != null && r[k] > m ? r[k] : m), -Infinity);
const min = (rows, k) => rows.reduce((m, r) => (r[k] != null && r[k] < m ? r[k] : m), Infinity);

// The hours left in today from now, and the next 12 hours (which can run past midnight).
export function windows(w) {
  const nowHour = (w.now ?? "").slice(0, 13);
  const today = w.today?.date;
  const i = Math.max(0, w.hours.findIndex((h) => h.time.slice(0, 13) === nowHour));
  return {
    nowRow: w.hours[i],
    rest: w.hours.slice(i).filter((h) => h.time.startsWith(today)),
    next12: w.hours.slice(i, i + 12),
    todayRows: w.hours.filter((h) => h.time.startsWith(today)),
    sameHourYesterday: w.hours[i - 24] ?? null,
  };
}

// --- Levels ----------------------------------------------------------------

export function uvLevel(uv) {
  if (uv == null) return { label: "—", color: "#71717a" };
  if (uv < 3) return { label: "Low", color: "#22c55e" };
  if (uv < 6) return { label: "Moderate", color: "#eab308" };
  if (uv < 8) return { label: "High", color: "#f97316" };
  if (uv < 11) return { label: "Very high", color: "#ef4444" };
  return { label: "Extreme", color: "#a855f7" };
}

// The EPA's Air Quality Index bands.
export function aqiLevel(aqi) {
  if (aqi == null) return { label: "—", color: "#71717a", advice: "" };
  if (aqi <= 50) return { label: "Good", color: "#22c55e", advice: "Air is clean. Enjoy the outdoors." };
  if (aqi <= 100) return { label: "Moderate", color: "#eab308", advice: "Fine for most. Very sensitive people may want to take it easy outside." };
  if (aqi <= 150) return { label: "Unhealthy for sensitive groups", color: "#f97316", advice: "Kids, older adults and people with asthma or heart disease should cut back on long or hard outdoor activity." };
  if (aqi <= 200) return { label: "Unhealthy", color: "#ef4444", advice: "Everyone should cut back on long or hard outdoor activity." };
  if (aqi <= 300) return { label: "Very unhealthy", color: "#a855f7", advice: "Avoid long or hard outdoor activity. Keep windows shut." };
  return { label: "Hazardous", color: "#7f1d1d", advice: "Stay indoors with windows shut and the air filtered." };
}

// How muggy it feels goes by dew point more than by relative humidity.
export function comfort(dewPoint) {
  if (dewPoint == null) return { label: "—", color: "#71717a" };
  if (dewPoint < 40) return { label: "Dry", color: "#f59e0b" };
  if (dewPoint < 55) return { label: "Comfortable", color: "#22c55e" };
  if (dewPoint < 60) return { label: "Pleasant", color: "#84cc16" };
  if (dewPoint < 65) return { label: "Getting sticky", color: "#eab308" };
  if (dewPoint < 70) return { label: "Muggy", color: "#f97316" };
  return { label: "Oppressive", color: "#ef4444" };
}

// --- Advice ----------------------------------------------------------------

export function clothing(w) {
  const { rest, todayRows } = windows(w);
  const rows = rest.filter((h) => h.is_day).length ? rest.filter((h) => h.is_day) : rest.length ? rest : todayRows;
  const hi = max(rows, "apparent_temperature");
  const lo = min(rows, "apparent_temperature");
  const feel = Number.isFinite(hi) ? (hi + lo) / 2 : w.current?.apparent_temperature;
  let items, line;
  if (feel >= 85) [items, line] = [["🩳", "👕", "🧢"], "Shorts, a loose breathable top and a hat"];
  else if (feel >= 72) [items, line] = [["👕", "👖"], "T-shirt weather"];
  else if (feel >= 62) [items, line] = [["👕", "🧥"], "Long sleeves, or a T-shirt with a light layer"];
  else if (feel >= 50) [items, line] = [["🧥", "👖"], "A sweater or light jacket"];
  else if (feel >= 38) [items, line] = [["🧥", "🧣"], "A warm jacket and a scarf"];
  else if (feel >= 25) [items, line] = [["🧥", "🧣", "🧤"], "Winter coat, scarf and gloves"];
  else [items, line] = [["🧥", "🧣", "🧤", "🥾"], "Heavy coat, hat, gloves and boots; cover all skin"];
  const notes = [];
  if (Number.isFinite(hi) && hi - lo >= 18) notes.push(`Dress in layers: it swings from ${Math.round(lo)}° to ${Math.round(hi)}°`);
  const wet = umbrella(w);
  if (wet.need === "yes") (items.push("🧥"), notes.push("Wear a waterproof jacket and shoes"));
  if (rest.some((h) => SNOW.has(h.weather_code))) (items.push("🥾"), notes.push("Waterproof boots for snow"));
  if (max(rest, "wind_gusts_10m") >= 30) notes.push("A windproof outer layer helps");
  if ((w.today?.uv_index_max ?? 0) >= 6) (items.push("🕶️"), notes.push("Sunglasses and sunscreen"));
  return { feel: Number.isFinite(feel) ? Math.round(feel) : null, items: [...new Set(items)], line, notes };
}

export function umbrella(w) {
  const { rest } = windows(w);
  const chance = Math.max(0, max(rest, "precipitation_probability"));
  const amount = rest.reduce((s, h) => s + (h.rain ?? h.precipitation ?? 0), 0);
  const snow = rest.some((h) => SNOW.has(h.weather_code)) || rest.reduce((s, h) => s + (h.snowfall ?? 0), 0) > 0.1;
  const wetHours = rest.filter((h) => (h.precipitation_probability ?? 0) >= 40 || (h.precipitation ?? 0) >= 0.02);
  const when = wetHours.length ? `${shortHour(wetHours[0].time)}–${shortHour(wetHours.at(-1).time)}` : null;
  let need = "no";
  let line = "No umbrella needed today";
  if (snow && chance >= 40) [need, line] = ["snow", "Snow is likely. Boots and a hood beat an umbrella"];
  else if (chance >= 50 || amount >= 0.1) [need, line] = ["yes", "Take an umbrella"];
  else if (chance >= 25) [need, line] = ["maybe", "Maybe: a small umbrella in the bag"];
  return { need, chance: Math.round(chance), amount: Math.round(amount * 100) / 100, when, line };
}

export function driving(w) {
  const { next12 } = windows(w);
  const vis = min(next12, "visibility");
  const fogHours = next12.filter((h) => FOG.has(h.weather_code) || (h.visibility ?? 99) < 0.6);
  const issues = [];
  let level = 0; // 0 good, 1 caution, 2 hazardous
  const bump = (n, msg) => ((level = Math.max(level, n)), issues.push(msg));
  if (vis < 0.25) bump(2, `Dense fog: visibility down to ${vis < 0.1 ? "almost nothing" : `${vis.toFixed(1)} mi`}`);
  else if (fogHours.length) bump(1, `Fog around ${shortHour(fogHours[0].time)}${fogHours.length > 1 ? `–${shortHour(fogHours.at(-1).time)}` : ""}`);
  else if (vis < 3) bump(1, `Hazy: visibility ${vis.toFixed(1)} mi`);
  if (next12.some((h) => ICE.has(h.weather_code)) || next12.some((h) => (h.temperature_2m ?? 99) <= 32 && (h.precipitation ?? 0) > 0)) bump(2, "Ice possible on roads and bridges");
  if (next12.some((h) => SNOW.has(h.weather_code))) bump(next12.some((h) => [75, 86].includes(h.weather_code)) ? 2 : 1, "Snow on the roads");
  if (next12.some((h) => STORM.has(h.weather_code))) bump(1, "Thunderstorms: sudden downpours");
  else if (next12.some((h) => [65, 82].includes(h.weather_code))) bump(1, "Heavy rain: watch for standing water");
  else if (next12.some((h) => RAIN.has(h.weather_code))) bump(1, "Wet roads");
  const gust = max(next12, "wind_gusts_10m");
  if (gust >= 45) bump(2, `Gusts to ${Math.round(gust)} mph: hard going for high vehicles`);
  else if (gust >= 30) bump(1, `Gusty, up to ${Math.round(gust)} mph`);
  const label = ["Good", "Use caution", "Hazardous"][level];
  return { level, label, visibility: Number.isFinite(vis) ? Math.round(vis * 10) / 10 : null, fog: fogHours.length > 0, issues: issues.length ? issues : ["Clear, dry roads expected"] };
}

// Settings from ENERGY STAR and the US Department of Energy: 78° cooling when home,
// warmer when away or asleep; 68° heating when home, 7–10° lower asleep or away.
export function thermostat(w) {
  const hi = w.today?.temperature_2m_max ?? w.current?.temperature_2m;
  const lo = w.today?.temperature_2m_min ?? w.current?.temperature_2m;
  const dew = w.current?.dew_point_2m;
  if (hi >= 80 || (hi >= 75 && dew >= 62)) {
    return {
      mode: "Cool", icon: "❄️", home: 78, sleep: 82, away: 85,
      tips: ["A ceiling fan lets you set it about 4° higher and feel the same", "Close blinds on sunny windows in the afternoon", dew >= 65 ? "Muggy air: the AC's dry mode keeps indoor humidity near 45–50%" : "Don't set it lower to cool faster; it won't"],
    };
  }
  if (hi < 62 || lo < 45) {
    return {
      mode: "Heat", icon: "🔥", home: 68, sleep: 62, away: 60,
      tips: ["Turning it down 7–10° for 8 hours a day saves up to 10% a year", "Open south-facing curtains by day, close them at night", lo <= 20 ? "Hard freeze: keep it at 55° or more even when away so pipes don't freeze" : "Add a layer before you add degrees"],
    };
  }
  return {
    mode: "Off", icon: "🪟", home: null, sleep: null, away: null,
    tips: [`Mild day, ${Math.round(lo)}°–${Math.round(hi)}°: switch the system off and open windows`, "Close up again in the evening if it drops below 60°", dew >= 65 ? "If it feels sticky, run the AC briefly to dry the air" : "Free cooling: a fan in the window pulls cool air in at night"],
  };
}

export function dosAndDonts(w, air, alerts = []) {
  const { rest, next12 } = windows(w);
  const t = w.today ?? {};
  const feelHi = t.apparent_temperature_max ?? -99;
  const feelLo = t.apparent_temperature_min ?? 99;
  const dos = [];
  const donts = [];
  const wet = umbrella(w);
  const road = driving(w);
  const gust = max(next12, "wind_gusts_10m");
  const dew = w.current?.dew_point_2m ?? 0;

  if (alerts.length) dos.push(`Follow the ${alerts[0].event} instructions from the National Weather Service`);
  if (next12.some((h) => STORM.has(h.weather_code))) (dos.push("When thunder roars, go indoors and stay in for 30 minutes after the last clap"), donts.push("Don't shelter under trees or stay in open fields during storms"));
  if (feelHi >= 90) (dos.push("Drink water before you're thirsty; rest in shade or AC"), donts.push("Never leave kids or pets in a parked car, even for a minute"), donts.push("Don't do hard outdoor work or exercise between 11am and 4pm"));
  if (feelLo <= 32) (dos.push("Cover ears, fingers and toes; check on older neighbours"), donts.push("Don't warm up the car in a closed garage"));
  if ((t.temperature_2m_min ?? 99) <= 20) dos.push("Let indoor taps drip overnight so pipes don't freeze");
  if (wet.need === "yes") (dos.push("Leave extra time for the trip; drive with headlights on"), donts.push("Don't drive through flooded roads: turn around, don't drown"));
  if (road.fog) (dos.push("In fog, use low beams and keep a long gap"), donts.push("Don't use high beams in fog; they glare back"));
  if (next12.some((h) => SNOW.has(h.weather_code) || ICE.has(h.weather_code))) (dos.push("Clear and salt steps and walks early"), donts.push("Don't brake hard on bridges and overpasses; they ice first"));
  if (gust >= 35) (dos.push("Tie down or bring in patio furniture and bins"), donts.push("Don't park under large trees or near power lines"));
  if ((t.uv_index_max ?? 0) >= 6) (dos.push(`Wear SPF 30+ and reapply every 2 hours (UV peaks at ${Math.round(t.uv_index_max)})`), donts.push("Don't sunbathe in the middle of the day"));
  if ((air?.aqiMaxToday ?? air?.aqi ?? 0) > 100) (dos.push("Keep windows shut and run an air purifier if you have one"), donts.push("Don't go for a long run or do hard work outside"));
  if (dew >= 68) donts.push("Don't over-exert yourself: sweat won't cool you well in this humidity");
  // Outdoor suggestions only while there's daylight left.
  if (wet.need === "no" && rest.some((h) => h.is_day)) {
    const hi = t.temperature_2m_max ?? 0;
    if (hi >= 60 && hi <= 82 && (air?.aqi ?? 0) <= 100) dos.push("Good day to be outside: walk, cycle or air out the house");
    if (hi >= 50) dos.push("Dry day: a good time for laundry on the line or yard work");
  }
  if (!dos.length) dos.push("Check the forecast again before heading out tonight");
  if (!donts.length) donts.push("Don't forget a water bottle if you're out for long");
  return { dos: dos.slice(0, 4), donts: donts.slice(0, 4) };
}

// Today against yesterday, both for the day's high and low and for this hour.
export function versusYesterday(w) {
  const { nowRow, sameHourYesterday } = windows(w);
  const y = w.yesterday ?? {};
  const t = w.today ?? {};
  const delta = nowRow && sameHourYesterday ? Math.round(nowRow.temperature_2m - sameHourYesterday.temperature_2m) : null;
  const hiDelta = t.temperature_2m_max != null && y.temperature_2m_max != null ? Math.round(t.temperature_2m_max - y.temperature_2m_max) : null;
  const word = (d) => (d == null ? "" : Math.abs(d) <= 1 ? "about the same as" : `${Math.abs(d)}° ${d > 0 ? "warmer" : "cooler"} than`);
  const rainNote =
    (y.precipitation_sum ?? 0) >= 0.05 && (t.precipitation_probability_max ?? 0) < 30 ? "Drier than yesterday" :
    (y.precipitation_sum ?? 0) < 0.05 && (t.precipitation_probability_max ?? 0) >= 50 ? "Wetter than yesterday" : null;
  return {
    now: delta,
    high: hiDelta,
    line: delta != null ? `Right now it's ${word(delta)} this time yesterday` : hiDelta != null ? `Today's high is ${word(hiDelta)} yesterday's` : "",
    rainNote,
  };
}

export function peakUv(w) {
  const { todayRows } = windows(w);
  const top = todayRows.reduce((best, h) => ((h.uv_index ?? -1) > (best?.uv_index ?? -1) ? h : best), null);
  const value = w.today?.uv_index_max ?? top?.uv_index ?? null;
  const strong = todayRows.filter((h) => (h.uv_index ?? 0) >= 3);
  return {
    value: value == null ? null : Math.round(value * 10) / 10,
    at: top ? clock(top.time) : null,
    protectFrom: strong.length ? `${shortHour(strong[0].time)}–${shortHour(strong.at(-1).time)}` : null,
    ...uvLevel(value),
  };
}
