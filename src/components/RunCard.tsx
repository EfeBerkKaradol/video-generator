"use client";

import { useState } from "react";
import controlsSnapshot from "@/data/controls.json";
import { displayValue, labelFor, roleLabel } from "@/lib/fields";
import type { Attempt, CreativeControl, ModelDef, PanelState, Params, Qc, Review, Run, Stage } from "@/lib/types";
import { ACTIVE_STAGES } from "@/lib/types";
import { api, messageOf, uploadFile } from "./api";
import { HistoryPicker } from "./HistoryPicker";
import { ParamFields } from "./ParamFields";
import { Button, ErrorNote, Field, Input, Media, Spinner, Textarea } from "./ui";

const STAGE: Record<Stage, string> = {
  writing: "Prompt yazılıyor",
  checking: "Hook ve senaryo denetleniyor",
  review: "Onayını bekliyor",
  submit: "Üretime gönderiliyor",
  submitting: "Üretime gönderiliyor",
  manual: "Higgsfield'da Generate'e basmanı bekliyor",
  generating: "Higgsfield üretiyor",
  fetching: "Sonuç indiriliyor",
  qc: "Kalite kontrol yapılıyor",
  improving: "Prompt zayıf noktalara göre düzeltiliyor",
  done: "Hazır",
  paused: "Kredi sınırında durdu",
  unknown: "Yanıt belirsiz",
  error: "Hata",
  stopped: "Durduruldu",
};

const STEPS: { label: string; stages: Stage[] }[] = [
  { label: "Yaz", stages: ["writing"] },
  { label: "Denetle", stages: ["checking", "review"] },
  { label: "Üret", stages: ["submit", "submitting", "manual", "generating", "fetching", "paused", "unknown", "error"] },
  { label: "Kalite", stages: ["qc", "improving"] },
  { label: "Paylaş", stages: ["done"] },
];

type Send = (action: Record<string, unknown>) => Promise<void>;

