# Just Visual News

Today's news, told in pictures. The site gathers stories from public news feeds and shows each one as a photo. Headlines stay hidden unless you tap **Aa**; tap a picture to see it full screen and open the original story.

## How it works

- `feeds.json` lists the RSS/Atom feeds to pull, each with a source name and category.
- `scripts/aggregate.mjs` fetches every feed, keeps only stories that have an image (from `media:content`, thumbnails, enclosures, inline `<img>`, or the article's `og:image`), drops duplicates and anything older than 3 days, and writes `public/data/news.json`.
- `public/` is a static site (no framework) that renders that file as a picture wall with category filters and a swipeable full-screen viewer.
- The live site is hosted on Vercel. `vercel.json` tells Vercel to run the aggregator as the build and serve `public/`. Vercel rebuilds on every push to `main`, and `.github/workflows/vercel-refresh.yml` asks it to rebuild every 30 minutes so the news stays fresh. Nothing is committed back to the repo.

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

The "Refresh news on Vercel" workflow then rebuilds the site every 30 minutes (about 48 builds a day, under the Hobby plan's 100 per day). You can also run it by hand from the **Actions** tab.

GitHub Pages still works as a fallback: set **Settings → Pages → Source** to **GitHub Actions** and run "Publish to GitHub Pages (manual)" from the Actions tab.

## Adding sources

Add an entry to `feeds.json`. Categories show up as filter buttons automatically; give a new category an icon in `ICONS` at the top of `public/app.js`.
