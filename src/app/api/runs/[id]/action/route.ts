import { z } from "zod";
import { act, loadRun, RUNS } from "@/lib/engine";
import { handle, readBody } from "@/lib/http";
import * as s from "@/lib/schemas";
import { writeDoc } from "@/lib/storage";

export const maxDuration = 120;

const action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("approve"), prompt: z.string().min(10).max(8000), params: s.params, creditCap: s.credits.optional() }),
  z.object({ type: z.literal("rewrite"), feedback: z.string().trim().min(2).max(3000) }),
  z.object({ type: z.literal("attachJob"), jobId: z.uuid() }),
  z.object({ type: z.literal("attachUpload"), url: z.string().max(1000) }),
  z.object({ type: z.literal("retry") }),
  z.object({ type: z.literal("raiseCap"), creditCap: s.credits }),
  z.object({ type: z.literal("again"), feedback: z.string().trim().min(2).max(3000), creditCap: s.credits.optional() }),
  z.object({ type: z.literal("skipQc") }),
  z.object({ type: z.literal("stop") }),
  z.object({ type: z.literal("pick"), attempt: z.number().int() }),
  z.object({ type: z.literal("like"), liked: z.boolean() }),
  z.object({ type: z.literal("caption"), caption: z.string().max(2200), hashtags: z.array(z.string().max(100)).max(30) }),
  z.object({ type: z.literal("finalize"), maxCredits: s.credits }),
]);

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(async () => {
    const b = await readBody(req, z.object({ rev: z.number().int(), action }));
    return { run: await writeDoc(RUNS, await act(await loadRun(id, b.rev), b.action)) };
  });
}
