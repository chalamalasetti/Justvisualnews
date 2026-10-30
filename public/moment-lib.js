// Pure helpers for the "Today" moment: the sky palette, the quote of the day and
// which "on this day" events to show. No DOM here so it can be tested in Node.

// Short, well-sourced lines from people and books. One a day, same for everyone on that date.
export const QUOTES = [
  ["The best way out is always through.", "Robert Frost"],
  ["Optimism is the faith that leads to achievement. Nothing can be done without hope and confidence.", "Helen Keller"],
  ["Although the world is full of suffering, it is full also of the overcoming of it.", "Helen Keller"],
  ["Alone we can do so little; together we can do so much.", "Helen Keller"],
  ["Hope is the thing with feathers that perches in the soul.", "Emily Dickinson"],
  ["I dwell in Possibility.", "Emily Dickinson"],
  ["Forever is composed of nows.", "Emily Dickinson"],
  ["The journey of a thousand miles begins with a single step.", "Laozi, Tao Te Ching"],
  ["Well done is better than well said.", "Benjamin Franklin"],
  ["Imagination is more important than knowledge.", "Albert Einstein"],
  ["Life is like riding a bicycle. To keep your balance you must keep moving.", "Albert Einstein"],
  ["Do what you can, with what you have, where you are.", "Theodore Roosevelt"],
  ["Keep your eyes on the stars, and your feet on the ground.", "Theodore Roosevelt"],
  ["We must accept finite disappointment, but never lose infinite hope.", "Martin Luther King Jr."],
  ["Darkness cannot drive out darkness; only light can do that.", "Martin Luther King Jr."],
  ["If I have seen further it is by standing on the shoulders of giants.", "Isaac Newton"],
  ["I am not afraid of storms, for I am learning how to sail my ship.", "Louisa May Alcott, Little Women"],
  ["Try to be a rainbow in someone's cloud.", "Maya Angelou"],
  ["Look round at the courses of the stars, as if thou wert going along with them.", "Marcus Aurelius"],
  ["Very little indeed is necessary for living a happy life.", "Marcus Aurelius"],
  ["We know what we are, but know not what we may be.", "William Shakespeare, Hamlet"],
  ["How far that little candle throws his beams! So shines a good deed in a weary world.", "William Shakespeare"],
  ["One touch of nature makes the whole world kin.", "William Shakespeare"],
  ["If one advances confidently in the direction of his dreams, he will meet with a success unexpected in common hours.", "Henry David Thoreau, Walden"],
  ["Nothing great was ever achieved without enthusiasm.", "Ralph Waldo Emerson"],
  ["Write it on your heart that every day is the best day in the year.", "Ralph Waldo Emerson"],
  ["Adopt the pace of nature: her secret is patience.", "Ralph Waldo Emerson"],
  ["Hope is a waking dream.", "Aristotle"],
  ["The most wasted of all days is one without laughter.", "Nicolas Chamfort"],
  ["Let us be grateful to people who make us happy; they are the charming gardeners who make our souls blossom.", "Marcel Proust"],
  ["We are all in the gutter, but some of us are looking at the stars.", "Oscar Wilde"],
  ["You gain strength, courage and confidence by every experience in which you really stop to look fear in the face.", "Eleanor Roosevelt"],
  ["Be not afraid of growing slowly; be afraid only of standing still.", "Chinese proverb"],
  ["Fall seven times, stand up eight.", "Japanese proverb"],
  ["One kind word can warm three winter months.", "Japanese proverb"],
  ["Little by little, one travels far.", "Spanish proverb"],
  ["Arise, awake, and stop not till the goal is reached.", "Swami Vivekananda"],
  ["You have a right to your actions, but never to your actions' fruits.", "Bhagavad Gita"],
  ["Let noble thoughts come to us from every side.", "Rig Veda"],
  ["Faith is the bird that feels the light and sings when the dawn is still dark.", "Rabindranath Tagore"],
  ["You have to dream before your dreams can come true.", "A. P. J. Abdul Kalam"],
  ["For small creatures such as we the vastness is bearable only through love.", "Carl Sagan, Contact"],
  ["Remember to look up at the stars and not down at your feet.", "Stephen Hawking"],
  ["However difficult life may seem, there is always something you can do and succeed at.", "Stephen Hawking"],
  ["The best and most beautiful things in the world cannot be seen or even touched. They must be felt with the heart.", "Helen Keller"],
  ["If you want to lift yourself up, lift up someone else.", "Booker T. Washington"],
  ["In every walk with nature one receives far more than he seeks.", "John Muir"],
  ["Keep close to Nature's heart, and break clear away, once in a while.", "John Muir"],
  ["What you do makes a difference, and you have to decide what kind of difference you want to make.", "Jane Goodall"],
  ["The sun himself is weak when he first rises, and gathers strength and courage as the day gets on.", "Charles Dickens"],
  ["No act of kindness, no matter how small, is ever wasted.", "Aesop"],
  ["Slow and steady wins the race.", "Aesop"],
  ["Laughter is the sun that drives winter from the human face.", "Victor Hugo"],
  ["Not all those who wander are lost.", "J. R. R. Tolkien"],
  ["The only thing we have to fear is fear itself.", "Franklin D. Roosevelt"],
  ["There is nothing either good or bad, but thinking makes it so.", "William Shakespeare, Hamlet"],
];

