"use client";

import { useState } from "react";
import { controlsFor } from "@/lib/catalog";
import type { Action } from "@/lib/engine";
import { displayValue, labelFor, roleLabel } from "@/lib/fields";
import { actOnRun, getRun, messageOf } from "@/lib/panel";
import { saveMedia } from "@/lib/storage";
import type { Attempt, MediaRef, ModelDef, Params, Qc, Review, Run, Stage } from "@/lib/types";
import { ACTIVE_STAGES } from "@/lib/types";
import { ParamFields } from "./ParamFields";
import { Button, ErrorNote, Field, Input, Media, Spinner, Textarea, useMediaUrl } from "./ui";

const STAGE: Record<Stage, string> = {
  writing: "Prompt yazılıyor",
  checking: "Hook ve senaryo denetleniyor",
  review: "Onayını bekliyor",
  manual: "Higgsfield'da üretip sonucu vermeni bekliyor",
  qc: "Kalite kontrol yapılıyor",
  improving: "Prompt zayıf noktalara göre düzeltiliyor",
  done: "Hazır",
  stopped: "Durduruldu",
};

const STEPS: { label: string; stages: Stage[] }[] = [
  { label: "Yaz", stages: ["writing"] },
  { label: "Denetle", stages: ["checking", "review"] },
  { label: "Üret", stages: ["manual"] },
  { label: "Kalite", stages: ["qc", "improving"] },
  { label: "Paylaş", stages: ["done"] },
];

type Send = (action: Action) => Promise<boolean>;

