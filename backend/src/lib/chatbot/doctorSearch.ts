import { prisma } from "../prisma";
import { BOOKABLE_DOCTOR } from "../bookable";
import { cityAliases } from "../cityAliases";
import { toDateKey } from "../dates";
import { distanceKm, type Point } from "../travel";
import { HttpError } from "../../middleware/errorHandler";
import { bookableSpecialties } from "./index";
import { GENERAL_PHYSICIAN } from "./output";

/**
 * Doctors for the specialty the chat recommended. Entirely server side and
 * deterministic: the model has no say in who is shown or in what order.
 *
 * Only verified, active doctors of that specialty, at the patient's chosen
 * city, with open slots. Ranked by specialty fit, then the soonest day with
 * a free slot, then distance (only when the browser sent a rough location),
 * then fee. Nobody is labelled "best".
 */
export const MAX_DOCTORS = 5;
const SLOTS_PER_DOCTOR = 6;

export interface ChatDoctor {
  id: string;
  fullName: string;
  specialization: string;
  consultationFee: number;
  clinic: { id: string; name: string; address: string | null };
  distanceKm: number | null;
  slots: { id: string; startsAt: Date; endsAt: Date; slotDate: string }[];
}

export interface ChatDoctorResult {
  specialty: string;
  city: string | null;
  doctors: ChatDoctor[];
  /** Same specialty and city, no open slots: offer "Notify me" and the waitlist. */
  fullyBooked: { id: string; fullName: string; specialization: string; clinic: { name: string } }[];
  /** The factors actually used to order the list, for the "why these doctors" line. */
  rankedBy: ("specialty" | "soonest" | "distance" | "fee")[];
}

export async function chatDoctorSearch(params: { specialty: string; city?: string; near?: Point }): Promise<ChatDoctorResult> {
  const specialties = await bookableSpecialties();
  const specialty = specialties.find((s) => s.toLowerCase() === params.specialty.trim().toLowerCase());
  if (!specialty) throw new HttpError(400, "Unknown specialty", "UNKNOWN_SPECIALTY");

  const now = new Date();
  const city = params.city?.trim() || null;
  const doctors = await prisma.doctor.findMany({
    where: {
      ...BOOKABLE_DOCTOR,
      specialization: { equals: specialty, mode: "insensitive" },
      clinic: city ? { OR: cityAliases(city).map((c) => ({ address: { contains: c, mode: "insensitive" as const } })) } : undefined,
    },
    include: {
      clinic: true,
      slots: { where: { isBooked: false, startsAt: { gt: now } }, orderBy: { startsAt: "asc" }, take: SLOTS_PER_DOCTOR },
    },
  });

  const withSlots = doctors.filter((d) => d.slots.length > 0);
  const fit = (s: string) => (s.toLowerCase() === specialty.toLowerCase() ? 1 : s.toLowerCase() === GENERAL_PHYSICIAN.toLowerCase() ? 0.5 : 0);
  const ranked = withSlots
    .map((d) => {
      const hasCoords = params.near && d.clinic.latitude != null && d.clinic.longitude != null;
      return {
        d,
        fit: fit(d.specialization),
        soonestDay: toDateKey(d.slots[0].startsAt),
        distance: hasCoords ? distanceKm(params.near!, { latitude: d.clinic.latitude!, longitude: d.clinic.longitude! }) : null,
      };
    })
    .sort(
      (a, b) =>
        b.fit - a.fit ||
        a.soonestDay.localeCompare(b.soonestDay) ||
        (a.distance ?? Infinity) - (b.distance ?? Infinity) ||
        a.d.consultationFee - b.d.consultationFee ||
        a.d.slots[0].startsAt.getTime() - b.d.slots[0].startsAt.getTime()
    )
    .slice(0, MAX_DOCTORS);

  const usedDistance = ranked.some((r) => r.distance !== null);
  return {
    specialty,
    city,
    doctors: ranked.map(({ d, distance }) => ({
      id: d.id,
      fullName: d.fullName,
      specialization: d.specialization,
      consultationFee: d.consultationFee,
      clinic: { id: d.clinic.id, name: d.clinic.name, address: d.clinic.address },
      distanceKm: distance === null ? null : Math.round(distance * 10) / 10,
      slots: d.slots.map((s) => ({ id: s.id, startsAt: s.startsAt, endsAt: s.endsAt, slotDate: s.slotDate })),
    })),
    fullyBooked: doctors
      .filter((d) => d.slots.length === 0)
      .slice(0, 3)
      .map((d) => ({ id: d.id, fullName: d.fullName, specialization: d.specialization, clinic: { name: d.clinic.name } })),
    rankedBy: ["specialty", "soonest", ...(usedDistance ? (["distance"] as const) : []), "fee"],
  };
}
