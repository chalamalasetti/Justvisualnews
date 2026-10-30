// Works out which country a story is about from its headline and summary, so
// the map can place its picture. Names match public/map/world.json.
//
// Plain word matching: country names, demonyms, capitals and big cities.
// Words that are often something else ("Georgia", "Jordan", "Chad", "Turkey")
// are left out in favour of less ambiguous clues ("Tbilisi", "Amman", "Turkish").

const PLACES = {
  "Afghanistan": ["Afghanistan", "Afghan", "Kabul", "Taliban"],
  "Albania": ["Albania", "Albanian", "Tirana"],
  "Algeria": ["Algeria", "Algerian", "Algiers"],
  "Angola": ["Angola", "Angolan", "Luanda"],
  "Argentina": ["Argentina", "Argentine", "Argentinian", "Buenos Aires", "Milei"],
  "Armenia": ["Armenia", "Armenian", "Yerevan"],
  "Australia": ["Australia", "Australian", "Sydney", "Melbourne", "Canberra", "Brisbane", "Perth", "Adelaide", "Queensland", "Tasmania", "NSW"],
  "Austria": ["Austria", "Austrian", "Vienna"],
  "Azerbaijan": ["Azerbaijan", "Azerbaijani", "Baku"],
  "Bahamas": ["Bahamas"],
  "Bangladesh": ["Bangladesh", "Bangladeshi", "Dhaka"],
  "Belarus": ["Belarus", "Belarusian", "Minsk", "Lukashenko"],
  "Belgium": ["Belgium", "Belgian", "Brussels", "Antwerp"],
  "Bolivia": ["Bolivia", "Bolivian", "La Paz"],
  "Bosnia and Herz.": ["Bosnia", "Bosnian", "Sarajevo"],
  "Botswana": ["Botswana"],
  "Brazil": ["Brazil", "Brazilian", "Rio de Janeiro", "São Paulo", "Sao Paulo", "Brasília", "Brasilia", "Lula", "Amazon rainforest"],
  "Bulgaria": ["Bulgaria", "Bulgarian", "Sofia"],
  "Burkina Faso": ["Burkina Faso"],
  "Cambodia": ["Cambodia", "Cambodian", "Phnom Penh"],
  "Cameroon": ["Cameroon", "Cameroonian"],
  "Canada": ["Canada", "Canadian", "Toronto", "Montreal", "Vancouver", "Ottawa", "Quebec", "Alberta", "Ontario", "Carney"],
  "Chile": ["Chile", "Chilean", "Santiago"],
  "China": ["China", "Chinese", "Beijing", "Shanghai", "Shenzhen", "Hong Kong", "Wuhan", "Xi Jinping", "Tibet", "Xinjiang"],
  "Colombia": ["Colombia", "Colombian", "Bogotá", "Bogota", "Medellín", "Medellin"],
  "Congo": ["Brazzaville"],
  "Costa Rica": ["Costa Rica", "Costa Rican"],
  "Croatia": ["Croatia", "Croatian", "Zagreb", "Dubrovnik"],
  "Cuba": ["Cuba", "Cuban", "Havana", "Santiago de Cuba"],
  "Cyprus": ["Cyprus", "Cypriot", "Nicosia"],
  "Czechia": ["Czech", "Czechia", "Prague"],
  "Dem. Rep. Congo": ["DR Congo", "DRC", "Democratic Republic of Congo", "Democratic Republic of the Congo", "Kinshasa", "Goma"],
  "Denmark": ["Denmark", "Danish", "Copenhagen"],
  "Dominican Rep.": ["Dominican Republic", "Santo Domingo"],
  "Ecuador": ["Ecuador", "Ecuadorian", "Quito", "Guayaquil"],
  "Egypt": ["Egypt", "Egyptian", "Cairo"],
  "El Salvador": ["El Salvador", "Salvadoran", "Bukele"],
  "Eritrea": ["Eritrea", "Eritrean"],
  "Estonia": ["Estonia", "Estonian", "Tallinn"],
  "Ethiopia": ["Ethiopia", "Ethiopian", "Addis Ababa", "Tigray"],
  "Finland": ["Finland", "Finnish", "Helsinki"],
  "France": ["France", "French", "Paris", "Marseille", "Lyon", "Nice", "Macron", "Louvre"],
  "Germany": ["Germany", "German", "Berlin", "Munich", "Hamburg", "Frankfurt", "Cologne", "Merz"],
  "Ghana": ["Ghana", "Ghanaian", "Accra"],
  "Greece": ["Greece", "Greek", "Athens", "Crete"],
  "Greenland": ["Greenland", "Nuuk"],
  "Guatemala": ["Guatemala", "Guatemalan"],
  "Haiti": ["Haiti", "Haitian", "Port-au-Prince"],
  "Honduras": ["Honduras", "Honduran"],
  "Hungary": ["Hungary", "Hungarian", "Budapest", "Orbán", "Orban"],
  "Iceland": ["Iceland", "Icelandic", "Reykjavik"],
  "India": ["India", "Indian", "Delhi", "New Delhi", "Mumbai", "Bengaluru", "Bangalore", "Kolkata", "Chennai", "Hyderabad", "Kerala", "Modi", "Kashmir"],
  "Indonesia": ["Indonesia", "Indonesian", "Jakarta", "Bali"],
  "Iran": ["Iran", "Iranian", "Tehran"],
  "Iraq": ["Iraq", "Iraqi", "Baghdad", "Mosul"],
  "Ireland": ["Ireland", "Irish", "Dublin"],
  "Israel": ["Israel", "Israeli", "Jerusalem", "Tel Aviv", "Netanyahu"],
  "Italy": ["Italy", "Italian", "Rome", "Milan", "Venice", "Naples", "Florence", "Sicily", "Meloni", "Vatican"],
  "Jamaica": ["Jamaica", "Jamaican", "Kingston"],
  "Japan": ["Japan", "Japanese", "Tokyo", "Osaka", "Kyoto", "Hiroshima", "Fukushima"],
  "Jordan": ["Jordanian", "Amman"],
  "Kazakhstan": ["Kazakhstan", "Kazakh", "Astana", "Almaty"],
  "Kenya": ["Kenya", "Kenyan", "Nairobi"],
  "Kosovo": ["Kosovo", "Pristina"],
  "Kuwait": ["Kuwait", "Kuwaiti"],
  "Laos": ["Laos", "Lao"],
  "Latvia": ["Latvia", "Latvian", "Riga"],
  "Lebanon": ["Lebanon", "Lebanese", "Beirut", "Hezbollah"],
  "Libya": ["Libya", "Libyan", "Tripoli", "Benghazi"],
  "Lithuania": ["Lithuania", "Lithuanian", "Vilnius"],
  "Madagascar": ["Madagascar", "Malagasy", "Antananarivo"],
  "Malawi": ["Malawi", "Malawian"],
  "Malaysia": ["Malaysia", "Malaysian", "Kuala Lumpur"],
  "Mali": ["Mali", "Malian", "Bamako"],
  "Mexico": ["Mexico", "Mexican", "Mexico City", "Guadalajara", "Tijuana", "Sheinbaum"],
  "Moldova": ["Moldova", "Moldovan", "Chisinau"],
  "Mongolia": ["Mongolia", "Mongolian", "Ulaanbaatar"],
  "Morocco": ["Morocco", "Moroccan", "Rabat", "Marrakech", "Casablanca"],
  "Mozambique": ["Mozambique", "Mozambican", "Maputo"],
  "Myanmar": ["Myanmar", "Burma", "Burmese", "Yangon", "Rohingya"],
  "Namibia": ["Namibia", "Namibian"],
  "Nepal": ["Nepal", "Nepali", "Nepalese", "Kathmandu", "Everest"],
  "Netherlands": ["Netherlands", "Dutch", "Amsterdam", "Rotterdam", "The Hague"],
  "New Zealand": ["New Zealand", "Auckland", "Wellington", "Christchurch", "Māori", "Maori"],
  "Nicaragua": ["Nicaragua", "Nicaraguan", "Managua"],
  "Niger": ["Niger", "Niamey"],
  "Nigeria": ["Nigeria", "Nigerian", "Lagos", "Abuja"],
  "North Korea": ["North Korea", "North Korean", "Pyongyang", "Kim Jong Un"],
  "Norway": ["Norway", "Norwegian", "Oslo"],
  "Oman": ["Oman", "Omani", "Muscat"],
  "Pakistan": ["Pakistan", "Pakistani", "Islamabad", "Karachi", "Lahore"],
  "Palestine": ["Gaza", "Palestinian", "Palestine", "West Bank", "Hamas", "Ramallah", "Rafah", "Khan Younis"],
  "Panama": ["Panama", "Panamanian"],
  "Papua New Guinea": ["Papua New Guinea"],
  "Paraguay": ["Paraguay", "Paraguayan", "Asunción"],
  "Peru": ["Peru", "Peruvian", "Lima", "Machu Picchu"],
  "Philippines": ["Philippines", "Philippine", "Filipino", "Manila"],
  "Poland": ["Poland", "Polish", "Warsaw", "Krakow", "Kraków"],
  "Portugal": ["Portugal", "Portuguese", "Lisbon", "Porto"],
  "Puerto Rico": ["Puerto Rico", "Puerto Rican"],
  "Qatar": ["Qatar", "Qatari", "Doha"],
  "Romania": ["Romania", "Romanian", "Bucharest"],
  "Russia": ["Russia", "Russian", "Moscow", "Kremlin", "Putin", "St Petersburg", "Siberia"],
  "Rwanda": ["Rwanda", "Rwandan", "Kigali"],
  "Saudi Arabia": ["Saudi", "Riyadh", "Jeddah", "Mecca"],
  "Senegal": ["Senegal", "Senegalese", "Dakar"],
  "Serbia": ["Serbia", "Serbian", "Belgrade"],
  "Sierra Leone": ["Sierra Leone", "Freetown"],
  "Slovakia": ["Slovakia", "Slovak", "Bratislava"],
  "Slovenia": ["Slovenia", "Slovenian", "Ljubljana"],
  "Somalia": ["Somalia", "Somali", "Mogadishu"],
  "South Africa": ["South Africa", "South African", "Johannesburg", "Cape Town", "Pretoria", "Durban"],
  "South Korea": ["South Korea", "South Korean", "Seoul", "Busan"],
  "S. Sudan": ["South Sudan", "Juba"],
  "Spain": ["Spain", "Spanish", "Madrid", "Barcelona", "Valencia", "Seville", "Catalonia", "Mallorca", "Ibiza"],
  "Sri Lanka": ["Sri Lanka", "Sri Lankan", "Colombo"],
  "Sudan": ["Sudan", "Sudanese", "Khartoum", "Darfur", "El Fasher"],
  "Sweden": ["Sweden", "Swedish", "Stockholm"],
  "Switzerland": ["Switzerland", "Swiss", "Geneva", "Zurich", "Zürich", "Davos"],
  "Syria": ["Syria", "Syrian", "Damascus", "Aleppo"],
  "Taiwan": ["Taiwan", "Taiwanese", "Taipei"],
  "Tanzania": ["Tanzania", "Tanzanian", "Dar es Salaam", "Zanzibar", "Kilimanjaro"],
  "Thailand": ["Thailand", "Thai", "Bangkok", "Phuket"],
  "Tunisia": ["Tunisia", "Tunisian", "Tunis"],
  "Turkey": ["Türkiye", "Turkish", "Ankara", "Istanbul", "Erdoğan", "Erdogan"],
  "Uganda": ["Uganda", "Ugandan", "Kampala"],
  "Ukraine": ["Ukraine", "Ukrainian", "Kyiv", "Kiev", "Kharkiv", "Odesa", "Odessa", "Zelensky", "Zelenskyy", "Donbas", "Crimea"],
  "United Arab Emirates": ["UAE", "Emirati", "Dubai", "Abu Dhabi", "United Arab Emirates"],
  "United Kingdom": ["UK", "U.K.", "Britain", "British", "England", "English", "Scotland", "Scottish", "Wales", "Welsh", "Northern Ireland", "London", "Manchester", "Birmingham", "Liverpool", "Glasgow", "Edinburgh", "Cardiff", "Belfast", "Bristol", "Leeds", "Starmer", "Westminster", "Downing Street", "King Charles"],
  "United States of America": ["US", "U.S.", "USA", "United States", "America", "American", "Washington", "White House", "Pentagon", "Congress", "New York", "Los Angeles", "Chicago", "Texas", "California", "Florida", "Hawaii", "Alaska", "Trump", "Biden", "NYC", "San Francisco", "Seattle", "Boston", "Miami", "Las Vegas", "Atlanta", "Houston", "Philadelphia"],
  "Uruguay": ["Uruguay", "Uruguayan", "Montevideo"],
  "Uzbekistan": ["Uzbekistan", "Uzbek", "Tashkent"],
  "Venezuela": ["Venezuela", "Venezuelan", "Caracas", "Maduro"],
  "Vietnam": ["Vietnam", "Vietnamese", "Hanoi", "Ho Chi Minh City", "Saigon"],
  "Yemen": ["Yemen", "Yemeni", "Sanaa", "Houthi", "Houthis"],
  "Zambia": ["Zambia", "Zambian", "Lusaka"],
  "Zimbabwe": ["Zimbabwe", "Zimbabwean", "Harare"],
};

