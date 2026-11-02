// Temporary: checks candidate family-feed sources from CI (the dev sandbox has no network).
const H = { "user-agent": "JustVisualNews family feed (https://justvisualnews.vercel.app)", accept: "*/*" };
const get = async (u) => {
  const res = await fetch(u, { headers: H, signal: AbortSignal.timeout(40000) });
  return { res, t: await res.text() };
};
const show = (u, res, t, n = 2500) => console.log(`\n### ${u}\n${res.status} ${res.headers.get("content-type")} ${t.length} bytes etag=${res.headers.get("etag") ?? "-"} lm=${res.headers.get("last-modified") ?? "-"}\n${t.slice(0, n)}`);
const JOBS = [
  ["https://files.airnowtech.org/airnow/today/reportingarea.dat", (t) => t.split("\n").filter((l) => /\|(NY|NJ|CA)\|/.test(l) && /New York|NYC|Los Angeles|Newark|Bronx|Queens|Brooklyn/i.test(l)).slice(0, 40).join("\n") + `\nlines=${t.split("\n").length} F=${t.split("\n").filter((l) => l.split("|")[5] === "F").length} areas=${new Set(t.split("\n").map((l) => l.split("|")[7] + "/" + l.split("|")[8])).size} NYareas=${[...new Set(t.split("\n").filter((l) => l.split("|")[8] === "NY").map((l) => l.split("|")[7]))].join(";")}`],
  ["https://api.fda.gov/food/enforcement.json?search=report_date:[20261001+TO+20261102]&limit=1", (t) => t.slice(0, 4000)],
  ["https://api.fda.gov/food/enforcement.json?search=report_date:[20260801+TO+20261102]+AND+reason_for_recall:undeclared&count=classification.exact", (t) => t.slice(0, 800)],
  ["https://tools.cdc.gov/api/v2/resources/media/413690.rss", (t) => t.slice(0, 3000)],
  ["https://tools.cdc.gov/api/v2/resources/media/132608.rss", (t) => t.slice(0, 2500)],
  ["https://www.cdc.gov/han/index.html", (t) => (t.match(/href="[^"]*(rss|feed)[^"]*"/gi) ?? []).join("\n")],
  ["https://api.weather.gov/zones/forecast/NYZ072/forecast", (t) => JSON.stringify(JSON.parse(t).properties).slice(0, 2500)],
  ["https://data.food.gov.uk/food-alerts/id?_limit=3&_sort=-created", (t) => t.slice(0, 5000)],
  ["https://environment.data.gov.uk/flood-monitoring/id/floods", (t) => t.slice(0, 3500)],
  ["https://recalls-rappels.canada.ca/sites/default/files/opendata-donneesouvertes/HCRSAMOpenData.json", (t) => { const j = JSON.parse(t); return `count=${j.length} keys=${Object.keys(j[0]).join("|")}\n${JSON.stringify(j.slice(0, 3)).slice(0, 3000)}\norgs=${[...new Set(j.map((x) => x.Organization))].join(";")}`; }],
  ["https://api.weather.gc.ca/collections/weather-alerts/items?f=json&limit=1", (t) => { const j = JSON.parse(t); return `n=${j.numberMatched} props=${JSON.stringify(j.features?.[0]?.properties).slice(0, 3000)}`; }],
  ["https://data.cityofnewyork.us/resource/i6b5-j7bu.json?$select=count(*)&$where=work_end_date>='2026-11-02'", (t) => t],
  ["https://data.cityofnewyork.us/api/views/i6b5-j7bu.json", (t) => { const j = JSON.parse(t); return `${j.name} | ${j.attribution} | ${j.rowsUpdatedAt} | ${j.description?.slice(0, 600)} | cols=${j.columns?.map((c) => c.fieldName).join(",")}`; }],
  ["https://data.cityofnewyork.us/resource/jp9i-3b7y.json?$limit=1&$select=boro_cd", (t) => t.slice(0, 400)],
  ["https://data.cityofnewyork.us/api/catalog/v1?q=community%20districts&limit=8&only=dataset", (t) => JSON.parse(t).results.map((r) => `${r.resource.id} ${r.resource.name} ${r.metadata?.domain}`).join("\n")],
  ["https://fred.stlouisfed.org/graph/fredgraph.csv?id=APU0000708111,APU0000709112,APU0000702111,APU0000706111,APU0000703112,APU0000711211&cosd=2025-08-01", (t) => t],
  ["https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fbus-alerts.json", (t) => { const j = JSON.parse(t); const r = [...new Set(j.entity.flatMap((e) => (e.alert.informed_entity ?? []).map((x) => x.route_id)))]; return `n=${j.entity.length} routes=${r.join(",")}`; }],
  ["https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Flirr-alerts.json", (t) => { const j = JSON.parse(t); return `n=${j.entity.length} routes=${[...new Set(j.entity.flatMap((e) => (e.alert.informed_entity ?? []).map((x) => x.route_id)))].join(",")} types=${[...new Set(j.entity.map((e) => e.alert["transit_realtime.mercury_alert"]?.alert_type))].join(",")}`; }],
  ["https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fmnr-alerts.json", (t) => { const j = JSON.parse(t); return `n=${j.entity.length} routes=${[...new Set(j.entity.flatMap((e) => (e.alert.informed_entity ?? []).map((x) => x.route_id)))].join(",")}`; }],
  ["https://rrgtfsfeeds.s3.amazonaws.com/gtfslirr.zip", (t) => "zip"],
];
for (const [u, f] of JOBS) {
  try {
    const { res, t } = await get(u);
    show(u, res, "", 0);
    console.log(f(t));
  } catch (e) {
    console.log(`\n### ${u}\nERROR ${e.message}`);
  }
}
