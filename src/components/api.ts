import { upload } from "@vercel/blob/client";
import type { PanelState } from "@/lib/types";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly conflict: boolean,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
  const r = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (r.status === 401) {
    location.reload(); // proxy giriş sayfasına yönlendirir
    throw new ApiError("Oturum kapandı", false);
  }
  const d = await r.json().catch(() => ({ error: `Sunucu yanıt vermedi (${r.status})` }));
  if (!r.ok) throw new ApiError(d.error ?? "Bilinmeyen hata", Boolean(d.conflict));
  return d as T;
}

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function uploadFile(file: File, storage: PanelState["storage"]): Promise<string> {
  if (storage === "blob") {
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "bin";
    const blob = await upload(`panel-media/yukleme.${ext}`, file, {
      access: "public",
      handleUploadUrl: "/api/upload",
      contentType: file.type,
      multipart: file.size > 20e6,
    });
    return blob.url;
  }
  const r = await fetch("/api/upload/local", { method: "PUT", headers: { "Content-Type": file.type }, body: file });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error ?? "Dosya yüklenemedi");
  return d.url;
}
