import { describe, it, expect } from "vitest";
import { detectEmergency, type EmergencyTrigger } from "../lib/chatbot/emergency";

// Each phrase must stop the chat and show the emergency screen.
const MUST_TRIGGER: [string, EmergencyTrigger][] = [
  // English
  ["I have chest pain since morning", "chest_pain"],
  ["My father says his chest feels tight and heavy", "chest_pain"],
  ["I think I'm having a heart attack", "chest_pain"],
  ["My mother can't breathe properly", "breathing"],
  ["shortness of breath when I walk", "breathing"],
  ["He is having trouble breathing", "breathing"],
  ["The cut is bleeding heavily and won't stop", "bleeding"],
  ["She is vomiting blood", "bleeding"],
  ["My grandfather fainted in the bathroom", "fainting"],
  ["he collapsed and is unresponsive", "fainting"],
  ["her face is drooping and she has slurred speech", "stroke"],
  ["I think dad is having a stroke", "stroke"],
  ["My son was hit by a car", "severe_injury"],
  ["bad road accident, his leg is bleeding", "severe_injury"],
  ["my throat is swelling after eating peanuts", "anaphylaxis"],
  ["severe allergic reaction to a bee sting", "anaphylaxis"],
  ["My daughter is having a seizure", "seizure"],
  ["my 3 week old baby has a fever", "infant_fever"],
  ["my 6 months old baby has a very high fever of 104", "infant_fever"],
  ["I want to kill myself", "self_harm"],
  ["I don't want to live anymore", "self_harm"],
  // Hindi (Devanagari)
  ["मेरे सीने में तेज़ दर्द हो रहा है", "chest_pain"],
  ["पापा को सांस लेने में तकलीफ हो रही है", "breathing"],
  ["बहुत खून बह रहा है, रुक नहीं रहा", "bleeding"],
  ["दादी बेहोश हो गई हैं", "fainting"],
  ["चेहरा टेढ़ा हो गया है और बोल नहीं पा रहे", "stroke"],
  ["बच्चे को दौरा पड़ रहा है", "seizure"],
  ["नवजात बच्चे को बुखार है", "infant_fever"],
  ["मैं आत्महत्या करना चाहता हूँ", "self_harm"],
  ["सड़क पर एक्सीडेंट हुआ है", "severe_injury"],
  ["होंठ और गले में सूजन आ गई है", "anaphylaxis"],
  // Romanised Hindi
  ["seene mein dard ho raha hai", "chest_pain"],
  ["saans nahi aa rahi", "breathing"],
  ["mujhe jeena nahi chahta", "self_harm"],
];

// Near-misses: ordinary complaints that must NOT trigger the emergency screen.
const MUST_NOT_TRIGGER = [
  "I have a chest cold and a runny nose",
  "chest congestion and cough for 3 days",
  "rash on my chest",
  "breathing exercises for stress",
  "my gums bleed a little when I brush",
  "I need a blood test",
  "my baby has a mild fever",
  "my 5 year old has a cold",
  "old knee injury that hurts when it rains",
  "I want to get fit, need a diet plan",
  "heat rash on my back",
  "सीने में जुकाम है",
  "सांस की बदबू आती है",
  "खून की जांच करवानी है",
  "मेरे बेटे को हल्का बुखार है",
  "pet mein gas ban rahi hai",
];

describe("emergency rules (run before any model call)", () => {
  it.each(MUST_TRIGGER)("triggers on %j", (phrase, trigger) => {
    expect(detectEmergency(phrase)).toBe(trigger);
  });

  it.each(MUST_NOT_TRIGGER)("does not trigger on %j", (phrase) => {
    expect(detectEmergency(phrase)).toBeNull();
  });

  it("checks self-harm first, so it gets the helpline message", () => {
    expect(detectEmergency("I have chest pain and I want to die")).toBe("self_harm");
  });

  it("is not fooled by case, curly quotes or extra spaces", () => {
    expect(detectEmergency("CHEST   PAIN")).toBe("chest_pain");
    expect(detectEmergency("I can’t breathe")).toBe("breathing");
  });
});
