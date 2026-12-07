import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { loadOrdersFromCsv, normaliseDate, normaliseAmount, normaliseStatus, normaliseWindow } from "../src/lib/orders";

const data = loadOrdersFromCsv(fs.readFileSync("data/orders.csv", "utf8"));
const get = (id: string) => data.orders.find((o) => o.id === id)!;

describe("order cleaning", () => {
  it("parses all four date formats", () => {
    expect(normaliseDate("09/18/2026")).toBe("2026-09-18");
    expect(normaliseDate("2026-11-12")).toBe("2026-11-12");
    expect(normaliseDate("12 Nov 2026")).toBe("2026-11-12");
    expect(normaliseDate("Sep 14, 2026")).toBe("2026-09-14");
  });
  it("normalises statuses, windows, amounts", () => {
    expect(["DONE", "done", "Completed"].map(normaliseStatus)).toEqual(["completed", "completed", "completed"]);
    expect(["canceled", "cancelled"].map(normaliseStatus)).toEqual(["cancelled", "cancelled"]);
    expect(["In-Progress", "in progress"].map(normaliseStatus)).toEqual(["in_progress", "in_progress"]);
    expect(normaliseWindow("8-12")).toBe("morning");
    expect(normaliseWindow("16:00-19:00")).toBe("evening");
    expect(normaliseAmount("178,00")).toBe(178);
    expect(normaliseAmount("$388.00")).toBe(388);
    expect(normaliseAmount("")).toBeNull();
  });
  it("dedupes and keeps the newer conflicting row", () => {
    expect(data.orders.filter((o) => o.id === "TW-1005")).toHaveLength(1);
    expect(get("TW-1042").status).toBe("completed");
    expect(data.orders).toHaveLength(70);
  });
  it("cleans the messy TW-1017 row", () => {
    const o = get("TW-1017");
    expect(o.customerName).toBe("George Mills");
    expect(o.technician).toBe("Tom Alvarez");
    expect(o.window).toBe("morning");
    expect(o.totalAmount).toBe(178);
  });
  it("derives a missing zone and keeps Dunmore out of zones", () => {
    expect(get("TW-1004").zone).toBe("B");
    expect(get("TW-1012").zone).toBeNull();
  });
  it("keeps awaiting-parts order without a date", () => {
    expect(get("TW-1057").status).toBe("awaiting_parts");
    expect(get("TW-1057").scheduledDate).toBeNull();
  });
  it("reports data issues", () => {
    expect(data.issues.length).toBeGreaterThan(5);
  });
});
