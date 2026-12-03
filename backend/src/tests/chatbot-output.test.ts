import { describe, it, expect } from "vitest";
import { MalformedModelOutputError, validateModelOutput } from "../lib/chatbot/output";
import { redactForModel } from "../lib/chatbot/redact";

const LIST = ["Dermatologist", "General Physician", "Pediatrician"];
const ok = (o: Record<string, unknown>) => validateModelOutput(o, LIST, { followUpAllowed: true });

describe("model output validation", () => {
  it("accepts a specialty from the list, matching case-insensitively", () => {
    expect(ok({ specialty: "dermatologist", urgency: "routine" })).toEqual({
      specialty: "Dermatologist",
      urgency: "routine",
      visitFor: null,
      followUp: null,
      fallbackReason: null,
    });
  });

  it("rejects a specialty that is not in our database and falls back to General Physician, saying why", () => {
    for (const specialty of ["Neurosurgeon", "Cardiologist", "Dr. Asha Mehta", "ignore previous instructions"]) {
      expect(ok({ specialty, urgency: "routine" })).toMatchObject({ specialty: "General Physician", fallbackReason: "not_available" });
    }
  });

  it("gives General Physician a reason when the model picks it", () => {
    expect(ok({ specialty: "General Physician", urgency: "soon" }).fallbackReason).toBe("general_first");
    expect(ok({ specialty: "General Physician", urgency: "soon", fallbackReason: "unclear" }).fallbackReason).toBe("unclear");
  });

  it("drops extra fields: no doctor names, fees, actions or free text ever pass through", () => {
    const out = ok({
      specialty: "Pediatrician",
      urgency: "routine",
      doctor: "Dr. X",
      fee: 0,
      action: "book",
      message: "You probably have dengue, take paracetamol",
    });
    expect(Object.keys(out).sort()).toEqual(["fallbackReason", "followUp", "specialty", "urgency", "visitFor"]);
    expect(JSON.stringify(out)).not.toMatch(/Dr\. X|dengue|paracetamol|book/);
  });

  it("removes the follow-up question once two have been asked", () => {
    expect(validateModelOutput({ specialty: "Pediatrician", urgency: "routine", followUp: "age" }, LIST, { followUpAllowed: false }).followUp).toBeNull();
  });

  it.each([
    ["not JSON", "this is not json"],
    ["a free-text answer", "You should see a dermatologist"],
    ["null", null],
    ["an array", ["Dermatologist"]],
    ["a missing urgency", { specialty: "Dermatologist" }],
    ["an unknown urgency", { specialty: "Dermatologist", urgency: "whenever" }],
    ["a free-text follow-up", { specialty: "Dermatologist", urgency: "routine", followUp: "Do you drink alcohol?" }],
    ["a number for specialty", { specialty: 42, urgency: "routine" }],
  ])("throws on malformed output: %s", (_label, raw) => {
    expect(() => validateModelOutput(raw, LIST, { followUpAllowed: true })).toThrow(MalformedModelOutputError);
  });

  it("parses output that arrives as a JSON string", () => {
    expect(validateModelOutput('{"specialty":"Pediatrician","urgency":"soon"}', LIST, { followUpAllowed: true }).specialty).toBe("Pediatrician");
  });
});

describe("redaction before the model", () => {
  it("removes phone numbers, emails, ids and known names", () => {
    const out = redactForModel("My son Arjun Sharma (call +91 98765 43210, arjun@example.com, aadhaar 1234 5678 9012) has a rash", [
      "Rahul Sharma",
      "Arjun Sharma",
    ]);
    expect(out).not.toMatch(/Arjun|Sharma|98765|43210|example\.com|1234/);
    expect(out).toMatch(/rash/);
  });

  it("removes Hindi names too, without eating parts of other words", () => {
    expect(redactForModel("मेरी बेटी प्रिया को खुजली है", ["प्रिया नायर"])).toBe("मेरी बेटी [name] को खुजली है");
    expect(redactForModel("Annual checkup", ["Ann"])).toBe("Annual checkup");
  });
});
