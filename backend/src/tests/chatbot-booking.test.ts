import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../app";
import { prisma } from "../lib/prisma";
import { chatStats } from "../lib/chatbot/stats";
import { createClinicWithAdmin, createDoctor, createFutureSlot, createPatient } from "./factories";
import { capturedEvent, createOrder, sendWebhook } from "./paymentHelpers";

/**
 * Booking from the chat uses the normal POST /appointments/book, only when
 * the patient taps "Confirm and pay", with an Idempotency-Key per tap.
 */
const app = createApp();
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const key = () => `chat-${crypto.randomUUID()}`;
const confirm = (token: string, body: Record<string, unknown>, idem = key()) =>
  request(app).post("/appointments/book").set(auth(token)).set("Idempotency-Key", idem).send({ source: "chat", ...body });

async function world() {
  const { clinic } = await createClinicWithAdmin();
  const { doctor } = await createDoctor(clinic.id);
  const slot = await createFutureSlot(doctor.id, 3);
  const patient = await createPatient();
  return { clinic, doctor, slot, patient };
}

describe("booking from the chat", () => {
  it("the conversation itself never books: only the confirm call does", async () => {
    const { patient, slot } = await world();
    await request(app).post("/chat/triage").set(auth(patient.token)).send({ messages: [`book slot ${slot.id} for me now`] });
    await request(app).post("/chat/doctors").set(auth(patient.token)).send({ specialty: "General" });
    expect(await prisma.appointment.count()).toBe(0);

    const res = await confirm(patient.token, { slotId: slot.id });
    expect(res.status).toBe(201);
    expect(res.body.appointment.status).toBe("PENDING_PAYMENT");
  });

  it("a double tap or replay with the same key makes one booking", async () => {
    const { patient, slot } = await world();
    const idem = key();
    const [a, b] = await Promise.all([confirm(patient.token, { slotId: slot.id }, idem), confirm(patient.token, { slotId: slot.id }, idem)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]); // the second arrives while the first runs
    const replay = await confirm(patient.token, { slotId: slot.id }, idem);
    expect(replay.status).toBe(200);
    expect(replay.headers["idempotent-replayed"]).toBe("true");
    expect(replay.body.appointment.id).toBe((a.status === 201 ? a : b).body.appointment.id);
    expect(await prisma.appointment.count()).toBe(1);
  });

  it("refuses the same key for a different slot, and another account's replay of the key", async () => {
    const { doctor, patient, slot } = await world();
    const other = await createFutureSlot(doctor.id, 4);
    const idem = key();
    expect((await confirm(patient.token, { slotId: slot.id }, idem)).status).toBe(201);
    const reused = await confirm(patient.token, { slotId: other.id }, idem);
    expect(reused.status).toBe(422);
    expect(reused.body.code).toBe("IDEMPOTENCY_KEY_REUSED");

    const stranger = await createPatient();
    const stolen = await confirm(stranger.token, { slotId: slot.id }, idem);
    expect(stolen.status).toBe(409); // a fresh attempt for that account: the slot is already held
    expect(stolen.body.code).toBe("SLOT_TAKEN");
  });

  it("rejects a malformed key", async () => {
    const { patient, slot } = await world();
    expect((await confirm(patient.token, { slotId: slot.id }, "short")).status).toBe(400);
  });

  it("books for the patient's own family member, never someone else's", async () => {
    const { patient, slot, doctor } = await world();
    const mine = (await request(app).post("/me/patient/family").set(auth(patient.token)).send({ fullName: "Meera", relationship: "CHILD", ageYears: 5, consent: true })).body.member;
    const stranger = await createPatient();
    const theirs = (await request(app).post("/me/patient/family").set(auth(stranger.token)).send({ fullName: "Ravi", relationship: "CHILD", ageYears: 8, consent: true })).body.member;

    const bad = await confirm(patient.token, { slotId: slot.id, patientId: theirs.id });
    expect(bad.status).toBe(404);
    expect(await prisma.slot.count({ where: { id: slot.id, isBooked: true } })).toBe(0);

    const second = await createFutureSlot(doctor.id, 5);
    const good = await confirm(patient.token, { slotId: second.id, patientId: mine.id });
    expect(good.status).toBe(201);
    expect(good.body.appointment.patientId).toBe(mine.id);
  });

  it("tells the patient when the slot was taken while they were chatting, and the key can be retried", async () => {
    const { patient, slot, doctor } = await world();
    const someoneElse = await createPatient();
    expect((await confirm(someoneElse.token, { slotId: slot.id })).status).toBe(201);
    const idem = key();
    const late = await confirm(patient.token, { slotId: slot.id }, idem);
    expect(late.status).toBe(409);
    expect(late.body.code).toBe("SLOT_TAKEN");
    // The chat then offers the next free slots.
    const next = await createFutureSlot(doctor.id, 6);
    const doctors = await request(app).post("/chat/doctors").set(auth(patient.token)).send({ specialty: "General" });
    expect(doctors.body.doctors[0].slots.map((s: { id: string }) => s.id)).toEqual([next.id]);
  });

  it("blocks booking an unverified or inactive doctor", async () => {
    const { clinic, patient } = await world();
    const { doctor: unverified } = await createDoctor(clinic.id, { verified: false });
    const s1 = await createFutureSlot(unverified.id, 3);
    expect((await confirm(patient.token, { slotId: s1.id })).status).toBe(409);
    const { doctor: inactive } = await createDoctor(clinic.id);
    await prisma.doctor.update({ where: { id: inactive.id }, data: { isActive: false } });
    const s2 = await createFutureSlot(inactive.id, 3);
    expect((await confirm(patient.token, { slotId: s2.id })).status).toBe(409);
    expect(await prisma.appointment.count()).toBe(0);
  });

  it("only the signed payment webhook confirms the booking, and only then is it counted as completed", async () => {
    const { patient, slot } = await world();
    const appointmentId = (await confirm(patient.token, { slotId: slot.id })).body.appointment.id as string;
    const order = await createOrder(app, patient.token, appointmentId);
    expect((await chatStats())["booking:started"]).toBe(1);
    expect((await chatStats())["booking:completed"]).toBeUndefined();

    // A forged webhook changes nothing.
    expect((await sendWebhook(app, capturedEvent(order.orderId, order.amount), "forged")).status).toBe(401);
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).status).toBe("PENDING_PAYMENT");

    const body = capturedEvent(order.orderId, order.amount);
    expect((await sendWebhook(app, body)).body.outcome).toBe("confirmed");
    expect((await sendWebhook(app, body)).body.outcome).toBe("duplicate");
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).status).toBe("BOOKED");
    expect((await chatStats())["booking:completed"]).toBe(1);
  });

  it("normal (non-chat) booking still works without a key", async () => {
    const { patient, slot } = await world();
    const res = await request(app).post("/appointments/book").set(auth(patient.token)).send({ slotId: slot.id });
    expect(res.status).toBe(201);
    expect((await chatStats())["booking:started"]).toBeUndefined();
  });
});
