import { NextResponse } from "next/server";
import { MAX_MESSAGES_PER_CHAT, MAX_USER_CHARS, runTurn } from "@/lib/agent";
import { OFFICE_PHONE } from "@/lib/policy";
import { createConversation, getConversation } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: { conversationId?: string; message?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) return NextResponse.json({ error: "Message is empty" }, { status: 400 });
  if (message.length > MAX_USER_CHARS)
    return NextResponse.json({ error: `Please keep messages under ${MAX_USER_CHARS} characters.` }, { status: 400 });

  const conv = (body.conversationId && getConversation(body.conversationId)) || createConversation();

  // Cost and abuse guard: a chat that long should be with a person anyway.
  if (conv.messages.filter((m) => m.role === "user").length >= MAX_MESSAGES_PER_CHAT) {
    return NextResponse.json({
      conversationId: conv.id,
      reply: `This chat has gotten long. Please call the office on ${OFFICE_PHONE} so we can help you directly.`,
      handedOff: conv.status === "handed_off",
    });
  }

  const out = await runTurn(conv, message);
  return NextResponse.json({ conversationId: conv.id, ...out });
}
