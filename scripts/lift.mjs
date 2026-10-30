// "A lighter moment": a calm card after the briefing with a quote by a famous
// person, Wikimedia Commons' picture of the day, and uplifting things that
// happened on this day in history. Writes public/data/lift.json.
//
// The picture and the history come from Wikipedia's free "featured content"
// feed, credited and linked back. Quotes are a fixed list of well-attributed
// lines, one per day, so everyone sees the same one.

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public/data/lift.json");
const UA = "JustVisualNews/0.1 (+https://github.com/chalamalasetti/Justvisualnews)";

// Only lines with a well-known source; misattributed "internet quotes" are left out on purpose.
export const QUOTES = [
  ["The best way out is always through.", "Robert Frost"],
  ["Hope is the thing with feathers that perches in the soul.", "Emily Dickinson"],
  ["Nothing in life is to be feared, it is only to be understood. Now is the time to understand more, so that we may fear less.", "Marie Curie"],
  ["Not everything that is faced can be changed, but nothing can be changed until it is faced.", "James Baldwin"],
  ["We know what we are, but know not what we may be.", "William Shakespeare"],
  ["No act of kindness, no matter how small, is ever wasted.", "Aesop"],
  ["If I have seen further it is by standing on the shoulders of giants.", "Isaac Newton"],
  ["We are all in the gutter, but some of us are looking at the stars.", "Oscar Wilde"],
  ["You must do the thing you think you cannot do.", "Eleanor Roosevelt"],
  ["Darkness cannot drive out darkness; only light can do that.", "Martin Luther King Jr."],
  ["I am not afraid of storms, for I am learning how to sail my ship.", "Louisa May Alcott"],
  ["Life is like riding a bicycle. To keep your balance you must keep moving.", "Albert Einstein"],
  ["Try to be a rainbow in someone's cloud.", "Maya Angelou"],
  ["Still, like air, I'll rise.", "Maya Angelou"],
  ["The world is full of magic things, patiently waiting for our wits to grow sharper.", "Eden Phillpotts"],
  ["Look up at the stars and not down at your feet.", "Stephen Hawking"],
  ["One child, one teacher, one book, one pen can change the world.", "Malala Yousafzai"],
  ["We must accept finite disappointment, but never lose infinite hope.", "Martin Luther King Jr."],
  ["The time is always right to do what is right.", "Martin Luther King Jr."],
  ["To see a World in a Grain of Sand, and a Heaven in a Wild Flower.", "William Blake"],
  ["If Winter comes, can Spring be far behind?", "Percy Bysshe Shelley"],
  ["Tell me, what is it you plan to do with your one wild and precious life?", "Mary Oliver"],
  ["The important thing is not to stop questioning. Curiosity has its own reason for existing.", "Albert Einstein"],
  ["Well done is better than well said.", "Benjamin Franklin"],
  ["The journey of a thousand miles begins with a single step.", "Lao Tzu"],
  ["Knowing others is intelligence; knowing yourself is true wisdom.", "Lao Tzu"],
  ["Very little is needed to make a happy life; it is all within yourself, in your way of thinking.", "Marcus Aurelius"],
  ["Happiness depends upon ourselves.", "Aristotle"],
  ["What would life be if we had no courage to attempt anything?", "Vincent van Gogh"],
  ["Great things are done by a series of small things brought together.", "Vincent van Gogh"],
  ["In every walk with nature one receives far more than he seeks.", "John Muir"],
  ["Adopt the pace of nature: her secret is patience.", "Ralph Waldo Emerson"],
  ["Write it on your heart that every day is the best day in the year.", "Ralph Waldo Emerson"],
  ["The good life is one inspired by love and guided by knowledge.", "Bertrand Russell"],
  ["Ever tried. Ever failed. No matter. Try again. Fail again. Fail better.", "Samuel Beckett"],
  ["Grow old along with me! The best is yet to be.", "Robert Browning"],
  ["Hold fast to dreams, for if dreams die, life is a broken-winged bird that cannot fly.", "Langston Hughes"],
  ["There is always light, if only we're brave enough to see it. If only we're brave enough to be it.", "Amanda Gorman"],
  ["Whoever is happy will make others happy too.", "Anne Frank"],
  ["How wonderful it is that nobody need wait a single moment before starting to improve the world.", "Anne Frank"],
  ["Think of all the beauty still left around you and be happy.", "Anne Frank"],
  ["Research is to see what everybody else has seen, and to think what nobody else has thought.", "Albert Szent-Györgyi"],
  ["Let us be grateful to people who make us happy; they are the charming gardeners who make our souls blossom.", "Marcel Proust"],
  ["Talent wins games, but teamwork and intelligence win championships.", "Michael Jordan"],
  ["You miss 100% of the shots you don't take.", "Wayne Gretzky"],
  ["Imagination is more important than knowledge.", "Albert Einstein"],
  ["However difficult life may seem, there is always something you can do and succeed at.", "Stephen Hawking"],
  ["Let us always meet each other with a smile, for the smile is the beginning of love.", "Mother Teresa"],
  ["Science and everyday life cannot and should not be separated.", "Rosalind Franklin"],
  ["When the whole world is silent, even one voice becomes powerful.", "Malala Yousafzai"],
];

