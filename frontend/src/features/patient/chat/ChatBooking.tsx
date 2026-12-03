import { useEffect, useRef, useState } from "react";
import type React from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { Icon } from "../../../components/icons";
import { Alert, Avatar, Button, Card, Chip, EmptyState, ErrorState, InfoRow, Skeleton, cx } from "../../../components/ui";
import { api, apiErrorCode, apiErrorMessage } from "../../../lib/api";
import { CheckoutDismissedError, openRazorpayCheckout } from "../../../lib/razorpay";
import { formatDate, formatRupees, formatTime } from "../../../lib/formatters";
import { useT, msg } from "../../../lib/i18n";
import type { Appointment, FamilyMember } from "../../../types/api";
import { useAppointment, useCreateOrder, useFamily, useSimulatePayment } from "../hooks";
import { waitForBooking } from "../payment";
import { WaitlistPanel } from "../Waitlist";
import { NoSlotsPanel } from "../NoSlotsPanel";
import { LeaveNowCard } from "../LeaveNowCard";
import { newIdempotencyKey, useChatDoctors, type ChatDoctor, type ChatDoctorResult, type ChatSlot, type VisitFor } from "./chatApi";

type Step = "doctor" | "slot" | "who" | "summary" | "done";

const RANK_TEXT: Record<ChatDoctorResult["rankedBy"][number], string> = {
  specialty: msg("specialty"),
  soonest: msg("soonest free day"),
  distance: msg("distance"),
  fee: msg("fee"),
};

const RELATIONSHIP_FOR: Partial<Record<VisitFor, FamilyMember["relationship"]>> = { child: "CHILD", parent: "PARENT", spouse: "SPOUSE" };

/**
 * The booking half of the chat: every choice is a tap on a real UI control,
 * and only "Confirm and pay" calls the booking endpoint. The model's output
 * never reaches this component except as the specialty to search for.
 */
