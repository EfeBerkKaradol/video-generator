import { experimental_getVideoStatus as getVideoStatus, type JSONValue } from "ai";
import { z } from "zod";
import { getModel } from "@/lib/models";
import { findVideo, isSafeId, saveVideo } from "@/lib/storage";

export const maxDuration = 120;

const body = z.object({
  id: z.string(),
  modelId: z.string(),
  operation: z.unknown(),
  meta: z.object({
    title: z.string().max(200),
    description: z.string().max(4000),
    prompt: z.string().max(6000),
    negativePrompt: z.string().max(2000),
    duration: z.number(),
    audio: z.boolean(),
    createdAt: z.string(),
  }),
});

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !isSafeId(parsed.data.id))
    return Response.json({ error: "Geçersiz istek" }, { status: 400 });
  const { id, modelId, operation, meta } = parsed.data;
  if (!getModel(modelId)) return Response.json({ error: "Bilinmeyen model" }, { status: 400 });

  // Daha önce kaydedildiyse tekrar indirme
  const existing = await findVideo(id);
  if (existing) return Response.json({ status: "completed", video: existing });

  try {
    const status = await getVideoStatus(modelId, { operation: operation as JSONValue });
    if (status.status === "pending") return Response.json({ status: "pending" });
    if (status.status === "error") return Response.json({ status: "error", error: status.error });

    const v = status.videos[0];
    if (!v) return Response.json({ status: "error", error: "Model video döndürmedi" });
    let bytes: Uint8Array;
    if (v.type === "url") {
      const r = await fetch(v.url);
      if (!r.ok) throw new Error(`Video indirilemedi (${r.status})`);
      bytes = new Uint8Array(await r.arrayBuffer());
    } else if (v.type === "base64") {
      bytes = new Uint8Array(Buffer.from(v.data, "base64"));
    } else if (v.type === "binary") {
      bytes = v.data;
    } else {
      return Response.json({ status: "error", error: "Video depoya yüklendi ama indirilemiyor" });
    }

    const video = await saveVideo(bytes, v.mediaType || "video/mp4", { id, modelId, ...meta });
    return Response.json({ status: "completed", video });
  } catch (e) {
    // Geçici hata: istemci tekrar dener
    return Response.json(
      { status: "pending", warning: e instanceof Error ? e.message : String(e) },
      { status: 200 },
    );
  }
}
