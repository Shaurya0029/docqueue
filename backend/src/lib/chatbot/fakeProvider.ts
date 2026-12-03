import type { TriageInput, TriageModel } from "./provider";
import type { FollowUp, Urgency, VisitFor } from "./output";

/**
 * Development and test stand-in for a real model: a keyword matcher in
 * English, Hindi and romanised Hindi. It behaves like a model from the
 * caller's side (same input, raw JSON output, can be slowed down or made to
 * fail) and costs nothing. Good enough to click through the feature; the
 * accuracy report measures it the same way it would measure a real model.
 */
const SPECIALTY_KEYWORDS: { specialty: string; words: RegExp }[] = [
  {
    specialty: "Dermatologist",
    words: /\b(skin|rash|rashes|acne|pimples?|itch\w*|eczema|psoriasis|hair\s*fall|dandruff|moles?|warts?|hives)\b|त्वचा|खुजली|दाने|मुंहासे|मुँहासे|बाल\s*झड़|रूसी|चकत्ते|\b(khujli|khujlee|daane|dane|muhase|munhase|baal\s+jhad|chamdi|twacha)\b/,
  },
  {
    specialty: "Dentist",
    words: /\b(tooth|teeth|toothache|gums?|cavity|cavities|molar|braces|jaw\s+pain)\b|दांत|दाँत|मसूड़|\b(daant|dant|daat|masude|masoode)\b/,
  },
  {
    specialty: "Cardiologist",
    words: /\b(palpitations?|heart\s*beat|heartbeat|racing\s+heart|blood\s+pressure|high\s+bp|low\s+bp|\bbp\b|cholesterol)\b|धड़कन|ब्लड\s*प्रेशर|बीपी|\b(dhadkan|dhadkane|bp\s+high|bp\s+low)\b/,
  },
  {
    specialty: "ENT Specialist",
    words: /\b(ears?|earache|hearing|throat|tonsils?|sinus\w*|nose\s*bleed|blocked\s+nose|ringing)\b|कान|गला|गले|नाक|टॉन्सिल|\b(kaan|kan\s+dard|gala|gale|naak|nak)\b/,
  },
  {
    specialty: "Orthopedic",
    words: /\b(joints?|knees?|back\s*pain|lower\s+back|spine|bones?|fracture|sprain\w*|shoulder|ankle|neck\s+pain|arthritis)\b|घुटन|घुटने|कमर|जोड़ों|जोड़|हड्डी|मोच|\b(ghutna|ghutne|kamar|jodon|jod|haddi|moch)\b/,
  },
  {
    specialty: "Gynecologist",
    words: /\b(periods?|menstrua\w*|pregnan\w*|pcos|pcod|vaginal|white\s+discharge|menopause)\b|पीरियड|माहवारी|मासिक|गर्भ|प्रेग्नें|\b(mahwari|masik|garbh|pregnancy)\b/,
  },
  {
    specialty: "Ophthalmologist",
    words: /\b(eyes?|vision|blurry|blurred|spectacles|glasses|cataract|squint)\b|आंख|आँख|नज़र|नजर|चश्म|\b(aankh|ankh|aankhon|nazar|chashma)\b/,
  },
  {
    specialty: "Psychiatrist",
    words: /\b(anxiety|anxious|depress\w*|stress\w*|panic|insomnia|can'?t\s+sleep|sleep\s+problems?|mood|lonely)\b|चिंता|घबराहट|तनाव|डिप्रेशन|नींद\s*नहीं|उदास|\b(tanav|ghabrahat|chinta|neend\s+nahi|udaas)\b/,
  },
  {
    specialty: "Gastroenterologist",
    words: /\b(stomach|acidity|acid\s+reflux|heartburn|gas|bloating|constipat\w*|diarrh\w*|loose\s+motions?|indigestion)\b|पेट|एसिडिटी|गैस|कब्ज|दस्त|अपच|\b(pet|acidity|kabz|kabj|dast|apach)\b/,
  },
  {
    specialty: "General Physician",
    words: /\b(fever|cold|cough|flu|headache|weakness|tired\w*|fatigue|body\s*ache|vomit\w*|nausea|chills|sore)\b|बुखार|बुख़ार|सर्दी|ज़ुकाम|जुकाम|खांसी|खाँसी|सिरदर्द|सिर\s*दर्द|कमज़ोरी|कमजोरी|थकान|उल्टी|\b(bukhar|bukhaar|sardi|zukam|jukam|khansi|sir\s*dard|kamzori|thakan|ulti)\b/,
  },
];

const CHILD = /\b(baby|babies|child|children|kid|kids|son|daughter|toddler|infant)\b|बच्च|बेटा|बेटे|बेटी|बेबी|\b(baccha|bachcha|bachha|bacche|beta|bete|beti)\b/;
const PARENT = /\b(mother|father|mom|mum|dad|mummy|papa|grand(mother|father|ma|pa))\b|माँ|मां|माता|पिता|पापा|मम्मी|दादी|दादा|नानी|नाना|\b(maa|mummy|pitaji|dadi|dada|nani|nana)\b/;
const SPOUSE = /\b(wife|husband|spouse)\b|पत्नी|पति|\b(patni|pati|biwi)\b/;
const SOON = /\b(since\s+yesterday|getting\s+worse|worse|severe|a\s+lot|very\s+bad|unbearable|for\s+(\d+|two|three|several)\s+days)\b|बहुत\s*ज़्यादा|बहुत\s*ज्यादा|बढ़\s*रहा|\b(bahut\s+zyada|badh\s+raha)\b/;

export interface FakeOptions {
  delayMs?: number;
  fail?: boolean;
  costPaise?: number;
  /** Return this instead of classifying: lets tests feed malformed or hostile output. */
  respondWith?: unknown;
}

export class FakeTriageModel implements TriageModel {
  readonly name = "fake";
  /** What it was sent, for tests that check no personal data reaches the model. */
  readonly calls: { messages: string[]; specialties: string[] }[] = [];

  constructor(private readonly opts: FakeOptions = {}) {}

  estimateCostPaise(): number {
    return this.opts.costPaise ?? 0;
  }

  async classify(input: TriageInput, signal: AbortSignal): Promise<unknown> {
    this.calls.push({ messages: [...input.messages], specialties: [...input.specialties] });
    if (this.calls.length > 50) this.calls.shift();
    if (this.opts.delayMs) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, this.opts.delayMs);
        signal.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new Error("aborted"));
        });
      });
    }
    if (this.opts.fail) throw new Error("fake provider failure");
    if (this.opts.respondWith !== undefined) return this.opts.respondWith;
    return classifyByKeywords(input);
  }
}

export function classifyByKeywords(input: TriageInput) {
  const text = input.messages.join(" \n ").toLowerCase();
  const visitFor: VisitFor | null = CHILD.test(text) ? "child" : PARENT.test(text) ? "parent" : SPOUSE.test(text) ? "spouse" : /\b(i|me|my|i'm|i've)\b|मुझे|मेरा|मेरी|\b(mujhe|mera|meri)\b/.test(text) ? "self" : null;
  const urgency: Urgency = SOON.test(text) ? "soon" : "routine";

  const hit = SPECIALTY_KEYWORDS.find((k) => k.words.test(text));
  let specialty = hit?.specialty ?? "General Physician";
  // A child with a general complaint sees a pediatrician.
  if (visitFor === "child" && (!hit || hit.specialty === "General Physician")) specialty = "Pediatrician";

  let followUp: FollowUp | null = null;
  if (!hit && input.followUpAllowed) followUp = "more_detail";

  return {
    specialty,
    urgency,
    visitFor,
    followUp,
    fallbackReason: !hit && specialty === "General Physician" ? "unclear" : null,
  };
}