export function ChatBooking({
  specialty,
  visitFor,
  city,
  near,
  onShowAllLocations,
}: {
  specialty: string;
  visitFor: VisitFor | null;
  city?: string;
  near?: { latitude: number; longitude: number };
  onShowAllLocations: () => void;
}) {
  const t = useT();
  const doctors = useChatDoctors({ specialty, city, near });
  const { data: family } = useFamily();
  const [step, setStep] = useState<Step>("doctor");
  const [doctorId, setDoctorId] = useState<string | null>(null);
  const [slot, setSlot] = useState<ChatSlot | null>(null);
  /** null = the account holder; otherwise a family member's patient id. */
  const [forId, setForId] = useState<string | null>(null);
  const [slotTaken, setSlotTaken] = useState(false);
  const [appointmentId, setAppointmentId] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const doctor = doctors.data?.doctors.find((d) => d.id === doctorId) ?? null;

  // Move keyboard and screen-reader focus to each new step's heading.
  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  const go = (next: Step) => setStep(next);

  if (doctors.isLoading) {
    return (
      <div className="space-y-2" aria-busy="true" aria-label={t("Finding doctors…")}>
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    );
  }
  if (doctors.isError || !doctors.data) return <ErrorState message={t("Could not load doctors")} onRetry={() => doctors.refetch()} />;
  const result = doctors.data;

  /* ───────── 1. Choose a doctor ───────── */
  if (step === "doctor") {
    if (result.doctors.length === 0) {
      return (
        <section className="space-y-3" aria-labelledby="chat-doctors-heading">
          <h2 id="chat-doctors-heading" ref={headingRef} tabIndex={-1} className="text-base font-extrabold outline-none">
            {t("No {specialty} has open slots right now", { specialty: t(result.specialty) })}
          </h2>
          {result.fullyBooked.length > 0 ? (
            result.fullyBooked.map((d) => (
              <Card key={d.id} className="space-y-3 p-4">
                <p className="font-bold text-ink">
                  {d.fullName} <span className="text-sm font-semibold text-muted">· {d.clinic.name}</span>
                </p>
                <WaitlistPanel doctorId={d.id} />
                <NoSlotsPanel doctorId={d.id} doctorName={d.fullName} />
              </Card>
            ))
          ) : (
            <EmptyState
              icon="search"
              title={result.city ? t("No {specialty} near {city} yet", { specialty: t(result.specialty), city: result.city }) : t("No {specialty} is taking bookings yet", { specialty: t(result.specialty) })}
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  {result.city && (
                    <Button size="sm" icon="grid" onClick={onShowAllLocations}>
                      {t("Show all locations")}
                    </Button>
                  )}
                  <Link to="/patient">
                    <Button size="sm" variant="secondary" icon="search" tabIndex={-1}>
                      {t("Search all doctors")}
                    </Button>
                  </Link>
                </div>
              }
            />
          )}
        </section>
      );
    }
    const why = t("Why these doctors: verified {specialty} doctors {where} with open slots, ordered by {factors}.", {
      specialty: t(result.specialty),
      where: result.city ? t("near {city}", { city: result.city }) : t("in all locations"),
      factors: result.rankedBy.map((f) => t(RANK_TEXT[f])).join(", "),
    });
    return (
      <section className="space-y-3" aria-labelledby="chat-doctors-heading">
        <h2 id="chat-doctors-heading" ref={headingRef} tabIndex={-1} className="text-base font-extrabold outline-none">
          {t("Doctors you can book")}
        </h2>
        <p className="text-sm text-muted" data-testid="why-doctors">{why}</p>
        <ul className="grid gap-2.5 lg:grid-cols-2 2xl:grid-cols-3">
          {result.doctors.map((d) => (
            <li key={d.id}>
              <DoctorCard
                doctor={d}
                onChoose={() => {
                  setDoctorId(d.id);
                  setSlot(null);
                  setSlotTaken(false);
                  go("slot");
                }}
              />
            </li>
          ))}
        </ul>
      </section>
    );
  }

  /* ───────── 2. Choose a time ───────── */
  if (step === "slot") {
    if (!doctor || doctor.slots.length === 0) {
      return (
        <section className="space-y-3">
          <Back onClick={() => go("doctor")} label={t("Choose another doctor")} />
          <StepHeading headingRef={headingRef}>{t("No free times left with this doctor")}</StepHeading>
          {doctorId && <WaitlistPanel doctorId={doctorId} />}
          {doctorId && <NoSlotsPanel doctorId={doctorId} doctorName={doctor?.fullName ?? t("This doctor")} />}
        </section>
      );
    }
    return (
      <section className="space-y-3">
        <Back onClick={() => go("doctor")} label={t("Choose another doctor")} />
        <StepHeading headingRef={headingRef}>{t("Choose a time with {name}", { name: doctor.fullName })}</StepHeading>
        <Alert tone="warning">{slotTaken ? t("Sorry, someone just booked that time. Here are the next free times.") : null}</Alert>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label={t("Free times")}>
          {doctor.slots.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={slot?.id === s.id}
              onClick={() => {
                setSlot(s);
                setSlotTaken(false);
                go("who");
              }}
              className={cx(
                "min-h-[48px] rounded-xl px-2 py-2 text-sm font-bold ring-1 transition",
                slot?.id === s.id ? "bg-brand-600 text-white ring-brand-600" : "bg-surface text-ink ring-slate-200 hover:ring-brand-300",
              )}
            >
              <span className="block text-[11px] font-semibold opacity-80">{formatDate(s.startsAt)}</span>
              {formatTime(s.startsAt)}
            </button>
          ))}
        </div>
        <Link to={`/patient/doctor/${doctor.id}`} className="inline-block text-sm font-semibold text-brand-600 hover:underline">
          {t("See all times for this doctor")}
        </Link>
        {slotTaken && <WaitlistPanel doctorId={doctor.id} />}
      </section>
    );
  }

  /* ───────── 3. Who is it for ───────── */
  if (step === "who") {
    const hint = visitFor ? RELATIONSHIP_FOR[visitFor] : undefined;
    const members = [...(family ?? [])].sort((a, b) => Number(b.relationship === hint) - Number(a.relationship === hint));
    return (
      <section className="space-y-3">
        <Back onClick={() => go("slot")} label={t("Change time")} />
        <StepHeading headingRef={headingRef}>{t("Who is this visit for?")}</StepHeading>
        <fieldset className="min-w-0">
          <legend className="sr-only">{t("Who is this visit for?")}</legend>
          <div className="flex flex-wrap gap-2">
            <Chip label={t("Myself")} active={forId === null} onClick={() => setForId(null)} />
            {members.map((m) => (
              <Chip key={m.id} label={m.fullName} active={forId === m.id} onClick={() => setForId(m.id)} />
            ))}
            <Link
              to="/patient/family"
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-dashed border-brand-300 px-3 py-2 text-sm font-semibold text-brand-600 hover:bg-brand-50"
            >
              <Icon name="users" className="h-4 w-4" /> {t("Add family")}
            </Link>
          </div>
        </fieldset>
        <Button iconRight="arrowRight" className="w-full sm:w-auto" onClick={() => go("summary")}>
          {t("Continue")}
        </Button>
      </section>
    );
  }

  /* ───────── 4. Summary, confirm and pay ───────── */
  if (step === "summary" && doctor && slot) {
    const member = family?.find((m) => m.id === forId) ?? null;
    return (
      <Summary
        doctor={doctor}
        slot={slot}
        member={member}
        headingRef={headingRef}
        onBack={(to) => go(to)}
        onSlotTaken={async () => {
          setSlotTaken(true);
          setSlot(null);
          await doctors.refetch();
          go("slot");
        }}
        onBooked={(id) => {
          setAppointmentId(id);
          go("done");
        }}
      />
    );
  }

  /* ───────── 5. Ticket ───────── */
  if (step === "done" && appointmentId) return <ChatTicket appointmentId={appointmentId} headingRef={headingRef} />;

  return null;
}

