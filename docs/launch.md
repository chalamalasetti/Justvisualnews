# Launch posts

Ready-to-paste drafts for launching Just Visual News. Venkat posts these by hand. The live, editable copy is the "Just Visual News: launch posts" doc; this file is the copy that stays with the code.

Site: https://justvisualnews.vercel.app

## Plan

Post in one place per day, so you can answer every comment.

| Day | Where | When to post | House rules to respect |
| --- | --- | --- | --- |
| 1 | Hacker News (Show HN) | Tue–Thu, 8–10am US Eastern | Must be something people can try now, no sign-up wall. Post the first comment yourself and answer questions. |
| 2 | r/InternetIsBeautiful | Weekday morning, US Eastern | Link post straight to the site. No "I made" or self-promo wording in the title, no URL shorteners. |
| 3 | r/SideProject | Any day, morning US Eastern | Self-promotion is the point. Say what you built and what you learned. |
| 4 | Product Hunt | Launch at 12:01am Pacific, Tue–Thu | Needs a maker account and 3–5 gallery images (1270×760). |
| Optional | r/dataisbeautiful | Weekday | Only a static image (the colour ribbon), tagged [OC], with a comment naming the data source and the tool. A plain link to the site gets removed. |
| After each | X, Bluesky, LinkedIn | Same day as each launch | One short post plus a screenshot. |

- Open the live site on your phone right before posting; first visitors judge it in seconds.
- Stay around for two hours after each post and answer everything. That matters more than the wording.
- Never ask friends to upvote. HN and Reddit both penalise vote rings, and it can get the domain banned.
- Post from an account with some history. Don't post to two subreddits on the same day.

## Show HN

**Title:** Show HN: Just Visual News – today's news as a wall of photos, no headlines

**URL:** https://justvisualnews.vercel.app

**First comment (post it right after submitting):**

> Hi HN. I wanted a way to take in the news without reading 40 headlines, so I built a site that shows each story only as its photo. Headlines stay hidden until you tap Aa; tap a picture to see it full screen and open the original article.
>
> How it works:
>
> - A Node script pulls about 37 public RSS feeds (BBC, Guardian, NYT, Al Jazeera, NPR, France 24, Wired, NASA and others) every 30 minutes, keeps only stories with a usable picture, and drops repeats of the same story across outlets.
> - Each story is tagged with the country it's about using a small gazetteer, which drives a world map of photo bubbles and a 30-day "then and now" timeline per country.
> - At build time it reads each new photo's main colour with sharp; that makes the colour placeholders and a "last 24 hours in colour" ribbon.
> - "Today in 10 photos" and "This week in 10 photos" each have an RSS feed (/daily.xml, /weekly.xml), so you can get them in a feed reader or by email.
> - The front end is plain HTML/CSS/JS, no framework, on Vercel's free tier. Nothing is stored about visitors beyond aggregate page analytics.
>
> Every picture links back to and credits its publisher. I'd love feedback on two things: is photos-only actually a better way to skim the news, and which sources or regions feel missing?

## Reddit

### r/InternetIsBeautiful (link post to https://justvisualnews.vercel.app)

**Title:** A news site that shows every story only as a photo. Tap a picture to see what happened.

Link posts there have no body. If someone asks how it works, reply:

> It pulls public feeds from BBC, Guardian, NYT, Al Jazeera, NASA and others every 30 minutes. Headlines are hidden until you tap Aa, and every photo links to the original story. There's also a world map and a "this week in 10 photos" page.

### r/SideProject (text post)

**Title:** I built a photos-only news site: no headlines, just today's pictures, a world map and a mood ribbon

**Body:**

> I kept doomscrolling headlines, so I tried the opposite: a page that shows the news only as photos. Tap one to see it full screen and open the original article.
>
> What's in it:
>
> - A wall of about 450 photos from 37 public news feeds, refreshed every 30 minutes
> - A world map with a photo bubble on each country in the news, plus a 30-day "then and now" timeline
> - A colour ribbon made of every photo from the last 24 hours
> - "Today in 10 photos" as a stories-style slideshow, and "This week in 10 photos" with a weekly RSS feed
> - Light and dark mode, installable as an app, works on phones
>
> Stack: plain HTML/CSS/JS, a Node aggregator, Vercel free tier, $0 a month to run. What would make you open this every morning?
>
> https://justvisualnews.vercel.app

### r/dataisbeautiful (optional, image post)

Only if you want a data angle. Post a screenshot of the colour ribbon, not a link.

**Title:** [OC] The last 24 hours of world news, as the main colour of every news photo (one stripe per photo)

**Required comment:**

> Data: the photos attached to ~450 stories from 37 public news RSS feeds (BBC, Guardian, NYT, Al Jazeera, NPR, NASA and others) over 24 hours. Tools: Node.js, sharp (dominant colour of each image), plain HTML/CSS for the strip. Live version: https://justvisualnews.vercel.app

## Product Hunt

| Field | Text |
| --- | --- |
| Name | Just Visual News |
| Tagline (60 chars max) | Today's news, told only in photos |
| Topics | News, Photography, Design Tools |
| Link | https://justvisualnews.vercel.app |
| Pricing | Free |

**Description:**

> Just Visual News turns the day's news into a wall of photos from BBC, The Guardian, NYT, Al Jazeera, NASA and 30 more public feeds, refreshed every 30 minutes. Headlines stay hidden until you want them. Explore a world map of where the photos come from, watch "Today in 10 photos" like stories, catch up with "This week in 10 photos", and see the last 24 hours as a ribbon of colour.

**Maker's first comment:**

> Hi Product Hunt! I built this because I wanted to know what's happening in the world in 30 seconds without reading a wall of headlines. Every photo links back to its publisher. Try the map (it shows how a country's story changed over the last 30 days) and "Today in 10 photos". It's free, needs no account, and installs as an app on your phone. What should I add next?

**Gallery (screenshots of the live site, 1270×760):**

1. The photo wall in dark mode, with the colour ribbon under the header
2. The news map with a country's photos open
3. Today in 10 photos on a phone
4. This week in 10 photos
5. A photo open full screen with "More like this"

## Short social posts

**X / Bluesky (launch day):**

> I built a news site with no headlines. Just today's photos from BBC, Guardian, NYT, Al Jazeera, NASA and more, refreshed every 30 min. Tap a photo for the story. https://justvisualnews.vercel.app

**X / Bluesky (next day):**

> New on Just Visual News: a world map of where today's news photos were taken, and a 30-day "then and now" for each country. https://justvisualnews.vercel.app/map.html

**X / Bluesky (every Sunday, the link shows a collage of the week):**

> The week's news in 10 photos. https://justvisualnews.vercel.app/week.html

**LinkedIn:**

> A small side project: Just Visual News shows the day's news only as photos, pulled from 37 public news feeds every 30 minutes. It has a world map of the stories, a daily top-10 slideshow and a weekly best-of, and runs for $0 a month on Vercel's free tier. I'd value feedback on whether photos-first is a better way to keep up with the news. https://justvisualnews.vercel.app
