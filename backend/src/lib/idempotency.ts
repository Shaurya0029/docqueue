import { redis } from "./redis";
import { HttpError } from "../middleware/errorHandler";

/**
 * Idempotency for a create request (the client sends an `Idempotency-Key`
 * header, one per user action). The first request with a key runs; a repeat
 * (double tap, network retry, replay) gets the first result back instead of
 * creating a second record. A repeat while the first is still running is a
 * 409. The same key with a different request body is a 422. Keys are scoped
 * to the caller, so one account can never replay another's.
 */
const PENDING_TTL_S = 60;
const DONE_TTL_S = 24 * 3600;

type Stored<T> = { state: "pending"; fingerprint: string } | { state: "done"; fingerprint: string; value: T };

export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,100}$/;

export async function withIdempotency<T>(
  scope: string,
  key: string | undefined,
  fingerprint: string,
  run: () => Promise<T>
): Promise<{ value: T; replayed: boolean }> {
  if (key === undefined) return { value: await run(), replayed: false };
  if (!IDEMPOTENCY_KEY_PATTERN.test(key)) throw new HttpError(400, "Invalid Idempotency-Key", "INVALID_IDEMPOTENCY_KEY");

  const k = `idem:${scope}:${key}`;
  const claimed = await redis.set(k, JSON.stringify({ state: "pending", fingerprint } satisfies Stored<T>), "EX", PENDING_TTL_S, "NX");
  if (!claimed) {
    const existing = JSON.parse((await redis.get(k)) ?? "null") as Stored<T> | null;
    if (!existing) return withIdempotency(scope, key, fingerprint, run); // expired between the two calls
    if (existing.fingerprint !== fingerprint) {
      throw new HttpError(422, "This request key was already used for a different request", "IDEMPOTENCY_KEY_REUSED");
    }
    if (existing.state === "pending") throw new HttpError(409, "This request is already being processed", "REQUEST_IN_PROGRESS");
    return { value: existing.value, replayed: true };
  }

  try {
    const value = await run();
    await redis.set(k, JSON.stringify({ state: "done", fingerprint, value } satisfies Stored<T>), "EX", DONE_TTL_S);
    return { value, replayed: false };
  } catch (err) {
    // A failed attempt (slot taken, doctor unavailable) may be retried with the same key.
    await redis.del(k);
    throw err;
  }
}
