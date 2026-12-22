// Üretim hattı: yaz → denetle → (onay) → üret → indir → kalite kontrol → gerekirse promptu düzelt ve yeniden üret.
//
// Her aşama tek istekte biter ve kaydedilir; panel açık olduğu sürece sıradaki aşamayı ister,
// kapatılırsa kaldığı yerden devam eder. Kredi harcayan tek yer submitAttempt'tir.
import { improvePrompt, qualityCheck, reviewPlan, writePlan } from "./ai";
import { sanitizeParams } from "./fields";
import { ToolError } from "./higgsfield/client";
import { getControls, getModel, listModels } from "./higgsfield/catalog";
import { findByPrompt, jobStatus, quote, submit, uploadMedias } from "./higgsfield/jobs";
import { UserError } from "./http";
import { inspectImage, inspectVideo, withTemp } from "./media";
import { ConflictError, downloadTo, isOwnMedia, readDocRev, saveMedia, writeDoc } from "./storage";
import type { Attempt, Params, Run, Stage } from "./types";

export const RUNS = "runs";
const MAX_REVIEWS = 2;
const GOOD_SCRIPT = 8;
/** "submitting" bundan uzun sürerse yanıt kaybolmuştur; kendiliğinden tekrar gönderilmez. */
const SUBMIT_TIMEOUT = 6 * 60_000;

const go = (run: Run, stage: Stage, extra: Partial<Run> = {}): Run => ({
  ...run,
  message: undefined,
  ...extra,
  stage,
  stageAt: new Date().toISOString(),
});

const lastOf = (run: Run) => run.attempts[run.attempts.length - 1];
const patchLast = (run: Run, patch: Partial<Attempt>): Attempt[] =>
  run.attempts.map((a, i) => (i === run.attempts.length - 1 ? { ...a, ...patch } : a));

const isDraftResult = (a: Attempt) => Boolean(a.mediaUrl) && !a.final;

function bestAttempt(attempts: Attempt[]): number | undefined {
  return attempts.filter(isDraftResult).sort((a, b) => (b.qc?.score ?? 0) - (a.qc?.score ?? 0) || b.n - a.n)[0]?.n;
}

function finish(run: Run, message?: string): Run {
  const last = lastOf(run);
  return go(run, "done", { best: last?.qc?.passed ? last.n : bestAttempt(run.attempts), feedback: undefined, message });
}

/** Deneme hakkı varsa promptu düzeltmeye, yoksa sonuca geçer. */
function afterAttempt(run: Run): Run {
  const last = lastOf(run);
  if (last.qc?.passed || (last.mediaUrl && !last.qc)) return finish(run);
  if (run.attempts.filter((a) => !a.final).length < run.settings.maxAttempts) return go(run, "improving");
  if (bestAttempt(run.attempts) !== undefined)
    return finish(run, "Deneme hakkı bitti. En yüksek puanlı sonuç seçildi.");
  return go(run, "error", { message: last.failure ?? "Üretim başarısız" });
}

/** Yeni deneme başlarken önceki seçim ve bekleyen not temizlenir. */
const SENT = { best: undefined, pendingChange: undefined };

const newAttempt = (run: Run, extra: Partial<Attempt> = {}): Attempt => ({
  n: run.attempts.length + 1,
  prompt: run.plan!.prompt,
  params: run.params,
  startedAt: new Date().toISOString(),
  ...extra,
});

