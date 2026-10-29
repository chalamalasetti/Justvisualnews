// Serves /s/<id>: a tiny page whose preview card shows that story's photo when the
// link is pasted into WhatsApp, X, LinkedIn and friends. People who open it are
// sent straight on to the photo on the site.

const TITLE = "Just Visual News";

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function sharePage(origin, id, story) {
  const target = `${origin}/?s=${id}`;
  const title = story ? story.title : `${TITLE}: today's news in pictures`;
  const description = story ? `${story.source} · via Just Visual News` : "Today's news, told in pictures.";
  const image = story?.image?.startsWith("https://") ? story.image : `${origin}/og-image.jpg`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(title)} · ${TITLE}</title>
<meta name="robots" content="noindex">
<link rel="canonical" href="${esc(target)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="${TITLE}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(`${origin}/s/${id}`)}">
<meta property="og:image" content="${esc(image)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(image)}">
<meta http-equiv="refresh" content="0;url=${esc(target)}">
</head>
<body style="background:#0b0b0c;color:#f4f4f5;font:15px system-ui,sans-serif">
<p><a href="${esc(target)}" style="color:inherit">Open the photo on Just Visual News</a></p>
<script>location.replace(${JSON.stringify(target).replace(/</g, "\\u003c")});</script>
</body>
</html>
`;
}

export default async function handler(req, res) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const origin = `https://${host}`;
  const id = String(new URL(req.url, origin).searchParams.get("id") ?? "");
  if (!/^[0-9a-f]{10}$/.test(id)) {
    res.writeHead(302, { location: "/" }).end();
    return;
  }
  let story = null;
  try {
    const data = await (await fetch(`${origin}/data/news.json`)).json();
    story = (data.stories ?? []).find((s) => s.id === id) ?? null;
  } catch {}
  res.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "public, max-age=0, s-maxage=3600",
  });
  res.end(sharePage(origin, id, story));
}
