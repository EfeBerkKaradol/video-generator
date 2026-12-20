import { experimental_startVideo as startVideo } from "ai";
import { z } from "zod";
import { getModel, providerOptionsFor, REELS_ASPECT, REELS_RESOLUTION } from "@/lib/models";

export const maxDuration = 60;

const body = z.object({
  prompt: z.string().min(10).max(6000),
  negativePrompt: z.string().max(2000).default(""),
  modelId: z.string(),
  duration: z.number().int().positive(),
  audio: z.boolean(),
});

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Geçersiz istek" }, { status: 400 });
  const { prompt, negativePrompt, modelId, duration, audio } = parsed.data;
  const model = getModel(modelId);
  if (!model) return Response.json({ error: "Bilinmeyen model" }, { status: 400 });
  if (!model.durations.includes(duration))
    return Response.json({ error: "Bu model bu süreyi desteklemiyor" }, { status: 400 });

  const id = crypto.randomUUID();
  try {
    const result = await startVideo({
      model: model.id,
      prompt,
      aspectRatio: REELS_ASPECT,
      resolution: REELS_RESOLUTION,
      duration,
      ...(model.audio === "optional" ? { generateAudio: audio } : {}),
      providerOptions: providerOptionsFor(model, negativePrompt),
      // Aynı isteğin tekrar faturalanmasını önler
      headers: { "idempotency-key": id },
    });
    return Response.json({
      id,
      operation: result.operation,
      warnings: result.warnings.map((w) => ("message" in w && w.message) || JSON.stringify(w)),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    let error = `Video başlatılamadı: ${msg}`;
    if (/insufficient|credit|balance|402/i.test(msg))
      error = "AI Gateway bakiyesi yetersiz. Video üretimi için en az 10$ kredi gerekiyor.";
    else if (/api key|unauthori[sz]ed|unauthenticated|401|authentication/i.test(msg))
      error = "AI Gateway anahtarı eksik veya hatalı (AI_GATEWAY_API_KEY).";
    return Response.json({ error }, { status: 500 });
  }
}