async function submitAttempt(run: Run): Promise<Run> {
  const model = await getModel(run.kind, run.modelId);
  const autoUnlimited = run.mode === "unlimited" && (await listModels(run.kind)).autoUnlimited && model.supports_unlim;
  const changesTr = run.pendingChange;

  // Unlimited hakkı yalnızca Higgsfield sitesinde geçerliyse üretimi kullanıcı orada başlatır
  if (run.mode === "unlimited" && !autoUnlimited)
    return go(run, "manual", { ...SENT, attempts: [...run.attempts, newAttempt(run, { changesTr })] });

  const medias = await uploadMedias(run.medias);
  const req = { kind: run.kind, modelId: run.modelId, prompt: run.plan!.prompt, params: sanitizeParams(model, run.params), medias };
  const cost = run.mode === "credits" ? await quote(req) : 0;
  if (run.spent + cost > run.settings.creditCap && run.mode === "credits")
    return go(run, "paused", {
      medias,
      message: `Bu üretim ${cost} kredi. Harcanan ${run.spent}, üst sınır ${run.settings.creditCap}. Devam etmek için sınırı yükselt.`,
    });

  // Önce niyeti kaydet: aynı sürümü yalnızca bir istek yazabilir, yani üretim bir kez gönderilir
  const claimed = await writeDoc(
    RUNS,
    go(run, "submitting", { ...SENT, medias, spent: run.spent + cost, attempts: [...run.attempts, newAttempt(run, { cost, changesTr })] }),
  );
  return settle(claimed, cost, () => submit(req, run.mode === "unlimited"));
}

/** Gönderim sonucunu işler. Yanıt kaybolursa sonuç "belirsiz" kalır; otomatik tekrar yok. */
async function settle(claimed: Run, cost: number, send: () => ReturnType<typeof submit>): Promise<Run> {
  const refund = (message: string) =>
    go(claimed, "error", { message, spent: claimed.spent - cost, attempts: claimed.attempts.slice(0, -1) });
  try {
    const { jobId, rejection } = await send();
    if (jobId) return go(claimed, "generating", { attempts: patchLast(claimed, { jobId }) });
    if (rejection) return refund(rejection);
  } catch (e) {
    if (e instanceof ToolError) return refund(e.message);
    console.error("Gönderim yanıtı alınamadı:", e);
  }
  return go(claimed, "unknown", { message: UNKNOWN });
}

const UNKNOWN =
  "Higgsfield'dan yanıt alınamadı; üretim başlamış olabilir. Tekrar kredi harcanmasın diye yeniden gönderilmedi. Higgsfield geçmişinden sonucu seç ya da yeniden gönder.";

async function checkJob(run: Run): Promise<Run | null> {
  const job = await jobStatus(lastOf(run).jobId!);
  if (job.status === "completed" && job.result_url)
    return go(run, "fetching", { attempts: patchLast(run, { sourceUrl: job.result_url }) });
  if (/^(failed|error|nsfw|ip_detected|cancel+ed|not_found)$/.test(job.status))
    return afterAttempt({ ...run, attempts: patchLast(run, { failure: job.error || `Higgsfield: ${job.status}` }) });
  return null;
}

async function fetchResult(run: Run): Promise<Run> {
  const url = lastOf(run).sourceUrl!;
  return withTemp(async (dir) => {
    const { mime, bytes } = await downloadTo(url, `${dir}/out`);
    const mediaUrl = await saveMedia(`${dir}/out`, mime);
    const attempts = patchLast(run, { mediaUrl, mime, bytes });
    return lastOf(run).final ? go(run, "done", { attempts, best: lastOf(run).n }) : go(run, "qc", { attempts });
  });
}

async function runQc(run: Run): Promise<Run> {
  const a = lastOf(run);
  return withTemp(async (dir) => {
    await downloadTo(a.mediaUrl!, `${dir}/in`);
    const aspect = typeof a.params.aspect_ratio === "string" ? a.params.aspect_ratio : undefined;
    const video = run.kind === "video";
    const copy = `${dir}/${video ? "copy.mp4" : "copy.jpg"}`;
    const tech = video
      ? await inspectVideo(`${dir}/in`, copy, {
          duration: Number(a.params.duration) || undefined,
          aspect,
          audio: a.params.sound !== false && a.params.generate_audio !== false && a.params.sound !== "off",
        })
      : await inspectImage(`${dir}/in`, copy, aspect);
    const qc = await qualityCheck(run, a, tech, copy, video ? "video/mp4" : "image/jpeg");
    return afterAttempt({ ...run, attempts: patchLast(run, { tech, qc }) });
  });
}

