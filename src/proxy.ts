import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic check only: no session cookie → go to /login.
 * Real authorisation happens in the Data Access Layer (getViewer / requireViewer) on every request.
 */
export function proxy(req: NextRequest) {
  if (!req.cookies.has("hrms_session")) {
    const url = new URL("/login", req.url);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|join/|careers|api/auth|api/integrations|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico|webp)$).*)"],
};
