// Two gentle labels from a story's own words, so the site can be calm by design:
//   good     uplifting news, for the "Good news" section
//   graphic  likely to show injury or violence; the photo starts blurred, tap to reveal
// Rule-based and cautious: a story is only "good" when nothing in it is grim.

const GRIM = /\b(kill\w*|dead|deaths?|dies|died|dying|murder\w*|massacre\w*|war|wars|attack\w*|bomb\w*|shoot\w*|shot|stab\w*|terror\w*|crash\w*|disaster|flood\w*|wildfire|earthquake|hurricane|famine|abuse\w*|assault\w*|rape|victims?|injur\w*|wounded|hostage|missile|strikes?|protest\w*|riot\w*|arrest\w*|jail\w*|prison|charged|guilty|trial|lawsuit|sued|fraud|scandal|crisis|collapse\w*|recession|layoffs?|job cuts|cuts|tariffs?|inflation|plunge\w*|slump\w*|fears?|warns?|warning|threat\w*|deport\w*|sanction\w*|poison\w*|overdose|cancer|disease|outbreak|epidemic|pandemic|suicide|fire|blaze|explosion|evacuat\w*|missing|search for|fail\w*|loses|lost|defeat\w*|banned|row|feud)\b/i;
const BRIGHT = /\b(rescued|saved|reunited|recover(?:s|ed|y)|breakthrough|cure[sd]?|discover\w*|record|first[- ]ever|celebrat\w*|joy\w*|hope\w*|heartwarming|volunteers?|donat\w*|kindness|restor\w*|thriv\w*|born|birth|baby|babies|newborn|wedding|award\w*|honou?r\w*|milestone|success\w*|protected|conservation|rewild\w*|returns? to the wild|back from the brink|clean energy|solar|renewable|vaccine|wins? (?:award|prize)|prize|scholarship|marathon|festival|art|museum|garden|bloom\w*|telescope|galaxy|nebula|planet)\b/i;
const GRAPHIC = /\b(bodies|body bags?|corpses?|blood\w*|massacre\w*|carnage|gore|graphic|mutilat\w*|behead\w*|stabb\w*|shooting|gunman|gunmen|wounded|maimed|airstrikes?|air strikes?|shelling|bombing|executions?|executed|war crimes?|casualties|mass graves?|charred|lynch\w*|torture\w*)\b/i;

export function tone(title = "", summary = "", category = "") {
  const text = `${title} ${summary}`;
  const out = {};
  if (GRAPHIC.test(text)) out.graphic = true;
  // Sport is full of "wins"; there only records count as good news.
  const bright = category === "sport" ? /\brecord|first[- ]ever\b/i.test(title) : BRIGHT.test(text);
  if (bright && !GRIM.test(text) && !out.graphic) out.good = true;
  return out;
}
