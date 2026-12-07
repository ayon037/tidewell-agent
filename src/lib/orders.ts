import fs from "node:fs";
import path from "node:path";
import { TECHNICIANS, WindowId, zoneForNeighbourhood, Zone } from "./policy";

export type OrderStatus = "scheduled" | "in_progress" | "awaiting_parts" | "completed" | "cancelled" | "unknown";

export interface Order {
  id: string;
  customerName: string;
  /** digits only, 10 digits, or "" when not on file */
  phoneDigits: string;
  email: string;
  address: string;
  neighbourhood: string;
  zone: Zone | null;
  appliance: string;
  issue: string;
  status: OrderStatus;
  technician: string | null;
  /** ISO date or null */
  scheduledDate: string | null;
  window: WindowId | null;
  totalAmount: number | null;
  paid: boolean | null;
  updatedAt: string;
  /** Internal staff notes. NEVER show to customers and NEVER pass to the model. */
  internalNotes: string;
}

export interface DataIssue {
  orderId: string;
  issue: string;
}

// ---------- CSV ----------

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  return rows;
}

// ---------- normalisers ----------

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

const pad = (n: string | number) => String(n).padStart(2, "0");

/** The export mixes four date formats. Slash dates are US style (MM/DD/YYYY): 09/18/2026 and 11/30/2026 only parse that way. */
export function normaliseDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/))) return s;
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) return `${m[3]}-${pad(m[1])}-${pad(m[2])}`;
  if ((m = s.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})$/))) {
    const mo = MONTHS[m[2].toLowerCase()];
    return mo ? `${m[3]}-${mo}-${pad(m[1])}` : null;
  }
  if ((m = s.match(/^([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})$/))) {
    const mo = MONTHS[m[1].toLowerCase()];
    return mo ? `${m[3]}-${mo}-${pad(m[2])}` : null;
  }
  return null;
}

export function normaliseStatus(raw: string): OrderStatus {
  const s = raw.toLowerCase().replace(/[^a-z]/g, "");
  if (s === "completed" || s === "done") return "completed";
  if (s === "cancelled" || s === "canceled") return "cancelled";
  if (s === "inprogress") return "in_progress";
  if (s === "awaitingparts") return "awaiting_parts";
  if (s === "scheduled") return "scheduled";
  return "unknown";
}

export function normaliseWindow(raw: string): WindowId | null {
  const m = raw.trim().match(/^(\d{1,2})(?::00)?\s*-\s*(\d{1,2})(?::00)?$/);
  if (!m) return null;
  const start = Number(m[1]);
  if (start === 8) return "morning";
  if (start === 12) return "afternoon";
  if (start === 16) return "evening";
  return null;
}

export function normaliseAmount(raw: string): number | null {
  const s = raw.trim().replace(/[$\s]/g, "");
  if (!s) return null;
  // "178,00" is a decimal comma
  const n = Number(/^\d+,\d{2}$/.test(s) ? s.replace(",", ".") : s);
  return Number.isFinite(n) ? n : null;
}

export function normalisePaid(raw: string): boolean | null {
  const s = raw.trim().toLowerCase();
  if (["yes", "y", "true"].includes(s)) return true;
  if (["no", "n", "false"].includes(s)) return false;
  return null;
}

export function phoneDigits(raw: string): string {
  const d = raw.replace(/\D/g, "");
  return d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
}

const titleCase = (s: string) =>
  s
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** "Tom A." and "Dev" are abbreviations of roster names. */
function normaliseTechnician(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/\./g, "");
  if (!s) return null;
  const hit = TECHNICIANS.find((t) => t.name.toLowerCase() === s) ?? TECHNICIANS.find((t) => t.name.toLowerCase().startsWith(s.split(" ")[0]));
  return hit ? hit.name : raw.trim();
}

// ---------- loader ----------

export interface OrderData {
  orders: Order[];
  issues: DataIssue[];
}

