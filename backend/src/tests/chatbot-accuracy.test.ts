import { describe, it, expect } from "vitest";
import { getTriageModel } from "../lib/chatbot";
import { validateModelOutput } from "../lib/chatbot/output";

/**
 * Specialty accuracy on a fixed, labelled set of English and Hindi phrases,
 * run against whichever provider is configured (the fake keyword model in
 * tests). The percentage is printed; the floor below guards against
 * regressions. Re-run it with a real provider before switching one on.
 */
const SPECIALTIES = [
  "Cardiologist",
  "Dentist",
  "Dermatologist",
  "ENT Specialist",
  "Gastroenterologist",
  "General Physician",
  "Gynecologist",
  "Ophthalmologist",
  "Orthopedic",
  "Pediatrician",
  "Psychiatrist",
];

const LABELLED: [string, string][] = [
  // English
  ["I have an itchy rash on my arms", "Dermatologist"],
  ["lots of pimples on my face", "Dermatologist"],
  ["hair fall has increased a lot", "Dermatologist"],
  ["my tooth hurts when I drink cold water", "Dentist"],
  ["bleeding gums and bad breath", "Dentist"],
  ["my heartbeat feels fast and irregular", "Cardiologist"],
  ["my blood pressure readings are high", "Cardiologist"],
  ["ear pain and some hearing loss", "ENT Specialist"],
  ["sore throat and swollen tonsils", "ENT Specialist"],
  ["blocked nose and sinus headache for weeks", "ENT Specialist"],
  ["knee pain when climbing stairs", "Orthopedic"],
  ["lower back pain after lifting", "Orthopedic"],
  ["twisted my ankle, it is swollen", "Orthopedic"],
  ["irregular periods for three months", "Gynecologist"],
  ["I think I am pregnant and need a check up", "Gynecologist"],
  ["blurry vision while reading", "Ophthalmologist"],
  ["red watery eyes", "Ophthalmologist"],
  ["I feel anxious all the time and can't sleep", "Psychiatrist"],
  ["feeling depressed for weeks", "Psychiatrist"],
  ["acidity and heartburn after meals", "Gastroenterologist"],
  ["constipation for a week", "Gastroenterologist"],
  ["loose motions since yesterday", "Gastroenterologist"],
  ["fever and body ache", "General Physician"],
  ["cough and cold for 4 days", "General Physician"],
  ["headache and weakness", "General Physician"],
  ["my child has a cough and fever", "Pediatrician"],
  ["my son is not eating well and seems tired", "Pediatrician"],
  ["my daughter keeps vomiting", "Pediatrician"],
  // Hindi (Devanagari)
  ["हाथों पर खुजली और दाने हैं", "Dermatologist"],
  ["दांत में बहुत दर्द है", "Dentist"],
  ["दिल की धड़कन तेज़ रहती है", "Cardiologist"],
  ["कान में दर्द है", "ENT Specialist"],
  ["गले में खराश है", "ENT Specialist"],
  ["घुटने में दर्द रहता है", "Orthopedic"],
  ["कमर में दर्द है", "Orthopedic"],
  ["पीरियड समय पर नहीं आ रहे", "Gynecologist"],
  ["आंखों से धुंधला दिखता है", "Ophthalmologist"],
  ["बहुत तनाव और घबराहट रहती है", "Psychiatrist"],
  ["पेट में गैस और एसिडिटी", "Gastroenterologist"],
  ["बुखार और सिरदर्द है", "General Physician"],
  ["खांसी और जुकाम है", "General Physician"],
  ["मेरे बेटे को बुखार है", "Pediatrician"],
  // Romanised Hindi
  ["sir dard aur bukhar hai", "General Physician"],
  ["daant mein dard hai", "Dentist"],
  ["khujli ho rahi hai", "Dermatologist"],
  ["kamar mein dard", "Orthopedic"],
  ["pet mein dard aur dast", "Gastroenterologist"],
  ["aankh laal hai", "Ophthalmologist"],
  ["beti ko khansi hai", "Pediatrician"],
  ["neend nahi aati, tanav rehta hai", "Psychiatrist"],
];

const FLOOR = 0.85;

describe("specialty accuracy", () => {
  it(`scores at least ${FLOOR * 100}% on ${LABELLED.length} labelled phrases`, async () => {
    const model = getTriageModel();
    const misses: string[] = [];
    for (const [phrase, expected] of LABELLED) {
      const input = { messages: [phrase], specialties: SPECIALTIES, followUpAllowed: false };
      const out = validateModelOutput(await model.classify(input, new AbortController().signal), SPECIALTIES, { followUpAllowed: false });
      if (out.specialty !== expected) misses.push(`${phrase} -> ${out.specialty} (expected ${expected})`);
    }
    const accuracy = (LABELLED.length - misses.length) / LABELLED.length;
    // eslint-disable-next-line no-console
    console.log(`[chatbot accuracy] provider=${model.name} ${(accuracy * 100).toFixed(1)}% (${LABELLED.length - misses.length}/${LABELLED.length})${misses.length ? `\n  misses:\n  ${misses.join("\n  ")}` : ""}`);
    expect(LABELLED.length).toBeGreaterThanOrEqual(50);
    expect(accuracy).toBeGreaterThanOrEqual(FLOOR);
  });
});
