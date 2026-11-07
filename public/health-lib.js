// Health tab of For My Life (life.html#health): the fixed list of conditions a
// reader can follow, what to watch for with each, and the pure matching used by
// both the page (health-ui.js) and the ingestion script (scripts/health.mjs).
//
// Privacy: the reader picks conditions from this fixed list. Nothing is typed
// and kept, nothing is sent anywhere. The site builds one public file
// (data/health.json) with news and research for EVERY condition here, and the
// reader's browser picks out the ones they follow. The list of followed
// conditions lives only on the device (localStorage "healthConditions", inside
// the PIN lock when it is on).
//
// This is information, not medical advice. Every "watch for" line comes from a
// public health page (MedlinePlus from the US National Library of Medicine,
// CDC, or the 988 Lifeline) and is linked to it.

export const CONDITIONS_KEY = "healthConditions";
export const SEEN_KEY = "healthSeen";
export const MAX_CONDITIONS = 12;

export const GROUPS = {
  heart: "Heart and blood vessels",
  metabolic: "Diabetes, weight and hormones",
  lungs: "Lungs and sleep",
  kidney: "Kidneys and liver",
  brain: "Brain, nerves and mood",
  joints: "Bones, joints and immune system",
  gut: "Digestion",
  cancer: "Cancer",
  infection: "Infections and allergies",
  senses: "Eyes and ears",
  life: "Pregnancy and inherited conditions",
};

const MP = (slug) => `https://medlineplus.gov/${slug}.html`;
const LIFELINE = "https://988lifeline.org/";

// Shared warning lines, worded once.
const HEART_ATTACK = { kind: "urgent", text: "Chest pain or pressure, pain spreading to the arm, jaw or back, sudden shortness of breath, or a cold sweat: call 911.", src: MP("heartattack") };
const STROKE_SIGNS = { kind: "urgent", text: "Face drooping, arm or leg weakness on one side, trouble speaking, sudden confusion or a sudden severe headache: call 911 and note the time it started.", src: MP("stroke") };
const CRISIS = { kind: "urgent", text: "Thoughts of suicide or self-harm: call or text 988 (Suicide and Crisis Lifeline, US), or 911 in an emergency.", src: LIFELINE };
const LOW_SUGAR = { kind: "urgent", text: "Low blood sugar: shaking, sweating, a fast heartbeat, hunger, confusion or irritability. Treat it as your care plan says; passing out or a seizure needs 911.", src: MP("hypoglycemia") };
const RECALLS = { kind: "news", text: "FDA recalls and safety alerts for medicines or devices you use. They appear in this feed; your pharmacist can tell you whether your lot is affected.", src: "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts" };