export function RunCard({
  run,
  state,
  model,
  problem,
  onUpdate,
  onResume,
  onPublish,
  onDelete,
  onReuse,
}: {
  run: Run;
  state: PanelState;
  model?: ModelDef;
  problem?: string;
  onUpdate: (r: Run) => void;
  onResume: () => void;
  onPublish: () => void;
  onDelete: () => void;
  onReuse: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send: Send = async (action) => {
    setBusy(true);
    setError(null);
    try {
      onUpdate((await api<{ run: Run }>(`/api/runs/${run.id}/action`, { rev: run.rev, action })).run);
    } catch (e) {
      setError(messageOf(e));
      const fresh = await api<{ run: Run }>(`/api/runs/${run.id}`).catch(() => null);
      if (fresh) onUpdate(fresh.run);
    } finally {
      setBusy(false);
    }
  };

  const active = ACTIVE_STAGES.includes(run.stage);
  const working = active && run.stage !== "manual" && !problem;
  const step = STEPS.findIndex((s) => s.stages.includes(run.stage));
  const current = run.attempts.at(-1);
  const canStop = ["writing", "checking", "submit", "manual", "improving", "paused"].includes(run.stage);

  return (
    <article className="space-y-5 rounded-2xl border border-line p-4 sm:p-5">
      <header className="space-y-3">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-balance">{run.plan?.title ?? run.idea.slice(0, 80)}</h2>
            <p className="mt-0.5 text-xs text-muted">
              {run.modelName} · {run.mode === "credits" ? `${run.spent} / ${run.settings.creditCap} kredi` : "Unlimited"}
              {current && ` · Deneme ${current.n}`}
            </p>
          </div>
          {canStop && (
            <Button look="quiet" disabled={busy} onClick={() => send({ type: "stop" })}>
              Durdur
            </Button>
          )}
          {!active && (
            <Button look="quiet" disabled={busy} onClick={() => confirm("Bu çalışma silinsin mi?") && onDelete()}>
              Sil
            </Button>
          )}
        </div>
        <ol className="grid grid-cols-5 gap-1.5" aria-label="Aşamalar">
          {STEPS.map((s, i) => (
            <li key={s.label} aria-current={i === step ? "step" : undefined} className="space-y-1">
              <span className={`block h-1 rounded-full ${i < step ? "bg-white/70" : i === step ? "bg-accent" : "bg-line"}`} />
              <span className={`text-xs ${i === step ? "text-white" : "text-muted"}`}>{s.label}</span>
            </li>
          ))}
        </ol>
        <p aria-live="polite" className="flex items-center gap-2.5 text-sm">
          {working && <Spinner />}
          {STAGE[run.stage]}
        </p>
      </header>

      {run.message && <p className="rounded-lg bg-panel px-3 py-2.5 text-sm">{run.message}</p>}
      {problem && (
        <div className="space-y-2">
          <ErrorNote>{problem}</ErrorNote>
          <Button onClick={onResume}>Tekrar dene</Button>
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>

      {run.stage === "review" && <ReviewStep {...{ run, model, busy, send }} />}
      {run.stage === "manual" && <ManualStep {...{ run, state, busy, send }} />}
      {run.stage === "unknown" && (
        <div className="space-y-3">
          {!current?.final && <HistoryPicker kind={run.kind} onPick={(h) => send({ type: "attachJob", jobId: h.id })} />}
          <Button disabled={busy} onClick={() => send({ type: "retry" })}>
            {current?.final ? "Taslağa dön" : run.mode === "credits" ? "Yeniden gönder (tekrar kredi harcar)" : "Yeniden gönder"}
          </Button>
        </div>
      )}
      {(run.stage === "error" || run.stage === "stopped") && (
        <Button disabled={busy} onClick={() => send({ type: "retry" })}>
          {run.stage === "stopped" ? "Devam et" : current?.final ? "Taslağa dön" : "Yeniden dene"}
        </Button>
      )}
      {run.stage === "paused" && <CapStep {...{ run, busy, send }} />}
      {run.stage === "qc" && problem && (
        <Button disabled={busy} onClick={() => send({ type: "skipQc" })}>
          Kalite kontrolü atla
        </Button>
      )}
      {run.stage === "done" && <DoneStep key={run.best} {...{ run, state, busy, send, onPublish, onReuse }} />}

      {run.stage !== "review" && run.stage !== "done" && run.reviews.length > 0 && <ScriptReview reviews={run.reviews} />}
      {run.attempts.some((a) => a.mediaUrl || a.failure) && <Attempts run={run} busy={busy} send={send} />}
    </article>
  );
}

function Scores({ items }: { items: [string, number][] }) {
  return (
    <dl className="grid grid-cols-5 gap-2">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt className="truncate text-xs text-muted">{k}</dt>
          <dd className={`text-lg font-semibold tabular-nums ${v >= 8 ? "text-emerald-400" : v >= 6 ? "text-amber-300" : "text-red-300"}`}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function ScriptReview({ reviews, open = false }: { reviews: Review[]; open?: boolean }) {
  const last = reviews.at(-1)!;
  return (
    <details open={open} className="text-sm">
      <summary className="cursor-pointer text-muted hover:text-white">Senaryo denetimi · {reviews.length} tur</summary>
      <div className="mt-3 space-y-3">
        <Scores
          items={[
            ["Hook", last.scores.hook],
            ["Netlik", last.scores.clarity],
            ["Aksiyon", last.scores.action],
            ["Tutarlılık", last.scores.consistency],
            ["Final", last.scores.ending],
          ]}
        />
        <p className="text-xs text-muted">Puanlar düzeltmeden önceki hal içindir; aşağıdaki düzeltmeler prompta işlendi.</p>
        <p>
          <span className="text-muted">İlk 2 saniye: </span>
          {last.hookTr}
        </p>
        <ul className="space-y-2">
          {reviews.flatMap((r) =>
            r.weaknesses.map((w, i) => (
              <li key={`${r.round}-${i}`}>
                {w.issueTr} <span className="text-emerald-400">{w.fixTr}</span>
              </li>
            )),
          )}
        </ul>
      </div>
    </details>
  );
}

function ReviewStep({ run, model, busy, send }: { run: Run; model?: ModelDef; busy: boolean; send: Send }) {
  const plan = run.plan!;
  const [prompt, setPrompt] = useState(plan.prompt);
  const [params, setParams] = useState<Params>(run.params);
  const [note, setNote] = useState("");
  const [controls, setControls] = useState<CreativeControl[] | null>(null);
  const suggestions = plan.suggestedSettings.filter((s) => String(params[s.name] ?? "") !== s.value);

  const openSettings = () => {
    if (!controls)
      api<{ controls: CreativeControl[] }>(`/api/models/${run.kind}/${run.modelId}`)
        .then((d) => setControls(d.controls))
        .catch(() => setControls([]));
  };

  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed">{plan.summaryTr}</p>
      <ScriptReview reviews={run.reviews} open />
      {suggestions.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-muted">Önerilen ayarlar</p>
          {suggestions.map((s) => (
            <div key={s.name} className="flex items-center gap-3 text-sm">
              <span className="min-w-0 flex-1">
                {labelFor(s.name)}: <b>{s.value}</b> <span className="text-muted">{s.whyTr}</span>
              </span>
              <Button
                onClick={() => {
                  const f = model?.parameters.find((p) => p.name === s.name);
                  const numeric = f ? f.type === "number" : s.name === "duration";
                  setParams({ ...params, [s.name]: numeric ? Number(s.value) : s.value });
                }}
              >
                Uygula
              </Button>
            </div>
          ))}
        </div>
      )}
      <Field label={`Prompt · ${prompt.length} karakter`}>
        <Textarea rows={12} value={prompt} onChange={(e) => setPrompt(e.target.value)} className="font-mono text-[13px]" />
      </Field>
      {model && (
        <details onToggle={openSettings} className="text-sm">
          <summary className="cursor-pointer text-muted hover:text-white">Ayarları değiştir</summary>
          <div className="mt-3">{controls ? <ParamFields {...{ model, controls, params }} onChange={setParams} /> : <Spinner />}</div>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        <Button look="primary" disabled={busy || prompt.trim().length < 10} onClick={() => send({ type: "approve", prompt, params })}>
          {run.mode === "credits" ? "Onayla ve üret" : "Onayla"}
        </Button>
        <NoteForm {...{ note, setNote, busy }} placeholder="Değişiklik iste: daha karanlık olsun…" button="Yeniden yaz" onSend={() => send({ type: "rewrite", feedback: note })} />
      </div>
    </div>
  );
}

function NoteForm({
  note,
  setNote,
  busy,
  placeholder,
  button,
  onSend,
}: {
  note: string;
  setNote: (s: string) => void;
  busy: boolean;
  placeholder: string;
  button: string;
  onSend: () => void;
}) {
  return (
    <form
      className="flex min-w-64 flex-1 gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (note.trim().length > 1) onSend();
      }}
    >
      <Input aria-label={placeholder} value={note} onChange={(e) => setNote(e.target.value)} placeholder={placeholder} />
      <Button type="submit" disabled={busy || note.trim().length < 2} className="shrink-0">
        {button}
      </Button>
    </form>
  );
}

/** Stil kimliklerinin okunur adları. */
const STYLE_NAMES = (controlsSnapshot as unknown as Record<string, CreativeControl[]>).animation_studio_video;

const SITE: Record<string, string> = { animation_studio_video: "https://higgsfield.ai/anime-studio" };

function ManualStep({ run, state, busy, send }: { run: Run; state: PanelState; busy: boolean; send: Send }) {
  const attempt = run.attempts.at(-1)!;
  const [copied, setCopied] = useState(false);
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function copyAndOpen() {
    const tab = window.open(SITE[run.modelId] ?? "https://higgsfield.ai/", "_blank");
    if (tab) tab.opener = null;
    try {
      await navigator.clipboard.writeText(attempt.prompt);
      setCopied(true);
    } catch {
      setError("Prompt kopyalanamadı; aşağıdan elle kopyala.");
    }
  }

  async function attach(file?: File) {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      await send({ type: "attachUpload", url: await uploadFile(file, state.storage) });
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-4">
      {attempt.changesTr && (
        <p className="text-sm">
          <span className="text-muted">Bu denemede değişen: </span>
          {attempt.changesTr}
        </p>
      )}
      <ol className="list-decimal space-y-3 pl-5 text-sm marker:text-muted">
        <li>
          <Button look="primary" onClick={copyAndOpen}>
            {copied ? "Kopyalandı · tekrar aç" : "Promptu kopyala, Higgsfield'ı aç"}
          </Button>
        </li>
        <li>
          Modeli <b>{run.modelName}</b> seç, ayarları böyle yap ve <b>Unlimited</b> anahtarını aç:
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
            {Object.entries(attempt.params).map(([k, v]) => (
              <div key={k} className="flex min-w-0 justify-between gap-2 border-b border-line py-1">
                <dt className="truncate text-muted">{labelFor(k)}</dt>
                <dd className="truncate font-medium">{displayValue(k, v, STYLE_NAMES)}</dd>
              </div>
            ))}
          </dl>
          {run.medias.length > 0 && (
            <ul className="mt-2 space-y-1">
              {run.medias.map((m) => (
                <li key={m.url}>
                  {roleLabel(m.role)}:{" "}
                  <a href={m.url} target="_blank" rel="noreferrer" download className="underline underline-offset-2">
                    {m.name}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </li>
        <li>
          Generate&apos;e bas.{" "}
          {state.higgsfield.connected
            ? "Bitince panel sonucu kendisi bulur ve kalite kontrole alır."
            : "Bitince dosyayı buraya yükle. Higgsfield'ı bağlarsan panel sonucu kendisi alır."}
        </li>
      </ol>
      <div className="flex flex-wrap gap-2">
        {state.higgsfield.connected && <Button onClick={() => setPicking(!picking)}>Geçmişten seç</Button>}
        <label className="flex min-h-10 cursor-pointer items-center rounded-lg border border-line px-3.5 text-sm focus-within:border-accent hover:border-muted">
          {uploading ? "Yükleniyor…" : "Dosya yükle"}
          <input
            type="file"
            className="sr-only"
            disabled={uploading || busy}
            accept={run.kind === "video" ? "video/mp4,video/quicktime,video/webm" : "image/png,image/jpeg,image/webp"}
            onChange={(e) => attach(e.target.files?.[0])}
          />
        </label>
      </div>
      {picking && <HistoryPicker kind={run.kind} onPick={(h) => send({ type: "attachJob", jobId: h.id })} />}
      <ErrorNote>{error}</ErrorNote>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted hover:text-white">Promptu gör</summary>
        <p className="mt-2 font-mono text-[13px] leading-relaxed whitespace-pre-wrap select-all">{attempt.prompt}</p>
      </details>
    </div>
  );
}

function CapStep({ run, busy, send }: { run: Run; busy: boolean; send: Send }) {
  const [cap, setCap] = useState(run.settings.creditCap);
  return (
    <div className="flex items-end gap-2">
      <Field label="Yeni kredi üst sınırı">
        <Input type="number" min={run.settings.creditCap} value={cap} onChange={(e) => setCap(Number(e.target.value))} />
      </Field>
      <Button look="primary" disabled={busy || cap <= run.settings.creditCap} onClick={() => send({ type: "raiseCap", creditCap: cap })}>
        Sınırı yükselt ve devam et
      </Button>
    </div>
  );
}

function DoneStep({
  run,
  state,
  busy,
  send,
  onPublish,
  onReuse,
}: {
  run: Run;
  state: PanelState;
  busy: boolean;
  send: Send;
  onPublish: () => void;
  onReuse: () => void;
}) {
  const [note, setNote] = useState("");
  const [final, setFinal] = useState<{ credits?: number; error?: string } | null>(null);
  const a = run.attempts.find((x) => x.n === run.best);
  if (!a?.mediaUrl) return null;
  const draft = run.modelId === "animation_studio_video" && a.jobId && a.params.resolution === "480p" && state.higgsfield.connected;

  const askFinal = () =>
    api<{ credits: number }>("/api/quote", { runId: run.id, rev: run.rev })
      .then(setFinal)
      .catch((e) => setFinal({ error: messageOf(e) }));

  async function again() {
    const extra: Record<string, unknown> = {};
    if (run.mode === "credits") {
      const next = run.spent + (run.attempts.find((x) => x.cost && !x.final)?.cost ?? 0);
      if (!confirm(`Yeni üretim için bu çalışmanın sınırı ${Math.max(next, run.settings.creditCap)} kredi olacak. Devam?`)) return;
      extra.creditCap = Math.max(next, run.settings.creditCap);
    }
    await send({ type: "again", feedback: note, ...extra });
  }

  return (
    <div className="grid gap-5 sm:grid-cols-[minmax(0,240px)_1fr]">
      <Media url={a.mediaUrl} mime={a.mime} controls className="max-h-[430px] w-full rounded-xl" />
      <div className="min-w-0 space-y-4">
        {a.qc && <QcReport qc={a.qc} tech={a.tech?.issues ?? []} />}
        <div className="flex flex-wrap gap-2">
          <Button look="primary" disabled={busy} onClick={onPublish}>
            Beğendim, Instagram&apos;da paylaş
          </Button>
          <a href={a.mediaUrl} download className="flex min-h-10 items-center rounded-lg border border-line px-3.5 text-sm hover:border-muted">
            İndir
          </a>
          <Button disabled={busy} aria-pressed={Boolean(run.liked)} onClick={() => send({ type: "like", liked: !run.liked })}>
            {run.liked ? "★ Favori" : "☆ Favorile"}
          </Button>
          <Button onClick={onReuse}>Fikri yeniden kullan</Button>
        </div>
        <NoteForm {...{ note, setNote, busy }} placeholder="Beğenmediğin yeri yaz: final daha sert olsun…" button="Düzelt ve üret" onSend={again} />
        {draft &&
          (final?.credits !== undefined ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span>1080p son hal {final.credits} kredi.</span>
              <Button look="light" disabled={busy} onClick={() => send({ type: "finalize", maxCredits: final.credits })}>
                {final.credits} kredi harca
              </Button>
              <Button look="quiet" onClick={() => setFinal(null)}>
                Vazgeç
              </Button>
            </div>
          ) : (
            <Button onClick={askFinal}>1080p son halini al (kredi)</Button>
          ))}
        <ErrorNote>{final?.error}</ErrorNote>
      </div>
    </div>
  );
}

const SEVERITY = { critical: "Kritik", major: "Önemli", minor: "Küçük" };

function QcReport({ qc, tech }: { qc: Qc; tech: string[] }) {
  return (
    <div className="space-y-3 text-sm">
      <p>
        <b className={qc.passed ? "text-emerald-400" : "text-amber-300"}>
          {qc.score}/10 {qc.passed ? "geçti" : "geçmedi"}
        </b>{" "}
        {qc.verdictTr}
      </p>
      <Scores
        items={[
          ["Hook", qc.scores.hook],
          ["Prompt", qc.scores.promptMatch],
          ["Hareket", qc.scores.motion],
          ["Tutarlılık", qc.scores.consistency],
          ["Teknik", qc.scores.technical],
        ]}
      />
      {(qc.issues.length > 0 || tech.length > 0) && (
        <ul className="space-y-1.5">
          {qc.issues.map((i, n) => (
            <li key={n}>
              <span className={i.severity === "critical" ? "text-red-300" : i.severity === "major" ? "text-amber-300" : "text-muted"}>
                {SEVERITY[i.severity]} · {i.at}
              </span>{" "}
              {i.issueTr}
            </li>
          ))}
          {tech.map((t) => (
            <li key={t}>
              <span className="text-muted">Ölçüm</span> {t}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Attempts({ run, busy, send }: { run: Run; busy: boolean; send: Send }) {
  return (
    <details className="text-sm" open={run.stage !== "done" && run.attempts.length > 1}>
      <summary className="cursor-pointer text-muted hover:text-white">Denemeler · {run.attempts.length}</summary>
      <ul className="mt-3 space-y-4">
        {[...run.attempts].reverse().map((a: Attempt) => (
          <li key={a.n} className="flex gap-4">
            {a.mediaUrl && <Media url={a.mediaUrl} mime={a.mime} className="h-28 w-16 shrink-0 rounded-md" />}
            <div className="min-w-0 flex-1 space-y-1.5">
              <p>
                {a.final ? "1080p son hal" : `Deneme ${a.n}`}
                {a.qc && ` · ${a.qc.score}/10`}
                {a.cost ? ` · ${a.cost} kredi` : ""}
                {a.failure && <span className="text-red-300"> · {a.failure}</span>}
              </p>
              {a.changesTr && <p className="text-muted">{a.changesTr}</p>}
              <details>
                <summary className="cursor-pointer text-xs text-muted hover:text-white">Prompt ve rapor</summary>
                <div className="mt-2 space-y-3">
                  {a.qc && <QcReport qc={a.qc} tech={a.tech?.issues ?? []} />}
                  <p className="font-mono text-xs leading-relaxed whitespace-pre-wrap">{a.prompt}</p>
                </div>
              </details>
            </div>
            {run.stage === "done" && a.mediaUrl && a.n !== run.best && (
              <Button disabled={busy} onClick={() => send({ type: "pick", attempt: a.n })}>
                Bunu seç
              </Button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