function StepHeading({ headingRef, children }: { headingRef: React.RefObject<HTMLHeadingElement | null>; children: React.ReactNode }) {
  return (
    <h2 ref={headingRef} tabIndex={-1} className="text-base font-extrabold text-ink outline-none">
      {children}
    </h2>
  );
}

function Back({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-brand-700">
      <Icon name="chevronLeft" className="h-4 w-4" /> {label}
    </button>
  );
}

function DoctorCard({ doctor, onChoose }: { doctor: ChatDoctor; onChoose: () => void }) {
  const t = useT();
  const next = doctor.slots[0];
  return (
    <button
      type="button"
      onClick={onChoose}
      className="w-full rounded-2xl border border-slate-200/70 bg-surface p-3.5 text-left shadow-soft transition hover:border-brand-200 hover:shadow-lift focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
      aria-label={t("Choose {name}, {specialty}, {fee}, next free {time}", {
        name: doctor.fullName,
        specialty: t(doctor.specialization),
        fee: formatRupees(doctor.consultationFee),
        time: `${formatDate(next.startsAt)} ${formatTime(next.startsAt)}`,
      })}
    >
      <div className="flex items-start gap-3">
        <Avatar name={doctor.fullName} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="flex min-w-0 items-center gap-1 font-bold text-ink">
              <span className="truncate">{doctor.fullName}</span>
              <Icon name="verified" className="h-4 w-4 shrink-0 text-brand-500" aria-hidden="true" />
            </p>
            <p className="shrink-0 font-extrabold text-ink">{formatRupees(doctor.consultationFee)}</p>
          </div>
          <p className="text-sm font-semibold text-brand-600">{t(doctor.specialization)}</p>
          <p className="mt-1 flex items-start gap-1 text-xs text-muted">
            <Icon name="pin" className="mt-px h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0">
              {doctor.clinic.name}
              {doctor.distanceKm !== null && ` · ${t("{km} km", { km: doctor.distanceKm })}`}
            </span>
          </p>
          <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-success-soft px-2.5 py-1 text-[11px] font-bold text-success">
            <Icon name="clock" className="h-3 w-3" />
            {t("Next free: {date}, {time}", { date: formatDate(next.startsAt), time: formatTime(next.startsAt) })}
          </p>
        </div>
      </div>
    </button>
  );
}

