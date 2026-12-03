import { redis } from "../redis";
import { todayKey } from "../dates";

/**
 * Chatbot aggregates: plain counters per IST day, with no patient
 * identifiers and no chat text. This is the only thing the chatbot records.
 */
const RETENTION_SECONDS = 400 * 24 * 3600;
const key = (date: string) => `chatbot:stats:${date}`;

export type ChatStat =
  | `specialty:${string}`
  | `urgency:${string}`
  | `emergency:${string}`
  | "booking:started"
  | "booking:completed"
  | "limit:rate"
  | "limit:budget"
  | "model:error"
  | "model:malformed";

export async function countChatStat(field: ChatStat): Promise<void> {
  try {
    const k = key(todayKey());
    await redis.multi().hincrby(k, field, 1).expire(k, RETENTION_SECONDS).exec();
  } catch {
    // Counting must never break the conversation.
  }
}

export async function chatStats(date = todayKey()): Promise<Record<string, number>> {
  const raw = await redis.hgetall(key(date));
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Number(v)]));
}

/**
 * Booking completions: a booking started from the chat is remembered (by
 * appointment id only, for 2 hours) so the payment webhook can count it as
 * completed. The marker holds no patient data and is deleted on use.
 */
const markerKey = (appointmentId: string) => `chatbot:booking:${appointmentId}`;

export async function markChatBooking(appointmentId: string): Promise<void> {
  try {
    await redis.set(markerKey(appointmentId), "1", "EX", 2 * 3600);
    await countChatStat("booking:started");
  } catch {
    /* best effort */
  }
}

export async function countChatBookingCompleted(appointmentId: string): Promise<void> {
  try {
    if ((await redis.del(markerKey(appointmentId))) === 1) await countChatStat("booking:completed");
  } catch {
    /* best effort */
  }
}