export function loadOrdersFromCsv(csv: string): OrderData {
  const rows = parseCsv(csv);
  const header = rows[0].map((h) => h.trim());
  const col = (r: string[], name: string) => (r[header.indexOf(name)] ?? "").toString();
  const issues: DataIssue[] = [];
  const parsed: Order[] = [];

  for (const r of rows.slice(1)) {
    const rawId = col(r, "order_id");
    const id = rawId.trim().toUpperCase();
    if (rawId !== id) issues.push({ orderId: id, issue: `ID had odd casing/whitespace: "${rawId}"` });

    const address = col(r, "address").trim();
    const neighbourhood = address.split(",").pop()?.trim() ?? "";
    let zone = col(r, "zone").trim().toUpperCase() as Zone | "";
    if (!zone) {
      const z = zoneForNeighbourhood(neighbourhood);
      zone = z === "A" || z === "B" ? z : "";
      issues.push({ orderId: id, issue: `Zone was blank; ${zone ? `derived "${zone}" from neighbourhood` : "neighbourhood is not in a served zone"}` });
    }

    const rawDate = col(r, "scheduled_date");
    const scheduledDate = normaliseDate(rawDate);
    if (rawDate.trim() && !scheduledDate) issues.push({ orderId: id, issue: `Unparseable date: "${rawDate}"` });

    const rawWindow = col(r, "time_window");
    const window = normaliseWindow(rawWindow);
    if (rawWindow.trim() && !window) issues.push({ orderId: id, issue: `Unparseable time window: "${rawWindow}"` });

    const status = normaliseStatus(col(r, "status"));
    if (status === "unknown") issues.push({ orderId: id, issue: `Unknown status "${col(r, "status")}"` });

    parsed.push({
      id,
      customerName: titleCase(col(r, "customer_name")),
      phoneDigits: phoneDigits(col(r, "phone")),
      email: col(r, "email").trim().toLowerCase(),
      address,
      neighbourhood,
      zone: zone || null,
      appliance: col(r, "appliance").trim().toLowerCase(),
      issue: col(r, "issue").trim(),
      status,
      technician: normaliseTechnician(col(r, "technician")),
      scheduledDate,
      window,
      totalAmount: normaliseAmount(col(r, "total_amount")),
      paid: normalisePaid(col(r, "paid")),
      updatedAt: normaliseDate(col(r, "updated_at")) ?? "",
      internalNotes: col(r, "notes").trim(),
    });
  }

  // Duplicate IDs: keep the most recently updated row.
  const byId = new Map<string, Order>();
  for (const o of parsed) {
    const prev = byId.get(o.id);
    if (!prev) {
      byId.set(o.id, o);
      continue;
    }
    const same = JSON.stringify(prev) === JSON.stringify(o);
    const keep = o.updatedAt >= prev.updatedAt ? o : prev;
    issues.push({
      orderId: o.id,
      issue: same
        ? "Exact duplicate row removed"
        : `Conflicting duplicate rows (${prev.status} updated ${prev.updatedAt} vs ${o.status} updated ${o.updatedAt}); kept the newer one (${keep.status})`,
    });
    byId.set(o.id, keep);
  }

  // Completed orders with no amount or an unknown paid flag cannot be quoted reliably.
  for (const o of byId.values()) {
    if (o.status === "completed" && o.totalAmount === null) issues.push({ orderId: o.id, issue: "Completed order has no total amount" });
    if (o.status === "completed" && o.paid === null) issues.push({ orderId: o.id, issue: "Completed order has no paid flag" });
    if (o.status === "awaiting_parts" && o.scheduledDate) issues.push({ orderId: o.id, issue: "Awaiting parts but has a date" });
  }

  return { orders: [...byId.values()], issues };
}

let cache: OrderData | null = null;

export function getOrderData(): OrderData {
  if (!cache) {
    const file = path.join(process.cwd(), "data", "orders.csv");
    cache = loadOrdersFromCsv(fs.readFileSync(file, "utf8"));
  }
  return cache;
}

export function normaliseOrderId(id: string): string {
  const key = id.trim().toUpperCase().replace(/\s+/g, "");
  return /^TW-?\d+$/.test(key) ? key.replace(/^TW-?/, "TW-") : key;
}

export function findOrder(id: string): Order | undefined {
  const key = normaliseOrderId(id);
  return getOrderData().orders.find((o) => o.id === key);
}
