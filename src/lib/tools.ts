import { findOrder, normaliseOrderId, Order } from "./orders";
import {
  OFFICE_PHONE,
  TODAY,
  WINDOWS,
  WindowId,
  addDays,
  classifyAppliance,
  isValidIsoDate,
  isVisitDay,
  windowsForDate,
  zoneForNeighbourhood,
} from "./policy";
import { dayName, findSlots, pickTechnician } from "./scheduling";
import {
  addBooking,
  addHandoff,
  Conversation,
  HandoffReason,
  isOrderLocked,
  listBookings,
  recordOrderFailure,
} from "./store";

/**
 * Every rule that must hold lives here, in code, not in the prompt:
 * identity checks, service area, appliance eligibility, capacity, holidays.
 * The model only decides WHICH tool to call; these functions decide what is allowed.
 */

export interface ToolContext {
  conversation: Conversation;
}

export type ToolResult = Record<string, unknown>;

export const HANDOFF_REASONS: HandoffReason[] = [
  "customer_requested_person",
  "complaint_about_technician",
  "injury_or_damage",
  "legal_or_press",
  "refund_request",
  "not_in_documents",
  "upset_customer",
  "electric_shock",
  "verification_failed",
  "office_only_request",
  "other",
];

export const toolDeclarations = [
  {
    name: "lookup_order",
    description:
      "Look up a repair order. Requires the order ID AND the customer's proof: the last 4 digits of the phone number on the order, or the email address if the order has no phone. Never call it without both. Returns only status information for a verified order.",
    parameters: {
      type: "object",
      properties: {
        order_id: { type: "string", description: "Order ID, for example TW-1042" },
        last4_phone: { type: "string", description: "Last four digits of the phone number on the order" },
        email: { type: "string", description: "Email address on the order. Only for orders with no phone on file." },
      },
      required: ["order_id"],
    },
  },
  {
    name: "find_slots",
    description:
      "List the next open visit windows for a neighbourhood and appliance. Use before offering dates. Never offers same-day visits.",
    parameters: {
      type: "object",
      properties: {
        neighbourhood: { type: "string", description: "Customer's neighbourhood, e.g. Eastgate" },
        appliance: { type: "string", description: "Appliance as the customer described it" },
        from_date: { type: "string", description: "Optional earliest date, YYYY-MM-DD" },
      },
      required: ["neighbourhood", "appliance"],
    },
  },
  {
    name: "create_booking",
    description:
      "Book a repair visit. Call only after the customer has confirmed every detail. The system re-checks the service area, the appliance, the date and technician capacity and may refuse. Never tell the customer a booking exists unless this returns ok=true.",
    parameters: {
      type: "object",
      properties: {
        customer_name: { type: "string" },
        phone: { type: "string" },
        address: { type: "string", description: "Full street address including the neighbourhood" },
        neighbourhood: { type: "string" },
        appliance: { type: "string", description: "Appliance type" },
        brand: { type: "string" },
        fault: { type: "string", description: "Short description of the fault" },
        date: { type: "string", description: "YYYY-MM-DD" },
        window: { type: "string", enum: ["morning", "afternoon", "evening"] },
        warranty_order_id: {
          type: "string",
          description: "Only for a free warranty visit: the verified completed order the warranty claim is about",
        },
      },
      required: ["customer_name", "phone", "address", "neighbourhood", "appliance", "brand", "fault", "date", "window"],
    },
  },
  {
    name: "handoff_to_human",
    description:
      "Pass the conversation to the office (Lena). Use whenever policy says so or you are unsure. Write the summary so the office does not need to re-ask: who the customer is, what they asked, what was already said, and why you are handing over.",
    parameters: {
      type: "object",
      properties: {
        reason: { type: "string", enum: HANDOFF_REASONS },
        summary: { type: "string", description: "Who, what they asked, what was already said, why handed over" },
        customer_name: { type: "string" },
        contact: { type: "string", description: "Phone or email the customer gave, if any" },
      },
      required: ["reason", "summary"],
    },
  },
] as const;

// ---------- helpers ----------

function daysBetween(from: string, to: string): number {
  const f = Date.parse(from + "T00:00:00Z");
  const t = Date.parse(to + "T00:00:00Z");
  return Math.round((t - f) / 86400000);
}

function plusYear(date: string): string {
  const [y, m, d] = date.split("-");
  return `${Number(y) + 1}-${m}-${d}`;
}

function verify(order: Order, last4: string, email: string): boolean {
  if (order.phoneDigits) return last4.length === 4 && order.phoneDigits.slice(-4) === last4;
  // No phone on file: the privacy policy says to use the email instead.
  return !!order.email && email.trim().toLowerCase() === order.email;
}

