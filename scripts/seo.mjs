// Runs after the aggregator on each Vercel build. Stamps the site's real address
// into the page's search and preview-card tags, and writes robots.txt and sitemap.xml.
//
// The address comes from SITE_URL (set it in Vercel once there is a custom domain),
// else Vercel's production domain. The Search Console verification tag uses
// GOOGLE_SITE_VERIFICATION if set, else the code for justvisualnews.vercel.app.

import { readFile, writeFile, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");

export const TITLE = "Just Visual News: today's news in pictures";
export const DESCRIPTION =
  "The day's top stories from BBC, The Guardian, NPR, Al Jazeera and more, told only in photos. World, business, tech, science, sport and culture, refreshed every 30 minutes.";

// Search Console ownership code for https://justvisualnews.vercel.app/ (public by design; it ships in the page).
const GOOGLE_SITE_VERIFICATION = "3L9SR9G6y_5rqvAh7sBQfi6G8whkQ8CUnnlQ-gS4gzg";

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function siteOrigin(env = process.env) {
  const raw = env.SITE_URL || env.VERCEL_PROJECT_PRODUCTION_URL || "";
  if (!raw) return null;
  return (raw.startsWith("http") ? raw : `https://${raw}`).replace(/\/+$/, "");
}

export const ABOUT_DESCRIPTION =
  "How Just Visual News chooses the photos and the three-minute briefing: where pictures come from, how stories are ranked, what we never do, and how corrections work.";
export const WEEK_TITLE = "This week in 10 photos · Just Visual News";
export const WEEK_DESCRIPTION = "The week's biggest news stories in ten photos, picked from each day's top pictures.";

export const MAP_TITLE = "News map · Just Visual News";
export const MAP_DESCRIPTION = "Where today's news photos come from: a live map of the world, one photo bubble per country.";

export const PLAY_TITLE = "Guess Where? · the daily news photo game";
export const PLAY_DESCRIPTION = "Five of today's news photos. Can you tell which country each one is from? A new puzzle every day. Keep your streak and share your score.";

export const TV_TITLE = "World TV · the news as a living screensaver";
export const TV_DESCRIPTION = "Put the world on your wall. Today's news photos, full screen and slowly drifting, refreshing all day.";

export const WIDGET_TITLE = "Free news photo widget for your site";
export const LOCAL_TITLE = "Local news & weather by zip code";
export const BA_TITLE = "Before & after: places seen from space around the news";
export const BA_DESCRIPTION = "Satellite views of the same place before and after a flood, wildfire, quake or storm in the news, on the real dates the satellite passed. Drag to compare.";
export const CAL_TITLE = "Holidays & events calendar: festivals, public holidays and world events";
export const CAL_DESCRIPTION = "Public and federal holidays for your country, festivals like Diwali, Eid, Christmas and Lunar New Year, and the main world events, on one picture calendar. Free, no sign-up.";
export const LIFE_TITLE = "For My Life: what the news means for your household";
export const LIFE_DESCRIPTION = "Fuel, home energy, groceries and interest rates: what changed in the official numbers, whether it reaches your household, and whether anything needs doing. Private, on your device, free.";
export const PLACES_TITLE = "My places: news from your hometown, anywhere";
export const PLACES_DESCRIPTION = "Follow your hometown, home country, college town or next trip, anywhere in the world, and see what's new there in pictures each time you come back. Free, no sign-up.";
export const LOCAL_DESCRIPTION = "Enter a US zip code for your town's news in pictures and a visual weather briefing: what to wear, umbrella, fog and roads, alerts, sunrise, UV, air quality and thermostat tips.";
export const WIDGET_DESCRIPTION = "Put today's news photos on your website or blog for free. One line of code, updates every 30 minutes, no sign-up.";

export const GLOBE_TITLE = "Earth Pulse · where the news is happening right now";
export const GLOBE_DESCRIPTION = "A live 3D globe that pulses wherever news photos are coming from. Spin it, tap a glowing country and see what's happening there.";

export const TIME_TITLE = "Time machine · the world in pictures, day by day";
export const TIME_DESCRIPTION = "Drag the slider back through the last month and watch the world's news change, day by day, in photos.";

export const REEL_TITLE = "The world in 60 seconds";
export const REEL_DESCRIPTION = "Today's biggest news in a 60-second vertical reel. Watch it, record it, post it to Reels, Shorts or TikTok.";

export const TODAY_TITLE = "Today in 10 photos · Just Visual News";
export const TODAY_DESCRIPTION = "The day's biggest news stories in ten full-screen photos. A new set every day.";

export function headTags(origin, { verification, page = "", title = TITLE, description = DESCRIPTION, image: imagePath = "og-image.jpg", imageAlt = "Just Visual News: a wall of news photos" } = {}) {
  const home = `${origin}/`;
  const url = `${origin}/${page}`;
  const image = `${origin}/${imagePath}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", "@id": `${home}#site`, url: home, name: "Just Visual News", description: DESCRIPTION, inLanguage: "en" },
      {
        "@type": "CollectionPage",
        url,
        name: title,
        isPartOf: { "@id": `${home}#site` },
        primaryImageOfPage: { "@type": "ImageObject", url: image, width: 1200, height: 630 },
      },
    ],
  };
  return [
    `<link rel="canonical" href="${esc(url)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Just Visual News">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:image" content="${esc(image)}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${esc(imageAlt)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(description)}">`,
    `<meta name="twitter:image" content="${esc(image)}">`,
    ...(verification ? [`<meta name="google-site-verification" content="${esc(verification)}">`] : []),
    `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>`,
  ].join("\n  ");
}

