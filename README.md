# Just Visual News

Today's news, told in pictures. The site gathers stories from public news feeds and shows each one as a photo. Headlines stay hidden unless you tap **Aa**; tap a picture to see it full screen and open the original story.

## How it works

- `feeds.json` lists the RSS/Atom feeds to pull, each with a source name and category.
- `scripts/aggregate.mjs` fetches every feed, keeps only stories that have an image (from `media:content`, thumbnails, enclosures, inline `<img>`, or the article's `og:image`), drops duplicates and anything older than 3 days, and writes `public/data/news.json`.
- `public/` is a static site (no framework) that renders that file as a picture wall with category filters and a swipeable full-screen viewer.
- The live site is hosted on Vercel. `vercel.json` tells Vercel to run the aggregator as the build and serve `public/`. Vercel rebuilds on every push to `main`, and `.github/workflows/vercel-refresh.yml` asks it to rebuild every 30 minutes so the news stays fresh. Nothing is committed back to the repo.

## Three-minute briefing (the home page)

The home page opens on the day's ten biggest distinct events, each with a photo, a short summary, why it matters and links to every outlet covering it, and ends with "You're caught up." No paid AI is involved:

- `scripts/briefing.mjs` runs during the build. It groups stories from different outlets that share key headline words into one event, ranks events by how many outlets cover them and how high each outlet places them, and keeps breadth (at most five world events, two per other section, travel and food only as filler). It writes `public/data/briefing.json`.
- The summary is the publisher's own feed description, cut to whole sentences (at most about 260 characters) and credited with a link. "Why it matters" comes from plain topic rules (elections, conflict, disasters, rates, AI and so on), then the section, then how widely the story is covered.
- **Understand this story** (under each card): how each other outlet reports it (their own feed descriptions, credited), a two-sentence Wikipedia background on the person, company or place most outlets name (`scripts/explain.mjs`, linked back to Wikipedia), and what remains uncertain: sentences where the outlets themselves hedge ("not yet clear", "alleged", "could").
- **Compare headlines** (inside "Understand this story"): every outlet's headline for the event side by side, with the words only that outlet uses highlighted, and a careful note when outlets report different figures ("BBC says 14; NYTimes says 15. Reports may have been written at different times").
- **My daily edition** ("Make it mine" in the briefing header): pick reading time (1, 3, 5 or 10 minutes), sections, countries and language. The build writes 20 more events (`extra` in `briefing.json`) beyond the default ten; `public/edition.js` keeps the day's top three, then adds the reader's countries and sections from that pool. Choices stay in the browser (`localStorage`).
- **Share** (under each card): shares `/e/<id>`, which `api/explain.js` serves as a visual explainer page (photo, category, place and date, the short sourced summary, why it matters, background, every outlet, and links to the original story and back to the briefing), with a photo preview card for chat apps. Once an event leaves the briefing the link falls back to the photo share page `/s/<id>`.
- **Follow** (under each card): follow the story itself, its country, the person or company it's about, or its section. `public/follow.js` keeps follows in the reader's browser (`localStorage`) and shows a **Following** panel at the top of the home page with only what's new since the last visit (a visit is anything within half an hour, so reloading doesn't wipe it), folding the same update from several outlets into one line.
- `public/briefing.js` renders it. Once a reader reaches the end, the stories they saw are remembered in their browser (`localStorage`), so the next visit opens on a short "You're caught up" bar, or marks only the new events.

## Today in 10 photos

Every build also picks the day's ten biggest pictures: the top of each feed (what its editors lead with), at most two per source and three per category so the set stays varied. They're at `/today.html`, which plays them full screen like stories (tap or ←/→ to move, hold or space to pause). The **▶ 10** button in the header opens it.

- `scripts/digest.mjs` writes `public/data/digests.json` (today plus the last 14 days) and `public/daily.xml`, an RSS feed with one item per day. Days are UTC dates.
- Builds don't keep files, so each build reads earlier days back from the live site. On Vercel that address comes from the production domain automatically; set a `SITE_URL` environment variable if you add a custom domain.