/** Sıradaki adımı çalıştırır. Değişiklik yoksa aynı belgeyi döner. */
export async function advance(run: Run): Promise<Run> {
  const next = await step(run);
  return next ? writeDoc(RUNS, next) : run;
}

async function step(run: Run): Promise<Run | null> {
  switch (run.stage) {
    case "writing": {
      const model = await getModel(run.kind, run.modelId);
      const plan = await writePlan(run, model, await getControls(run.kind, run.modelId));
      return go(run, "checking", { plan, reviews: [], feedback: undefined });
    }
    case "checking": {
      const { review, prompt } = await reviewPlan(run, await getModel(run.kind, run.modelId));
      const reviews = [...run.reviews, review];
      const weak = review.scores.hook < GOOD_SCRIPT || Object.values(review.scores).some((s) => s < 6);
      const next = { reviews, plan: { ...run.plan!, prompt } };
      if (weak && reviews.length < MAX_REVIEWS) return go(run, "checking", next);
      return go(run, run.settings.autoStart ? "submit" : "review", next);
    }
    case "submit":
      return submitAttempt(run);
    case "submitting":
      return Date.now() - Date.parse(run.stageAt) > SUBMIT_TIMEOUT ? go(run, "unknown", { message: UNKNOWN }) : null;
    case "manual": {
      const jobId = await findByPrompt(run.kind, lastOf(run).prompt, Date.parse(run.stageAt));
      return jobId ? go(run, "generating", { attempts: patchLast(run, { jobId }) }) : null;
    }
    case "generating":
      return checkJob(run);
    case "fetching":
      return fetchResult(run);
    case "qc":
      return runQc(run);
    case "improving": {
      const { prompt, changesTr } = await improvePrompt(run, await getModel(run.kind, run.modelId));
      return go(run, "submit", { plan: { ...run.plan!, prompt }, feedback: undefined, pendingChange: changesTr });
    }
    default:
      return null;
  }
}

// --- Kullanıcının verdiği kararlar ---

export type Action =
  | { type: "approve"; prompt: string; params: Params; creditCap?: number }
  | { type: "rewrite"; feedback: string }
  | { type: "attachJob"; jobId: string }
  | { type: "attachUpload"; url: string }
  | { type: "retry" }
  | { type: "raiseCap"; creditCap: number }
  | { type: "again"; feedback: string; creditCap?: number }
  | { type: "skipQc" }
  | { type: "stop" }
  | { type: "pick"; attempt: number }
  | { type: "like"; liked: boolean }
  | { type: "caption"; caption: string; hashtags: string[] }
  | { type: "finalize"; maxCredits: number };

const FINAL_MODEL = "animation_studio_video";

function requireStage(run: Run, ...stages: Stage[]) {
  if (!stages.includes(run.stage)) throw new UserError("Bu işlem şu anki aşamada yapılamaz", 409);
}

export async function finalQuote(run: Run): Promise<number> {
  const draft = run.attempts.find((a) => a.n === run.best);
  if (run.kind !== "video" || run.modelId !== FINAL_MODEL || !draft?.jobId || draft.params.resolution !== "480p")
    throw new UserError("1080p son hal yalnızca Higgsfield'da üretilmiş Anime Studio taslakları için alınabilir");
  return quote({ kind: "video", modelId: FINAL_MODEL, params: { draft_job_id: draft.jobId, resolution: "1080p" }, medias: [] });
}

