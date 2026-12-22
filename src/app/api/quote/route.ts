import { z } from "zod";
import { finalQuote } from "@/lib/engine";
import { sanitizeParams } from "@/lib/fields";
import { getModel } from "@/lib/higgsfield/catalog";
import { quote } from "@/lib/higgsfield/jobs";
import { handle, readBody, UserError } from "@/lib/http";
import * as s from "@/lib/schemas";
import { readDocRev } from "@/lib/storage";
import type { Run } from "@/lib/types";

export const maxDuration = 60;

const body = z.union([
  z.object({ runId: z.string(), rev: z.number() }),
  z.object({ kind: s.kind, modelId: z.string(), params: s.params }),
]);

/** Kredi harcamaz; yalnızca fiyat sorar. */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await readBody(req, body);
    if ("runId" in b) {
      const run = await readDocRev<Run>("runs", b.runId, b.rev);
      if (!run) throw new UserError("Çalışma bulunamadı", 404);
      return { credits: await finalQuote(run) };
    }
    const params = sanitizeParams(await getModel(b.kind, b.modelId), b.params);
    return { credits: await quote({ kind: b.kind, modelId: b.modelId, prompt: "quote", params, medias: [] }) };
  });
}
