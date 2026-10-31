// Temporary: prints what candidate NYC public feeds return, so parsers can be
// written against real responses. Removed before merge.
const UA = "JustVisualNews/1.0 (+https://justvisualnews.vercel.app/about.html)";
const C = (d, q) => `https://api.us.socrata.com/api/catalog/v1?domains=${d}&q=${encodeURIComponent(q)}&limit=10`;
const urls = process.argv.slice(2).length ? process.argv.slice(2) : [
  "https://api.us.socrata.com/api/catalog/v1?domains=data.cityofnewyork.us&q=borough%20boundaries&limit=5",
  "https://data.cityofnewyork.us/resource/w3wp-dpdi.json?$select=count(*),count(parkids),count(coordinates),count(location)",
  "https://data.cityofnewyork.us/resource/w3wp-dpdi.json?$select=parkids,parknames,location,starttime,endtime,registration_url&$where=parkids%20is%20not%20null&$limit=3",
  "https://www.saferproducts.gov/RestWebServices/Recall?format=json&RecallDateStart=2026-10-01",
  "https://data.cityofnewyork.us/resource/gthc-hcne.json?$select=boroname,boro_code&$limit=5",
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
