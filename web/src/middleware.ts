import { NextResponse, type NextRequest } from "next/server";

/**
 * Non-US geofence (document 02). The visitor's country comes from the host: Vercel sets
 * x-vercel-ip-country; behind Cloudflare (the VPS setup in deploy/) it is cf-ipcountry, and Caddy
 * accepts only Cloudflare's addresses so the header cannot be skipped by calling the server directly.
 * Each host overwrites only its own header and passes the other one through from the visitor, so
 * either header saying US blocks: a visitor can add a header, but cannot remove the host's.
 * For US visitors the trading pages are replaced by a "not available in your region" page with status 451.
 * Direct contract calls cannot be blocked; this covers the app only.
 */
export function middleware(req: NextRequest) {
  if (["x-vercel-ip-country", "cf-ipcountry"].some((h) => req.headers.get(h)?.toUpperCase() === "US"))
    return NextResponse.rewrite(new URL("/unavailable", req.url), { status: 451 });
}

export const config = { matcher: ["/markets/:path*", "/portfolio/:path*", "/api/impact", "/api/tokens"] };
