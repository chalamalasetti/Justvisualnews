// Calls the Local API's sources for real and prints what came back, to confirm the
// free weather, air, alert and news services still answer in the shape we expect.
//   node scripts/local-check.mjs 10001 60601 94103

import { localReport } from "../api/local.js";
import { clothing, umbrella, driving, thermostat, dosAndDonts, peakUv, versusYesterday } from "../public/local-advice.js";

let failed = false;
for (const zip of process.argv.slice(2).length ? process.argv.slice(2) : ["10001", "60601", "94103"]) {
  const r = await localReport(zip);
  if (!r) {
    console.log(`${zip}: no such zip`);
    failed = true;
    continue;
  }
  const w = r.weather;
  console.log(`\n=== ${zip} ${r.place.city}, ${r.place.state} (${r.place.lat}, ${r.place.lon})`);
  if (r.errors) console.log("errors:", r.errors);
  if (w) {
    console.log(`now ${w.now} ${w.current?.temperature_2m}°F feels ${w.current?.apparent_temperature} RH ${w.current?.relative_humidity_2m}% dew ${w.current?.dew_point_2m} code ${w.current?.weather_code}`);
    console.log(`yesterday ${w.yesterday?.temperature_2m_min}-${w.yesterday?.temperature_2m_max} today ${w.today?.temperature_2m_min}-${w.today?.temperature_2m_max} sunrise ${w.today?.sunrise} sunset ${w.today?.sunset} uvmax ${w.today?.uv_index_max}`);
    console.log("hours", w.hours.length, "visibility sample", w.hours.slice(0, 3).map((h) => h.visibility));
    console.log("vs", versusYesterday(w).line, "| wear", clothing(w).line, "| umbrella", umbrella(w).line, "| roads", driving(w).label, driving(w).issues);
    console.log("uv", peakUv(w), "| thermostat", thermostat(w).mode, thermostat(w).home);
    console.log("dos/donts", dosAndDonts(w, r.air, r.alerts ?? []));
  } else failed = true;
  console.log("air", r.air);
  console.log("alerts", (r.alerts ?? []).map((a) => a.event), "| nws", r.nws?.periods?.[0]?.detail);
  console.log(`news ${r.news.length} (sources ${JSON.stringify(r.newsSources)}), with photos ${r.news.filter((s) => s.image).length}`);
  for (const s of r.news.slice(0, 5)) console.log(" -", s.source, "|", s.title.slice(0, 70), "|", s.image ? s.image.slice(0, 80) : "no image");
  if (!r.news.length) failed = true;
}
process.exitCode = failed ? 1 : 0;
