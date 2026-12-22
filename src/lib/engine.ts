// Üretim hattı: yaz → denetle → (onay) → Higgsfield'da üret → kalite kontrol → gerekirse promptu düzelt ve yeniden üret.
//
// Üretimi kullanıcı Higgsfield sitesinde başlatır (unlimited yalnızca orada geçerli) ve sonucu panele verir.
// Her aşama kaydedilir; panel kapatılırsa kaldığı yerden devam eder.
import { improvePrompt, qualityCheck, reviewPlan, writePlan } from "./ai";
import { controlsFor, getModel } from "./catalog";
import { sanitizeParams } from "./fields";
import { inspectImage, inspectVideo } from "./media";
import { checkLink, openMedia, UserError } from "./storage";
import type { Attempt, Params, Run, Stage } from "./types";

const MAX_REVIEWS = 2;
const GOOD_SCRIPT = 8;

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

function bestAttempt(attempts: Attempt[]): number | undefined {
  return attempts.filter((a) => a.mediaUrl).sort((a, b) => (b.qc?.score ?? 0) - (a.qc?.score ?? 0) || b.n - a.n)[0]?.n;
}

function finish(run: Run, message?: string): Run {
  const last = lastOf(run);
  return go(run, "done", { best: last?.qc?.passed ? last.n : bestAttempt(run.attempts), feedback: undefined, message });
}

/** Deneme hakkı varsa promptu düzeltmeye, yoksa sonuca geçer. */
function afterQc(run: Run): Run {
  if (lastOf(run).qc?.passed) return finish(run);
  if (run.attempts.length < run.settings.maxAttempts) return go(run, "improving");
  return finish(run, "Deneme hakkı bitti. En yüksek puanlı sonuç seçildi.");
}

/** Yeni deneme: kullanıcı promptu Higgsfield'a götürür. */
const produce = (run: Run, changesTr?: string): Run =>
  go(run, "manual", {
    best: undefined,
    attempts: [
      ...run.attempts,
      { n: run.attempts.length + 1, prompt: run.plan!.prompt, params: run.params, startedAt: new Date().toISOString(), changesTr },
    ],
  });

async function runQc(run: Run): Promise<Run> {
  const a = lastOf(run);
  const file = await openMedia(a.mediaUrl!);
  const aspect = typeof a.params.aspect_ratio === "string" ? a.params.aspect_ratio : undefined;
  const { tech, frames } =
    run.kind === "video"
      ? await inspectVideo(file, {
          duration: Number(a.params.duration) || undefined,
          aspect,
          audio: a.params.sound !== false && a.params.generate_audio !== false && a.params.sound !== "off",
        })
      : await inspectImage(file, aspect);
  const qc = await qualityCheck(run, a, tech, frames);
  return afterQc({ ...run, attempts: patchLast(run, { tech, qc }) });
}

/** Sıradaki adımı çalıştırır; yapılacak iş yoksa null. */
export async function step(run: Run): Promise<Run | null> {
  const model = getModel(run.kind, run.modelId);
  switch (run.stage) {
    case "writing":
      return go(run, "checking", { plan: await writePlan(run, model, controlsFor(run.modelId)), reviews: [], feedback: undefined });
    case "checking": {
      const { review, prompt } = await reviewPlan(run, model);
      const reviews = [...run.reviews, review];
      const weak = review.scores.hook < GOOD_SCRIPT || Object.values(review.scores).some((s) => s < 6);
      const next = { reviews, plan: { ...run.plan!, prompt } };
      if (weak && reviews.length < MAX_REVIEWS) return go(run, "checking", next);
      return run.settings.autoStart ? produce({ ...run, ...next }) : go(run, "review", next);
    }
    case "qc":
      return runQc(run);
    case "improving": {
      const { prompt, changesTr } = await improvePrompt(run, model);
      return produce({ ...run, plan: { ...run.plan!, prompt }, feedback: undefined }, changesTr);
    }
    default:
      return null;
  }
}

// --- Kullanıcının verdiği kararlar ---

export type Action =
  | { type: "approve"; prompt: string; params: Params }
  | { type: "rewrite"; feedback: string }
  | { type: "attachLink"; text: string }
  | { type: "attachFile"; url: string; mime: string }
  | { type: "resume" }
  | { type: "again"; feedback: string }
  | { type: "skipQc" }
  | { type: "stop" }
  | { type: "pick"; attempt: number }
  | { type: "like"; liked: boolean };

function requireStage(run: Run, ...stages: Stage[]) {
  if (!stages.includes(run.stage)) throw new UserError("Bu işlem şu anki aşamada yapılamaz");
}

function attach(run: Run, mediaUrl: string, mime: string): Run {
  if (!mime.startsWith(`${run.kind}/`)) throw new UserError(run.kind === "video" ? "Bu bir video değil" : "Bu bir görsel değil");
  return go(run, "qc", { attempts: patchLast(run, { mediaUrl, mime }) });
}

export async function act(run: Run, action: Action): Promise<Run> {
  switch (action.type) {
    case "approve":
      requireStage(run, "review");
      return produce({
        ...run,
        plan: { ...run.plan!, prompt: action.prompt },
        params: sanitizeParams(getModel(run.kind, run.modelId), action.params),
      });
    case "rewrite":
      requireStage(run, "review", "manual");
      // Henüz üretilmemiş deneme sayılmaz
      return go(run, "writing", { feedback: action.feedback, attempts: run.attempts.filter((a) => a.mediaUrl) });
    case "attachLink": {
      requireStage(run, "manual");
      const { url, mime } = await checkLink(action.text);
      return attach(run, url, mime);
    }
    case "attachFile":
      requireStage(run, "manual");
      return attach(run, action.url, action.mime);
    case "resume":
      requireStage(run, "stopped");
      return go(run, run.plan && run.reviews.length ? "review" : "writing");
    case "again":
      requireStage(run, "done");
      return go(run, "improving", {
        feedback: action.feedback,
        settings: { ...run.settings, maxAttempts: Math.max(run.settings.maxAttempts, run.attempts.length + 1) },
      });
    case "skipQc":
      requireStage(run, "qc");
      return finish(run);
    case "stop": {
      requireStage(run, "writing", "checking", "review", "manual", "improving");
      const next = { ...run, attempts: run.attempts.filter((a) => a.mediaUrl) };
      return next.attempts.length ? finish(next) : go(next, "stopped");
    }
    case "pick":
      requireStage(run, "done");
      return { ...run, best: action.attempt };
    case "like":
      requireStage(run, "done");
      return { ...run, liked: action.liked };
  }
}
