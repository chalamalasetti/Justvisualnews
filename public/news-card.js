// A news photo tile for stories found by search (Local and My places). Stories
// without a photo get the outlet's icon on its own colour, with the headline,
// since there's nothing else to show.

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

export const ago = (iso) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (!Number.isFinite(m)) return "";
  if (m < 60) return `${Math.max(1, m)}m`;
  if (m < 48 * 60) return `${Math.round(m / 60)}h`;
  return `${Math.round(m / 1440)}d`;
};

const hue = (s) => [...(s ?? "")].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);

export function newsCard(s, i, { fresh = false } = {}) {
  const badge = el("span", { className: "badge", textContent: `${s.source ?? s.site ?? ""} · ${ago(s.published)}` });
  const card = el("a", { className: `tile lc-news${s.image ? "" : " lc-noimg"}`, href: s.link, target: "_blank", rel: "noopener" });
  card.style.animationDelay = `${Math.min(i, 12) * 40}ms`;
  const tag = fresh ? el("span", { className: "new", textContent: "NEW" }) : null;
  if (s.image) {
    const img = el("img", { alt: s.title, loading: i < 6 ? "eager" : "lazy", decoding: "async" });
    img.referrerPolicy = "no-referrer";
    img.onload = () => img.classList.add("loaded");
    img.onerror = () => card.replaceWith(newsCard({ ...s, image: null }, i, { fresh }));
    img.src = s.image;
    card.append(img, el("span", { className: "cap", textContent: s.title }), badge, ...(tag ? [tag] : []));
  } else {
    card.style.setProperty("--h", hue(s.source ?? s.site));
    const icon = s.site ? el("img", { className: "lc-fav loaded", alt: "", src: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(s.site)}&sz=64` }) : null;
    card.append(el("span", { className: "lc-noimg-body" }, [icon, el("b", { textContent: s.title })]), badge, ...(tag ? [tag] : []));
  }
  return card;
}
