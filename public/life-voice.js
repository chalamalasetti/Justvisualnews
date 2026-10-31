// For My Life, R3: read the briefing aloud, in the reader's language, with the
// device's own speech voices (speechSynthesis). Nothing is sent anywhere.
//
// English reads the full, verified story. Other languages read a short spoken
// summary built from fixed, hand-translated phrases (topic, which way it moved,
// whether it applies, whether there's a step to take), so no machine
// translation and no number can go wrong. The page holds the details.

export const VOICE_LANGS = {
  en: { name: "English", tag: "en-US" },
  es: { name: "Español", tag: "es-ES" },
  hi: { name: "हिन्दी", tag: "hi-IN" },
  te: { name: "తెలుగు", tag: "te-IN" },
  ta: { name: "தமிழ்", tag: "ta-IN" },
  bn: { name: "বাংলা", tag: "bn-IN" },
  fr: { name: "Français", tag: "fr-FR" },
  pt: { name: "Português", tag: "pt-BR" },
  de: { name: "Deutsch", tag: "de-DE" },
  zh: { name: "中文", tag: "zh-CN" },
};

// topic names; trend words; applicability; closing lines.
const P = {
  en: {
    fuel: "Fuel prices", energy: "Home energy prices", groceries: "Grocery prices", rates: "Interest rates", work: "Jobs in your field", housing: "Housing costs", education: "Childcare and tuition prices", currency: "The US dollar",
    up: "went up", down: "went down", steady: "held steady", slower: "are still rising, but more slowly",
    applies: "This applies to you.", may_apply: "This may apply to you.", insufficient_information: "We need a little more information to say how this reaches you.", does_not_apply: "This doesn't reach you directly.",
    intro: "Your household briefing.", step: "There's a suggested next step on the page.", none: "No action needed.", outro: "Details and sources are on the page.",
  },
  es: {
    fuel: "Los precios del combustible", energy: "Los precios de la energía del hogar", groceries: "Los precios de los alimentos", rates: "Las tasas de interés", work: "El empleo en tu sector", housing: "Los costos de la vivienda", education: "Los precios de guardería y matrícula", currency: "El dólar estadounidense",
    up: "subieron", down: "bajaron", steady: "se mantuvieron estables", slower: "siguen subiendo, pero más despacio",
    applies: "Esto te afecta.", may_apply: "Esto podría afectarte.", insufficient_information: "Necesitamos un poco más de información para saber cómo te afecta.", does_not_apply: "Esto no te afecta directamente.",
    intro: "Tu resumen del hogar.", step: "Hay un siguiente paso sugerido en la página.", none: "No hace falta hacer nada.", outro: "Los detalles y las fuentes están en la página.",
  },
  hi: {
    fuel: "ईंधन के दाम", energy: "घर की बिजली और गैस के दाम", groceries: "किराने के दाम", rates: "ब्याज दरें", work: "आपके क्षेत्र में नौकरियाँ", housing: "घर का खर्च", education: "बच्चों की देखभाल और पढ़ाई की फ़ीस", currency: "अमेरिकी डॉलर",
    up: "बढ़े", down: "घटे", steady: "स्थिर रहे", slower: "अभी भी बढ़ रहे हैं, पर धीरे",
    applies: "यह आप पर लागू होता है।", may_apply: "यह आप पर लागू हो सकता है।", insufficient_information: "यह आप तक कैसे पहुँचता है, यह बताने के लिए हमें थोड़ी और जानकारी चाहिए।", does_not_apply: "यह आप तक सीधे नहीं पहुँचता।",
    intro: "आपके घर का सारांश।", step: "पेज पर एक सुझाया गया अगला कदम है।", none: "कुछ करने की ज़रूरत नहीं।", outro: "पूरी जानकारी और स्रोत पेज पर हैं।",
  },
  te: {
    fuel: "ఇంధన ధరలు", energy: "ఇంటి విద్యుత్ మరియు గ్యాస్ ధరలు", groceries: "కిరాణా ధరలు", rates: "వడ్డీ రేట్లు", work: "మీ రంగంలో ఉద్యోగాలు", housing: "ఇంటి ఖర్చులు", education: "పిల్లల సంరక్షణ మరియు చదువు ఫీజులు", currency: "అమెరికా డాలర్",
    up: "పెరిగాయి", down: "తగ్గాయి", steady: "స్థిరంగా ఉన్నాయి", slower: "ఇంకా పెరుగుతున్నాయి, కానీ నెమ్మదిగా",
    applies: "ఇది మీకు వర్తిస్తుంది.", may_apply: "ఇది మీకు వర్తించవచ్చు.", insufficient_information: "ఇది మీకు ఎలా వర్తిస్తుందో చెప్పడానికి మాకు ఇంకొంచెం సమాచారం కావాలి.", does_not_apply: "ఇది మీకు నేరుగా వర్తించదు.",
    intro: "మీ ఇంటి సారాంశం.", step: "పేజీలో సూచించిన తదుపరి అడుగు ఉంది.", none: "ఏమీ చేయనవసరం లేదు.", outro: "వివరాలు మరియు ఆధారాలు పేజీలో ఉన్నాయి.",
  },
  ta: {
    fuel: "எரிபொருள் விலைகள்", energy: "வீட்டு மின்சாரம் மற்றும் எரிவாயு விலைகள்", groceries: "மளிகைப் பொருள் விலைகள்", rates: "வட்டி விகிதங்கள்", work: "உங்கள் துறையில் வேலைகள்", housing: "வீட்டுச் செலவுகள்", education: "குழந்தைப் பராமரிப்பு மற்றும் கல்விக் கட்டணங்கள்", currency: "அமெரிக்க டாலர்",
    up: "உயர்ந்தன", down: "குறைந்தன", steady: "மாறாமல் இருந்தன", slower: "இன்னும் உயர்கின்றன, ஆனால் மெதுவாக",
    applies: "இது உங்களுக்குப் பொருந்தும்.", may_apply: "இது உங்களுக்குப் பொருந்தலாம்.", insufficient_information: "இது உங்களை எப்படிப் பாதிக்கும் என்று சொல்ல இன்னும் சிறிது தகவல் தேவை.", does_not_apply: "இது உங்களை நேரடியாகப் பாதிக்காது.",
    intro: "உங்கள் வீட்டுச் சுருக்கம்.", step: "பக்கத்தில் பரிந்துரைக்கப்பட்ட அடுத்த படி உள்ளது.", none: "எதுவும் செய்ய வேண்டியதில்லை.", outro: "விவரங்களும் ஆதாரங்களும் பக்கத்தில் உள்ளன.",
  },
  bn: {
    fuel: "জ্বালানির দাম", energy: "বাড়ির বিদ্যুৎ ও গ্যাসের দাম", groceries: "মুদি জিনিসের দাম", rates: "সুদের হার", work: "আপনার ক্ষেত্রে চাকরি", housing: "বাড়ির খরচ", education: "শিশু পরিচর্যা ও পড়াশোনার খরচ", currency: "মার্কিন ডলার",
    up: "বেড়েছে", down: "কমেছে", steady: "স্থির ছিল", slower: "এখনও বাড়ছে, তবে ধীরে",
    applies: "এটি আপনার ক্ষেত্রে প্রযোজ্য।", may_apply: "এটি আপনার ক্ষেত্রে প্রযোজ্য হতে পারে।", insufficient_information: "এটি আপনার উপর কীভাবে প্রভাব ফেলে তা বলতে আরও একটু তথ্য দরকার।", does_not_apply: "এটি সরাসরি আপনার উপর প্রভাব ফেলে না।",
    intro: "আপনার পরিবারের সারাংশ।", step: "পাতায় একটি প্রস্তাবিত পরবর্তী পদক্ষেপ আছে।", none: "কিছু করার দরকার নেই।", outro: "বিস্তারিত ও সূত্র পাতায় আছে।",
  },
  fr: {
    fuel: "Les prix du carburant", energy: "Les prix de l'énergie du foyer", groceries: "Les prix alimentaires", rates: "Les taux d'intérêt", work: "L'emploi dans votre secteur", housing: "Le coût du logement", education: "Les prix de la garde d'enfants et des études", currency: "Le dollar américain",
    up: "ont augmenté", down: "ont baissé", steady: "sont restés stables", slower: "augmentent encore, mais plus lentement",
    applies: "Cela vous concerne.", may_apply: "Cela pourrait vous concerner.", insufficient_information: "Il nous faut un peu plus d'informations pour dire comment cela vous touche.", does_not_apply: "Cela ne vous touche pas directement.",
    intro: "Le point sur votre foyer.", step: "Une prochaine étape est suggérée sur la page.", none: "Rien à faire.", outro: "Les détails et les sources sont sur la page.",
  },
  pt: {
    fuel: "Os preços do combustível", energy: "Os preços da energia de casa", groceries: "Os preços dos alimentos", rates: "As taxas de juros", work: "Os empregos na sua área", housing: "Os custos de moradia", education: "Os preços de creche e mensalidades", currency: "O dólar americano",
    up: "subiram", down: "caíram", steady: "ficaram estáveis", slower: "ainda sobem, mas mais devagar",
    applies: "Isto se aplica a você.", may_apply: "Isto pode se aplicar a você.", insufficient_information: "Precisamos de um pouco mais de informação para dizer como isto chega até você.", does_not_apply: "Isto não chega até você diretamente.",
    intro: "O resumo da sua casa.", step: "Há um próximo passo sugerido na página.", none: "Nada a fazer.", outro: "Os detalhes e as fontes estão na página.",
  },
  de: {
    fuel: "Die Kraftstoffpreise", energy: "Die Energiepreise für Zuhause", groceries: "Die Lebensmittelpreise", rates: "Die Zinsen", work: "Die Jobs in Ihrer Branche", housing: "Die Wohnkosten", education: "Die Preise für Kinderbetreuung und Studium", currency: "Der US-Dollar",
    up: "sind gestiegen", down: "sind gesunken", steady: "sind stabil geblieben", slower: "steigen weiter, aber langsamer",
    applies: "Das betrifft Sie.", may_apply: "Das könnte Sie betreffen.", insufficient_information: "Wir brauchen etwas mehr Angaben, um zu sagen, wie Sie das betrifft.", does_not_apply: "Das betrifft Sie nicht direkt.",
    intro: "Ihr Haushalts-Überblick.", step: "Auf der Seite steht ein vorgeschlagener nächster Schritt.", none: "Nichts zu tun.", outro: "Details und Quellen stehen auf der Seite.",
  },
  zh: {
    fuel: "燃油价格", energy: "家庭能源价格", groceries: "食品杂货价格", rates: "利率", work: "您所在行业的就业", housing: "住房成本", education: "托儿和学费价格", currency: "美元",
    up: "上涨了", down: "下降了", steady: "保持稳定", slower: "仍在上涨，但速度放缓",
    applies: "这与您有关。", may_apply: "这可能与您有关。", insufficient_information: "我们还需要一点信息，才能说明这对您有什么影响。", does_not_apply: "这不会直接影响您。",
    intro: "您的家庭简报。", step: "页面上有一个建议的下一步。", none: "无需采取行动。", outro: "详情和来源都在页面上。",
  },
};