// Each condition:
//   name, group, icon
//   medline: the MedlinePlus topic page (the "About" text and link)
//   pubmed: a PubMed search (MeSH term) for new reviews and trials
//   trials: the ClinicalTrials.gov condition term
//   match: words that tie a news item to this condition (lower-case, matched
//          on word starts so "diabet" matches "diabetes" and "diabetic")
//   watch: what to watch for, each linked to its source
//   season: extra seasonal reminders that apply ("respiratory", "heat")
export const CONDITIONS = {
  "high-blood-pressure": {
    name: "High blood pressure", group: "heart", icon: "🩸",
    medline: MP("highbloodpressure"), pubmed: "Hypertension[majr]", trials: "Hypertension",
    match: ["hypertension", "blood pressure", "lisinopril", "losartan", "valsartan", "amlodipine", "hydrochlorothiazide"],
    watch: [
      { kind: "urgent", text: "A reading of 180/120 or higher with chest pain, shortness of breath, back pain, numbness, weakness, vision change or trouble speaking: call 911.", src: MP("highbloodpressure") },
      STROKE_SIGNS,
      { kind: "check", text: "Check your blood pressure as often as your clinician suggests, and bring your readings to visits.", src: MP("highbloodpressure") },
      { kind: "news", text: "Recalls of blood pressure medicines (some valsartan and losartan lots were recalled in the past). Do not stop a medicine without asking first.", src: "https://www.fda.gov/drugs/drug-safety-and-availability" },
    ],
    season: ["heat"],
  },
  "high-cholesterol": {
    name: "High cholesterol", group: "heart", icon: "🫀",
    medline: MP("cholesterol"), pubmed: "Hypercholesterolemia[majr] OR Hyperlipidemias[majr]", trials: "Hypercholesterolemia",
    match: ["cholesterol", "statin", "ldl", "atorvastatin", "rosuvastatin", "simvastatin", "lipid"],
    watch: [
      { kind: "check", text: "Ask how often to have your cholesterol checked, and what your target is.", src: MP("cholesterol") },
      { kind: "check", text: "Unexplained muscle pain or weakness while on a statin: tell your clinician.", src: MP("statins") },
      HEART_ATTACK,
    ],
  },
  "coronary-heart-disease": {
    name: "Coronary heart disease", group: "heart", icon: "❤️",
    medline: MP("coronaryarterydisease"), pubmed: "Coronary Artery Disease[majr]", trials: "Coronary Artery Disease",
    match: ["coronary", "heart attack", "heart disease", "angina", "cardiac", "stent", "aspirin"],
    watch: [
      HEART_ATTACK,
      { kind: "check", text: "Chest discomfort that comes on more easily or more often than before is a change to report soon.", src: MP("coronaryarterydisease") },
      { kind: "check", text: "Keep blood pressure, cholesterol and blood sugar on target; ask about cardiac rehab after a heart event.", src: MP("cardiacrehabilitation") },
    ],
    season: ["respiratory", "heat"],
  },
  "heart-failure": {
    name: "Heart failure", group: "heart", icon: "💓",
    medline: MP("heartfailure"), pubmed: "Heart Failure[majr]", trials: "Heart Failure",
    match: ["heart failure", "cardiomyopathy", "cardiac", "diuretic", "sglt2"],
    watch: [
      { kind: "check", text: "Weigh yourself each morning. A quick gain (often 2 to 3 pounds in a day or 5 in a week) or new swelling in the legs or belly: call your care team.", src: MP("heartfailure") },
      { kind: "urgent", text: "Severe shortness of breath, chest pain, fainting, or coughing pink, foamy mucus: call 911.", src: MP("heartfailure") },
      { kind: "check", text: "Needing more pillows to breathe at night, or waking up short of breath, is a change to report.", src: MP("heartfailure") },
    ],
    season: ["respiratory", "heat"],
  },
  afib: {
    name: "Atrial fibrillation (AFib)", group: "heart", icon: "📈",
    medline: MP("atrialfibrillation"), pubmed: "Atrial Fibrillation[majr]", trials: "Atrial Fibrillation",
    match: ["atrial fibrillation", "afib", "arrhythmia", "anticoagulant", "blood thinner", "apixaban", "rivaroxaban", "warfarin"],
    watch: [
      STROKE_SIGNS,
      { kind: "check", text: "On a blood thinner: unusual bleeding or bruising, black stools or blood in urine needs a call to your clinician.", src: MP("bloodthinners") },
      { kind: "check", text: "Tell every clinician and pharmacist that you take a blood thinner before new medicines or procedures.", src: MP("bloodthinners") },
    ],
  },
  stroke: {
    name: "After a stroke", group: "heart", icon: "🧠",
    medline: MP("stroke"), pubmed: "Stroke[majr]", trials: "Stroke",
    match: ["stroke", "transient ischemic", "blood clot", "anticoagulant"],
    watch: [
      STROKE_SIGNS,
      { kind: "check", text: "Keep follow-up for blood pressure, cholesterol and any heart rhythm problem: these lower the chance of another stroke.", src: MP("stroke") },
      { kind: "check", text: "Low mood is common after a stroke and treatable; mention it.", src: MP("stroke") },
    ],
    season: ["heat"],
  },
  "type-1-diabetes": {
    name: "Type 1 diabetes", group: "metabolic", icon: "💉",
    medline: MP("diabetestype1"), pubmed: "Diabetes Mellitus, Type 1[majr]", trials: "Type 1 Diabetes",
    match: ["diabet", "insulin", "glucose monitor", "blood sugar", "insulin pump", "type 1"],
    watch: [
      LOW_SUGAR,
      { kind: "urgent", text: "Signs of ketoacidosis (DKA): very high sugar with nausea, vomiting, belly pain, fruity breath or fast breathing: get care right away.", src: MP("diabetestype1") },
      { kind: "check", text: "Regular A1C tests, a yearly dilated eye exam, kidney tests and foot checks.", src: MP("diabetestype1") },
      { kind: "news", text: "Recalls and safety alerts for insulin pumps, pens and glucose monitors.", src: "https://www.fda.gov/medical-devices/medical-device-recalls" },
    ],
    season: ["respiratory", "heat"],
  },
  "type-2-diabetes": {
    name: "Type 2 diabetes", group: "metabolic", icon: "🩺",
    medline: MP("diabetestype2"), pubmed: "Diabetes Mellitus, Type 2[majr]", trials: "Type 2 Diabetes",
    match: ["diabet", "insulin", "metformin", "glp-1", "semaglutide", "tirzepatide", "ozempic", "blood sugar", "glucose"],
    watch: [
      LOW_SUGAR,
      { kind: "check", text: "Very high blood sugar: extreme thirst, peeing a lot, blurred vision or confusion needs a call to your clinician.", src: MP("hyperglycemia") },
      { kind: "check", text: "Regular A1C tests, a yearly dilated eye exam, kidney tests and checking your feet for sores.", src: MP("diabetestype2") },
      { kind: "news", text: "Compounded or counterfeit GLP-1 medicines: the FDA has warned about them. Use a licensed pharmacy.", src: "https://www.fda.gov/drugs/postmarket-drug-safety-information-patients-and-providers" },
    ],
    season: ["respiratory", "heat"],
  },
  prediabetes: {
    name: "Prediabetes", group: "metabolic", icon: "📉",
    medline: MP("prediabetes"), pubmed: "Prediabetic State[majr]", trials: "Prediabetes",
    match: ["prediabet", "diabet", "blood sugar", "glucose", "metformin"],
    watch: [
      { kind: "check", text: "Ask how often to re-test your blood sugar (often yearly).", src: MP("prediabetes") },
      { kind: "check", text: "Ask about a lifestyle change program; the CDC lists recognized ones.", src: "https://www.cdc.gov/diabetes-prevention/" },
    ],
  },
  hypothyroidism: {
    name: "Underactive thyroid", group: "metabolic", icon: "🦋",
    medline: MP("hypothyroidism"), pubmed: "Hypothyroidism[majr]", trials: "Hypothyroidism",
    match: ["thyroid", "levothyroxine", "hypothyroid"],
    watch: [
      { kind: "check", text: "Thyroid blood tests as your clinician suggests, especially after a dose change.", src: MP("hypothyroidism") },
      { kind: "check", text: "Some supplements and foods (calcium, iron, biotin) can affect thyroid medicine or tests: ask about timing.", src: MP("hypothyroidism") },
    ],
  },
  obesity: {
    name: "Obesity", group: "metabolic", icon: "⚖️",
    medline: MP("obesity"), pubmed: "Obesity[majr]", trials: "Obesity",
    match: ["obesity", "weight loss", "glp-1", "semaglutide", "tirzepatide", "wegovy", "zepbound", "bariatric"],
    watch: [
      { kind: "news", text: "Compounded or counterfeit weight-loss medicines: the FDA has warned about them. Use a licensed pharmacy.", src: "https://www.fda.gov/drugs/postmarket-drug-safety-information-patients-and-providers" },
      { kind: "check", text: "Ask about blood pressure, blood sugar and cholesterol checks.", src: MP("obesity") },
    ],
  },
  asthma: {
    name: "Asthma", group: "lungs", icon: "🌬️",
    medline: MP("asthma"), pubmed: "Asthma[majr]", trials: "Asthma",
    match: ["asthma", "inhaler", "albuterol", "air quality", "wildfire smoke", "pollen"],
    watch: [
      { kind: "urgent", text: "Severe trouble breathing, lips or nails turning blue, or your rescue inhaler not helping: call 911.", src: MP("asthma") },
      { kind: "check", text: "Using your rescue inhaler more often than usual is a sign to talk to your clinician.", src: MP("asthma") },
      { kind: "check", text: "Watch air quality and smoke alerts (the Family feed shows air quality for your area).", src: "https://www.airnow.gov/" },
    ],
    season: ["respiratory"],
  },
  copd: {
    name: "COPD", group: "lungs", icon: "🫁",
    medline: MP("copd"), pubmed: "Pulmonary Disease, Chronic Obstructive[majr]", trials: "COPD",
    match: ["copd", "emphysema", "bronchitis", "inhaler", "air quality", "wildfire smoke"],
    watch: [
      { kind: "urgent", text: "Severe shortness of breath, trouble speaking, blue lips or confusion: call 911.", src: MP("copd") },
      { kind: "check", text: "A flare-up: more breathlessness, more mucus, or a change in its color. Follow your action plan and call your clinician.", src: MP("copd") },
      { kind: "check", text: "Watch air quality and smoke alerts.", src: "https://www.airnow.gov/" },
    ],
    season: ["respiratory", "heat"],
  },
  "sleep-apnea": {
    name: "Sleep apnea", group: "lungs", icon: "😴",
    medline: MP("sleepapnea"), pubmed: "Sleep Apnea, Obstructive[majr]", trials: "Obstructive Sleep Apnea",
    match: ["sleep apnea", "cpap", "bipap", "ventilator"],
    watch: [
      { kind: "news", text: "Recalls of CPAP and breathing machines (some were recalled in 2021). Check yours on the FDA recall list.", src: "https://www.fda.gov/medical-devices/medical-device-recalls" },
      { kind: "check", text: "Daytime sleepiness that comes back, or drowsy driving: tell your clinician.", src: MP("sleepapnea") },
    ],
  },
  ckd: {
    name: "Chronic kidney disease", group: "kidney", icon: "🫘",
    medline: MP("chronickidneydisease"), pubmed: "Renal Insufficiency, Chronic[majr]", trials: "Chronic Kidney Disease",
    match: ["kidney", "dialysis", "renal", "nsaid", "ibuprofen"],
    watch: [
      { kind: "check", text: "Ask before taking pain relievers like ibuprofen or naproxen (NSAIDs); they can harm the kidneys.", src: MP("chronickidneydisease") },
      { kind: "check", text: "Regular blood and urine tests (eGFR and albumin), and blood pressure checks.", src: MP("chronickidneydisease") },
      { kind: "check", text: "Swelling, much less urine, or new tiredness or itching: call your clinician.", src: MP("chronickidneydisease") },
    ],
    season: ["respiratory", "heat"],
  },
  "fatty-liver": {
    name: "Fatty liver disease", group: "kidney", icon: "🧪",
    medline: MP("fattyliverdisease"), pubmed: "Non-alcoholic Fatty Liver Disease[majr]", trials: "Nonalcoholic Fatty Liver Disease",
    match: ["fatty liver", "liver disease", "masld", "=mash", "=nash", "cirrhosis"],
    watch: [
      { kind: "check", text: "Yellow skin or eyes, a swollen belly, or confusion: get medical care.", src: MP("fattyliverdisease") },
      { kind: "check", text: "Ask before taking supplements and about alcohol; ask about liver checks.", src: MP("fattyliverdisease") },
    ],
  },
  depression: {
    name: "Depression", group: "brain", icon: "🌧️",
    medline: MP("depression"), pubmed: "Depressive Disorder[majr]", trials: "Depression",
    match: ["depression", "antidepressant", "mental health", "suicide", "988", "ssri"],
    watch: [
      CRISIS,
      { kind: "check", text: "New or worse mood changes after starting or changing an antidepressant, especially in young people: tell your clinician.", src: MP("antidepressants") },
      { kind: "check", text: "Do not stop an antidepressant suddenly without a plan.", src: MP("antidepressants") },
    ],
  },
  anxiety: {
    name: "Anxiety", group: "brain", icon: "🌀",
    medline: MP("anxiety"), pubmed: "Anxiety Disorders[majr]", trials: "Anxiety Disorders",
    match: ["anxiety", "panic", "mental health", "benzodiazepine", "988"],
    watch: [
      CRISIS,
      { kind: "check", text: "Chest pain with panic symptoms can be hard to tell from a heart problem: if unsure, get checked.", src: MP("panicdisorder") },
    ],
  },
  adhd: {
    name: "ADHD", group: "brain", icon: "⚡",
    medline: MP("attentiondeficithyperactivitydisorder"), pubmed: "Attention Deficit Disorder with Hyperactivity[majr]", trials: "ADHD",
    match: ["adhd", "attention deficit", "stimulant", "adderall", "methylphenidate", "amphetamine"],
    watch: [
      { kind: "news", text: "Stimulant shortages and FDA notices. Your pharmacist can help if your usual one is out of stock.", src: "https://www.fda.gov/drugs/drug-safety-and-availability/drug-shortages" },
      { kind: "check", text: "Heart rate, blood pressure, sleep and appetite are worth checking on stimulant medicines.", src: MP("attentiondeficithyperactivitydisorder") },
    ],
  },
  migraine: {
    name: "Migraine", group: "brain", icon: "🌩️",
    medline: MP("migraine"), pubmed: "Migraine Disorders[majr]", trials: "Migraine",
    match: ["migraine", "headache", "triptan", "cgrp"],
    watch: [
      { kind: "urgent", text: "The worst headache of your life, a headache with weakness, confusion, fever and stiff neck, or after a head injury: get emergency care.", src: MP("headache") },
      { kind: "check", text: "Taking headache medicine more than a few days a week can cause rebound headaches: ask about it.", src: MP("migraine") },
    ],
  },
  epilepsy: {
    name: "Epilepsy", group: "brain", icon: "⚡",
    medline: MP("epilepsy"), pubmed: "Epilepsy[majr]", trials: "Epilepsy",
    match: ["epilepsy", "seizure", "anticonvulsant", "antiseizure"],
    watch: [
      { kind: "urgent", text: "A seizure lasting more than 5 minutes, one seizure after another, or injury or trouble breathing after one: call 911.", src: MP("epilepsy") },
      { kind: "check", text: "Ask before switching brands or generics of seizure medicine, and before new medicines.", src: MP("epilepsy") },
    ],
  },
  dementia: {
    name: "Alzheimer's and dementia", group: "brain", icon: "🧩",
    medline: MP("alzheimersdisease"), pubmed: "Alzheimer Disease[majr] OR Dementia[majr]", trials: "Alzheimer Disease",
    match: ["alzheimer", "dementia", "memory loss", "lecanemab", "donanemab"],
    watch: [
      { kind: "check", text: "Sudden new confusion (over hours or days) is not usual dementia: it can be an infection or a medicine side effect. Get checked.", src: MP("delirium") },
      { kind: "check", text: "On a newer amyloid medicine: report headache, confusion, dizziness or vision change; scans are part of safety checks.", src: MP("alzheimersdisease") },
      { kind: "check", text: "Falls and wandering: ask about home safety.", src: MP("alzheimersdisease") },
    ],
    season: ["respiratory", "heat"],
  },
  parkinsons: {
    name: "Parkinson's disease", group: "brain", icon: "🤲",
    medline: MP("parkinsonsdisease"), pubmed: "Parkinson Disease[majr]", trials: "Parkinson Disease",
    match: ["parkinson", "levodopa", "carbidopa", "deep brain stimulation"],
    watch: [
      { kind: "check", text: "Falls, trouble swallowing or new hallucinations: tell your care team.", src: MP("parkinsonsdisease") },
      { kind: "check", text: "Do not stop Parkinson's medicines suddenly; take them on time, including in hospital.", src: MP("parkinsonsdisease") },
    ],
  },
  "multiple-sclerosis": {
    name: "Multiple sclerosis (MS)", group: "brain", icon: "🧬",
    medline: MP("multiplesclerosis"), pubmed: "Multiple Sclerosis[majr]", trials: "Multiple Sclerosis",
    match: ["multiple sclerosis", "ms relapse", "ocrelizumab", "demyelinat"],
    watch: [
      { kind: "check", text: "New or worse symptoms lasting more than a day (vision loss, weakness, numbness) may be a relapse: call your neurologist.", src: MP("multiplesclerosis") },
      { kind: "check", text: "Heat can bring symptoms back for a while; cooling helps.", src: MP("multiplesclerosis") },
    ],
    season: ["heat"],
  },
  osteoarthritis: {
    name: "Osteoarthritis", group: "joints", icon: "🦴",
    medline: MP("osteoarthritis"), pubmed: "Osteoarthritis[majr]", trials: "Osteoarthritis",
    match: ["osteoarthritis", "arthritis", "joint pain", "knee replacement", "hip replacement", "nsaid"],
    watch: [
      { kind: "check", text: "A hot, red, swollen joint with fever needs care the same day.", src: MP("osteoarthritis") },
      { kind: "check", text: "Long-term use of pain relievers like ibuprofen: ask about your stomach, kidneys and blood pressure.", src: MP("pain") },
    ],
  },
  "rheumatoid-arthritis": {
    name: "Rheumatoid arthritis", group: "joints", icon: "✋",
    medline: MP("rheumatoidarthritis"), pubmed: "Arthritis, Rheumatoid[majr]", trials: "Rheumatoid Arthritis",
    match: ["rheumatoid", "arthritis", "methotrexate", "jak inhibitor", "autoimmune"],
    watch: [
      { kind: "check", text: "On medicines that calm the immune system: fever or signs of infection need a call to your clinician.", src: MP("rheumatoidarthritis") },
      { kind: "check", text: "Regular blood tests if you take methotrexate or similar medicines.", src: MP("rheumatoidarthritis") },
    ],
    season: ["respiratory"],
  },
  osteoporosis: {
    name: "Osteoporosis", group: "joints", icon: "🦴",
    medline: MP("osteoporosis"), pubmed: "Osteoporosis[majr]", trials: "Osteoporosis",
    match: ["osteoporosis", "bone density", "fracture", "bisphosphonate"],
    watch: [
      { kind: "check", text: "Ask about fall prevention at home and a bone density test schedule.", src: MP("osteoporosis") },
      { kind: "check", text: "New thigh or groin pain while on long-term bone medicine: tell your clinician.", src: MP("osteoporosis") },
    ],
  },
  gout: {
    name: "Gout", group: "joints", icon: "🦶",
    medline: MP("gout"), pubmed: "Gout[majr]", trials: "Gout",
    match: ["gout", "uric acid", "allopurinol"],
    watch: [
      { kind: "check", text: "A hot, swollen joint with fever needs care the same day; it can be an infection.", src: MP("gout") },
      { kind: "check", text: "Ask about uric acid tests and keeping up your preventive medicine during flares.", src: MP("gout") },
    ],
  },
  lupus: {
    name: "Lupus", group: "joints", icon: "🦋",
    medline: MP("lupus"), pubmed: "Lupus Erythematosus, Systemic[majr]", trials: "Systemic Lupus Erythematosus",
    match: ["lupus", "hydroxychloroquine", "autoimmune"],
    watch: [
      { kind: "check", text: "Fever, chest pain when breathing, leg swelling or foamy urine: call your clinician.", src: MP("lupus") },
      { kind: "check", text: "Regular eye exams if you take hydroxychloroquine; sun protection helps.", src: MP("lupus") },
    ],
    season: ["respiratory"],
  },
  psoriasis: {
    name: "Psoriasis", group: "joints", icon: "🩹",
    medline: MP("psoriasis"), pubmed: "Psoriasis[majr]", trials: "Psoriasis",
    match: ["psoriasis", "psoriatic"],
    watch: [
      { kind: "check", text: "Joint pain or swelling can mean psoriatic arthritis: mention it.", src: MP("psoriasis") },
      { kind: "check", text: "On biologic medicines: fever or signs of infection need a call to your clinician.", src: MP("psoriasis") },
    ],
  },
  crohns: {
    name: "Crohn's disease", group: "gut", icon: "🌀",
    medline: MP("crohnsdisease"), pubmed: "Crohn Disease[majr]", trials: "Crohn Disease",
    match: ["crohn", "inflammatory bowel", "ibd"],
    watch: [
      { kind: "urgent", text: "Severe belly pain, a swollen belly, vomiting, high fever or heavy bleeding: get emergency care.", src: MP("crohnsdisease") },
      { kind: "check", text: "On medicines that calm the immune system: fever or infection needs a call to your clinician.", src: MP("crohnsdisease") },
    ],
    season: ["respiratory"],
  },
  "ulcerative-colitis": {
    name: "Ulcerative colitis", group: "gut", icon: "🌀",
    medline: MP("ulcerativecolitis"), pubmed: "Colitis, Ulcerative[majr]", trials: "Ulcerative Colitis",
    match: ["ulcerative colitis", "colitis", "inflammatory bowel", "ibd"],
    watch: [
      { kind: "urgent", text: "Heavy bleeding, severe belly pain, a swollen belly or high fever: get emergency care.", src: MP("ulcerativecolitis") },
      { kind: "check", text: "Ask about colon cancer screening; it often starts earlier with colitis.", src: MP("ulcerativecolitis") },
    ],
  },
  celiac: {
    name: "Celiac disease", group: "gut", icon: "🌾",
    medline: MP("celiacdisease"), pubmed: "Celiac Disease[majr]", trials: "Celiac Disease",
    match: ["celiac", "gluten", "undeclared wheat"],
    watch: [
      { kind: "news", text: "Food recalls for undeclared wheat or gluten. Add wheat to your allergens in the Family feed too.", src: "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts" },
      { kind: "check", text: "Ask about follow-up blood tests and vitamin and bone checks.", src: MP("celiacdisease") },
    ],
  },
  gerd: {
    name: "Acid reflux (GERD)", group: "gut", icon: "🔥",
    medline: MP("gerd"), pubmed: "Gastroesophageal Reflux[majr]", trials: "GERD",
    match: ["reflux", "gerd", "heartburn", "omeprazole", "proton pump", "ranitidine"],
    watch: [
      { kind: "check", text: "Trouble swallowing, weight loss you can't explain, vomiting blood or black stools: see a clinician soon.", src: MP("gerd") },
      { kind: "urgent", text: "\"Heartburn\" with sweating, breathlessness or pain spreading to the arm or jaw can be a heart attack: call 911.", src: MP("heartattack") },
    ],
  },
  "breast-cancer": {
    name: "Breast cancer", group: "cancer", icon: "🎗️",
    medline: MP("breastcancer"), pubmed: "Breast Neoplasms[majr]", trials: "Breast Cancer",
    match: ["breast cancer", "mammogra", "tamoxifen", "brca"],
    watch: [
      { kind: "check", text: "During treatment, a fever can be an emergency: call your cancer team right away as they told you.", src: MP("cancerchemotherapy") },
      { kind: "check", text: "Keep follow-up visits and scans; report new lumps, bone pain or lasting cough.", src: MP("breastcancer") },
    ],
    season: ["respiratory"],
  },
  "prostate-cancer": {
    name: "Prostate cancer", group: "cancer", icon: "🎗️",
    medline: MP("prostatecancer"), pubmed: "Prostatic Neoplasms[majr]", trials: "Prostate Cancer",
    match: ["prostate", "=psa"],
    watch: [
      { kind: "check", text: "Keep PSA follow-up tests as planned; report new bone pain or trouble peeing.", src: MP("prostatecancer") },
      { kind: "check", text: "During treatment, a fever can be an emergency: call your cancer team right away.", src: MP("cancerchemotherapy") },
    ],
  },
  "colorectal-cancer": {
    name: "Colorectal cancer", group: "cancer", icon: "🎗️",
    medline: MP("colorectalcancer"), pubmed: "Colorectal Neoplasms[majr]", trials: "Colorectal Cancer",
    match: ["colorectal", "colon cancer", "colonoscopy", "rectal cancer"],
    watch: [
      { kind: "check", text: "Blood in stool, a lasting change in bowel habits or weight loss you can't explain: tell your clinician.", src: MP("colorectalcancer") },
      { kind: "check", text: "Family members may need earlier screening; ask what applies to them.", src: MP("colorectalcancer") },
    ],
  },
  "lung-cancer": {
    name: "Lung cancer", group: "cancer", icon: "🎗️",
    medline: MP("lungcancer"), pubmed: "Lung Neoplasms[majr]", trials: "Lung Cancer",
    match: ["lung cancer", "smoking", "radon"],
    watch: [
      { kind: "check", text: "Coughing up blood, new chest pain or worse breathlessness: call your care team.", src: MP("lungcancer") },
      { kind: "check", text: "During treatment, a fever can be an emergency: call your cancer team right away.", src: MP("cancerchemotherapy") },
    ],
    season: ["respiratory"],
  },
  hiv: {
    name: "HIV", group: "infection", icon: "🔴",
    medline: MP("hiv"), pubmed: "HIV Infections[majr]", trials: "HIV",
    match: ["hiv", "antiretroviral", "=prep"],
    watch: [
      { kind: "check", text: "Take medicines every day and keep viral load tests; ask before stopping or skipping.", src: MP("hiv") },
      { kind: "news", text: "Funding or clinic program changes can affect medicine access; ask your clinic if you hear of one.", src: MP("hiv") },
    ],
    season: ["respiratory"],
  },
  "hepatitis-b": {
    name: "Hepatitis B", group: "infection", icon: "🟡",
    medline: MP("hepatitisb"), pubmed: "Hepatitis B, Chronic[majr]", trials: "Hepatitis B",
    match: ["hepatitis b", "hepatitis", "liver"],
    watch: [
      { kind: "check", text: "Regular liver tests and, for some people, liver cancer screening: ask what applies to you.", src: MP("hepatitisb") },
      { kind: "check", text: "Household members and partners can get vaccinated.", src: MP("hepatitisb") },
    ],
  },
  "hepatitis-c": {
    name: "Hepatitis C", group: "infection", icon: "🟡",
    medline: MP("hepatitisc"), pubmed: "Hepatitis C, Chronic[majr]", trials: "Hepatitis C",
    match: ["hepatitis c", "hepatitis", "liver"],
    watch: [
      { kind: "check", text: "Hepatitis C can usually be cured with pills: ask about treatment if you haven't had it.", src: MP("hepatitisc") },
      { kind: "check", text: "Yellow skin or eyes, a swollen belly or confusion: get medical care.", src: MP("hepatitisc") },
    ],
  },
  "food-allergy": {
    name: "Food allergy", group: "infection", icon: "🥜",
    medline: MP("foodallergy"), pubmed: "Food Hypersensitivity[majr]", trials: "Food Allergy",
    match: ["allerg", "undeclared", "anaphyla", "epinephrine", "epipen", "peanut", "milk", "sesame"],
    watch: [
      { kind: "urgent", text: "Trouble breathing, throat tightness, swelling of the lips or tongue, or feeling faint after eating: use epinephrine if prescribed and call 911.", src: MP("anaphylaxis") },
      { kind: "news", text: "Food recalls for undeclared allergens. Pick your allergens in the Family feed to match them.", src: "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts" },
      { kind: "check", text: "Check the expiry date on epinephrine auto-injectors.", src: MP("anaphylaxis") },
    ],
  },
  glaucoma: {
    name: "Glaucoma", group: "senses", icon: "👁️",
    medline: MP("glaucoma"), pubmed: "Glaucoma[majr]", trials: "Glaucoma",
    match: ["glaucoma", "eye drop", "eye pressure", "eyedrop"],
    watch: [
      { kind: "urgent", text: "Sudden eye pain, blurred vision, halos around lights, headache or nausea: get emergency eye care.", src: MP("glaucoma") },
      { kind: "news", text: "Eye drop recalls (several brands were recalled in recent years for contamination).", src: "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts" },
    ],
  },
  "macular-degeneration": {
    name: "Macular degeneration", group: "senses", icon: "👁️",
    medline: MP("maculardegeneration"), pubmed: "Macular Degeneration[majr]", trials: "Macular Degeneration",
    match: ["macular", "retina", "eye injection", "vision loss"],
    watch: [
      { kind: "check", text: "Straight lines looking wavy or a new blank spot in your central vision: call your eye doctor soon.", src: MP("maculardegeneration") },
      { kind: "check", text: "Ask whether an Amsler grid at home makes sense for you.", src: MP("maculardegeneration") },
    ],
  },
  "hearing-loss": {
    name: "Hearing loss", group: "senses", icon: "👂",
    medline: MP("hearingdisordersanddeafness"), pubmed: "Hearing Loss[majr]", trials: "Hearing Loss",
    match: ["hearing loss", "hearing aid", "cochlear", "tinnitus"],
    watch: [
      { kind: "urgent", text: "Sudden hearing loss in one ear: see a clinician within days; early treatment matters.", src: MP("hearingdisordersanddeafness") },
      { kind: "check", text: "Over-the-counter hearing aids are allowed for adults with mild to moderate loss.", src: "https://www.fda.gov/medical-devices/hearing-aids/otc-hearing-aids-what-you-should-know" },
    ],
  },
  pregnancy: {
    name: "Pregnancy", group: "life", icon: "🤰",
    medline: MP("pregnancy"), pubmed: "Pregnancy Complications[majr]", trials: "Pregnancy",
    match: ["pregnan", "prenatal", "maternal", "=birth", "preterm", "infant formula", "postpartum"],
    watch: [
      { kind: "urgent", text: "Bleeding, fluid leaking, severe headache or vision change, severe belly pain, fewer baby movements, or chest pain: call your provider or 911.", src: "https://www.cdc.gov/hearher/maternal-warning-signs/index.html" },
      { kind: "check", text: "Ask before taking any new medicine or supplement.", src: MP("pregnancy") },
      { kind: "check", text: "Ask which vaccines are recommended during pregnancy (flu, Tdap, RSV, COVID-19).", src: MP("pregnancy") },
    ],
    season: ["respiratory", "heat"],
  },
  "sickle-cell": {
    name: "Sickle cell disease", group: "life", icon: "🔴",
    medline: MP("sicklecelldisease"), pubmed: "Anemia, Sickle Cell[majr]", trials: "Sickle Cell Disease",
    match: ["sickle cell", "gene therapy", "anemia"],
    watch: [
      { kind: "urgent", text: "Fever of 101°F (38.3°C) or higher, chest pain, trouble breathing, sudden weakness or a painful erection that won't go away: get emergency care.", src: MP("sicklecelldisease") },
      { kind: "check", text: "Drink plenty of water, especially in hot weather.", src: MP("sicklecelldisease") },
    ],
    season: ["respiratory", "heat"],
  },
};

