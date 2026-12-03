import { redis } from "../redis";
import { env } from "../env";
import { todayKey } from "../dates";
import { HttpError } from "../../middleware/errorHandler";
import { countChatStat } from "./stats";

/**
 * Per-patient message limit (a fixed one-hour window) and a daily spending
 * cap shared by everyone. Both live in Redis so they hold across API
 * instances. The counters hold a profile id or a date, never chat text.
 */
export async function takeMessageAllowance(profileId: string): Promise<void> {
  const hour = Math.floor(Date.now() / 3_600_000);
  const k = `chatbot:rate:${profileId}:${hour}`;
  const [[, count]] = (await redis.multi().incr(k).expire(k, 3600).exec()) as [[null, number], unknown];
  if (count > env.chatbotMessagesPerHour) {
    await countChatStat("limit:rate");
    throw new HttpError(429, "You've sent a lot of messages this hour. Please try again later, or search for a doctor directly.", "CHAT_RATE_LIMIT");
  }
}

/** Reserves the estimated cost of one model call; refuses when today's cap would be exceeded. */
export async function reserveSpend(costPaise: number): Promise<void> {
  const k = `chatbot:spend:${todayKey()}`;
  const [[, total]] = (await redis.multi().incrby(k, costPaise).expire(k, 2 * 24 * 3600).exec()) as [[null, number], unknown];
  if (total > env.chatbotDailyBudgetPaise) {
    await redis.decrby(k, costPaise);
    await countChatStat("limit:budget");
    throw new HttpError(503, "The assistant is resting for today. You can still search for a doctor directly.", "CHAT_BUDGET_REACHED");
  }
}
