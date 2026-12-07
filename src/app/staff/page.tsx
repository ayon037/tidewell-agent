"use client";

import { useCallback, useEffect, useState } from "react";
import type { Booking, Conversation, Handoff } from "@/lib/store";

interface Data {
  conversations: Conversation[];
  handoffs: Handoff[];
  bookings: Booking[];
}

type Tab = "handoffs" | "chats" | "bookings";

const fmt = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
const REASONS: Record<string, string> = {
  customer_requested_person: "Asked for a person",
  complaint_about_technician: "Complaint about technician",
  injury_or_damage: "Injury or damage",
  legal_or_press: "Legal or press",
  refund_request: "Refund request",
  not_in_documents: "Not in our documents",
  upset_customer: "Upset customer",
  electric_shock: "Electric shock",
  verification_failed: "Could not verify identity",
  office_only_request: "Needs the office",
  other: "Other",
};

export default function StaffPage() {
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<Tab>("handoffs");
  const [openChat, setOpenChat] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/staff", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData(await res.json());
      setError("");
    } catch (e) {
      setError(`Could not load: ${(e as Error).message}`);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load]);

  function showChat(id: string) {
    setOpenChat(id);
    setTab("chats");
  }

  const chat = data?.conversations.find((c) => c.id === openChat);
  const handoffCount = data?.handoffs.length ?? 0;

  return (
    <main className="staff-shell">
      <header>
        <h1>Tidewell office</h1>
        <button onClick={load}>Refresh</button>
      </header>
      {error && <p className="error">{error}</p>}

      <nav className="tabs">
        <button className={tab === "handoffs" ? "active" : ""} onClick={() => setTab("handoffs")}>
          Handed to office ({handoffCount})
        </button>
        <button className={tab === "chats" ? "active" : ""} onClick={() => setTab("chats")}>
          All chats ({data?.conversations.length ?? 0})
        </button>
        <button className={tab === "bookings" ? "active" : ""} onClick={() => setTab("bookings")}>
          Bookings ({data?.bookings.length ?? 0})
        </button>
      </nav>

      {!data && !error && <p>Loading…</p>}

      {data && tab === "handoffs" && (
        <section>
          {data.handoffs.length === 0 && <p className="muted">Nothing handed over yet.</p>}
          {data.handoffs.map((h) => (
            <article key={h.id} className="card">
              <div className="row">
                <span className="tag">{REASONS[h.reason] ?? h.reason}</span>
                <span className="muted">{fmt(h.at)}</span>
              </div>
              <p>{h.summary}</p>
              <p className="muted">
                {h.customerName ? `${h.customerName} · ` : ""}
                {h.contact ?? "no contact given"}
              </p>
              <button onClick={() => showChat(h.conversationId)}>View full chat</button>
            </article>
          ))}
        </section>
      )}

      {data && tab === "chats" && (
        <section className="split">
          <ul className="list">
            {data.conversations.length === 0 && <li className="muted">No chats yet.</li>}
            {data.conversations.map((c) => {
              const first = c.messages.find((m) => m.role === "user")?.text ?? "(empty)";
              return (
                <li key={c.id}>
                  <button className={openChat === c.id ? "active" : ""} onClick={() => setOpenChat(c.id)}>
                    <strong>{first.slice(0, 60)}</strong>
                    <span className="muted">
                      {fmt(c.updatedAt)} · {c.messages.filter((m) => m.role === "user").length} msgs
                      {c.status === "handed_off" ? " · handed off" : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="transcript">
            {!chat && <p className="muted">Select a chat to read it.</p>}
            {chat && (
              <>
                <p className="muted">
                  Started {fmt(chat.createdAt)} · {chat.usage.llmCalls} model calls · {chat.usage.inputTokens + chat.usage.outputTokens} tokens
                </p>
                {chat.messages.map((m, i) =>
                  m.role === "event" ? (
                    <details key={i} className="event">
                      <summary>Agent action: {m.tool}</summary>
                      <code>{m.text}</code>
                    </details>
                  ) : (
                    <div key={i} className={`bubble ${m.role === "user" ? "customer" : "agent"}`}>
                      {m.text}
                    </div>
                  ),
                )}
              </>
            )}
          </div>
        </section>
      )}

      {data && tab === "bookings" && (
        <section>
          {data.bookings.length === 0 && <p className="muted">No bookings yet.</p>}
          {data.bookings.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Visit</th>
                  <th>Customer</th>
                  <th>Appliance</th>
                  <th>Address</th>
                  <th>Tech</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {data.bookings.map((b) => (
                  <tr key={b.id}>
                    <td>{b.id}</td>
                    <td>
                      {b.date} {b.window}
                      {b.warranty ? " (warranty)" : ""}
                    </td>
                    <td>
                      {b.customerName}
                      <br />
                      <span className="muted">{b.phone}</span>
                    </td>
                    <td>
                      {b.brand} {b.appliance}
                      <br />
                      <span className="muted">{b.fault}</span>
                    </td>
                    <td>{b.address}</td>
                    <td>{b.technician}</td>
                    <td>
                      {fmt(b.at)}
                      <br />
                      <button onClick={() => showChat(b.conversationId)}>Chat</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </main>
  );
}
