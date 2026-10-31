// Temporary: prints what candidate NYC public feeds return, so parsers can be
// written against real responses. Removed before merge.
const UA = "JustVisualNews/1.0 (+https://justvisualnews.vercel.app/about.html)";
const urls = process.argv.slice(2).length ? process.argv.slice(2) : [
  "https://api.us.socrata.com/api/catalog/v1?domains=data.cityofnewyork.us&q=parks%20events&limit=8",
  "https://api.us.socrata.com/api/catalog/v1?domains=data.cityofnewyork.us&q=street%20closures&limit=8",
  "https://api.us.socrata.com/api/catalog/v1?domains=data.cityofnewyork.us&q=school%20calendar&limit=8",
  "https://api.us.socrata.com/api/catalog/v1?domains=data.cityofnewyork.us&q=library%20events&limit=8",
  "https://api.us.socrata.com/api/catalog/v1?domains=data.ny.gov&q=residential%20electricity%20price&limit=8",
  "https://api.us.socrata.com/api/catalog/v1?domains=data.ny.gov&q=utility%20rates&limit=8",
  "https://data.cityofnewyork.us/resource/tvpp-9vvx.json?$limit=3&$order=start_date_time%20DESC",
  "https://data.cityofnewyork.us/resource/i6b5-j7bu.json?$limit=2",
  "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fsubway-alerts.json",
  "https://api.weather.gov/alerts/active?zone=NYZ072,NYZ073,NYZ074,NYZ075,NYZ176,NYZ178",
  "https://www.nycgovparks.org/xml/events_300_rss.xml",
  "https://www.nypl.org/events/calendar/rss",
  "https://a858-nycnotify.nyc.gov/RSS/NotifyNYC?lang=en",
  "https://fred.stlouisfed.org/graph/fredgraph.csv?id=APUS12A72610&cosd=2026-01-01",
  "https://fred.stlouisfed.org/graph/fredgraph.csv?id=APUS12A72620&cosd=2026-01-01",
  "https://fred.stlouisfed.org/graph/fredgraph.csv?id=APUS12A74714&cosd=2026-01-01",
];
for (const u of urls) {
  try {
    const res = await fetch(u, { headers: { "user-agent": UA, accept: "*/*" }, signal: AbortSignal.timeout(20000) });
    const t = await res.text();
    let show = t;
    if (u.includes("catalog/v1")) {
      try { show = JSON.parse(t).results.map((r) => `${r.resource.id} | ${r.resource.name} | updated ${r.resource.data_updated_at} | ${r.resource.columns_field_name?.join(",")}`).join("\n"); } catch {}
    }
    console.log(`\n===== ${res.status} ${res.headers.get("content-type")} etag=${res.headers.get("etag")} lm=${res.headers.get("last-modified")} ${t.length}b ${u}\n${show.slice(0, 2500)}`);
  } catch (e) {
    console.log(`\n===== FAIL ${e.message} ${u}`);
  }
}