function Summary({
  doctor,
  slot,
  member,
  headingRef,
  onBack,
  onSlotTaken,
  onBooked,
}: {
  doctor: ChatDoctor;
  slot: ChatSlot;
  member: FamilyMember | null;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onBack: (to: Step) => void;
  onSlotTaken: () => void;
  onBooked: (appointmentId: string) => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const createOrder = useCreateOrder();
  const simulatePayment = useSimulatePayment();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // One key per confirmation: a double tap or a retry after a dropped response books once.
  const keyRef = useRef(newIdempotencyKey());
  const heldRef = useRef<string | null>(null);

  async function confirmAndPay() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      let appointmentId = heldRef.current;
      if (!appointmentId) {
        setStatus(t("Holding your slot…"));
        const res = await api.post<{ appointment: Appointment }>(
          "/appointments/book",
          { slotId: slot.id, patientId: member?.id, source: "chat" },
          { headers: { "Idempotency-Key": keyRef.current } },
        );
        appointmentId = res.data.appointment.id;
        heldRef.current = appointmentId;
      }
      setStatus(t("Opening payment…"));
      const order = await createOrder.mutateAsync(appointmentId);
      if (order.mode === "stub") await simulatePayment.mutateAsync(appointmentId);
      else await openRazorpayCheckout({ keyId: order.keyId, orderId: order.orderId, amount: order.amount, description: doctor.fullName });
      setStatus(t("Confirming your payment…"));
      const final = await waitForBooking(appointmentId);
      await queryClient.invalidateQueries({ queryKey: ["my-appointments"] });
      if (final === "BOOKED") onBooked(appointmentId);
      else if (final === "PENDING_PAYMENT") setError(t("Payment received, but confirmation is taking longer than usual. Check My appointments in a minute."));
      else setError(t("This slot is no longer available. If you were charged, the full amount is refunded automatically."));
    } catch (err) {
      if (err instanceof CheckoutDismissedError) {
        setError(t("Payment cancelled. Your slot is held for a few minutes: tap Confirm and pay to try again."));
      } else if (apiErrorCode(err) === "SLOT_TAKEN") {
        onSlotTaken();
      } else if (apiErrorCode(err) === "REQUEST_IN_PROGRESS") {
        setError(t("Still working on your last tap. Please wait a moment."));
      } else {
        setError(err instanceof Error && !("isAxiosError" in err) ? err.message : apiErrorMessage(err));
      }
    } finally {
      setBusy(false);
      setStatus(null);
    }
  }

  return (
    <section className="space-y-3" data-testid="booking-summary">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <button type="button" disabled={busy} onClick={() => onBack("who")} className="inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-brand-700 disabled:opacity-50">
          <Icon name="chevronLeft" className="h-4 w-4" /> {t("Change patient")}
        </button>
        <button type="button" disabled={busy} onClick={() => onBack("slot")} className="text-sm font-semibold text-muted hover:text-brand-700 disabled:opacity-50">
          {t("Change time")}
        </button>
        <button type="button" disabled={busy} onClick={() => onBack("doctor")} className="text-sm font-semibold text-muted hover:text-brand-700 disabled:opacity-50">
          {t("Change doctor")}
        </button>
      </div>
      <Card className="space-y-4 !border-brand-200 p-4 sm:p-5">
        <h2 ref={headingRef} tabIndex={-1} className="text-base font-extrabold text-ink outline-none">
          {t("Check your booking")}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <InfoRow icon="stethoscope" label={t("Doctor")} value={`${doctor.fullName} · ${t(doctor.specialization)}`} />
          <InfoRow icon="pin" label={t("Clinic")} value={doctor.clinic.address ? `${doctor.clinic.name}, ${doctor.clinic.address}` : doctor.clinic.name} />
          <InfoRow icon="calendar" label={t("Date")} value={formatDate(slot.startsAt)} />
          <InfoRow icon="clock" label={t("Time")} value={formatTime(slot.startsAt)} />
          <InfoRow icon="user" label={t("Patient")} value={member ? member.fullName : t("You")} />
          <InfoRow icon="rupee" label={t("Consultation fee")} value={formatRupees(doctor.consultationFee)} />
        </div>
        <p className="flex items-start gap-2 rounded-xl bg-success-soft px-3 py-2.5 text-xs font-medium text-success">
          <Icon name="shield" className="mt-0.5 h-4 w-4 shrink-0" />
          {t("Full refund if cancelled 2+ hours before your slot. No refund after that.")}
        </p>
        <p className="text-xs text-muted">{t("Your slot is held for 10 minutes while you pay. The booking is confirmed only when the payment is received.")}</p>
        <Alert>{error}</Alert>
        <Button size="lg" icon="card" className="w-full" loading={busy} onClick={() => void confirmAndPay()}>
          {status ?? t("Confirm and pay {amount}", { amount: formatRupees(doctor.consultationFee) })}
        </Button>
        <p className="sr-only" role="status" aria-live="polite">
          {status ?? ""}
        </p>
      </Card>
    </section>
  );
}

