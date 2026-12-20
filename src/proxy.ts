import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, expectedToken } from "./lib/auth";

export async function proxy(req: NextRequest) {
  const token = await expectedToken();
  if (!token) return NextResponse.next(); // şifre ayarlı değil: açık
  if (req.cookies.get(AUTH_COOKIE)?.value === token) return NextResponse.next();

  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/giris", req.url));
}

export const config = {
  matcher: ["/((?!giris|api/giris|_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
