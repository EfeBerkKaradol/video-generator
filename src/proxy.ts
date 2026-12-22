import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, expectedToken } from "./lib/auth";

export async function proxy(req: NextRequest) {
  const token = await expectedToken();
  if (!token) {
    if (!process.env.VERCEL) return NextResponse.next(); // bilgisayarda şifresiz kullanılabilir
    // Panel kredi harcayıp Instagram'a gönderi atabildiği için internette şifresiz açılmaz
    return new NextResponse("Panel kilitli: Vercel ayarlarında PANEL_PASSWORD ortam değişkenini ekleyip yeniden deploy et.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  if (req.cookies.get(AUTH_COOKIE)?.value === token) return NextResponse.next();

  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/giris", req.url));
}

export const config = {
  matcher: ["/((?!giris|api/giris|_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
