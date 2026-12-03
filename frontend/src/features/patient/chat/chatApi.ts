import { useQuery } from "@tanstack/react-query";
import { api } from "../../../lib/api";
import { msg } from "../../../lib/i18n";

/**
 * Symptom chatbot API. The conversation lives only in React state (memory)
 * for as long as the chat screen is open: it is never put in localStorage,
 * query caches, URLs, logs or analytics.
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
  | "infant_fever"
  | "model";
export type Urgency = "emergency" | "soon" | "routine";
export type VisitFor = "self" | "child" | "parent" | "spouse" | "other";
export type FollowUp = "duration" | "body_part" | "who" | "age" | "more_detail";
export type FallbackReason = "unclear" | "not_available" | "general_first";

export type TriageResult =
  | { kind: "emergency"; trigger: EmergencyTrigger }
  | { kind: "triage"; specialty: string; urgency: Urgency; visitFor: VisitFor | null; followUp: FollowUp | null; fallbackReason: FallbackReason | null };

export interface ChatSlot {
  id: string;
  startsAt: string;
  endsAt: string;
  slotDate: string;
}
export interface ChatDoctor {
  id: string;
  fullName: string;
  specialization: string;
  consultationFee: number;
  clinic: { id: string; name: string; address: string | null };
  distanceKm: number | null;
  slots: ChatSlot[];
}
export interface ChatDoctorResult {
  specialty: string;
  city: string | null;
  doctors: ChatDoctor[];
  fullyBooked: { id: string; fullName: string; specialization: string; clinic: { name: string } }[];
  rankedBy: ("specialty" | "soonest" | "distance" | "fee")[];
}

export function useChatStatus() {
  return useQuery({
    queryKey: ["chat-status"],
    queryFn: async () => (await api.get<{ enabled: boolean; maxMessageChars: number; maxFollowUps: number }>("/chat/status")).data,
    staleTime: 5 * 60_000,
  });
}

/** Not a react-query call on purpose: chat text must never sit in the query cache. */
export async function sendTriage(messages: string[]): Promise<TriageResult> {
  return (await api.post<TriageResult>("/chat/triage", { messages })).data;
}

export function useChatDoctors(params: { specialty: string; city?: string; near?: { latitude: number; longitude: number } } | null) {
  return useQuery({
    queryKey: ["chat-doctors", params?.specialty, params?.city ?? null, params?.near ?? null],
    queryFn: async () => (await api.post<ChatDoctorResult>("/chat/doctors", params)).data,
    enabled: Boolean(params),
    staleTime: 0,
  });
}

/** A fresh key per "Confirm and pay" tap: a double tap or retry of the same tap books once. */
export function newIdempotencyKey(): string {
  // randomUUID needs a secure context (https or localhost); getRandomValues works everywhere.
  if (window.isSecureContext) return `chat-${crypto.randomUUID()}`;
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `chat-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * A rough location (about 1 km) to order doctors by distance, only when the
 * browser already has permission (never prompts) and never for a child's
 * visit. Sent once to our server for ordering; not stored.
 */
export async function roughLocation(visitFor: VisitFor | null): Promise<{ latitude: number; longitude: number } | undefined> {
  if (visitFor === "child") return undefined;
  try {
    const status = await navigator.permissions?.query({ name: "geolocation" as PermissionName });
    if (status?.state !== "granted") return undefined;
    const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, timeout: 4000, maximumAge: 10 * 60_000 }),
    );
    return { latitude: Math.round(pos.coords.latitude * 100) / 100, longitude: Math.round(pos.coords.longitude * 100) / 100 };
  } catch {
    return undefined;
  }
}

/** Where the chat keeps the patient's words if it hands over to normal search: this tab only. */
export const SYMPTOM_NOTE_KEY = "medora.chat.symptomNote";

export const FOLLOW_UP_TEXT: Record<FollowUp, string> = {
  duration: msg("How long have you had this?"),
  body_part: msg("Where in the body is the problem?"),
  who: msg("Who is this visit for: you, a child, a parent or someone else?"),
  age: msg("How old is the patient?"),
  more_detail: msg("Could you describe the main problem in a few more words?"),
};

export const FALLBACK_TEXT: Record<FallbackReason, string> = {
  unclear: msg("I couldn't tell which specialist fits, so a General Physician is a good first step. They can refer you if needed."),
  not_available: msg("We don't have that kind of specialist here yet, so a General Physician can see you first."),
  general_first: msg("A General Physician is a good first step for this."),
};

export const STARTERS = [
  msg("I have a fever and headache"),
  msg("Itchy skin rash"),
  msg("My child has a cough"),
  msg("Knee pain when walking"),
  msg("Toothache"),
];

// Server messages shown through t(failure.message), listed so the Hindi check covers them.
export const SERVER_MESSAGES = [
  msg("You've sent a lot of messages this hour. Please try again later, or search for a doctor directly."),
  msg("The assistant is resting for today. You can still search for a doctor directly."),
  msg("The assistant is not available right now."),
  msg("No doctors are taking bookings right now."),
];