async function finalize(run: Run, maxCredits: number): Promise<Run> {
  requireStage(run, "done");
  const cost = await finalQuote(run);
  if (cost > maxCredits) throw new UserError(`Fiyat değişmiş: ${cost} kredi. Yeniden onayla.`);
  const draft = run.attempts.find((a) => a.n === run.best)!;
  const claimed = await writeDoc(
    RUNS,
    go(run, "submitting", {
      spent: run.spent + cost,
      attempts: [
        ...run.attempts,
        newAttempt(run, { prompt: draft.prompt, params: { ...draft.params, resolution: "1080p" }, cost, final: true, changesTr: "Beğenilen taslağın 1080p hali" }),
      ],
    }),
  );
  return settle(claimed, cost, () =>
    submit({ kind: "video", modelId: FINAL_MODEL, params: { draft_job_id: draft.jobId, resolution: "1080p" }, medias: [] }, false),
  );
}

export async function act(run: Run, action: Action): Promise<Run> {
  switch (action.type) {
    case "approve": {
      requireStage(run, "review");
      const model = await getModel(run.kind, run.modelId);
      return go(run, "submit", {
        plan: { ...run.plan!, prompt: action.prompt },
        params: sanitizeParams(model, action.params),
        settings: { ...run.settings, creditCap: action.creditCap ?? run.settings.creditCap },
      });
    }
    case "rewrite":
      requireStage(run, "review", "manual", "error");
      // Henüz üretilmemiş deneme sayılmaz
      return go(run, "writing", {
        feedback: action.feedback,
        attempts: run.stage === "manual" ? run.attempts.slice(0, -1) : run.attempts,
      });
    case "attachJob": {
      requireStage(run, "manual", "unknown");
      return go(run, "generating", { attempts: patchLast(run, { jobId: action.jobId }) });
    }
    case "attachUpload":
      requireStage(run, "manual", "unknown");
      if (!isOwnMedia(action.url)) throw new UserError("Dosya panele yüklenmemiş");
      return go(run, "fetching", { attempts: patchLast(run, { sourceUrl: action.url }) });
    case "retry":
      requireStage(run, "error", "unknown", "stopped", "paused");
      if (!run.plan) return go(run, "writing");
      if (run.stage === "stopped") return go(run, "review"); // üretim yine onayla başlar
      if (lastOf(run)?.final) return go(run, "done", { attempts: run.attempts.slice(0, -1) });
      return go(run, run.stage === "error" && lastOf(run)?.failure ? "improving" : "submit", {
        settings: { ...run.settings, maxAttempts: Math.max(run.settings.maxAttempts, run.attempts.length + 1) },
      });
    case "raiseCap":
      requireStage(run, "paused");
      return go(run, "submit", { settings: { ...run.settings, creditCap: action.creditCap } });
    case "again":
      requireStage(run, "done");
      return go(run, "improving", {
        feedback: action.feedback,
        settings: {
          ...run.settings,
          maxAttempts: run.attempts.filter((a) => !a.final).length + 1,
          creditCap: action.creditCap ?? run.settings.creditCap,
        },
      });
    case "skipQc":
      requireStage(run, "qc");
      return finish(run);
    case "stop":
      requireStage(run, "writing", "checking", "review", "submit", "manual", "improving", "paused");
      return bestAttempt(run.attempts) !== undefined
        ? finish({ ...run, attempts: run.attempts.filter((a) => a.mediaUrl || a.failure) })
        : go(run, "stopped", { attempts: run.attempts.filter((a) => a.mediaUrl || a.failure) });
    case "pick":
      requireStage(run, "done");
      if (!run.attempts.some((a) => a.n === action.attempt && a.mediaUrl)) throw new UserError("Bu denemenin sonucu yok");
      return { ...run, best: action.attempt };
    case "like":
      requireStage(run, "done");
      return { ...run, liked: action.liked };
    case "caption":
      return { ...run, plan: { ...run.plan!, caption: action.caption, hashtags: action.hashtags } };
    case "finalize":
      return finalize(run, action.maxCredits);
  }
}

/** İstemcinin gördüğü sürümü okur; daha yenisi varsa sonraki yazma ConflictError verir. */
export async function loadRun(id: string, rev: number): Promise<Run> {
  const run = await readDocRev<Run>(RUNS, id, rev);
  if (!run) throw new ConflictError();
  return run;
}
