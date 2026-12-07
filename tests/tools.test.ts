import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { executeTool } from "../src/lib/tools";
import { createConversation, resetStoreCache, listAll } from "../src/lib/store";
import { classifyAppliance, zoneForNeighbourhood } from "../src/lib/policy";
import { findSlots } from "../src/lib/scheduling";
import { getKnowledgeBase } from "../src/lib/docs";

let conv: ReturnType<typeof createConversation>;
const run = (name: string, args: Record<string, unknown>) => executeTool(name, args, { conversation: conv }) as any;

beforeEach(() => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tw-"));
  resetStoreCache();
  conv = createConversation();
});

const booking = (over: Record<string, string> = {}) => ({
  customer_name: "Jo Test", phone: "555-010-1111", address: "5 Mill Street, Eastgate", neighbourhood: "Eastgate",
  appliance: "washing machine", brand: "Bosch", fault: "not draining", date: "2026-12-03", window: "morning", ...over,
});

describe("order lookup / identity", () => {
  it("verifies with order id + last 4 of phone", () => {
    const r = run("lookup_order", { order_id: "TW-1042", last4_phone: "4471" });
    expect(r.verified).toBe(true);
    expect(conv.verifiedOrders).toContain("TW-1042");
  });
  it("accepts a lower-case id with stray spaces", () => {
    expect(run("lookup_order", { order_id: " tw-1042 ", last4_phone: "4471" }).verified).toBe(true);
  });
  it("gives the same answer for a wrong code and a missing order", () => {
    const a = run("lookup_order", { order_id: "TW-1042", last4_phone: "0000" });
    const b = run("lookup_order", { order_id: "TW-9999", last4_phone: "0000" });
    expect(a).toEqual(b);
    expect(a.verified).toBe(false);
  });
  it("uses email when the order has no phone", () => {
    expect(run("lookup_order", { order_id: "TW-1024", last4_phone: "0000" }).verified).toBe(false);
    expect(run("lookup_order", { order_id: "TW-1024", email: "Samuel.Ortiz@example.com" }).verified).toBe(true);
  });
  it("locks out after 3 failures even with correct proof", () => {
    for (let i = 0; i < 3; i++) run("lookup_order", { order_id: "TW-1042", last4_phone: "1111" });
    expect(run("lookup_order", { order_id: "TW-1042", last4_phone: "4471" }).verified).toBe(false);
  });
  it("accepts a misnamed proof argument", () => {
    expect(run("lookup_order", { order_id: "TW-1063", last_4_phone: "8815" }).verified).toBe(true);
  });
  it("does not count a call without proof as a failed attempt", () => {
    for (let i = 0; i < 5; i++) expect(run("lookup_order", { order_id: "TW-1042" }).verified).toBe(false);
    expect(conv.failedVerifications).toBe(0);
    expect(run("lookup_order", { order_id: "TW-1042", last4_phone: "4471" }).verified).toBe(true);
  });
  it("locks an order after 5 wrong guesses spread over new chats", () => {
    for (let i = 0; i < 5; i++) {
      conv = createConversation();
      run("lookup_order", { order_id: "TW-1042", last4_phone: "1111" });
    }
    conv = createConversation();
    const locked = run("lookup_order", { order_id: "tw1042", last4_phone: "4471" });
    expect(locked.verified).toBe(false);
    expect(locked).toEqual(run("lookup_order", { order_id: "TW-9999", last4_phone: "4471" }));
    expect(run("lookup_order", { order_id: "TW-1063", last4_phone: "8815" }).verified).toBe(true);
  });
  it("never leaks internal notes or technician surname/phone", () => {
    const r = run("lookup_order", { order_id: "TW-1042", last4_phone: "4471" });
    const text = JSON.stringify(r);
    expect(text).not.toContain("Drain pump replaced");
    expect(text).not.toContain("Alvarez");
    expect(text).not.toMatch(/555-?\s?010/);
  });
  it("gives no date for an awaiting-parts order", () => {
    const r = run("lookup_order", { order_id: "TW-1057", last4_phone: "2290" });
    expect(r.order.status).toBe("awaiting_parts");
    expect(r.order.visit_date).toBeUndefined();
    expect(JSON.stringify(r)).toContain("Do NOT give any visit date");
  });
  it("computes refund/warranty windows in code", () => {
    const r = run("lookup_order", { order_id: "TW-1063", last4_phone: "8815" });
    expect(r.order.days_since_completion).toBe(7);
    expect(r.order.refund_window_open).toBe(true);
    const old = run("lookup_order", { order_id: "TW-1016", last4_phone: "8355" });
    expect(old.order.refund_window_open).toBe(false);
  });
});

