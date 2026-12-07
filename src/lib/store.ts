import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export type HandoffReason =
  | "customer_requested_person"
  | "complaint_about_technician"
  | "injury_or_damage"
  | "legal_or_press"
  | "refund_request"
  | "not_in_documents"
  | "upset_customer"
  | "electric_shock"
  | "verification_failed"
  | "office_only_request"
  | "other";

export interface ChatMessage {
  role: "user" | "assistant" | "event";
  text: string;
  at: string;
  /** For role "event": what the agent did, shown to staff in the transcript. */
  tool?: string;
}

export interface Conversation {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: "active" | "handed_off";
  messages: ChatMessage[];
  /** Order IDs the customer has verified for in this conversation. */
  verifiedOrders: string[];
  failedVerifications: number;
  usage: { inputTokens: number; outputTokens: number; llmCalls: number };
}

export interface Handoff {
  id: string;
  conversationId: string;
  at: string;
  reason: HandoffReason;
  summary: string;
  customerName?: string;
  contact?: string;
}

export interface Booking {
  id: string;
  conversationId: string;
  at: string;
  customerName: string;
  phone: string;
  address: string;
  neighbourhood: string;
  zone: "A" | "B";
  appliance: string;
  brand: string;
  fault: string;
  date: string;
  window: "morning" | "afternoon" | "evening";
  technician: string;
  warranty: boolean;
  relatedOrderId?: string;
}

interface Data {
  conversations: Record<string, Conversation>;
  handoffs: Handoff[];
  bookings: Booking[];
}

const dir = () => path.resolve(process.env.DATA_DIR || ".data");
const file = () => path.join(dir(), "store.json");

let mem: Data | null = null;

function load(): Data {
  if (mem) return mem;
  try {
    mem = JSON.parse(fs.readFileSync(file(), "utf8")) as Data;
  } catch {
    mem = { conversations: {}, handoffs: [], bookings: [] };
  }
  return mem;
}

function save() {
  fs.mkdirSync(dir(), { recursive: true });
  const tmp = file() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(mem, null, 2));
  fs.renameSync(tmp, file()); // atomic replace, so a crash cannot leave half a file
}

/** For tests: forget the in-memory copy. */
export function resetStoreCache() {
  mem = null;
}

export function getConversation(id: string): Conversation | undefined {
  return load().conversations[id];
}

export function createConversation(): Conversation {
  const now = new Date().toISOString();
  const c: Conversation = {
    id: randomUUID(),
    createdAt: now,
    updatedAt: now,
    status: "active",
    messages: [],
    verifiedOrders: [],
    failedVerifications: 0,
    usage: { inputTokens: 0, outputTokens: 0, llmCalls: 0 },
  };
  load().conversations[c.id] = c;
  save();
  return c;
}

export function saveConversation(c: Conversation) {
  c.updatedAt = new Date().toISOString();
  load().conversations[c.id] = c;
  save();
}

export function addHandoff(h: Omit<Handoff, "id" | "at">): Handoff {
  const full: Handoff = { id: randomUUID(), at: new Date().toISOString(), ...h };
  load().handoffs.push(full);
  save();
  return full;
}

export function addBooking(b: Omit<Booking, "id" | "at">): Booking {
  const full: Booking = { id: "BK-" + randomUUID().slice(0, 6).toUpperCase(), at: new Date().toISOString(), ...b };
  load().bookings.push(full);
  save();
  return full;
}

export function listBookings(): Booking[] {
  return load().bookings;
}

export function listAll() {
  const d = load();
  return {
    conversations: Object.values(d.conversations).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    handoffs: [...d.handoffs].sort((a, b) => b.at.localeCompare(a.at)),
    bookings: [...d.bookings].sort((a, b) => b.at.localeCompare(a.at)),
  };
}