export const WATCH_KINDS = {
  urgent: { icon: "🚨", label: "Get help now" },
  check: { icon: "✅", label: "Keep an eye on" },
  news: { icon: "📣", label: "Watch the news for" },
};

// Seasonal reminders, shown only to readers who follow a condition they apply to.
// Northern-hemisphere months, since coverage is US first.
export const SEASONS = {
  respiratory: {
    months: [9, 10, 11, 12, 1, 2, 3],
    icon: "🍂",
    title: "Flu and respiratory virus season",
    text: "The CDC recommends a yearly flu vaccine for nearly everyone 6 months and older, and long-term conditions can raise the risk from flu, COVID-19 and RSV. Ask your clinician or pharmacist which vaccines fit you.",
    src: "https://www.cdc.gov/flu/prevent/index.html",
  },
  heat: {
    months: [6, 7, 8],
    icon: "🌡️",
    title: "Heat",
    text: "Hot weather is harder on the heart, lungs, kidneys and blood sugar, and some medicines make it worse. Drink water, find a cool place, and check on people who live alone.",
    src: "https://www.cdc.gov/heat-health/",
  },
};

export function seasonal(ids, month = new Date().getMonth() + 1) {
  const out = [];
  for (const [key, s] of Object.entries(SEASONS)) {
    if (!s.months.includes(month)) continue;
    const who = ids.filter((id) => CONDITIONS[id]?.season?.includes(key));
    if (who.length) out.push({ key, ...s, who });
  }
  return out;
}