export function RunCard({
  run,
  model,
  problem,
  onUpdate,
  onResume,
  onPublish,
  onDelete,
  onReuse,
}: {
  run: Run;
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
      onUpdate(await actOnRun(run, action));
      return true;
    } catch (e) {
      setError(messageOf(e));
      const fresh = await getRun(run.id);
      if (fresh && fresh.rev !== run.rev) onUpdate(fresh);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const active = ACTIVE_STAGES.includes(run.stage);
  const working = active && !problem;
  const step = STEPS.findIndex((s) => s.stages.includes(run.stage));
  const current = run.attempts.at(-1);
  const canStop = ["writing", "checking", "manual", "improving"].includes(run.stage);

  return (
    <article className="space-y-5 rounded-2xl border border-line p-4 sm:p-5">
      <header className="space-y-3">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-balance">{run.plan?.title ?? run.idea.slice(0, 80)}</h2>
            <p className="mt-0.5 text-xs text-muted">
              {run.modelName}
              {current && ` · Deneme ${current.n}`}
            </p>
          </div>
          {canStop && (
            <Button look="quiet" disabled={busy} onClick={() => send({ type: "stop" })}>
              Durdur
            </Button>
          )}
          {!active && run.stage !== "manual" && (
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
      {run.stage === "manual" && <ManualStep {...{ run, busy, send }} />}
      {run.stage === "stopped" && (
        <Button disabled={busy} onClick={() => send({ type: "resume" })}>
          Devam et
        </Button>
      )}
      {run.stage === "qc" && problem && (
        <Button disabled={busy} onClick={() => send({ type: "skipQc" })}>
          Kalite kontrolü atla
        </Button>
      )}
      {run.stage === "done" && <DoneStep key={run.best} {...{ run, busy, send, onPublish, onReuse }} />}

      {run.stage !== "review" && run.stage !== "done" && run.reviews.length > 0 && <ScriptReview reviews={run.reviews} />}
      {run.attempts.some((a) => a.mediaUrl) && <Attempts run={run} busy={busy} send={send} />}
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
  const suggestions = plan.suggestedSettings.filter((s) => String(params[s.name] ?? "") !== s.value);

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
        <details className="text-sm">
          <summary className="cursor-pointer text-muted hover:text-white">Ayarları değiştir</summary>
          <div className="mt-3"><ParamFields {...{ model, params }} controls={controlsFor(model.id)} onChange={setParams} /></div>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        <Button look="primary" disabled={busy || prompt.trim().length < 10} onClick={() => send({ type: "approve", prompt, params })}>
          Onayla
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

const SITE: Record<string, string> = { animation_studio_video: "https://higgsfield.ai/anime-studio" };

function Reference({ media }: { media: MediaRef }) {
  const href = useMediaUrl(media.url);
  return (
    <li>
      {roleLabel(media.role)}:{" "}
      <a href={href} download={media.name} className="underline underline-offset-2">
        {media.name}
      </a>
    </li>
  );
}

function ManualStep({ run, busy, send }: { run: Run; busy: boolean; send: Send }) {
  const attempt = run.attempts.at(-1)!;
  const [copied, setCopied] = useState(false);
  const [link, setLink] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noun = run.kind === "video" ? "video" : "görsel";

  async function copyAndOpen() {
    // Sekme açılınca sayfa odağı kaybeder; önce kopyala
    try {
      await navigator.clipboard.writeText(attempt.prompt);
      setCopied(true);
    } catch {
      setError("Prompt kopyalanamadı; aşağıdan elle kopyala.");
      return;
    }
    window.open(SITE[run.modelId] ?? "https://higgsfield.ai/", "_blank", "noopener");
  }

  async function attachFile(file?: File) {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      await send({ type: "attachFile", url: await saveMedia(file), mime: file.type });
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
      <ol className="list-decimal space-y-4 pl-5 text-sm marker:text-muted">
        <li>
          <Button look="primary" onClick={copyAndOpen}>
            {copied ? "Kopyalandı · tekrar aç" : "Promptu kopyala, Higgsfield'ı aç"}
          </Button>
        </li>
        <li>
          Modeli <b>{run.modelName}</b> seç, ayarları böyle yap, <b>Unlimited</b> anahtarını aç ve Generate&apos;e bas:
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
            {Object.entries(attempt.params).map(([k, v]) => (
              <div key={k} className="flex min-w-0 justify-between gap-2 border-b border-line py-1">
                <dt className="truncate text-muted">{labelFor(k)}</dt>
                <dd className="truncate font-medium">{displayValue(k, v, controlsFor(run.modelId))}</dd>
              </div>
            ))}
          </dl>
          {run.medias.length > 0 && (
            <ul className="mt-2 space-y-1">
              {run.medias.map((m) => (
                <Reference key={m.url} media={m} />
              ))}
            </ul>
          )}
        </li>
        <li className="space-y-2">
          <p>
            Bitince sonucun üzerine sağ tıkla, <b>{noun} adresini kopyala</b> ve buraya yapıştır. Ya da indirip yükle.
          </p>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send({ type: "attachLink", text: link });
            }}
          >
            <Input aria-label="Sonucun adresi" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" />
            <Button type="submit" className="shrink-0" disabled={busy || !link.trim()}>
              {busy ? "Bakılıyor…" : "Kontrol et"}
            </Button>
          </form>
          <label className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-line px-3.5 text-sm focus-within:border-accent hover:border-muted">
            {uploading ? "Yükleniyor…" : "Dosya yükle"}
            <input
              type="file"
              className="sr-only"
              disabled={uploading || busy}
              accept={run.kind === "video" ? "video/mp4,video/quicktime,video/webm" : "image/png,image/jpeg,image/webp"}
              onChange={(e) => attachFile(e.target.files?.[0])}
            />
          </label>
        </li>
      </ol>
      <ErrorNote>{error}</ErrorNote>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted hover:text-white">Promptu gör</summary>
        <p className="mt-2 font-mono text-[13px] leading-relaxed whitespace-pre-wrap select-all">{attempt.prompt}</p>
      </details>
    </div>
  );
}

function DoneStep({
  run,
  busy,
  send,
  onPublish,
  onReuse,
}: {
  run: Run;
  busy: boolean;
  send: Send;
  onPublish: () => void;
  onReuse: () => void;
}) {
  const [note, setNote] = useState("");
  const a = run.attempts.find((x) => x.n === run.best);
  const href = useMediaUrl(a?.mediaUrl ?? "");
  if (!a?.mediaUrl) return null;

  return (
    <div className="grid gap-5 sm:grid-cols-[minmax(0,240px)_1fr]">
      <Media url={a.mediaUrl} mime={a.mime} controls className="max-h-[430px] w-full rounded-xl" />
      <div className="min-w-0 space-y-4">
        {a.qc && <QcReport qc={a.qc} tech={a.tech?.issues ?? []} />}
        <div className="flex flex-wrap gap-2">
          <Button look="primary" disabled={busy} onClick={onPublish}>
            Beğendim, Instagram&apos;da paylaş
          </Button>
          <a href={href} download target="_blank" rel="noreferrer" className="flex min-h-10 items-center rounded-lg border border-line px-3.5 text-sm hover:border-muted">
            İndir
          </a>
          <Button disabled={busy} aria-pressed={Boolean(run.liked)} onClick={() => send({ type: "like", liked: !run.liked })}>
            {run.liked ? "★ Favori" : "☆ Favorile"}
          </Button>
          <Button onClick={onReuse}>Fikri yeniden kullan</Button>
        </div>
        <NoteForm {...{ note, setNote, busy }} placeholder="Beğenmediğin yeri yaz: final daha sert olsun…" button="Promptu düzelt" onSend={() => send({ type: "again", feedback: note })} />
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
                Deneme {a.n}
                {a.qc && ` · ${a.qc.score}/10`}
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
