// Temporary: checks candidate family-feed sources from CI (the dev sandbox has no network).
import { execSync } from "node:child_process";
const H = { "user-agent": "JustVisualNews family feed (https://justvisualnews.vercel.app)", accept: "*/*" };
for (const f of ["gtfslirr", "gtfsmnr"]) {
  try {
    execSync(`curl -sS -o /tmp/${f}.zip https://rrgtfsfeeds.s3.amazonaws.com/${f}.zip && unzip -o -q /tmp/${f}.zip routes.txt -d /tmp/${f} && cat /tmp/${f}/routes.txt`, { stdio: "inherit" });
  } catch (e) {
    console.log(`ERR ${f} ${e.message}`);
  }
}
const JOBS = [
  ["https://data.cityofnewyork.us/resource/5crt-au7u.json?$select=borocd,simplify_preserve_topology(the_geom,0.0005)%20as%20g&$limit=2", (t) => t.slice(0, 600)],
  ["https://data.cityofnewyork.us/resource/5crt-au7u.json?$select=count(*)", (t) => t],
  ["https://data.cityofnewyork.us/resource/i6b5-j7bu.json?$select=borough_code,purpose,count(*)&$where=work_end_date>='2026-11-02'%20AND%20work_start_date<='2026-11-09'&$group=borough_code,purpose&$order=count(*)%20DESC&$limit=30", (t) => t],
  ["https://data.cityofnewyork.us/resource/i6b5-j7bu.json?$select=count(distinct%20oft)&$where=work_end_date>='2026-11-02'%20AND%20work_start_date<='2026-11-09'", (t) => t],
  ["https://data.cityofnewyork.us/resource/i6b5-j7bu.json?$where=work_end_date>='2026-11-02'%20AND%20work_start_date<='2026-11-09'&$limit=3&$order=work_start_date%20DESC", (t) => t.slice(0, 2500)],
  ["https://api.weather.gc.ca/collections/weather-alerts/items?f=json&limit=2&properties=alert_code,alert_type,alert_name_en,feature_name_en,province,risk_colour_en,publication_datetime,expiration_datetime,event_end_datetime,status_en,id&skipGeometry=true", (t) => t.slice(0, 3000)],
  ["https://api.weather.gc.ca/collections/weather-alerts/queryables?f=json", (t) => t.slice(0, 3000)],
];
for (const [u, f] of JOBS) {
  try {
    const res = await fetch(u, { headers: H, signal: AbortSignal.timeout(40000) });
    const t = await res.text();
    console.log(`\n### ${u}\n${res.status} ${res.headers.get("content-type")} ${t.length} bytes`);
    console.log(f(t));
  } catch (e) {
    console.log(`\n### ${u}\nERROR ${e.message}`);
  }
}