// ------------------------------------------------------------ the reader's list

export function cleanConditions(v) {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((id) => typeof id === "string" && Object.hasOwn(CONDITIONS, id)))].slice(0, MAX_CONDITIONS);
}

export function toggle(list, id) {
  if (!Object.hasOwn(CONDITIONS, id)) return list;
  if (list.includes(id)) return list.filter((x) => x !== id);
  if (list.length >= MAX_CONDITIONS) return list;
  return [...list, id];
}

// Search the fixed list. The search words are never stored or sent.
const fold = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const ALIASES = {
  "high-blood-pressure": "hypertension bp",
  "high-cholesterol": "lipids ldl statin",
  "coronary-heart-disease": "cad heart attack angina",
  afib: "a fib arrhythmia irregular heartbeat",
  "type-1-diabetes": "t1d diabetes sugar insulin",
  "type-2-diabetes": "t2d diabetes sugar",
  prediabetes: "borderline diabetes sugar",
  hypothyroidism: "thyroid hashimoto",
  obesity: "weight overweight",
  copd: "emphysema chronic bronchitis",
  ckd: "kidney renal",
  "fatty-liver": "masld nafld nash mash liver",
  dementia: "alzheimer memory",
  "multiple-sclerosis": "ms",
  osteoarthritis: "arthritis joint knee hip",
  "rheumatoid-arthritis": "ra arthritis",
  crohns: "ibd bowel",
  "ulcerative-colitis": "ibd uc bowel",
  gerd: "heartburn reflux",
  "food-allergy": "peanut allergy anaphylaxis",
  hiv: "aids",
  "hearing-loss": "deaf tinnitus",
  "macular-degeneration": "amd eyes vision",
};
export function search(q) {
  const words = fold(q).split(" ").filter(Boolean);
  const ids = Object.keys(CONDITIONS);
  if (!words.length) return ids;
  return ids.filter((id) => {
    const hay = ` ${fold(`${CONDITIONS[id].name} ${GROUPS[CONDITIONS[id].group]} ${ALIASES[id] ?? ""}`)}`;
    return words.every((w) => hay.includes(` ${w}`));
  });
}

