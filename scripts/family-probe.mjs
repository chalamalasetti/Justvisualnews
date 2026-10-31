// Temporary: prints what candidate NYC public feeds return, so parsers can be
// written against real responses. Removed before merge.
const UA = "JustVisualNews/1.0 (+https://justvisualnews.vercel.app/about.html)";
const C = (d, q) => `https://api.us.socrata.com/api/catalog/v1?domains=${d}&q=${encodeURIComponent(q)}&limit=10`;
const urls = process.argv.slice(2).length ? process.argv.slice(2) : [
  "https://data.cityofnewyork.us/resource/w3wp-dpdi.json?$limit=2&$offset=100",
  "https://data.cityofnewyork.us/resource/w3wp-dpdi.json?$select=categories,count(*)&$group=categories&$order=count(*)%20DESC&$limit=40",
  "https://data.ny.gov/resource/qq4h-8p86.json?$limit=2&$where=county=%27Kings%27",
  "https://data.ny.gov/resource/qq4h-8p86.json?$select=county,count(*)&$group=county&$where=county%20in(%27Kings%27,%27Queens%27,%27New%20York%27,%27Bronx%27,%27Richmond%27)",
  "https://data.cityofnewyork.us/resource/tvpp-9vvx.json?$select=street_closure_type,count(*)&$group=street_closure_type",
  "https://data.cityofnewyork.us/resource/tvpp-9vvx.json?$limit=2&$where=street_closure_type!=%27N/A%27%20and%20start_date_time>%272026-11-01%27",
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
for (const id of ["CUURA101SEHF01", "CUURA101SEHF02", "CUURA101SA0", "APUS12A72610", "APUS12A72620", "APUS12A74714", "CUUSA101SEHF01"]) {
  try {
    const res = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`, { headers: { "user-agent": UA } });
    const rows = (await res.text()).trim().split("\n");
    console.log(`\n===== FRED ${id} ${res.status} rows=${rows.length} last=${rows.slice(-3).join(" | ")}`);
  } catch (e) { console.log(`FRED ${id} failed ${e.message}`); }
}
