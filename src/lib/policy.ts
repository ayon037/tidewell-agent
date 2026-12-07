// Business rules taken from the client's documents (docs/). Kept in code so tools can
// enforce them deterministically instead of trusting the model.

/** The brief says to treat 1 December 2026 as "today". */
export const TODAY = "2026-12-01";

export const OFFICE_PHONE = "(555) 010-0100";

export const ZONE_A = ["harlow bay central", "eastgate", "marlow heights"];
export const ZONE_B = ["pinecrest", "old harbor", "fenwick"];
/** Served until 2025, dropped on 1 Jan 2026. Customers still ask for them. */
export const DROPPED_AREAS = ["dunmore", "ashby"];

export type Zone = "A" | "B";
export type WindowId = "morning" | "afternoon" | "evening";

export const WINDOWS: Record<WindowId, string> = {
  morning: "8:00 to 12:00",
  afternoon: "12:00 to 16:00",
  evening: "16:00 to 19:00",
};

/** Closed days from holiday-closures.md. National public holidays are not listed in the docs. */
export const CLOSED_DATES = ["2026-12-24", "2026-12-25", "2026-12-26", "2027-01-01"];

export const MAX_JOBS_PER_TECH_PER_WINDOW = 2;

/** Refunds up to and including this amount can be approved by support (refund-policy.md). */
export const REFUND_SUPPORT_LIMIT = 150;

export type ApplianceCategory = "laundry_dish" | "cooling" | "cooking";

export const APPLIANCES: Record<string, ApplianceCategory> = {
  "washing machine": "laundry_dish",
  dryer: "laundry_dish",
  dishwasher: "laundry_dish",
  refrigerator: "cooling",
  freezer: "cooling",
  "electric oven": "cooking",
  "electric cooktop": "cooking",
  "built-in microwave": "cooking",
};

export interface Technician {
  name: string;
  zones: Zone[];
  categories: ApplianceCategory[];
  /** 0 = Sunday ... 6 = Saturday */
  days: number[];
}

// technician-roster.md. Personal phone numbers are deliberately NOT copied here.
export const TECHNICIANS: Technician[] = [
  { name: "Tom Alvarez", zones: ["A"], categories: ["laundry_dish"], days: [1, 2, 3, 4, 5] },
  { name: "Grace Lin", zones: ["A", "B"], categories: ["cooling"], days: [1, 2, 3, 4, 5, 6] },
  { name: "Dev Patel", zones: ["A", "B"], categories: ["cooking"], days: [2, 3, 4, 5, 6] },
  {
    name: "Sam Okafor",
    zones: ["A", "B"],
    categories: ["laundry_dish", "cooling", "cooking"],
    days: [1, 2, 3, 4],
  },
];

// ---------- helpers ----------

export function weekday(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(isoDate: string, n: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function isValidIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return addDays(s, 0) === s;
}

export function windowsForDate(isoDate: string): WindowId[] {
  // Saturday has morning and afternoon only
  return weekday(isoDate) === 6 ? ["morning", "afternoon"] : ["morning", "afternoon", "evening"];
}

export function isVisitDay(isoDate: string): { ok: true } | { ok: false; reason: string } {
  if (weekday(isoDate) === 0) return { ok: false, reason: "We do not do visits on Sundays." };
  if (CLOSED_DATES.includes(isoDate))
    return {
      ok: false,
      reason:
        "The office is closed on that date. The last bookable visit before the December break is Wednesday 23 December 2026 and visits restart on Monday 28 December 2026.",
    };
  return { ok: true };
}

/** Returns the zone for a neighbourhood, "dropped" for Dunmore/Ashby, or null when unknown. */
export function zoneForNeighbourhood(text: string): Zone | "dropped" | null {
  const t = text.toLowerCase();
  if (DROPPED_AREAS.some((a) => t.includes(a))) return "dropped";
  // check longer names first so "harlow bay central" wins over partial matches
  if (ZONE_A.some((n) => t.includes(n))) return "A";
  if (ZONE_B.some((n) => t.includes(n))) return "B";
  return null;
}

export type ApplianceCheck =
  | { ok: true; appliance: string; category: ApplianceCategory }
  | { ok: false; reason: string };

/** Decide whether Tidewell repairs the appliance described in free text. */
export function classifyAppliance(text: string, brand = ""): ApplianceCheck {
  const t = `${text} ${brand}`.toLowerCase();
  if (/\b(vellmar|osterby)\b/.test(t))
    return {
      ok: false,
      reason: "We do not repair Vellmar or Osterby appliances (they need factory certification we do not have).",
    };
  if (/\bgas\b/.test(t))
    return { ok: false, reason: "We do not repair gas appliances (no gas licence)." };

  let appliance: string | null = null;
  if (/dish\s?washer/.test(t)) appliance = "dishwasher";
  else if (/washing machine|washer/.test(t)) appliance = "washing machine";
  else if (/dryer/.test(t)) appliance = "dryer";
  else if (/freezer/.test(t) && !/fridge|refrigerator/.test(t)) appliance = "freezer";
  else if (/fridge|refrigerator/.test(t)) appliance = "refrigerator";
  else if (/microwave/.test(t)) {
    if (/counter\s?top|counter-top|benchtop/.test(t))
      return { ok: false, reason: "We do not repair countertop microwaves, only built-in ones." };
    if (!/built[\s-]?in/.test(t))
      return {
        ok: false,
        reason: "Unclear whether this is a built-in microwave (we repair) or a countertop one (we do not). Ask the customer.",
      };
    appliance = "built-in microwave";
  } else if (/cook\s?top|hob|stove\s?top/.test(t)) appliance = "electric cooktop";
  else if (/\boven\b/.test(t)) appliance = "electric oven";

  if (!appliance)
    return {
      ok: false,
      reason:
        "Not on the list of appliances we repair (washing machines, electric dryers, dishwashers, refrigerators, freezers, electric ovens and cooktops, built-in microwaves).",
    };
  return { ok: true, appliance, category: APPLIANCES[appliance] };
}