const dayNumber = (date) => Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);

// Same quote for everyone all day, walking through the list without repeats until it wraps.
export function quoteFor(date) {
  const [text, author] = QUOTES[((dayNumber(date) % QUOTES.length) + QUOTES.length) % QUOTES.length];
  return { text, author };
}

const GLOOM = /\b(kill\w*|dead|deaths?|die[sd]?|murder\w*|massacre\w*|war|wars|battle|bomb\w*|attack\w*|assassinat\w*|execut\w*|genocide|terror\w*|shoot\w*|shot|disaster|crash\w*|earthquake|tsunami|hurricane|famine|explosion|invad\w*|invasion|riot\w*|coup|sinks?|sank|collaps\w*|fire|plague|epidemic|pandemic|hostage|captur\w*|surrender\w*|arrest\w*|occup\w*)\b/i;
const BRIGHT = /\b(first|opens?|opened|found(?:s|ed)?|discover\w*|invent\w*|launch\w*|premiere\w*|publish\w*|record|wins?|won|independen\w*|peace|free(?:d|dom)?|rescue\w*|cure|vaccine|begins?|unveil\w*|landing|lands?|landed|reach\w*|complet\w*|celebrat\w*|awarded|elected|abolish\w*|liberat\w*|perform\w*|broadcast|orbit\w*|summit)\b/i;

// Events from history that lift the mood: anything grim is left out, hopeful ones first, oldest last.
export function brightEvents(events = [], max = 3) {
  return events
    .filter((e) => e?.text && !GLOOM.test(e.text))
    .map((e) => ({ e, bright: BRIGHT.test(e.text) ? 1 : 0 }))
    .sort((a, b) => b.bright - a.bright || (b.e.year ?? 0) - (a.e.year ?? 0))
    .slice(0, max)
    .map(({ e }) => {
      const page = e.pages?.find((p) => p.thumbnail?.source) ?? e.pages?.[0];
      return {
        year: e.year,
        text: e.text.trim(),
        ...(page?.content_urls?.desktop?.page && { link: page.content_urls.desktop.page }),
        ...(page?.thumbnail?.source && { image: page.thumbnail.source }),
      };
    });
}

const plain = (html) => (html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

// Commons' picture of the day, with the photographer and licence the reuse terms ask for.
export function pictureOfDay(image) {
  if (!image?.thumbnail?.source) return null;
  const caption = plain(image.description?.text ?? image.description?.html);
  return {
    image: image.thumbnail.source,
    ...(image.thumbnail.width && { width: image.thumbnail.width, height: image.thumbnail.height }),
    caption: caption.length > 220 ? caption.slice(0, 220).replace(/\s+\S*$/, "") + "…" : caption,
    artist: plain(image.artist?.text ?? image.artist?.html) || null,
    license: image.license?.type ?? null,
    link: image.file_page ?? `https://commons.wikimedia.org/wiki/${encodeURIComponent(image.title ?? "")}`,
  };
}

async function featured(date) {
  const [y, m, d] = date.split("-");
  const res = await fetch(`https://en.wikipedia.org/api/rest_v1/feed/featured/${y}/${m}/${d}`, {
    headers: { "user-agent": UA, accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function buildLift({ date = new Date().toISOString().slice(0, 10), offline = false, fetchFeatured = featured } = {}) {
  const lift = { date, quote: quoteFor(date) };
  if (offline) return lift;
  try {
    const feed = await fetchFeatured(date);
    const picture = pictureOfDay(feed.image);
    if (picture) lift.picture = picture;
    const history = brightEvents(feed.onthisday);
    if (history.length) lift.onThisDay = history;
  } catch (e) {
    console.warn(`lift: Wikipedia featured feed failed (${e.message}); quote only`);
  }
  return lift;
}

export async function writeLift({ offline = false } = {}) {
  const lift = await buildLift({ offline });
  await writeFile(OUT, JSON.stringify(lift, null, 1) + "\n");
  console.log(`wrote lift.json (${lift.picture ? "picture, " : ""}${lift.onThisDay?.length ?? 0} on this day, quote by ${lift.quote.author})`);
}
