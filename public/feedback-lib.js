// Reader feedback typed into the "Ask the news" chat. The site never keeps
// personal details (names, emails, phone numbers, addresses, birth dates,
// account or ID numbers), so a note that looks like it holds any is refused,
// both here in the browser and again on the server, and is never stored.
// Pure functions, shared by public/chat.js and api/feedback.js.

export const FEEDBACK_KINDS = ["idea", "broken", "missing", "design", "other"];
export const MAX_FEEDBACK = 280;

const CHECKS = [
  ["an email address", /[^\s@]+@[^\s@]+\.[a-z]{2,}/i],
  ["a social handle", /(^|\s)@[a-z0-9_.]{2,}/i],
  // Card, account, SSN and phone numbers: long digit runs, allowing spaces, dots and dashes.
  ["a phone or account number", /(?:\+?\d[\s().-]*){7,}/],
  ["an ID number", /\b\d{3}-\d{2}-\d{4}\b/],
  ["a birth date", /\b(born|birthday|dob|date of birth)\b/i],
  ["a date of birth", /\b\d{1,2}[/.-]\d{1,2}[/.-](19|20)\d{2}\b/],
  ["a street address", /\b\d{1,6}\s+(?:[a-z0-9.'-]+\s+){0,3}(street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|place|pl|way|terrace|apt|suite)\b/i],
  ["a zip or postcode", /\b(zip|postcode|postal code|pin code)\b/i],
  ["your name", /\b(my name is|my name's|i am called|i'm called|call me|this is [A-Z][a-z]+ (here|from)|regards,|thanks,\s*[A-Z][a-z]+$|cheers,\s*[A-Z])/i],
  ["login details", /\b(password|passcode|username|user name|login|account (no|number|#)|routing|iban|sort code|social security|ssn|passport|driver'?s licen[cs]e)\b/i],
  ["contact details", /\b(contact me|email me|text me|call me|dm me|whatsapp|reach me at|my (e-?mail|phone number|cell|mobile number|number is|address is|home address|insta|instagram|twitter|tiktok|snap(chat)?)\b)\b/i],
];

// Which kinds of personal detail a note seems to hold ([] when none).
export function findPersonal(text) {
  const t = String(text ?? "");
  return CHECKS.filter(([, re]) => re.test(t)).map(([what]) => what);
}

// Control characters out, whitespace folded, links cut to their address (no
// query strings, which can carry tracking or personal tokens), and capped.
export function cleanFeedback(text) {
  return String(text ?? "")
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e]/g, " ")
    .replace(/(https?:\/\/[^\s?#]+)[?#]\S*/gi, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_FEEDBACK);
}

// { ok, text } or { ok: false, reason, found }.
export function checkFeedback(text) {
  const clean = cleanFeedback(text);
  if (clean.replace(/[^a-z]/gi, "").length < 3) return { ok: false, reason: "short" };
  const found = findPersonal(clean);
  if (found.length) return { ok: false, reason: "personal", found };
  return { ok: true, text: clean };
}

// Only the page's path, so nothing in the address bar comes along.
export const cleanPage = (path) => (/^\/[a-z0-9/_.-]{0,40}$/i.test(path ?? "") ? path : "/");
