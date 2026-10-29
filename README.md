# Just Visual News

Today's news, told in pictures. The site gathers stories from public news feeds and shows each one as a photo. Headlines stay hidden unless you tap **Aa**; tap a picture to see it full screen and open the original story.

## How it works

- `feeds.json` lists the RSS/Atom feeds to pull, each with a source name and category.
- `scripts/aggregate.mjs` fetches every feed, keeps only stories that have an image (from `media:content`, thumbnails, enclosures, inline `<img>`, or the article's `og:image`), drops duplicates and anything older than 3 days, and writes `public/data/news.json`.
- `public/` is a static site (no framework) that renders that file as a picture wall with category filters and a swipeable full-screen viewer.
- `.github/workflows/publish.yml` runs the aggregator every 30 minutes and on each push to `main`, then deploys `public/` to GitHub Pages. Nothing is committed back to the repo.

## Run it locally

```sh
npm install
npm run aggregate   # fetch live feeds into public/data/news.json
npm start           # serve public/ at http://localhost:3000
npm test
```

## Turn on hosting

In the repo's **Settings → Pages**, set **Source** to **GitHub Actions**. The next run of "Collect news and publish" puts the site live.

## Adding sources

Add an entry to `feeds.json`. Categories show up as filter buttons automatically; give a new category an icon in `ICONS` at the top of `public/app.js`.