// People, groups and nationality words say who a story is about, not where the picture
// was taken, so a place name anywhere in the same text wins over them.
const PEOPLE = new Set(["Trump", "Biden", "Putin", "Kremlin", "Xi Jinping", "Lula", "Milei", "Carney", "Macron", "Merz", "Meloni", "Modi", "Netanyahu", "Starmer", "King Charles", "Zelensky", "Zelenskyy", "Erdoğan", "Erdogan", "Orbán", "Orban", "Lukashenko", "Maduro", "Bukele", "Sheinbaum", "Kim Jong Un", "Taliban", "Hamas", "Hezbollah", "Houthi", "Houthis", "White House", "Pentagon", "Congress", "Westminster", "Downing Street"]);
const isWeak = (word, country) =>
  PEOPLE.has(word) || (word !== country && !word.includes(" ") && /(an|ian|ese|ish|i|ic|ch|ss|ek|ai|ot|ino|ar)$/.test(word) && /^[A-ZÄÖÜÉ][a-zäöüé]+$/.test(word) && !CITIES_ENDING_LIKE_DEMONYMS.has(word));
const CITIES_ENDING_LIKE_DEMONYMS = new Set(["Tehran", "Yerevan", "Amman", "Milan", "Islamabad", "Baghdad", "Kampala", "Riyadh", "Tallinn", "Kabul", "Taipei", "Hanoi", "Dubai", "Mumbai", "Delhi", "Helsinki", "Ankara", "Qatar", "Oman", "Pakistan", "Afghanistan", "Kazakhstan", "Uzbekistan", "Sudan", "Iran", "Japan", "Bhutan", "Taiwan", "Bali", "Mali", "Malawi", "Somali", "Zurich", "Munich", "Sanaa", "Doha", "Lahore", "Karachi", "Busan", "Medellin", "Bogota", "Chennai", "Abu Dhabi", "Muscat", "Kerala", "Valencia", "Florence", "Nice", "Lyon", "Paris", "Rome", "Sofia"]);

