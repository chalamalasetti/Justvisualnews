// Temporary: prints what candidate NYC public feeds return, so parsers can be
// written against real responses. Removed before merge.
const UA = "JustVisualNews/1.0 (+https://justvisualnews.vercel.app/about.html)";
const C = (d, q) => `https://api.us.socrata.com/api/catalog/v1?domains=${d}&q=${encodeURIComponent(q)}&limit=10`;
const urls = process.argv.slice(2).length ? process.argv.slice(2) : [
  C("data.cityofnewyork.us", "library"),
  C("data.cityofnewyork.us", "school year calendar"),
  C("data.cityofnewyork.us", "youth programs"),
  C("data.cityofnewyork.us", "free events"),
  C("data.ny.gov", "farmers markets"),
  C("data.ny.gov", "library"),
  "https://data.cityofnewyork.us/resource/w3wp-dpdi.json?$limit=3",
  "https://data.cityofnewyork.us/resource/w3wp-dpdi.json?$select=count(*)",
  "https://data.ny.gov/resource/ddrw-g9a6.json?$limit=6&$order=date_effective%20DESC",
  "https://data.cityofnewyork.us/resource/tvpp-9vvx.json?$select=event_type,count(*)&$group=event_type",
  "https://data.cityofnewyork.us/resource/tvpp-9vvx.json?$select=count(*)&$where=start_date_time%20between%20%272026-10-31T00:00:00%27%20and%20%272026-11-14T00:00:00%27",
  "https://data.cityofnewyork.us/resource/i6b5-j7bu.json?$select=count(*)",
  "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fbus-alerts.json",
  "https://api.weather.gov/alerts/active?area=NY",
  "https://api.weather.gov/alerts?zone=NYZ072&limit=2",
  "https://fred.stlouisfed.org/graph/fredgraph.csv?id=CUURS12ASEHF01&cosd=2025-06-01",
  "https://fred.stlouisfed.org/graph/fredgraph.csv?id=CUURS12ASEHF02&cosd=2025-06-01",
  "https://fred.stlouisfed.org/graph/fredgraph.csv?id=CUURS12ASA0&cosd=2025-06-01",
  "https://www.bklynlibrary.org/calendar/feed",
  "https://www.queenslibrary.org/rss/events",
];
for (const u of urls) {
  try {
    const res = await fetch(u, { headers: { "user-agent": UA, accept: "*/*" }, signal: AbortSignal.timeout(20000) });
    const t = await res.text();
    let show = t;
    if (u.includes("catalog/v1")) {
      try { show = JSON.parse(t).results.map((r) => `${r.resource.id} | ${r.resource.name} | updated ${r.resource.data_updated_at} | ${r.resource.columns_field_name?.join(",")}`).join("\n"); } catch {}
    }
    console.log(`\n===== ${res.status} ${res.headers.get("content-type")} etag=${res.headers.get("etag")} lm=${res.headers.get("last-modified")} ${t.length}b ${u}\n${show.slice(0, 4000)}`);
  } catch (e) {
    console.log(`\n===== FAIL ${e.message} ${u}`);
  }
}
// MTA: summarize the subway alerts feed (count, a sample of route ids and alert types).
try {
  const j = await (await fetch("https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fsubway-alerts.json")).json();
  console.log("\n===== MTA subway alerts:", j.entity.length);
  for (const e of j.entity.slice(0, 40)) {
    const a = e.alert;
    const m = a["transit_realtime.mercury_alert"] ?? {};
    console.log(JSON.stringify({ id: e.id, periods: a.active_period?.slice(0, 2), n: a.active_period?.length, routes: [...new Set(a.informed_entity?.map((x) => x.route_id))], stops: a.informed_entity?.filter((x) => x.stop_id).length, head: a.header_text?.translation?.[0]?.text?.slice(0, 120), type: m.alert_type, created: m.created_at, updated: m.updated_at, keys: Object.keys(a) }));
  }
} catch (e) { console.log("MTA summary failed", e.message); }