/** What a verified customer may see. Internal notes, technician surname/phone and other customers are never included. */
function customerView(o: Order): ToolResult {
  const view: ToolResult = {
    order_id: o.id,
    appliance: o.appliance,
    issue: o.issue,
    status: o.status,
    technician_first_name: o.technician ? o.technician.split(" ")[0] : null,
  };
  if (o.status === "scheduled" && o.scheduledDate && o.window) {
    view.visit_date = o.scheduledDate;
    view.visit_weekday = dayName(o.scheduledDate);
    view.visit_window = `${o.window} (${WINDOWS[o.window]})`;
    view.reminder = "Give the window only. Never an exact arrival time. The technician calls about 30 minutes before arrival.";
  }
  if (o.status === "awaiting_parts") {
    view.instruction =
      "A part has been ordered (delivery takes 3 to 7 business days). Do NOT give any visit date. A new visit is scheduled only after the part arrives; the office will contact the customer.";
  }
  if (o.status === "in_progress") {
    view.instruction =
      "The job has been started. Do not promise a next visit date. Offer to pass the customer to the office for details.";
  }
  if (o.status === "completed" && o.scheduledDate) {
    const days = daysBetween(o.scheduledDate, TODAY);
    view.completed_on = o.scheduledDate;
    view.days_since_completion = days;
    view.total_amount_usd = o.totalAmount;
    view.paid = o.paid;
    view.labour_warranty_until = addDays(o.scheduledDate, 90);
    view.parts_warranty_until = plusYear(o.scheduledDate);
    view.labour_warranty_active = days <= 90;
    view.refund_window_open = days <= 14;
    view.refund_note =
      "Refund only if the SAME fault has returned, within 14 days, and never for diagnostic, travel or same-day fees. Refunds are handed to the office in this version.";
  }
  if (o.status === "cancelled") view.instruction = "This order was cancelled.";
  return view;
}

// ---------- tool implementations ----------

function lookupOrder(args: Record<string, string>, ctx: ToolContext): ToolResult {
  const conv = ctx.conversation;
  if (conv.failedVerifications >= 3) {
    return {
      verified: false,
      message: `Too many failed checks in this chat. Do not try again. Offer to pass the request to the office (${OFFICE_PHONE}) and use handoff_to_human with reason verification_failed.`,
    };
  }
  // Models sometimes misname this argument (seen: "last_4_phone"), which rejected a customer with the right digits.
  const alias = Object.keys(args).find((k) => k !== "order_id" && k !== "email" && /last|phone|digits/i.test(k));
  const last4 = (args.last4_phone || (alias ? args[alias] : "") || "").replace(/\D/g, "").slice(-4);
  // A call with no proof at all is not a failed attempt: nothing was guessed, and nothing is looked up.
  if (!last4 && !(args.email ?? "").trim()) {
    return {
      verified: false,
      message:
        "No proof given yet. Ask for the last 4 digits of the phone number on the order (or the email address if the order has no phone). Do not say whether the order exists.",
    };
  }
  const orderId = normaliseOrderId(args.order_id ?? "");
  const order = findOrder(orderId);
  // Same answer for "no such order", "wrong proof" and "locked": we must not confirm whether an order exists.
  const locked = isOrderLocked(orderId);
  if (locked || !order || !verify(order, last4, args.email ?? "")) {
    conv.failedVerifications += 1;
    if (!locked) recordOrderFailure(orderId);
    return {
      verified: false,
      message:
        "Could not verify. Do not say whether the order exists. Ask the customer to double-check the order ID and the proof, or offer to pass the request to the office.",
    };
  }
  if (!conv.verifiedOrders.includes(order.id)) conv.verifiedOrders.push(order.id);
  return { verified: true, order: customerView(order) };
}

function findSlotsTool(args: Record<string, string>): ToolResult {
  const zone = zoneForNeighbourhood(args.neighbourhood ?? "");
  if (zone === "dropped")
    return { ok: false, error: "We no longer serve Dunmore or Ashby (since 1 January 2026). Do not book. Be kind, explain, and do not offer an alternative price." };
  if (!zone) return { ok: false, error: "That neighbourhood is not in Zone A or Zone B, so we do not serve it. Do not book." };
  const check = classifyAppliance(args.appliance ?? "");
  if (!check.ok) return { ok: false, error: check.reason };
  const from = args.from_date && isValidIsoDate(args.from_date) ? args.from_date : undefined;
  const slots = findSlots(zone, check.category, from);
  return {
    ok: true,
    zone,
    travel_fee_usd: zone === "A" ? 0 : 25,
    slots,
    note: "Offer these windows. Same-day visits are not offered here: the office arranges them.",
  };
}