function ChatTicket({ appointmentId, headingRef }: { appointmentId: string; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  const t = useT();
  const { data: appointment, isLoading, isError, refetch } = useAppointment(appointmentId);
  if (isLoading) return <Skeleton className="h-64" />;
  if (isError || !appointment) return <ErrorState message={t("Could not load this booking")} onRetry={() => refetch()} />;
  const forMember = appointment.patient?.accountHolderId ? appointment.patient.fullName : null;
  return (
    <section className="space-y-3" data-testid="chat-ticket">
      <Card className="space-y-3 p-5 text-center">
        <h2 ref={headingRef} tabIndex={-1} className="flex items-center justify-center gap-2 text-lg font-extrabold text-success outline-none">
          <Icon name="check" className="h-5 w-5" /> {t("Booked! Here is your ticket")}
        </h2>
        <p className="text-sm text-muted">
          {appointment.doctor?.fullName} · {appointment.slot && `${formatDate(appointment.slot.startsAt)}, ${formatTime(appointment.slot.startsAt)}`}
        </p>
        {appointment.queueToken !== null && <p className="text-3xl font-extrabold text-ink">{t("Token {n}", { n: appointment.queueToken })}</p>}
        <div className="mx-auto w-fit rounded-2xl bg-white p-3">
          <QRCodeSVG value={appointment.qrToken?.token ?? ""} size={168} fgColor="#0f172a" role="img" aria-label={t("Check-in QR code")} />
        </div>
        {appointment.qrToken?.shortCode && (
          <p className="text-sm text-muted">
            {t("Desk code")}{" "}
            <span className="font-mono font-bold tracking-widest text-ink">
              {appointment.qrToken.shortCode.slice(0, 4)}-{appointment.qrToken.shortCode.slice(4)}
            </span>
          </p>
        )}
        <Link to={`/patient/ticket/${appointment.id}`} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-600 hover:underline">
          {t("Open live ticket")} <Icon name="arrowRight" className="h-4 w-4" />
        </Link>
      </Card>
      {appointment.leaveAlert && <LeaveNowCard appointmentId={appointment.id} state={appointment.leaveAlert} patientName={forMember} />}
    </section>
  );
}
