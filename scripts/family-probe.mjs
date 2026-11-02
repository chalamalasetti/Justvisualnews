// Temporary: checks candidate family-feed sources from CI (the dev sandbox has no network).
const URLS = process.argv.slice(2).length ? process.argv.slice(2) : [
  "https://files.airnowtech.org/airnow/today/reportingarea.dat",
  "https://feeds.airnowapi.org/",
  "https://api.fda.gov/food/enforcement.json?search=report_date:[20261001+TO+20261102]&limit=2",
  "https://www.fsis.usda.gov/fsis/api/recall/v/1",
  "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fbus-alerts.json",
  "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Flirr-alerts.json",
  "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fmnr-alerts.json",
  "https://a858-nycnotify.nyc.gov/RSS/NotifyNYC?lang=en",
  "https://a858-nycnotify.nyc.gov/notifynyc/rss",
  "https://www2c.cdc.gov/podcasts/createrss.asp?c=19&t=r",
  "https://tools.cdc.gov/api/v2/resources/media/413690.rss",
  "https://api.weather.gov/zones/forecast/NYZ072/forecast",
  "https://data.food.gov.uk/food-alerts/id?_limit=2",
  "https://environment.data.gov.uk/flood-monitoring/id/floods",
  "https://recalls-rappels.canada.ca/sites/default/files/opendata-donneesouvertes/HCRSAMOpenData.json",
  "https://data.epa.gov/efservice/VIOLATION/PWSID/NY7003493/JSON",
  "https://data.cityofnewyork.us/api/views/metadata/v1?limit=1",
  "https://data.cityofnewyork.us/resource/i6b5-j7bu.json?$limit=2",
  "https://data.cityofnewyork.us/api/catalog/v1?q=street%20closures&limit=5",
  "https://data.cityofnewyork.us/api/catalog/v1?q=school%20calendar&limit=5",
  "https://data.cityofnewyork.us/api/catalog/v1?q=drinking%20water&limit=5",
  "https://data.cityofnewyork.us/api/catalog/v1?q=library%20events&limit=5",
  "https://fred.stlouisfed.org/graph/fredgraph.csv?id=APU0000708111&cosd=2026-01-01",
  "https://fred.stlouisfed.org/graph/fredgraph.csv?id=APU0000709112&cosd=2026-01-01",
  "https://fred.stlouisfed.org/graph/fredgraph.csv?id=APU0000702111&cosd=2026-01-01",
  "https://fred.stlouisfed.org/graph/fredgraph.csv?id=APU0000706111&cosd=2026-01-01",
  "https://www.saferproducts.gov/RestWebServices/Recall?format=json&RecallDateStart=2026-10-20",
  "https://weather.gc.ca/rss/battleboard/onrm97_e.xml",
  "https://api.weather.gc.ca/collections/weather-alerts/items?f=json&limit=2",
];
for (const u of URLS) {
  try {
    const res = await fetch(u, { headers: { "user-agent": "JustVisualNews family feed (https://justvisualnews.vercel.app)", accept: "*/*" }, signal: AbortSignal.timeout(30000) });
    const t = await res.text();
    console.log(`\n### ${u}\n${res.status} ${res.headers.get("content-type")} ${t.length} bytes ratelimit=${res.headers.get("x-ratelimit-limit") ?? "-"}`);
    console.log(t.slice(0, Number(process.env.PROBE_CHARS ?? 1800)).replace(/\s+/g, " "));
  } catch (e) {
    console.log(`\n### ${u}\nERROR ${e.message}`);
  }
}