// Words that are all-caps abbreviations must match case-sensitively ("US", not "us").
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MATCHERS = Object.entries(PLACES).flatMap(([country, words]) =>
  words.map((w) => ({
    country,
    word: w,
    weak: isWeak(w, country),
    re: new RegExp(`(?<![\\p{L}\\p{N}])${escape(w)}(?![\\p{L}\\p{N}])`, /^[A-Z.]+$/.test(w) ? "u" : "iu"),
  })),
);

// The country whose place name comes earliest in the headline, else in the summary; null if none.
export function placeOf(title = "", summary = "") {
  for (const text of [title, summary]) {
    let best = null;
    for (const { country, weak, re } of MATCHERS) {
      const m = re.exec(text);
      if (!m) continue;
      const rank = (weak ? 1e6 : 0) + m.index;
      if (!best || rank < best.rank) best = { country, rank };
    }
    if (best) return best.country;
  }
  return null;
}

// Every country a piece of text names, in order of first mention. Leaders and
// institutions ("Trump", "Pentagon") are left out: they say who, not where.
export function placesIn(text = "") {
  const hits = [];
  for (const { country, word, re } of MATCHERS) {
    if (PEOPLE.has(word)) continue;
    const m = re.exec(text);
    if (m) hits.push({ country, at: m.index, end: m.index + m[0].length });
  }
  // The longest name wins where two overlap: "Santiago de Cuba" is Cuba, not Chile.
  const kept = [];
  for (const h of hits.sort((a, b) => b.end - b.at - (a.end - a.at))) {
    if (!kept.some((k) => h.at < k.end && k.at < h.end)) kept.push(h);
  }
  const first = new Map();
  for (const h of kept.sort((a, b) => a.at - b.at)) if (!first.has(h.country)) first.set(h.country, h.at);
  return [...first.keys()];
}

export const COUNTRIES = Object.keys(PLACES);