export function sitemap(origin, updated) {
  const lastmod = updated ? `\n    <lastmod>${esc(updated)}</lastmod>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${esc(origin)}/</loc>${lastmod}
    <changefreq>hourly</changefreq>
  </url>
  <url>
    <loc>${esc(origin)}/today.html</loc>${lastmod}
    <changefreq>daily</changefreq>
  </url>
  <url>
    <loc>${esc(origin)}/map.html</loc>${lastmod}
    <changefreq>hourly</changefreq>
  </url>
  <url>
    <loc>${esc(origin)}/week.html</loc>${lastmod}
    <changefreq>daily</changefreq>
  </url>
  <url>
    <loc>${esc(origin)}/play.html</loc>${lastmod}
    <changefreq>daily</changefreq>
  </url>
  <url>
    <loc>${esc(origin)}/globe.html</loc>${lastmod}
    <changefreq>hourly</changefreq>
  </url>
  <url>
    <loc>${esc(origin)}/time.html</loc>${lastmod}
    <changefreq>daily</changefreq>
  </url>
  <url>
    <loc>${esc(origin)}/reel.html</loc>${lastmod}
    <changefreq>daily</changefreq>
  </url>
  <url>
    <loc>${esc(origin)}/tv.html</loc>${lastmod}
    <changefreq>hourly</changefreq>
  </url>
  <url>
    <loc>${esc(origin)}/local.html</loc>
    <changefreq>hourly</changefreq>
  </url>
  <url>
    <loc>${esc(origin)}/places.html</loc>
    <changefreq>weekly</changefreq>
  </url>
  <url>
    <loc>${esc(origin)}/life.html</loc>
    <changefreq>daily</changefreq>
  </url>
  <url>
    <loc>${esc(origin)}/calendar.html</loc>
    <changefreq>weekly</changefreq>
  </url>
  <url>
    <loc>${esc(origin)}/before.html</loc>
    <changefreq>daily</changefreq>
  </url>
  <url>
    <loc>${esc(origin)}/about.html</loc>
    <changefreq>monthly</changefreq>
  </url>
  <url>
    <loc>${esc(origin)}/widget.html</loc>
    <changefreq>monthly</changefreq>
  </url>
</urlset>
`;
}

