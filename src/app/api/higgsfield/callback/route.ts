import { NextResponse } from "next/server";
import { finishConnect } from "@/lib/higgsfield/client";
import { errorText } from "@/lib/http";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const back = new URL("/", req.url);
  back.searchParams.set("sekme", "baglantilar");
  try {
    const code = q.get("code");
    if (!code) throw new Error(q.get("error_description") ?? q.get("error") ?? "Higgsfield onay vermedi");
    await finishConnect(code, q.get("state") ?? "");
  } catch (e) {
    back.searchParams.set("hata", errorText(e).slice(0, 300));
  }
  return NextResponse.redirect(back);
}
