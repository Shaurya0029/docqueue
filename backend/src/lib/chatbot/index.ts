import { prisma } from "../prisma";
import { env } from "../env";
import { BOOKABLE_DOCTOR } from "../bookable";
import { HttpError } from "../../middleware/errorHandler";
import { detectEmergency, type EmergencyTrigger } from "./emergency";
import { FakeTriageModel } from "./fakeProvider";
import { MalformedModelOutputError, validateModelOutput, type Triage } from "./output";
import type { TriageModel } from "./provider";
import { redactForModel } from "./redact";
import { reserveSpend, takeMessageAllowance } from "./limits";
import { countChatStat } from "./stats";

export type { TriageModel } from "./provider";

function createModel(): TriageModel {
  switch (env.chatbotProvider) {
    case "fake":
      return new FakeTriageModel();
    // Add the real provider here once chosen (ask the product owner first), e.g.
    // case "anthropic": return new AnthropicTriageModel(env.chatbotApiKey);
    default:
      throw new Error(`CHATBOT_PROVIDER "${env.chatbotProvider}" is not implemented`);
  }
}

let model: TriageModel | null = null;
export function getTriageModel(): TriageModel {
  model ??= createModel();
  return model;
}
/** Tests only: swap in a provider (slow, failing, hostile, costly). */
export function setTriageModelForTests(m: TriageModel | null): void {
  model = m;
}

/** At most two follow-up questions per conversation: the first message plus two answers. */
export const MAX_FOLLOW_UPS = 2;
export const MAX_MESSAGES = 6;

/** Specialties of doctors patients can actually book, so the model can only point at real care. */
export async function bookableSpecialties(): Promise<string[]> {
  const rows = await prisma.doctor.findMany({ where: BOOKABLE_DOCTOR, select: { specialization: true }, distinct: ["specialization"] });
  const seen = new Map<string, string>();
  for (const r of rows) {
    const name = r.specialization.trim();
    if (!seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  }
  return [...seen.values()].sort();
}

export type TriageResult =
  | { kind: "emergency"; trigger: EmergencyTrigger | "model" }
  | ({ kind: "triage" } & Triage);

/**
 * One turn of the symptom conversation. The order matters:
 *   1. deterministic emergency rules on the raw text (no limits, no model),
 *   2. per-patient message limit, then the daily spending cap,
 *   3. the model, on redacted text, with a timeout,
 *   4. strict validation of its answer; an "emergency" from the model also stops the flow.
 * The chat text is only ever held in memory here and is never logged.
 */
export async function triageTurn(params: { profileId: string; messages: string[] }): Promise<TriageResult> {
  const { profileId, messages } = params;

  for (const m of messages) {
    const trigger = detectEmergency(m);
    if (trigger) {
      await countChatStat(`emergency:${trigger}`);
      return { kind: "emergency", trigger };
    }
  }

  await takeMessageAllowance(profileId);

  const specialties = await bookableSpecialties();
  if (specialties.length === 0) throw new HttpError(503, "No doctors are taking bookings right now.", "CHAT_NO_DOCTORS");

  const people = await prisma.patient.findMany({
    where: { OR: [{ id: profileId }, { accountHolderId: profileId }] },
    select: { fullName: true },
  });
  const input = {
    messages: messages.map((m) => redactForModel(m, people.map((p) => p.fullName))),
    specialties,
    followUpAllowed: messages.length - 1 < MAX_FOLLOW_UPS,
  };

  const provider = getTriageModel();
  await reserveSpend(provider.estimateCostPaise(input));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.chatbotTimeoutMs);
  let raw: unknown;
  try {
    raw = await Promise.race([
      provider.classify(input, controller.signal),
      new Promise((_, reject) => controller.signal.addEventListener("abort", () => reject(new Error("timeout")))),
    ]);
  } catch {
    // The provider's error may quote the input: never log or forward it.
    await countChatStat("model:error");
    throw new HttpError(503, "The assistant is not available right now.", "CHAT_UNAVAILABLE");
  } finally {
    clearTimeout(timer);
  }

  let triage: Triage;
  try {
    triage = validateModelOutput(raw, specialties, { followUpAllowed: input.followUpAllowed });
  } catch (err) {
    if (!(err instanceof MalformedModelOutputError)) throw err;
    await countChatStat("model:malformed");
    throw new HttpError(503, "The assistant is not available right now.", "CHAT_UNAVAILABLE");
  }

  await countChatStat(`urgency:${triage.urgency}`);
  if (triage.urgency === "emergency") {
    await countChatStat("emergency:model");
    return { kind: "emergency", trigger: "model" };
  }
  if (!triage.followUp) await countChatStat(`specialty:${triage.specialty}`);
  return { kind: "triage", ...triage };
}
