import { z } from "zod";
import { getModel } from "@/lib/models";
import { writePrompt } from "@/lib/promptWriter";

export const maxDuration = 60;

const body = z.object({
  description: z.string().min(3).max(4000),
  modelId: z.string(),
  duration: z.number().int().positive(),
  audio: z.boolean(),
  previousPrompt: z.string().max(6000).optional(),
  feedback: z.string().max(2000).optional(),
});

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Geçersiz istek" }, { status: 400 });
  const model = getModel(parsed.data.modelId);
  if (!model) return Response.json({ error: "Bilinmeyen model" }, { status: 400 });
  try {
    const result = await writePrompt({ ...parsed.data, model });
    return Response.json(result);
  } catch (e) {
    return Response.json({ error: errorText(e) }, { status: 500 });
  }
}

function errorText(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  if (/api key|unauthori[sz]ed|unauthenticated|401|authentication/i.test(msg))
    return "AI Gateway anahtarı eksik veya hatalı (AI_GATEWAY_API_KEY).";
  return `Prompt yazılamadı: ${msg}`;
}
