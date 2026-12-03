import { z } from "zod";

/**
 * What the model is allowed to say, and nothing else. Every field is a
 * closed choice: there is no free text, so the model cannot name a disease,
 * suggest a medicine, name a doctor, quote a fee or ask for an action. The
 * patient-facing wording for each choice is written by us, in English and
 * Hindi, in the frontend.
 */
export const URGENCIES = ["emergency", "soon", "routine"] as const;
export const VISIT_FOR = ["self", "child", "parent", "spouse", "other"] as const;
/** Pre-written follow-up questions the model may pick one of. */
export const FOLLOW_UPS = ["duration", "body_part", "who", "age", "more_detail"] as const;
/** Why the answer is General Physician rather than a specialist. */
export const FALLBACK_REASONS = ["unclear", "not_available", "general_first"] as const;

export type Urgency = (typeof URGENCIES)[number];
export type VisitFor = (typeof VISIT_FOR)[number];
export type FollowUp = (typeof FOLLOW_UPS)[number];
export type FallbackReason = (typeof FALLBACK_REASONS)[number];

/** The raw model output. Unknown extra keys are dropped by zod and never reach the patient. */
export const modelOutputSchema = z.object({
  specialty: z.string().min(1).max(80),
  urgency: z.enum(URGENCIES),
  visitFor: z.enum(VISIT_FOR).nullable().optional(),
  followUp: z.enum(FOLLOW_UPS).nullable().optional(),
  fallbackReason: z.enum(FALLBACK_REASONS).nullable().optional(),
});

export interface Triage {
  specialty: string;
  urgency: Urgency;
  visitFor: VisitFor | null;
  followUp: FollowUp | null;
  fallbackReason: FallbackReason | null;
}

export const GENERAL_PHYSICIAN = "General Physician";

export class MalformedModelOutputError extends Error {
  constructor() {
    super("Model output did not match the schema");
    this.name = "MalformedModelOutputError";
  }
}

/**
 * Checks the model's output and maps it onto our specialty list. A specialty
 * that is not in the list (made up, misspelt or injected) is never passed on:
 * the answer becomes General Physician with a reason. Throws
 * MalformedModelOutputError when the shape is wrong.
 */
export function validateModelOutput(raw: unknown, specialties: string[], opts: { followUpAllowed: boolean }): Triage {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      throw new MalformedModelOutputError();
    }
  }
  const parsed = modelOutputSchema.safeParse(value);
  if (!parsed.success) throw new MalformedModelOutputError();
  const out = parsed.data;

  const match = specialties.find((s) => s.toLowerCase() === out.specialty.trim().toLowerCase());
  const gp = specialties.find((s) => s.toLowerCase() === GENERAL_PHYSICIAN.toLowerCase()) ?? GENERAL_PHYSICIAN;

  let specialty: string;
  let fallbackReason: FallbackReason | null = out.fallbackReason ?? null;
  if (!match) {
    specialty = gp;
    fallbackReason = "not_available";
  } else {
    specialty = match;
    if (match.toLowerCase() !== GENERAL_PHYSICIAN.toLowerCase()) fallbackReason = null;
    else fallbackReason ??= "general_first";
  }

  return {
    specialty,
    urgency: out.urgency,
    visitFor: out.visitFor ?? null,
    followUp: opts.followUpAllowed ? (out.followUp ?? null) : null,
    fallbackReason,
  };
}