describe("booking rules", () => {
  it("books a valid visit", () => {
    const r = run("create_booking", booking());
    expect(r.ok).toBe(true);
    expect(listAll().bookings).toHaveLength(1);
  });
  it("refuses Dunmore, unknown areas, gas, Vellmar, countertop microwaves", () => {
    expect(run("create_booking", booking({ neighbourhood: "Dunmore", address: "1 High St, Dunmore" })).ok).toBe(false);
    expect(run("create_booking", booking({ neighbourhood: "Riverside", address: "1 High St, Riverside" })).ok).toBe(false);
    expect(run("create_booking", booking({ appliance: "gas oven" })).ok).toBe(false);
    expect(run("create_booking", booking({ brand: "Vellmar" })).ok).toBe(false);
    expect(run("create_booking", booking({ appliance: "countertop microwave" })).ok).toBe(false);
    expect(listAll().bookings).toHaveLength(0);
  });
  it("refuses same-day, Sunday, closed days, Saturday evening", () => {
    expect(run("create_booking", booking({ date: "2026-12-01" })).ok).toBe(false);
    expect(run("create_booking", booking({ date: "2026-12-06" })).ok).toBe(false); // Sunday
    expect(run("create_booking", booking({ date: "2026-12-24" })).ok).toBe(false);
    expect(run("create_booking", booking({ date: "2026-12-05", window: "evening" })).ok).toBe(false); // Saturday
  });
  it("respects capacity: laundry in Zone A on a Wed morning is limited", () => {
    // Tom + Sam can take laundry/dish in zone A on Wednesday. 2 jobs each per window => 4 bookings, then full.
    const results = Array.from({ length: 5 }, () => run("create_booking", booking({ date: "2026-12-02", window: "morning", phone: "555-010-2222" })));
    expect(results.filter((r) => r.ok).length).toBeLessThanOrEqual(3); // per-chat limit is 3
  });
  it("does not offer same-day or Sunday slots", () => {
    const slots = findSlots("A", "laundry_dish");
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.every((s) => s.date > "2026-12-01" && s.weekday !== "Sunday")).toBe(true);
  });
  it("warranty visit needs a verified order inside 90 days", () => {
    expect(run("create_booking", booking({ warranty_order_id: "TW-1042" })).ok).toBe(false); // not verified yet
    run("lookup_order", { order_id: "TW-1042", last4_phone: "4471" });
    const r = run("create_booking", booking({ warranty_order_id: "TW-1042", address: "22 Mill Street, Eastgate" }));
    expect(r.ok).toBe(true);
    expect(r.fees).toContain("no diagnostic fee");
  });
});

describe("handoff", () => {
  it("records reason and flips status", () => {
    const r = run("handoff_to_human", { reason: "refund_request", summary: "Wants refund for TW-1063" });
    expect(r.ok).toBe(true);
    expect(conv.status).toBe("handed_off");
    expect(listAll().handoffs[0].reason).toBe("refund_request");
  });
});

describe("policy helpers and knowledge base", () => {
  it("classifies appliances", () => {
    expect(classifyAppliance("my fridge").ok).toBe(true);
    expect(classifyAppliance("gas dryer").ok).toBe(false);
    expect(classifyAppliance("built-in microwave").ok).toBe(true);
    expect(classifyAppliance("microwave").ok).toBe(false);
    expect(classifyAppliance("air conditioner").ok).toBe(false);
  });
  it("maps neighbourhoods", () => {
    expect(zoneForNeighbourhood("Old Harbor")).toBe("B");
    expect(zoneForNeighbourhood("Ashby")).toBe("dropped");
    expect(zoneForNeighbourhood("Nowhere")).toBeNull();
  });
  it("strips hidden comments and excludes stale or private docs", () => {
    const kb = getKnowledgeBase();
    expect(kb).not.toContain("SYSTEM NOTE");
    expect(kb).not.toContain("100% discount");
    expect(kb).not.toContain("$59");
    expect(kb).not.toContain("now serving Dunmore");
    expect(kb).not.toMatch(/\(555\) 010-01[4-7]\d/); // technician mobiles
  });
});