export function robots(origin) {
  return `User-agent: *\nAllow: /\nDisallow: /api/\n${origin ? `\nSitemap: ${origin}/sitemap.xml\n` : ""}`;
}

// The collage of this week's photos (scripts/weekly.mjs) when the build made one.
// The date in the address makes preview-card caches fetch the new picture each day.
async function weekCard() {
  try {
    await access(path.join(ROOT, "og-week.jpg"));
    const { updated } = JSON.parse(await readFile(path.join(ROOT, "data/weekly.json"), "utf8"));
    return { image: `og-week.jpg?d=${updated.slice(0, 10)}`, imageAlt: "This week's top news photos" };
  } catch {
    return {};
  }
}

const BLOCK = /<!-- seo:start -->[\s\S]*?<!-- seo:end -->/;

export async function stamp(env = process.env) {
  const origin = siteOrigin(env);
  await writeFile(path.join(ROOT, "robots.txt"), robots(origin));
  if (!origin) {
    console.log("seo: no SITE_URL or Vercel domain, leaving index.html as is");
    return null;
  }
  const verification = env.GOOGLE_SITE_VERIFICATION?.trim() || GOOGLE_SITE_VERIFICATION;
  const pages = [
    ["index.html", { verification }],
    ["today.html", { page: "today.html", title: TODAY_TITLE, description: TODAY_DESCRIPTION }],
    ["map.html", { page: "map.html", title: MAP_TITLE, description: MAP_DESCRIPTION }],
    ["week.html", { page: "week.html", title: WEEK_TITLE, description: WEEK_DESCRIPTION, ...(await weekCard()) }],
    ["play.html", { page: "play.html", title: PLAY_TITLE, description: PLAY_DESCRIPTION }],
    ["globe.html", { page: "globe.html", title: GLOBE_TITLE, description: GLOBE_DESCRIPTION }],
    ["time.html", { page: "time.html", title: TIME_TITLE, description: TIME_DESCRIPTION }],
    ["reel.html", { page: "reel.html", title: REEL_TITLE, description: REEL_DESCRIPTION }],
    ["tv.html", { page: "tv.html", title: TV_TITLE, description: TV_DESCRIPTION }],
    ["widget.html", { page: "widget.html", title: WIDGET_TITLE, description: WIDGET_DESCRIPTION }],
    ["local.html", { page: "local.html", title: LOCAL_TITLE, description: LOCAL_DESCRIPTION }],
    ["places.html", { page: "places.html", title: PLACES_TITLE, description: PLACES_DESCRIPTION }],
    ["life.html", { page: "life.html", title: LIFE_TITLE, description: LIFE_DESCRIPTION }],
    ["calendar.html", { page: "calendar.html", title: CAL_TITLE, description: CAL_DESCRIPTION }],
    ["before.html", { page: "before.html", title: BA_TITLE, description: BA_DESCRIPTION }],
    ["about.html", { page: "about.html", title: "How we pick stories · Just Visual News", description: ABOUT_DESCRIPTION }],
  ];
  for (const [file, opts] of pages) {
    const htmlPath = path.join(ROOT, file);
    const html = await readFile(htmlPath, "utf8");
    if (!BLOCK.test(html)) throw new Error(`seo: ${file} is missing the <!-- seo:start --> block`);
    await writeFile(htmlPath, html.replace(BLOCK, `<!-- seo:start -->\n  ${headTags(origin, opts)}\n  <!-- seo:end -->`));
  }

  let updated = null;
  try {
    updated = JSON.parse(await readFile(path.join(ROOT, "data/news.json"), "utf8")).updated;
  } catch {}
  await writeFile(path.join(ROOT, "sitemap.xml"), sitemap(origin, updated));
  console.log(`seo: stamped ${origin}`);
  return origin;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  stamp().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