// ------------------------------------------------------------ news matching

// Word-start match, so "diabet" finds "diabetes" and "pre-diabetic" but "ms"
// doesn't fire inside "programs". Short words (3 letters or fewer), and words written "=word", must match whole.
export function matcher(words) {
  const parts = words.map((raw) => {
    const whole = raw.startsWith("=") || raw.length <= 3;
    const w = raw.replace(/^=/, "");
    const e = w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[\\s-]+");
    return whole ? `${e}\\b` : e;
  });
  return new RegExp(`(?:^|[^a-z0-9])(?:${parts.join("|")})`, "i");
}

const MATCHERS = Object.fromEntries(Object.entries(CONDITIONS).map(([id, c]) => [id, matcher(c.match)]));

// news: [{ id, title, text }] → { conditionId: [newsId, ...] }, newest first kept.
export function matchNews(news) {
  const out = {};
  for (const [id, re] of Object.entries(MATCHERS)) {
    const hits = news.filter((n) => re.test(`${n.title} ${n.text ?? ""}`)).map((n) => n.id);
    if (hits.length) out[id] = hits;
  }
  return out;
}

// What the page shows for one condition, from the public file.
export function feedFor(data, id, { limit = 6 } = {}) {
  const c = data?.conditions?.[id] ?? {};
  const byId = new Map((data?.news ?? []).map((n) => [n.id, n]));
  const news = (data?.matches?.[id] ?? []).map((n) => byId.get(n)).filter(Boolean);
  // Safety alerts and recalls first, then the rest, each newest first.
  news.sort((a, b) => (b.kind === "safety") - (a.kind === "safety") || String(b.date).localeCompare(String(a.date)));
  return { about: c.about ?? null, news: news.slice(0, limit), research: c.research ?? [], trials: c.trials ?? [], retrievedAt: c.retrievedAt ?? null };
}

// "New since your last visit": ids of news and research the reader hasn't seen.
export function itemIds(data, ids) {
  const out = new Set();
  for (const id of ids) {
    const f = feedFor(data, id);
    for (const n of f.news) out.add(`n:${n.id}`);
    for (const r of f.research) out.add(`r:${r.id}`);
  }
  return out;
}