export const PHRASE_KEYS = Object.keys(P.en);

// For "the dollar", up means it bought more of the other currency.
export function trendOf(ins) {
  if (ins.trend) return ins.trend;
  const h = ins.headline.toLowerCase();
  if (/more slowly/.test(h)) return "slower";
  if (/(rose|grew|gained|raised|added|still rising|up\b)/.test(h)) return "up";
  if (/(fell|cut|slipped|eased|down\b)/.test(h)) return "down";
  return "steady";
}

// The words to speak, as a list of short utterances.
export function spokenSummary(result, lang = "en", { englishStory = null } = {}) {
  const p = P[lang] ?? P.en;
  if (lang === "en" && englishStory) return [englishStory];
  const out = [p.intro];
  for (const ins of (result?.insights ?? []).slice(0, 5)) {
    const name = p[ins.domain];
    if (!name) continue;
    out.push(`${name} ${p[trendOf(ins)]}. ${p[ins.applicability]} ${ins.next?.text === "No action needed." ? p.none : p.step}`);
  }
  out.push(p.outro);
  return out;
}

// Pick a device voice for a language tag, if there is one.
export function voiceFor(voices, tag) {
  const base = tag.slice(0, 2);
  return voices.find((v) => v.lang === tag) ?? voices.find((v) => v.lang?.replace("_", "-").startsWith(base)) ?? null;
}
