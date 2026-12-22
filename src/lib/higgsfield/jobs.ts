// Fiyat sorma, üretim başlatma, durum ve geçmiş.
import { promises as fs } from "node:fs";
import { withTemp } from "../media";
import { downloadTo, extFor } from "../storage";
import type { HistoryItem, Kind, MediaRef, Params } from "../types";
import { callTool } from "./client";

type Request = { kind: Kind; modelId: string; prompt?: string; params: Params; medias: MediaRef[] };

function toolParams({ modelId, prompt, params, medias }: Request) {
  const ready = medias.filter((m) => m.jobId || m.mediaId);
  return {
    ...params,
    model: modelId,
    ...(prompt ? { prompt } : {}),
    ...(ready.length ? { medias: ready.map((m) => ({ role: m.role, value: m.jobId ?? m.mediaId })) } : {}),
  };
}

export async function quote(req: Request): Promise<number> {
  const r = await callTool<{ cost?: { credits_exact?: number; credits?: number } }>(`estimate_${req.kind}_cost`, {
    params: toolParams(req),
  });
  const credits = r.cost?.credits_exact ?? r.cost?.credits;
  if (typeof credits !== "number") throw new Error("Higgsfield fiyat vermedi");
  return credits;
}

/** Referansları Higgsfield'a yükler; her dosya bir kez yüklenir. */
export async function uploadMedias(medias: MediaRef[]): Promise<MediaRef[]> {
  return Promise.all(
    medias.map(async (m) => {
      if (m.jobId || m.mediaId) return m;
      return withTemp(async (dir) => {
        const file = `${dir}/ref`;
        const { mime } = await downloadTo(m.url, file);
        const { uploads } = await callTool<{ uploads: { upload_url: string; media_id: string; content_type: string }[] }>(
          "media_upload",
          { filename: `reference.${extFor(mime)}`, content_type: mime },
        );
        const [u] = uploads;
        const put = await fetch(u.upload_url, {
          method: "PUT",
          headers: { "Content-Type": u.content_type },
          body: new Uint8Array(await fs.readFile(file)),
        });
        if (!put.ok) throw new Error(`Referans yüklenemedi (${put.status})`);
        await callTool("media_confirm", { media_id: u.media_id, type: mime.split("/")[0] });
        return { ...m, mediaId: u.media_id };
      });
    }),
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Yanıttaki iş numarasını bulur: jobs[].job_id ya da benzer bir alan. */
export function findJobId(v: unknown): string | null {
  if (Array.isArray(v)) {
    for (const x of v) {
      const id = findJobId(x);
      if (id) return id;
    }
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.job_id === "string" && UUID.test(o.job_id)) return o.job_id;
  for (const k of ["jobs", "results", "items", "generations"]) {
    const id = findJobId(o[k]);
    if (id) return id;
  }
  if (typeof o.id === "string" && UUID.test(o.id) && ("status" in o || "index" in o)) return o.id;
  return null;
}

/** Reddedilen isteğin nedeni (yanıt başarılı görünse de iş başlamamış olabilir). */
export function findRejection(v: unknown): string | null {
  if (Array.isArray(v)) return v.map(findRejection).find(Boolean) ?? null;
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (o.unlim_choice) return "Higgsfield unlimited/kredi seçimi istedi, üretim başlatılmadı.";
  if (typeof o.error === "string") return o.error;
  if (o.error && typeof o.error === "object" && typeof (o.error as { message?: unknown }).message === "string")
    return (o.error as { message: string }).message;
  for (const k of ["errors", "jobs", "results", "items"]) {
    const r = findRejection(o[k]);
    if (r) return r;
  }
  return null;
}

export async function submit(req: Request, unlimited: boolean): Promise<{ jobId?: string; rejection?: string }> {
  const r = await callTool(`generate_${req.kind}_batch`, {
    requests: [{ index: 0, params: { ...toolParams(req), use_unlim: unlimited } }],
  });
  const jobId = findJobId(r) ?? undefined;
  return jobId ? { jobId } : { rejection: findRejection(r) ?? undefined };
}

export type JobStatus = { status: string; result_url?: string; error?: string };

export async function jobStatus(jobId: string): Promise<JobStatus> {
  const r = await callTool<{ jobs: JobStatus[] }>("jobs_wait", {
    jobs: [{ index: 0, job_id: jobId }],
    timeout_seconds: 0,
  });
  if (!r.jobs?.[0]) throw new Error("Higgsfield işin durumunu vermedi");
  return r.jobs[0];
}

type Generation = {
  id: string;
  model: string;
  status: string;
  params?: { prompt?: string; original_prompt?: string };
  results?: { rawUrl?: string };
  createdAt: number;
};

export async function history(kind: Kind, size = 24): Promise<(HistoryItem & { originalPrompt: string })[]> {
  const r = await callTool<{ items: Generation[] }>("show_generations", { type: kind, size });
  return r.items
    .filter((g) => g.status === "completed" && g.results?.rawUrl)
    .map((g) => ({
      id: g.id,
      model: g.model,
      prompt: g.params?.prompt ?? "",
      originalPrompt: g.params?.original_prompt ?? "",
      url: g.results!.rawUrl!,
      createdAt: g.createdAt * 1000,
    }));
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 300);

/** Higgsfield sitesinde elle başlatılan üretimi promptundan tanır. */
export async function findByPrompt(kind: Kind, prompt: string, since: number): Promise<string | null> {
  const wanted = norm(prompt);
  const hit = (await history(kind)).find(
    (g) => g.createdAt >= since - 60_000 && (norm(g.prompt) === wanted || norm(g.originalPrompt) === wanted),
  );
  return hit?.id ?? null;
}
