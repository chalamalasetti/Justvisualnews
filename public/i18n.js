// Interface languages. The site is mostly pictures, so only the few words
// around them are translated; headlines stay as the publisher wrote them, and
// "Read in <language>" opens the story through Google Translate.
// The choice lives in localStorage ("lang"); first visit follows the browser.

export const LANGS = {
  en: "English",
  hi: "हिन्दी",
  te: "తెలుగు",
  ta: "தமிழ்",
  bn: "বাংলা",
  es: "Español",
  fr: "Français",
  pt: "Português",
  de: "Deutsch",
  zh: "中文",
};

const T = {
  hi: { all: "सभी", world: "दुनिया", business: "व्यापार", tech: "तकनीक", science: "विज्ञान", sport: "खेल", nature: "प्रकृति", culture: "संस्कृति", travel: "यात्रा", food: "भोजन", topStory: "मुख्य ख़बर", open: "ख़बर खोलें ↗", share: "शेयर", moreLike: "ऐसी और", readIn: "हिन्दी में पढ़ें ↗", playT: "कहाँ की है?", playS: "रोज़ का फ़ोटो गेम · अपनी स्ट्रीक बनाएँ", globeT: "धड़कती धरती", globeS: "ख़बरों का लाइव 3D ग्लोब", tvT: "वर्ल्ड टीवी", tvS: "ख़बरें स्क्रीनसेवर की तरह", reelT: "60 सेकंड में दुनिया", reelS: "आज की ख़बरें एक रील में", timeT: "टाइम मशीन", timeS: "महीने भर पीछे जाएँ", todayT: "आज की 10", todayS: "दिन की दस तस्वीरें", mapT: "ख़बरों का नक़्शा", mapS: "आज की तस्वीरें कहाँ से", widgetT: "विजेट लें", widgetS: "अपनी साइट पर मुफ़्त", mood: "पिछले 24 घंटे रंगों में", lang: "भाषा" },
  te: { all: "అన్నీ", world: "ప్రపంచం", business: "వ్యాపారం", tech: "టెక్", science: "సైన్స్", sport: "క్రీడలు", nature: "ప్రకృతి", culture: "సంస్కృతి", travel: "ప్రయాణం", food: "ఆహారం", topStory: "ముఖ్య వార్త", open: "వార్త తెరవండి ↗", share: "షేర్", moreLike: "ఇలాంటివి మరిన్ని", readIn: "తెలుగులో చదవండి ↗", playT: "ఎక్కడిది?", playS: "రోజువారీ ఫోటో గేమ్ · స్ట్రీక్ కొనసాగించండి", globeT: "భూమి నాడి", globeS: "వార్తల లైవ్ 3D గ్లోబ్", tvT: "వరల్డ్ టీవీ", tvS: "వార్తలు స్క్రీన్‌సేవర్‌గా", reelT: "60 సెకన్లలో ప్రపంచం", reelS: "ఈరోజు ఒక రీల్‌లో", timeT: "టైమ్ మెషిన్", timeS: "నెల రోజులు వెనక్కి", todayT: "ఈరోజు 10", todayS: "రోజు పది ఫోటోలలో", mapT: "వార్తల మ్యాప్", mapS: "ఫోటోలు ఎక్కడి నుంచి", widgetT: "విడ్జెట్", widgetS: "మీ సైట్‌లో ఉచితంగా", mood: "గత 24 గంటలు రంగుల్లో", lang: "భాష" },
  ta: { all: "அனைத்தும்", world: "உலகம்", business: "வணிகம்", tech: "தொழில்நுட்பம்", science: "அறிவியல்", sport: "விளையாட்டு", nature: "இயற்கை", culture: "கலாச்சாரம்", travel: "பயணம்", food: "உணவு", topStory: "முக்கிய செய்தி", open: "செய்தியைத் திற ↗", share: "பகிர்", moreLike: "இது போன்றவை", readIn: "தமிழில் படிக்க ↗", playT: "எங்கே இது?", playS: "தினசரி புகைப்பட விளையாட்டு", globeT: "பூமித் துடிப்பு", globeS: "செய்திகளின் நேரடி 3D உலகம்", tvT: "உலக டிவி", tvS: "செய்திகள் திரைக் காட்சியாக", reelT: "60 விநாடிகளில் உலகம்", reelS: "இன்று ஒரு ரீலில்", timeT: "கால இயந்திரம்", timeS: "ஒரு மாதம் பின்னோக்கி", todayT: "இன்றைய 10", todayS: "பத்து படங்களில் இன்று", mapT: "செய்தி வரைபடம்", mapS: "படங்கள் எங்கிருந்து", widgetT: "விட்ஜெட்", widgetS: "உங்கள் தளத்தில் இலவசம்", mood: "கடந்த 24 மணி நேரம் வண்ணங்களில்", lang: "மொழி" },
  bn: { all: "সব", world: "বিশ্ব", business: "ব্যবসা", tech: "প্রযুক্তি", science: "বিজ্ঞান", sport: "খেলা", nature: "প্রকৃতি", culture: "সংস্কৃতি", travel: "ভ্রমণ", food: "খাবার", topStory: "প্রধান খবর", open: "খবর খুলুন ↗", share: "শেয়ার", moreLike: "এমন আরও", readIn: "বাংলায় পড়ুন ↗", playT: "কোথাকার ছবি?", playS: "রোজকার ছবির খেলা", globeT: "পৃথিবীর স্পন্দন", globeS: "খবরের লাইভ 3D গ্লোব", tvT: "ওয়ার্ল্ড টিভি", tvS: "খবর স্ক্রিনসেভারে", reelT: "৬০ সেকেন্ডে বিশ্ব", reelS: "আজকের খবর একটি রিলে", timeT: "টাইম মেশিন", timeS: "এক মাস পিছনে যান", todayT: "আজকের ১০", todayS: "দশ ছবিতে আজ", mapT: "খবরের মানচিত্র", mapS: "ছবিগুলো কোথা থেকে", widgetT: "উইজেট", widgetS: "আপনার সাইটে বিনামূল্যে", mood: "গত ২৪ ঘণ্টা রঙে", lang: "ভাষা" },
  es: { all: "Todo", world: "Mundo", business: "Negocios", tech: "Tecnología", science: "Ciencia", sport: "Deportes", nature: "Naturaleza", culture: "Cultura", travel: "Viajes", food: "Comida", topStory: "Noticia principal", open: "Abrir noticia ↗", share: "Compartir", moreLike: "Más como esta", readIn: "Leer en español ↗", playT: "¿Dónde es?", playS: "Juego diario de fotos · mantén tu racha", globeT: "Pulso de la Tierra", globeS: "Globo 3D de las noticias en vivo", tvT: "Mundo TV", tvS: "Las noticias como salvapantallas", reelT: "El mundo en 60 s", reelS: "Hoy en un reel vertical", timeT: "Máquina del tiempo", timeS: "Retrocede un mes", todayT: "Hoy en 10", todayS: "El día en diez fotos", mapT: "Mapa de noticias", mapS: "De dónde son las fotos", widgetT: "Widget gratis", widgetS: "Ponnos en tu web", mood: "Las últimas 24 horas en color", lang: "Idioma" },
  fr: { all: "Tout", world: "Monde", business: "Économie", tech: "Tech", science: "Science", sport: "Sport", nature: "Nature", culture: "Culture", travel: "Voyage", food: "Cuisine", topStory: "À la une", open: "Lire l'article ↗", share: "Partager", moreLike: "Dans le même genre", readIn: "Lire en français ↗", playT: "C'est où ?", playS: "Jeu photo quotidien · gardez votre série", globeT: "Pouls de la Terre", globeS: "Globe 3D de l'actu en direct", tvT: "Monde TV", tvS: "L'actu en économiseur d'écran", reelT: "Le monde en 60 s", reelS: "Aujourd'hui en reel vertical", timeT: "Machine à remonter le temps", timeS: "Revenez un mois en arrière", todayT: "Aujourd'hui en 10", todayS: "La journée en dix photos", mapT: "Carte de l'actu", mapS: "D'où viennent les photos", widgetT: "Widget gratuit", widgetS: "Sur votre site", mood: "Les dernières 24 h en couleurs", lang: "Langue" },
  pt: { all: "Tudo", world: "Mundo", business: "Negócios", tech: "Tecnologia", science: "Ciência", sport: "Esporte", nature: "Natureza", culture: "Cultura", travel: "Viagem", food: "Comida", topStory: "Destaque", open: "Abrir notícia ↗", share: "Compartilhar", moreLike: "Mais como esta", readIn: "Ler em português ↗", playT: "Onde é?", playS: "Jogo diário de fotos · mantenha a sequência", globeT: "Pulso da Terra", globeS: "Globo 3D das notícias ao vivo", tvT: "Mundo TV", tvS: "Notícias como protetor de tela", reelT: "O mundo em 60 s", reelS: "Hoje em um reel vertical", timeT: "Máquina do tempo", timeS: "Volte um mês", todayT: "Hoje em 10", todayS: "O dia em dez fotos", mapT: "Mapa de notícias", mapS: "De onde vêm as fotos", widgetT: "Widget grátis", widgetS: "Coloque no seu site", mood: "As últimas 24 horas em cores", lang: "Idioma" },
  de: { all: "Alle", world: "Welt", business: "Wirtschaft", tech: "Technik", science: "Wissenschaft", sport: "Sport", nature: "Natur", culture: "Kultur", travel: "Reisen", food: "Essen", topStory: "Top-Meldung", open: "Artikel öffnen ↗", share: "Teilen", moreLike: "Mehr davon", readIn: "Auf Deutsch lesen ↗", playT: "Wo ist das?", playS: "Tägliches Fotospiel · halte deine Serie", globeT: "Erdpuls", globeS: "Live-3D-Globus der Nachrichten", tvT: "Welt-TV", tvS: "Nachrichten als Bildschirmschoner", reelT: "Die Welt in 60 s", reelS: "Heute als Hochkant-Reel", timeT: "Zeitmaschine", timeS: "Einen Monat zurück", todayT: "Heute in 10", todayS: "Der Tag in zehn Fotos", mapT: "Nachrichtenkarte", mapS: "Woher die Fotos kommen", widgetT: "Gratis-Widget", widgetS: "Für deine Website", mood: "Die letzten 24 Stunden in Farbe", lang: "Sprache" },
  zh: { all: "全部", world: "国际", business: "商业", tech: "科技", science: "科学", sport: "体育", nature: "自然", culture: "文化", travel: "旅行", food: "美食", topStory: "头条", open: "打开新闻 ↗", share: "分享", moreLike: "更多类似", readIn: "用中文阅读 ↗", playT: "猜猜在哪儿", playS: "每日新闻照片游戏", globeT: "地球脉动", globeS: "新闻实时 3D 地球", tvT: "世界电视", tvS: "把新闻当屏保", reelT: "60 秒看世界", reelS: "今天的竖屏短片", timeT: "时光机", timeS: "回到一个月前", todayT: "今日 10 图", todayS: "十张照片看今天", mapT: "新闻地图", mapS: "照片来自哪里", widgetT: "免费小组件", widgetS: "放到你的网站上", mood: "过去 24 小时的色彩", lang: "语言" },
};

function pick() {
  try {
    const saved = localStorage.getItem("lang");
    if (saved && LANGS[saved]) return saved;
  } catch {}
  const nav = (navigator.language || "en").slice(0, 2);
  return LANGS[nav] ? nav : "en";
}

export let lang = pick();

// The translation for a key, or the English fallback.
export const t = (key, fallback) => T[lang]?.[key] ?? fallback;

export function setLang(code) {
  lang = LANGS[code] ? code : "en";
  try {
    localStorage.setItem("lang", lang);
  } catch {}
  apply();
}

// Story link through Google Translate, for languages other than English.
export const translatedLink = (url) =>
  lang === "en" ? null : `https://translate.google.com/translate?sl=auto&tl=${lang === "zh" ? "zh-CN" : lang}&u=${encodeURIComponent(url)}`;

// Fills every [data-i18n] element; English text in the page is the fallback.
export function apply(root = document) {
  document.documentElement.lang = lang;
  for (const node of root.querySelectorAll("[data-i18n]")) {
    node.dataset.en ??= node.textContent;
    node.textContent = t(node.dataset.i18n, node.dataset.en);
  }
}
