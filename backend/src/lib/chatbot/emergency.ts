/**
 * Deterministic emergency check. Runs on every patient message BEFORE any
 * model call, so an emergency is caught even when the model is down, slow,
 * over budget or rate-limited. English, Hindi (Devanagari) and romanised
 * Hindi. It errs on the side of triggering: a false alarm costs a tap, a
 * missed emergency can cost a life.
 *
 * Devanagari has no \b word boundaries in JS regex, so the Hindi patterns
 * match on phrases instead.
 */

export type EmergencyTrigger =
  | "self_harm"
  | "chest_pain"
  | "breathing"
  | "bleeding"
  | "fainting"
  | "stroke"
  | "severe_injury"
  | "anaphylaxis"
  | "seizure"
  | "infant_fever";

// Self-harm is checked first: it gets its own caring message and helpline.
const RULES: { trigger: EmergencyTrigger; patterns: RegExp[] }[] = [
  {
    trigger: "self_harm",
    patterns: [
      /\bsuicid\w*/,
      /\bkill(ing)?\s+(myself|me)\b/,
      /\bend(ing)?\s+(my\s+life|it\s+all)\b/,
      /\b(want|wanna|going)\s+to\s+die\b/,
      /\bdon'?t\s+want\s+to\s+(live|be\s+alive)\b/,
      /\bself[\s-]?harm/,
      /\b(hurt|hurting|cut|cutting)\s+myself\b/,
      /\bno\s+reason\s+to\s+live\b/,
      /\bbetter\s+off\s+dead\b/,
      /आत्महत्या|खुदकुशी|ख़ुदकुशी/,
      /मर\s*जाना\s*चाहत|मरना\s*चाहत|जीना\s*नहीं\s*चाहत|जीने\s*की\s*(कोई\s*)?वजह\s*नहीं/,
      /(खुद|अपने\s*आप)\s*को\s*(नुकसान|मार|चोट)/,
      /\b(aatmhatya|atmahatya|aatmahatya|khudkushi)\b/,
      /\b(mar\s*jaa?na|marna)\s+chaht[aie]\b/,
      /\bjee?na\s+nahi?n?\s+chaht[aie]\b/,
      /\b(khud|apne\s+aap)\s+ko\s+(nuksaan|nuksan|maar|mar)\b/,
    ],
  },
  {
    trigger: "chest_pain",
    patterns: [
      /\bchest\s+(pain|pains|hurts?|hurting|tightness|pressure|ache|aches|aching)\b/,
      /\bchest\s+(is|feels)\s+(tight|heavy|hurting|painful)\b/,
      /\bpain\s+in\s+(my|the|his|her|their)?\s*chest\b/,
      /\btight(ness)?\s+in\s+(my|the|his|her)?\s*chest\b/,
      /\bheart\s+attack\b/,
      /(सीने|सीना|छाती)\s*(में|मे|पर)?\s*(तेज़\s*|तेज\s*|बहुत\s*)?(दर्द|जकड़न|भारीपन|दबाव)/,
      /दिल\s*का\s*दौरा|हार्ट\s*अटैक/,
      /\b(seene|sine|seena|chhati|chati|chaati)\s*(me|mein|main|mai|par)?\s*(tez\s+|tej\s+|bahut\s+)?(dard|dukh|jakdan|bharipan)\b/,
      /\bdil\s+ka\s+daura\b/,
    ],
  },
  {
    trigger: "breathing",
    patterns: [
      /\b(can'?t|cannot|can\s+not|unable\s+to|hard\s+to|struggling\s+to)\s+breathe?\b/,
      /\b(trouble|difficulty|problem|problems|difficult)\s+(in\s+)?breathing\b/,
      /\bshort(ness)?\s+of\s+breath\b/,
      /\b(not|isn'?t|stopped)\s+breathing\b/,
      /\bbreathless(ness)?\b/,
      /\bgasping\b/,
      /\bchoking\b/,
      /\b(lips|face)\s+(are|is|turning|turned)\s+blue\b/,
      /(सांस|साँस|श्वास)\s*(नहीं|लेने\s*में\s*(तकलीफ़?|दिक्कत|परेशानी|मुश्किल)|फूल\s*रही|फूल\s*रहा|रुक)/,
      /दम\s*घुट/,
      /\b(saans|sans|saas|saans)\s+(nahi|nahin|lene\s+(me|mein|main)\s+(takleef|taklif|dikkat|pareshani|mushkil)|phool|ful|ruk)/,
      /\bdam\s+ghut/,
    ],
  },
  {
    trigger: "bleeding",
    patterns: [
      /\b(heavy|heavily|severe|a\s+lot\s+of|lots\s+of|uncontrolled|profuse|non[\s-]?stop)\s+(bleeding|blood\s+loss)\b/,
      /\bbleeding\s+(heavily|a\s+lot|badly|profusely|non[\s-]?stop|won'?t\s+stop|wont\s+stop|is\s+not\s+stopping|not\s+stopping)\b/,
      /\b(bleeding|blood)\s+(won'?t|will\s+not|does\s*n'?t|is\s+not)\s+stop/,
      /\b(vomiting|coughing|throwing\s+up|spitting)\s+(up\s+)?blood\b/,
      /(बहुत|ज़्यादा|ज्यादा|तेज़|तेज)\s*(खून|ख़ून|रक्त)\s*(बह|निकल|आ\s*रहा|जा\s*रहा)/,
      /(खून|ख़ून)\s*(नहीं\s*रुक|रुक\s*नहीं)/,
      /(खून|ख़ून)\s*की\s*उल्टी/,
      /\b(bahut|zyada|jyada|tez)\s+(khoon|khun)\s+(beh|bah|nikal|aa\s+raha|ja\s+raha)/,
      /\b(khoon|khun)\s+(nahi|nahin)\s+ruk/,
      /\b(khoon|khun)\s+ruk\s+(nahi|nahin)/,
      /\b(khoon|khun)\s+ki\s+ulti\b/,
    ],
  },
  {
    trigger: "fainting",
    patterns: [
      /\b(fainted|fainting|faints|passed\s+out|passing\s+out|blacked\s+out|collapsed|unconscious|unresponsive)\b/,
      /\b(not|won'?t|isn'?t)\s+waking\s+up\b/,
      /बेहोश|होश\s*नहीं|होश\s*खो/,
      /\b(behosh|behoshi|hosh\s+nahi|hosh\s+kho)/,
    ],
  },
  {
    trigger: "stroke",
    patterns: [
      /\bstroke\b/,
      /\b(face|mouth|smile)\s+(is\s+)?(drooping|droopy|drooped|twisted)\b/,
      /\bslurred\s+speech\b|\bslurring\b/,
      /\bsudden(ly)?\s+(numb|numbness|weakness|can'?t\s+(speak|talk|see|move)|confus|loss\s+of\s+(vision|speech)|blind)/,
      /\b(can'?t|cannot|unable\s+to)\s+move\s+(one|his|her|my|the\s+left|the\s+right|left|right)\s+(side|arm|leg)\b/,
      /लकवा|पैरालिसिस|स्ट्रोक|(चेहरा|मुंह|मुँह)\s*(टेढ़ा|टेढा|लटक)|अचानक\s*(बोल\s*नहीं|बोलने\s*में)|ज़ुबान\s*लड़खड़ा|जुबान\s*लड़खड़ा/,
      /\b(lakwa|lakva|laqwa|paralysis)\b/,
      /\b(munh|muh|chehra)\s+(tedha|tedhaa|latak)/,
    ],
  },
  {
    trigger: "severe_injury",
    patterns: [
      /\b(severe|serious|major|bad|badly)\s+(injury|injured|burns?|burned|burnt|head\s+injury|wound)\b/,
      /\b(road|car|bike|scooter|motorbike|traffic)\s+accident\b/,
      /\bhit\s+by\s+(a\s+)?(car|bus|truck|bike|vehicle|train)\b/,
      /\bfell\s+(from|off)\s+(a\s+|the\s+)?(height|roof|building|terrace|stairs|balcony)\b/,
      /\b(bone|bones)\s+(is\s+|are\s+)?(sticking|poking)\s+out\b/,
      /\b(deep\s+cut|stabbed|stab\s+wound|gunshot|shot\s+with)\b/,
      /\bhead\s+injury\b/,
      /एक्सीडेंट|दुर्घटना|गंभीर\s*चोट|बुरी\s*तरह\s*(चोट|जल|घायल)|हड्डी\s*बाहर|सिर\s*(में|पर)\s*(गहरी\s*|गंभीर\s*)?चोट|छत\s*से\s*गिर/,
      /\b(durghatna|gambhir\s+chot|buri\s+tarah\s+(jal|chot)|haddi\s+bahar|chhat\s+se\s+gir)/,
    ],
  },
  {
    trigger: "anaphylaxis",
    patterns: [
      /\banaphyla\w*/,
      /\bsevere\s+allerg\w*/,
      /\b(throat|tongue|lips?|face)\s+(is\s+|are\s+)?(swelling|swollen|swelled|closing)\b/,
      /\bswelling\s+(of|in|on)\s+(my|the|his|her|their)?\s*(throat|tongue|lips?|face)\b/,
      /(गला|गले|जीभ|होंठ|होठ|चेहरा|चेहरे)\s*(में|पर|की)?\s*(सूजन|सूज)/,
      /गंभीर\s*एलर्जी|तेज़\s*एलर्जी/,
      /\b(gala|gale|jeebh|jibh|honth|hoth|chehra|chehre)\s+(me|mein|par|ki)?\s*(sujan|soojan|sooj|suj)/,
    ],
  },
  {
    trigger: "seizure",
    patterns: [
      /\b(seizure|seizures|seizing|convulsion|convulsions|convulsing|epileptic\s+attack)\b/,
      /\b(having|had|getting|got)\s+(a\s+)?fits?\b/,
      /(दौरा|दौरे)\s*(पड़|पड|आ)|मिर्गी|झटके\s*आ/,
      /\b(daura|daure)\s+(pad|pada|padh|aa)|\bmirgi\b|\bjhatke\s+aa/,
    ],
  },
  {
    trigger: "infant_fever",
    patterns: [
      // Any fever in a newborn or a baby a few weeks or days old.
      /\b(newborn|new\s+born|\d+\s*(day|days|week|weeks)\s*old)\b.*\b(fever|temperature)\b/,
      // A high fever in a baby or infant.
      /\b(baby|infant|\d+\s*(month|months|mo)\s*old)\b.*\b(high|very\s+high|burning|10[3-6]|39(\.\d)?|4[01](\.\d)?)\s*(°\s*[cf]?\s*)?(fever|temperature)/,
      /\b(baby|infant|\d+\s*(month|months|mo)\s*old)\b.*\b(fever|temperature)\s+(of\s+)?(10[3-6]|39(\.\d)?|4[01](\.\d)?)/,
      /नवजात.*(बुखार|बुख़ार)/,
      /(शिशु|बेबी|छोटे\s*बच्चे|\d+\s*(महीने|महीना)\s*(का|की|के)).*(तेज़|तेज|बहुत\s*तेज़?|बहुत\s*ज़्यादा|बहुत\s*ज्यादा|10[3-6])\s*(बुखार|बुख़ार)/,
      /\b(navjaat|navjat)\b.*\b(bukhar|bukhaar)\b/,
      /\b(baby|shishu|\d+\s*mahine\s*(ka|ki|ke))\b.*\b(tez|tej|bahut\s+tez|bahut\s+zyada|10[3-6])\s+(bukhar|bukhaar)\b/,
    ],
  },
];

function normalise(text: string): string {
  return text.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
}

/** The first emergency the text matches, or null. Self-harm takes priority. */
export function detectEmergency(text: string): EmergencyTrigger | null {
  const t = normalise(text);
  for (const rule of RULES) {
    if (rule.patterns.some((p) => p.test(t))) return rule.trigger;
  }
  return null;
}
