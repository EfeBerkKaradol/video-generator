import { NextResponse } from "next/server";
import { AUTH_COOKIE, expectedToken } from "@/lib/auth";

export async function POST(req: Request) {
  const form = await req.formData();
  const password = String(form.get("password") ?? "");
  const token = await expectedToken();
  const ok = !token || password === process.env.PANEL_PASSWORD;
  const res = NextResponse.redirect(new URL(ok ? "/" : "/giris?hata=1", req.url), 303);
  if (ok && token) {
    res.cookies.set(AUTH_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 90,
    });
  }
  return res;
}
