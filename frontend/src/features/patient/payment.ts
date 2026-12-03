import { api } from "../../lib/api";
import type { Appointment } from "../../types/api";

/** Matches the backend's releaseExpiredHolds job. */
export const HOLD_MS = 10 * 60 * 1000;

/**
 * The booking is confirmed by the gateway's webhook, not by the browser, so
 * after paying we wait for the server to report the appointment as BOOKED.
 */
export async function waitForBooking(appointmentId: string, timeoutMs = 60_000): Promise<Appointment["status"]> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await api.get<{ appointment: Appointment }>(`/appointments/${appointmentId}`);
    const status = res.data.appointment.status;
    if (status !== "PENDING_PAYMENT" || Date.now() > deadline) return status;
    await new Promise((r) => setTimeout(r, 1500));
  }
}