// Local calendar day as a whole number, so the quote turns over at the visitor's midnight.
export function dayNumber(date = new Date()) {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
}

export function quoteFor(date = new Date()) {
  const [text, by] = QUOTES[dayNumber(date) % QUOTES.length];
  return { text, by };
}

// Time of day from the local hour.
export function phaseFor(hour) {
  if (hour >= 5 && hour < 8) return "dawn";
  if (hour >= 8 && hour < 17) return "day";
  if (hour >= 17 && hour < 19) return "golden";
  if (hour >= 19 && hour < 21) return "dusk";
  return "night";
}

// WMO weather codes (Open-Meteo) grouped into a few moods.
export function conditionFor(code) {
  if (code == null || !Number.isFinite(+code)) return null;
  code = +code;
  if (code <= 1) return "clear";
  if (code <= 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if (code >= 95) return "storm";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  return "rain";
}

const ICON = {
  clear: { dawn: "🌅", day: "☀️", golden: "🌇", dusk: "🌆", night: "🌙" },
  cloudy: "⛅", fog: "🌫️", rain: "🌦️", snow: "❄️", storm: "⛈️",
};
const WORD = { clear: "Clear", cloudy: "Cloudy", fog: "Misty", rain: "Rainy", snow: "Snowy", storm: "Stormy" };
const PHASE_WORD = { dawn: "Good morning", day: "Good day", golden: "Golden hour", dusk: "Good evening", night: "Good night" };

// Two RGB triplets per mood. Always warm or fresh, never grey: even rain gets teal and lavender.
const PHASE_SKY = {
  dawn: ["255 170 120", "255 120 170"],
  day: ["120 190 255", "255 210 110"],
  golden: ["255 170 70", "255 110 120"],
  dusk: ["190 120 255", "255 130 150"],
  night: ["90 110 255", "170 100 255"],
};
const WEATHER_SKY = {
  cloudy: ["150 180 255", "255 200 160"],
  fog: ["180 200 230", "230 190 255"],
  rain: ["80 200 200", "150 140 255"],
  snow: ["170 220 255", "220 200 255"],
  storm: ["120 110 255", "60 200 220"],
};

export function skyFor({ hour, code, isDay } = {}) {
  let phase = phaseFor(hour ?? new Date().getHours());
  // The weather service knows better than the clock whether the sun is up.
  if (isDay === 0 && (phase === "day" || phase === "golden")) phase = "dusk";
  if (isDay === 1 && phase === "night") phase = "dawn";
  const cond = conditionFor(code);
  const sky = cond && cond !== "clear" ? WEATHER_SKY[cond] : PHASE_SKY[phase];
  const icon = !cond || cond === "clear" ? ICON.clear[phase] : ICON[cond];
  return { phase, cond, a: sky[0], b: sky[1], icon, greeting: PHASE_WORD[phase], word: cond ? WORD[cond] : "" };
}

// "On this day": lead with discoveries, firsts and good news; leave out wars and disasters.
const GRIM = /\b(kill|killed|killing|dies|died|death|deaths|dead|war|wars|massacre|bomb|bombing|attack|attacks|shot|shooting|assassinat\w*|execut\w*|genocide|battle|invasion|invades?|terror\w*|disaster|crash\w*|sinks?|sank|explosion|explodes?|fire|hijack\w*|riots?|coup|murder\w*|earthquake|tsunami|famine|plague|massacred|casualties|siege|hostage\w*|slaves?|lynch\w*|nuclear test)\b/i;
const BRIGHT = /\b(first|launch\w*|opens?|opened|discover\w*|found(ed|s)?|record|independen\w*|peace|premiere\w*|invent\w*|publish\w*|lands?|landed|wins?|won|elected|treaty|freedom|rights|vaccine|cure|orbit|moon|space|music|film|art|museum|library|olympic\w*|world cup|bridge|railway|telescope|unesco|nobel|celebrat\w*)\b/i;

export function brightEvents(events = []) {
  return events
    .filter((e) => e && e.text && !GRIM.test(e.text))
    .map((e, i) => ({ e, i, score: (BRIGHT.test(e.text) ? 2 : 0) + (e.pages?.some((p) => p.thumbnail) ? 1 : 0) }))
    .sort((x, y) => y.score - x.score || x.i - y.i)
    .map((x) => x.e);
}

export const stripHtml = (s = "") =>
  String(s).replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/\s+/g, " ").trim();
