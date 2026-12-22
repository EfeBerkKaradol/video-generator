import { connection } from "next/server";
import { z } from "zod";
import { RUNS } from "@/lib/engine";
import { mediaRoles, sanitizeParams } from "@/lib/fields";
import { getModel } from "@/lib/higgsfield/catalog";
import { handle, readBody, UserError } from "@/lib/http";
import * as s from "@/lib/schemas";
import { isOwnMedia, listDocs, writeDoc } from "@/lib/storage";
import type { Run } from "@/lib/types";

const body = z.object({
  kind: s.kind,
  idea: z.string().trim().min(3).max(8000),
  mode: z.enum(["unlimited", "credits"]),
  modelId: z.string(),
  params: s.params,
  medias: s.medias,
  settings: z.object({
    maxAttempts: z.number().int().min(1).max(6),
    minScore: z.number().min(5).max(9.5),
    autoStart: z.boolean(),
    creditCap: s.credits,
  }),
});

export async function GET() {
  await connection();
  return handle(async () => ({ runs: await listDocs<Run>(RUNS) }));
}

export async function POST(req: Request) {
  return handle(async () => {
    const b = await readBody(req, body);
    const model = await getModel(b.kind, b.modelId);
    const roles = mediaRoles(model);
    for (const m of b.medias) {
      if (!roles.includes(m.role)) throw new UserError(`${model.name} "${m.role}" referansını kabul etmiyor`);
      if (!m.jobId && !isOwnMedia(m.url)) throw new UserError(`"${m.name}" panele yüklenmemiş`);
    }
    let params;
    try {
      params = sanitizeParams(model, b.params);
    } catch (e) {
      throw new UserError(e instanceof Error ? e.message : String(e));
    }
    const now = new Date().toISOString();
    const run: Run = {
      ...b,
      id: crypto.randomUUID(),
      rev: 0,
      modelName: model.name,
      params,
      spent: 0,
      stage: "writing",
      stageAt: now,
      reviews: [],
      attempts: [],
      createdAt: now,
    };
    return { run: await writeDoc(RUNS, run) };
  });
}
