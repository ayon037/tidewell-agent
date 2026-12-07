import { NextRequest, NextResponse } from "next/server";

/** The staff view and its API sit behind HTTP basic auth. Any username, password from STAFF_PASSWORD. */
export function middleware(req: NextRequest) {
  const password = process.env.STAFF_PASSWORD;
  const header = req.headers.get("authorization") ?? "";
  if (password && header.startsWith("Basic ")) {
    try {
      const decoded = atob(header.slice(6));
      const given = decoded.slice(decoded.indexOf(":") + 1);
      if (given === password) return NextResponse.next();
    } catch {
      /* fall through to 401 */
    }
  }
  return new NextResponse(password ? "Staff login required" : "STAFF_PASSWORD is not configured", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Tidewell staff"' },
  });
}

export const config = { matcher: ["/staff/:path*", "/api/staff/:path*"] };
