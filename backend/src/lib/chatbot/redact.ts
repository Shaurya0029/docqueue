/**
 * Removes personal details from symptom text before it goes to the model:
 * phone numbers, emails, long digit runs (Aadhaar, PAN-like ids, PIN codes)
 * and the names of the account holder and their family members, which the
 * server already knows. The model needs the symptoms, never the people.
 */
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
const PHONE = /(?:\+?\d[\d\s-]{7,}\d)/g;
const LONG_DIGITS = /\b\d{5,}\b/g;
const PAN = /\b[A-Z]{5}\d{4}[A-Z]\b/gi;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function redactForModel(text: string, knownNames: (string | null | undefined)[] = []): string {
  let out = text.replace(EMAIL, "[email]").replace(PHONE, "[number]").replace(LONG_DIGITS, "[number]").replace(PAN, "[id]");
  const parts = new Set(
    knownNames
      .filter((n): n is string => Boolean(n))
      .flatMap((n) => n.split(/\s+/))
      .map((p) => p.replace(/^(dr|mr|mrs|ms)\.?$/i, "").trim())
      .filter((p) => p.length >= 3)
  );
  for (const part of parts) {
    // Unicode-aware "word" boundaries so Hindi names are matched whole, too.
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{M}])${escape(part)}(?![\\p{L}\\p{M}])`, "giu"), "[name]");
  }
  return out;
}
