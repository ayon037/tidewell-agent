"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

interface Msg {
  from: "customer" | "agent";
  text: string;
}

const STARTERS = [
  "How much is a visit?",
  "Do you come to Eastgate?",
  "Where is my order?",
  "I want to book a repair",
];

const WELCOME: Msg = {
  from: "agent",
  text: "Hi, I'm Tidewell's virtual assistant. I can answer questions about prices and areas, check an order, or book a visit. How can I help?",
};

export default function ChatPage() {
  const [messages, setMessages] = useState<Msg[]>([WELCOME]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [handedOff, setHandedOff] = useState(false);
  const conversationId = useRef<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setMessages((m) => [...m, { from: "customer", text: message }]);
    setInput("");
    setBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conversationId: conversationId.current, message }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed");
      conversationId.current = data.conversationId;
      setHandedOff(Boolean(data.handedOff));
      setMessages((m) => [...m, { from: "agent", text: data.reply }]);
    } catch (e) {
      setMessages((m) => [
        ...m,
        { from: "agent", text: `Sorry, something went wrong (${(e as Error).message}). Please call the office on (555) 010-0100.` },
      ]);
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(input);
  }

  return (
    <main className="chat-shell">
      <header className="chat-header">
        <h1>Tidewell Appliance Repair</h1>
        <p>Chat with us. Office: (555) 010-0100, Mon to Fri 8:00 to 18:00, Sat 9:00 to 14:00</p>
      </header>

      <section className="chat-log" aria-live="polite">
        {messages.map((m, i) => (
          <div key={i} className={`bubble ${m.from}`}>
            {m.text}
          </div>
        ))}
        {busy && <div className="bubble agent typing">Typing…</div>}
        {handedOff && (
          <div className="notice">The office has been notified and will reply within one business day.</div>
        )}
        <div ref={bottom} />
      </section>

      {messages.length === 1 && (
        <div className="starters">
          {STARTERS.map((s) => (
            <button key={s} type="button" onClick={() => send(s)}>
              {s}
            </button>
          ))}
        </div>
      )}

      <form className="chat-input" onSubmit={onSubmit}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Type your message"
          maxLength={1000}
          aria-label="Your message"
          autoFocus
        />
        <button type="submit" disabled={busy || !input.trim()}>
          Send
        </button>
      </form>
    </main>
  );
}