**This week in 10 photos:** `/week.html` shows the best ten of the last seven days (each day's number one first, then each day's number two, at most three per outlet). The **★ Week** button in the header opens it. `scripts/weekly.mjs` also saves each calendar week (Monday to Sunday, UTC) in `public/data/weekly.json` so `/week.html?w=<Monday>` shows a past week, writes `public/weekly.xml` (one item per week, out on its Sunday), and makes `public/og-week.jpg`, a collage of the week's photos that `scripts/seo.mjs` uses as the page's preview card.

**Daily email, free:** point any RSS-to-email service at `https://<your-site>/daily.xml` (or `/weekly.xml` for a Sunday email). With [Buttondown](https://buttondown.com) (free up to 100 subscribers) turn on **Settings → RSS-to-email**, or with [Mailchimp](https://mailchimp.com) (free up to 500 contacts) create an **RSS campaign** that sends daily. Readers who use Feedly, Inoreader or any feed reader can subscribe to the same URL directly.

## Guess Where?, World TV and the widget

- `play.html` is **Guess Where?**, a daily game: five of the day's placed news photos, pick the country from four. `scripts/game.mjs` writes `public/data/games.json` on each build; a day's puzzle is frozen once it has five rounds, and earlier days are read back from the live site. Scores and streaks stay in the player's browser.
- `globe.html` is **Earth Pulse**: a spinning 3D globe (canvas + vendored d3-geo) where countries with news glow and pulse, touring the newest photos. `scripts/build-globe.mjs` writes `public/map/globe.json` and `public/vendor/d3-geo.js`; re-run it only if the atlas or d3 changes.
- `tv.html` is **World TV**: a full-screen, slowly drifting slideshow for TVs and second monitors. `?c=<category>` and `?s=<seconds>` tune it.
- `embed.html` is a small widget other sites can put in an iframe; `widget.html` builds the snippet.

## Trending & coming up

- The strip at the top of the home page shows what's coming up and what people are searching for, ranked together. `scripts/trending.mjs` (run by the aggregator) merges three free sources: the Calendar page's `public/events.json` (festivals, world days, elections and summits) plus US federal holidays from Nager.Date and India's national days, each with a countdown, Google Trends daily searches for the US and India (RSS), and Wikipedia's most-viewed articles from yesterday. It writes `public/data/trending.json`.
- Each topic gets the photos from our own feeds whose headlines mention it. Tapping a topic shows them (`/?t=<id>`); topics with no photos of ours show the articles from the search results instead.
- An item's optional `window` in `events.json` sets how many days ahead the strip shows it (big dates like Diwali and elections get three weeks). Next year's moving dates are added there once a year for both pages.
- The header shows today's day, date and time in the reader's own time zone.

## Run it as an app on your laptop

You need [Node.js](https://nodejs.org) 20 or newer.

```sh
git clone https://github.com/chalamalasetti/Justvisualnews.git
cd Justvisualnews
npm install
npm run app
```

This fetches the latest news, opens http://localhost:4321 in your browser, and keeps refreshing the news every 30 minutes while it runs. Press Ctrl+C in the terminal to stop it.

Shortcut: double-click **Start Visual News.command** (Mac) or **Start Visual News.bat** (Windows) instead of typing the commands. On a Mac, the first time you may need to right-click it and choose **Open**.

**Give it its own window and icon:** with the app open in Chrome or Edge, click the install icon at the right end of the address bar (or menu → **Cast, save and share → Install page as app** in Chrome, **Apps → Install this site as an app** in Edge). It then opens from your Dock, Start menu or Launchpad like any other app. The local server (`npm run app`) still needs to be running for fresh news; without it the app shows the last pictures it saw.

Other commands:

```sh
npm run aggregate   # just fetch news into public/data/news.json
npm test
```

## Turn on hosting (Vercel, free)

1. Sign in at [vercel.com](https://vercel.com) with GitHub (the free Hobby plan is enough).
2. **Add New → Project**, pick **Justvisualnews**, click **Import**. Leave every setting as it is (`vercel.json` fills them in) and click **Deploy**. The site goes live at `https://<project>.vercel.app`.
3. For news that refreshes on its own: in the Vercel project open **Settings → Git → Deploy Hooks**, name it `refresh`, branch `main`, click **Create Hook**, and copy the URL.
4. In this GitHub repo open **Settings → Secrets and variables → Actions → New repository secret**, name it `VERCEL_DEPLOY_HOOK`, paste the URL, and save.

The "Refresh news on Vercel" workflow requests a fresh build at minutes 7 and 37 of every hour (UTC), about 48 scheduled builds a day. GitHub schedules are best-effort and can be delayed or skipped; this is not an exact 30-minute guarantee. Check current Vercel build limits for your plan, including builds from code pushes. You can also run it by hand from the **Actions** tab.

The workflow now waits up to 15 minutes for a newer, nonempty `data/news.json` on the production site. A missing deploy-hook secret, rejected request, or stale production dataset fails the workflow instead of reporting a false success. A green run confirms fresh production news, not just acceptance of a deployment request. If it fails, inspect Vercel build/deployment logs, production branch/domain settings, and quota limits. The browser checks for fresh data every 10 minutes; reloading can pick up a completed deployment sooner.

Enable GitHub Actions failure notifications if you want to receive refresh-failure alerts. For a strict refresh SLA, use a scheduler with delivery monitoring and persistent ingestion/storage rather than depending solely on scheduled site rebuilds.

GitHub Pages still works as a fallback: set **Settings → Pages → Source** to **GitHub Actions** and run "Publish to GitHub Pages (manual)" from the Actions tab.

## Search and sharing

- Every Vercel build runs `scripts/seo.mjs` after the aggregator. It stamps the site's address into `index.html` (canonical link, Open Graph and X preview cards using `public/og-image.jpg`, structured data) and writes `robots.txt` and `sitemap.xml`. The address is Vercel's production domain, or `SITE_URL` if you set that environment variable in Vercel (do this when you add a custom domain).
- The **Share** button in the full-screen viewer uses the phone's share sheet, or copies the link on desktop. Shared links look like `/s/<id>`: `api/share.js` answers them with a preview card showing that story's photo, then sends people on to the photo on the site (`/?s=<id>`).

### Google Search Console

1. Open [Google Search Console](https://search.google.com/search-console), click **Add property**, choose **URL prefix**, and enter the site address (for example `https://justvisualnews.vercel.app/`).
2. Pick the **HTML tag** method. The code for `https://justvisualnews.vercel.app/` is already built in (`scripts/seo.mjs`). For another address, copy only the `content="..."` value and set it as `GOOGLE_SITE_VERIFICATION` in Vercel's **Settings → Environment Variables**, then redeploy.
4. Back in Search Console click **Verify**, then open **Sitemaps** and submit `sitemap.xml`.

## Launch posts

Ready-to-paste posts for Hacker News, Reddit, Product Hunt, X and LinkedIn, with posting times and each community's rules, are in [docs/launch.md](docs/launch.md).

## Adding sources

Add an entry to `feeds.json`. Categories show up as filter buttons automatically; give a new category an icon in `ICONS` at the top of `public/app.js` and a place in `CATEGORY_ORDER` in `scripts/aggregate.mjs`.

Only use feeds a publisher offers publicly. Every picture links back to the original story and credits the source. The aggregator keeps at most 25 pictures per feed, skips logos and tiny thumbnails, and drops repeats of the same story across sources. Each pull request's CI run includes a "Live feed check" step that lists which feeds answered and how many pictures each gave.

