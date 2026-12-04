import { NextResponse } from "next/server";
import { destroySession } from "@/lib/session";

/**
 * POST-only.
 *
 * A GET logout would let any page log the user out with an <img src> — and, in
 * an app children use, that is a genuinely annoying prank vector as well as a
 * CSRF smell. The SameSite=Lax cookie plus POST-only covers it.
 *
 * THE LOGIN PAGE BY PATH (4 December 2026). A route handler's request URL
 * carries the name the server was started under (0.0.0.0 in the packaged
 * image), never the address the browser used, so a Location built from it
 * sent the browser to an address that is not the product's. A Location with
 * no origin keeps the browser on the address it used. NextResponse.redirect
 * refuses a path, so the answer is built here; the session's clearing cookie
 * is added to it by the framework, as before.
 */
export async function POST() {
  await destroySession();
  return new NextResponse(null, { status: 303, headers: { Location: "/login" } });
}
