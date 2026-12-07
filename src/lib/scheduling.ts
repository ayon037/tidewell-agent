import { getOrderData } from "./orders";
import { listBookings } from "./store";
import {
  ApplianceCategory,
  MAX_JOBS_PER_TECH_PER_WINDOW,
  TECHNICIANS,
  TODAY,
  WindowId,
  WINDOWS,
  Zone,
  addDays,
  isVisitDay,
  weekday,
  windowsForDate,
} from "./policy";

/** Jobs a technician already has in a window: existing scheduled orders plus bookings made by the agent. */
export function jobsInWindow(tech: string, date: string, window: WindowId): number {
  const fromOrders = getOrderData().orders.filter(
    (o) => o.status === "scheduled" && o.technician === tech && o.scheduledDate === date && o.window === window,
  ).length;
  const fromBookings = listBookings().filter((b) => b.technician === tech && b.date === date && b.window === window).length;
  return fromOrders + fromBookings;
}

/** Pick the eligible technician with the most free capacity, or null if the window is full. */
export function pickTechnician(zone: Zone, category: ApplianceCategory, date: string, window: WindowId): string | null {
  const eligible = TECHNICIANS.filter(
    (t) => t.zones.includes(zone) && t.categories.includes(category) && t.days.includes(weekday(date)),
  )
    .map((t) => ({ name: t.name, load: jobsInWindow(t.name, date, window) }))
    .filter((t) => t.load < MAX_JOBS_PER_TECH_PER_WINDOW)
    .sort((a, b) => a.load - b.load);
  return eligible[0]?.name ?? null;
}

export interface Slot {
  date: string;
  weekday: string;
  window: WindowId;
  time: string;
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Next open slots, starting tomorrow. Same-day visits are never offered (they need the office). */
export function findSlots(zone: Zone, category: ApplianceCategory, fromDate?: string, count = 6): Slot[] {
  const earliest = addDays(TODAY, 1);
  let date = fromDate && fromDate > earliest ? fromDate : earliest;
  const slots: Slot[] = [];
  for (let i = 0; i < 28 && slots.length < count; i++, date = addDays(date, 1)) {
    if (!isVisitDay(date).ok) continue;
    for (const w of windowsForDate(date)) {
      if (slots.length >= count) break;
      if (pickTechnician(zone, category, date, w)) {
        slots.push({ date, weekday: DAY_NAMES[weekday(date)], window: w, time: WINDOWS[w] });
      }
    }
  }
  return slots;
}

export const dayName = (date: string) => DAY_NAMES[weekday(date)];
