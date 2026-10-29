import { test } from "node:test";
import assert from "node:assert/strict";
import { siteOrigin, headTags, sitemap, robots } from "../scripts/seo.mjs";
import { sharePage } from "../api/share.js";
import { storyId } from "../scripts/aggregate.mjs";

test("site address: SITE_URL wins, then Vercel's production domain", () => {
  assert.equal(siteOrigin({ SITE_URL: "https://justvisualnews.com/", VERCEL_PROJECT_PRODUCTION_URL: "x.vercel.app" }), "https://justvisualnews.com");
  assert.equal(siteOrigin({ VERCEL_PROJECT_PRODUCTION_URL: "jvn.vercel.app" }), "https://jvn.vercel.app");
  assert.equal(siteOrigin({}), null);
});

test("head tags carry absolute preview-card URLs and optional verification", () => {
  const tags = headTags("https://jvn.vercel.app", { verification: 'abc"123' });
  assert.match(tags, /<link rel="canonical" href="https:\/\/jvn.vercel.app\/">/);
  assert.match(tags, /property="og:image" content="https:\/\/jvn.vercel.app\/og-image.jpg"/);
  assert.match(tags, /name="twitter:card" content="summary_large_image"/);
  assert.match(tags, /name="google-site-verification" content="abc&quot;123"/);
  const ld = JSON.parse(tags.match(/<script type="application\/ld\+json">(.*)<\/script>/)[1]);
  assert.equal(ld["@graph"][0]["@type"], "WebSite");
  assert.doesNotMatch(headTags("https://a.b"), /google-site-verification/);
  const today = headTags("https://a.b", { page: "today.html", title: "Ten" });
  assert.match(today, /<link rel="canonical" href="https:\/\/a.b\/today.html">/);
  assert.match(today, /property="og:title" content="Ten"/);
});

test("sitemap and robots point at the site", () => {
  assert.match(sitemap("https://a.b", "2026-10-29T00:00:00Z"), /<loc>https:\/\/a.b\/<\/loc>\s*<lastmod>2026-10-29T00:00:00Z<\/lastmod>/);
  assert.match(sitemap("https://a.b"), /<loc>https:\/\/a.b\/today.html<\/loc>/);
  assert.match(sitemap("https://a.b"), /<loc>https:\/\/a.b\/play.html<\/loc>/);
  assert.match(robots("https://a.b"), /Sitemap: https:\/\/a.b\/sitemap.xml/);
  assert.doesNotMatch(robots(null), /Sitemap/);
});

test("share page shows the story's photo and escapes its title", () => {
  const id = storyId("https://example.com/a");
  assert.match(id, /^[0-9a-f]{10}$/);
  const html = sharePage("https://a.b", id, { title: 'Fire <b>"here"</b>', source: "BBC", image: "https://img.example.com/x.jpg" });
  assert.match(html, /property="og:image" content="https:\/\/img.example.com\/x.jpg"/);
  assert.match(html, /property="og:title" content="Fire &lt;b&gt;&quot;here&quot;&lt;\/b&gt;"/);
  assert.match(html, new RegExp(`url=https://a.b/\\?s=${id}`));
  assert.match(sharePage("https://a.b", id, null), /og-image.jpg/);
});
