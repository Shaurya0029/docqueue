import { Router } from "express";
import { z } from "zod";
import { asyncHandler, HttpError } from "../middleware/errorHandler";
import { requireAuth, requireRole } from "../middleware/auth";
import { env } from "../lib/env";
import { MAX_FOLLOW_UPS, MAX_MESSAGES, triageTurn } from "../lib/chatbot";
import { chatDoctorSearch } from "../lib/chatbot/doctorSearch";

/**
 * Symptom chatbot. Patients only. Nothing here books, pays, cancels or reads
 * appointments: booking happens only when the patient taps "Confirm and
 * pay", which calls the normal POST /appointments/book.
 *
 * Chat text arrives in the request body, is used in memory for this one
 * request, and is never stored or logged (the error handler logs only the
 * error's kind for /chat routes).
 */
export const chatRouter = Router();

chatRouter.use(requireAuth, requireRole("PATIENT"));

function assertEnabled() {
  if (!env.chatbotEnabled) throw new HttpError(404, "The assistant is not available", "CHAT_DISABLED");
}

chatRouter.get("/status", (_req, res) => {
  res.json({ enabled: env.chatbotEnabled, maxMessageChars: env.chatbotMaxMessageChars, maxFollowUps: MAX_FOLLOW_UPS });
});

const triageSchema = z
  .object({
    /** The patient's own messages, oldest first. The bot's replies are ours and never sent back. */
    messages: z.array(z.string()).min(1).max(MAX_MESSAGES),
  })
  .strict();

chatRouter.post(
  "/triage",
  asyncHandler(async (req, res) => {
    assertEnabled();
    const parsed = triageSchema.safeParse(req.body);
    // Never echo the body back in validation details: it is chat text.
    if (!parsed.success) throw new HttpError(400, "Send between 1 and 6 messages", "CHAT_BAD_REQUEST");
    const messages = parsed.data.messages.map((m) => m.trim());
    if (messages.some((m) => m.length === 0)) throw new HttpError(400, "Type a message first", "CHAT_EMPTY_MESSAGE");
    if (messages.some((m) => m.length > env.chatbotMaxMessageChars)) {
      throw new HttpError(400, `Please keep each message under ${env.chatbotMaxMessageChars} characters`, "CHAT_MESSAGE_TOO_LONG");
    }
    res.json(await triageTurn({ profileId: req.auth!.profileId, messages }));
  })
);

const doctorsSchema = z
  .object({
    specialty: z.string().min(1).max(80),
    city: z.string().max(60).optional(),
    /** A rough location (2 decimal places, about 1 km) used only to order by distance; never stored or logged. */
    near: z
      .object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) })
      .strict()
      .optional(),
  })
  .strict();

chatRouter.post(
  "/doctors",
  asyncHandler(async (req, res) => {
    assertEnabled();
    const body = doctorsSchema.parse(req.body);
    const near = body.near && {
      latitude: Math.round(body.near.latitude * 100) / 100,
      longitude: Math.round(body.near.longitude * 100) / 100,
    };
    res.json(await chatDoctorSearch({ specialty: body.specialty, city: body.city, near }));
  })
);
