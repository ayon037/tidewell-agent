import { NextResponse } from "next/server";
import { listAll } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Protected by src/middleware.ts (HTTP basic auth).
export async function GET() {
  return NextResponse.json(listAll());
}
