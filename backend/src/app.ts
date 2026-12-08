import express from "express";
import path from "path";
import fs from "fs";
import cors from "cors";
import { env } from "./lib/env";
import { authRouter, meRouter } from "./routes/auth";
import { patientRouter } from "./routes/patient";
import { doctorsRouter } from "./routes/doctors";
import { appointmentsRouter } from "./routes/appointments";
import { paymentsRouter } from "./routes/payments";
import { qrRouter } from "./routes/qr";
import { queueRouter } from "./routes/queue";
import { doctorSettingsRouter } from "./routes/doctorSettings";
import { adminRouter } from "./routes/admin";
import { waitlistRouter } from "./routes/waitlist";
import { displayRouter } from "./routes/display";
import { analyticsRouter } from "./routes/analytics";
import { chatRouter } from "./routes/chat";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";

export function createApp() {
  const app = express();
  if (env.trustProxy > 0) app.set("trust proxy", env.trustProxy);

  app.use(cors({ origin: env.corsOrigin, credentials: true }));
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as unknown as { rawBody?: string }).rawBody = buf.toString();
      },
    })
  );

  app.get("/health", (_req, res) => res.json({ ok: true, demo: env.demoMode }));

  const api = express.Router();

  api.use("/auth", authRouter);
  api.use("/me", meRouter);
  api.use("/me/patient", patientRouter);
  api.use("/doctors", doctorsRouter);
  api.use("/appointments", appointmentsRouter);
  api.use("/payments", paymentsRouter);
  api.use("/chat", chatRouter); // symptom chatbot (patients); never books by itself
  api.use("/appointments/qr", qrRouter);
  api.use(doctorSettingsRouter); // /doctors/:id/slots, /slots/:id, /doctors/:id, /doctors/:id/earnings
  api.use(queueRouter); // /doctors/:id/queue, /appointments/doctor/:id/call-next, etc.
  api.use(displayRouter); // /display/:token (public TV board), /doctors/:id/display-link
  api.use(waitlistRouter); // /waitlist/..., /doctors/:id/waitlist
  api.use(analyticsRouter); // /admin/analytics, /admin/analytics/export.csv
  api.use(adminRouter); // /clinics, /admin/overview, /admin/audit-log

  app.get("/api/health", (_req, res) => res.json({ ok: true, demo: env.demoMode }));
  app.use("/api", api);

  // Single-service deploys: serve the built frontend, falling back to
  // index.html for client-side routes. API paths stay reachable under /api.
  if (env.frontendDist && fs.existsSync(path.join(env.frontendDist, "index.html"))) {
    const dist = path.resolve(env.frontendDist);
    app.use(express.static(dist, { index: false, maxAge: "1h" }));
    app.get(/^\/(?!api\/|ws$|health$).*/, (req, res, next) => {
      if (!req.accepts("html")) return next();
      res.sendFile(path.join(dist, "index.html"));
    });
  } else {
    app.use(api);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