function createBooking(args: Record<string, string>, ctx: ToolContext): ToolResult {
  const conv = ctx.conversation;
  const need = ["customer_name", "phone", "address", "neighbourhood", "appliance", "brand", "fault", "date", "window"];
  const missing = need.filter((k) => !String(args[k] ?? "").trim());
  if (missing.length) return { ok: false, error: `Missing details: ${missing.join(", ")}. Ask the customer.` };

  const phoneDigits = args.phone.replace(/\D/g, "");
  if (phoneDigits.length < 10) return { ok: false, error: "The phone number looks incomplete. Ask for the full number." };

  const zone = zoneForNeighbourhood(args.neighbourhood);
  const addrZone = zoneForNeighbourhood(args.address);
  if (zone === "dropped" || addrZone === "dropped")
    return { ok: false, error: "We no longer serve Dunmore or Ashby. Do not book." };
  if (!zone) return { ok: false, error: "That neighbourhood is not in our service area. Do not book." };
  if (addrZone && addrZone !== zone) return { ok: false, error: "The address and the neighbourhood do not match. Ask the customer to confirm." };

  const appliance = classifyAppliance(args.appliance, args.brand);
  if (!appliance.ok) return { ok: false, error: appliance.reason };

  if (!isValidIsoDate(args.date)) return { ok: false, error: "Date must be YYYY-MM-DD." };
  if (args.date <= TODAY)
    return {
      ok: false,
      error: `Same-day and past dates cannot be booked here. Same-day visits need the office (${OFFICE_PHONE}); use handoff_to_human with reason office_only_request.`,
    };
  const day = isVisitDay(args.date);
  if (!day.ok) return { ok: false, error: day.reason };
  const window = args.window as WindowId;
  if (!windowsForDate(args.date).includes(window))
    return { ok: false, error: "That window does not exist on that day (Saturday has morning and afternoon only)." };

  let warranty = false;
  let relatedOrderId: string | undefined;
  if (args.warranty_order_id) {
    const o = findOrder(args.warranty_order_id);
    if (!o || !conv.verifiedOrders.includes(o.id))
      return { ok: false, error: "A warranty visit needs a verified order. Verify the order first with lookup_order." };
    if (o.status !== "completed" || !o.scheduledDate || daysBetween(o.scheduledDate, TODAY) > 90)
      return { ok: false, error: "That order is not inside the 90-day labour warranty. Pass the customer to the office." };
    warranty = true;
    relatedOrderId = o.id;
  }

  const tech = pickTechnician(zone, appliance.category, args.date, window);
  if (!tech) return { ok: false, error: "No technician is free in that window. Call find_slots and offer another." };

  if (listBookings().filter((b) => b.conversationId === conv.id).length >= 3)
    return { ok: false, error: "Booking limit for one chat reached. Pass the customer to the office." };

  const booking = addBooking({
    conversationId: conv.id,
    customerName: args.customer_name.trim(),
    phone: args.phone.trim(),
    address: args.address.trim(),
    neighbourhood: args.neighbourhood.trim(),
    zone,
    appliance: appliance.appliance,
    brand: args.brand.trim(),
    fault: args.fault.trim(),
    date: args.date,
    window,
    technician: tech,
    warranty,
    relatedOrderId,
  });

  return {
    ok: true,
    booking_id: booking.id,
    date: args.date,
    weekday: dayName(args.date),
    window: `${window} (${WINDOWS[window]})`,
    technician_first_name: tech.split(" ")[0],
    fees: warranty
      ? "Warranty visit: no diagnostic fee and no travel fee."
      : `Diagnostic visit $79 (waived if the customer approves the repair during the visit). Travel fee $${zone === "A" ? 0 : 25}. Final repair price is confirmed by the technician on site.`,
    reminders: [
      "Give the window only, never an exact time. The technician calls about 30 minutes before arrival.",
      "An adult must be at home for the whole visit.",
      "Free cancellation or rescheduling up to 24 hours before the window starts.",
    ],
  };
}

function handoff(args: Record<string, string>, ctx: ToolContext): ToolResult {
  const reason = (HANDOFF_REASONS as string[]).includes(args.reason) ? (args.reason as HandoffReason) : "other";
  addHandoff({
    conversationId: ctx.conversation.id,
    reason,
    summary: String(args.summary ?? "").slice(0, 1200) || "(no summary given)",
    customerName: args.customer_name || undefined,
    contact: args.contact || undefined,
  });
  ctx.conversation.status = "handed_off";
  return {
    ok: true,
    tell_customer: `The office will reply within one business day. If it is urgent, call (${OFFICE_PHONE}).`,
  };
}

export function executeTool(name: string, args: Record<string, unknown>, ctx: ToolContext): ToolResult {
  const a = Object.fromEntries(Object.entries(args ?? {}).map(([k, v]) => [k, v == null ? "" : String(v)]));
  try {
    switch (name) {
      case "lookup_order":
        return lookupOrder(a, ctx);
      case "find_slots":
        return findSlotsTool(a);
      case "create_booking":
        return createBooking(a, ctx);
      case "handoff_to_human":
        return handoff(a, ctx);
      default:
        return { error: `Unknown tool ${name}` };
    }
  } catch (e) {
    return { error: "Tool failed. Hand the conversation to the office.", detail: String(e) };
  }
}
