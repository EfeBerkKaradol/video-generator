"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_MODEL_ID, estimateCost, getModel, MODELS } from "@/lib/models";
import type { GeneratedPrompt } from "@/lib/promptWriter";
import type { VideoMeta } from "@/lib/storage";

type JobMeta = {
  title: string;
  description: string;
  prompt: string;
  negativePrompt: string;
  duration: number;
  audio: boolean;
  createdAt: string;
};

type Job = {
  id: string;
  modelId: string;
  operation: unknown;
  meta: JobMeta;
  error?: string;
};

const JOBS_KEY = "reels_jobs_v1";
const POLL_MS = 8000;

export default function Home() {
  const [description, setDescription] = useState("");
  const [modelId, setModelId] = useState(DEFAULT_MODEL_ID);
  const model = getModel(modelId) ?? MODELS[0];
  const [duration, setDuration] = useState(model.defaultDuration);
  const [audio, setAudio] = useState(true);

  const [draft, setDraft] = useState<GeneratedPrompt | null>(null);
  const [feedback, setFeedback] = useState("");
  const [writing, setWriting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [jobs, setJobs] = useState<Job[]>([]);
  const [videos, setVideos] = useState<VideoMeta[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [now, setNow] = useState(0);

  const cost = estimateCost(model, duration, audio || model.audio === "always");
  const effectiveAudio = model.audio === "always" ? true : audio;

  // Kayıtlı işler ve geçmiş videolar
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(JOBS_KEY) || "[]") as Job[];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage yalnızca tarayıcıda okunabilir
      setJobs(saved);
    } catch {}
    fetch("/api/videos")
      .then((r) => r.json())
      .then((d) => setVideos(d.videos ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    localStorage.setItem(JOBS_KEY, JSON.stringify(jobs));
  }, [jobs]);

  useEffect(() => {
    const tickNow = () => setNow(Date.now());
    tickNow();
    const t = setInterval(tickNow, 1000);
    return () => clearInterval(t);
  }, []);

  // Bekleyen işleri sırayla kontrol et
  const jobsRef = useRef(jobs);
  useEffect(() => {
    jobsRef.current = jobs;
  }, [jobs]);
  useEffect(() => {
    let stop = false;
    async function tick() {
      for (const job of jobsRef.current.filter((j) => !j.error)) {
        if (stop) return;
        try {
          const r = await fetch("/api/video/status", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: job.id, modelId: job.modelId, operation: job.operation, meta: job.meta }),
          });
          const d = await r.json();
          if (d.status === "completed" && d.video) {
            setJobs((js) => js.filter((j) => j.id !== job.id));
            setVideos((vs) => [d.video, ...vs.filter((v) => v.id !== d.video.id)]);
            setSelectedId(d.video.id);
          } else if (d.status === "error") {
            setJobs((js) => js.map((j) => (j.id === job.id ? { ...j, error: d.error || "Bilinmeyen hata" } : j)));
          } else if (r.status >= 400 && d.error) {
            setJobs((js) => js.map((j) => (j.id === job.id ? { ...j, error: d.error } : j)));
          }
        } catch {
          // ağ hatası: sonraki turda tekrar dene
        }
      }
    }
    tick();
    const t = setInterval(tick, POLL_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [jobs.length]);

  function pickModel(id: string) {
    const m = getModel(id);
    if (!m) return;
    setModelId(id);
    if (!m.durations.includes(duration)) setDuration(m.defaultDuration);
  }

  const writePrompt = useCallback(
    async (withFeedback: boolean) => {
      if (description.trim().length < 3) {
        setError("Önce videonun açıklamasını yaz.");
        return;
      }
      setWriting(true);
      setError(null);
      try {
        const r = await fetch("/api/prompt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            description,
            modelId,
            duration,
            audio: effectiveAudio,
            ...(withFeedback && draft ? { previousPrompt: draft.prompt, feedback } : {}),
          }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Prompt yazılamadı");
        setDraft(d);
        if (withFeedback) setFeedback("");
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setWriting(false);
      }
    },
    [description, modelId, duration, effectiveAudio, draft, feedback],
  );

  async function startVideo() {
    if (!draft) return;
    setStarting(true);
    setError(null);
    try {
      const r = await fetch("/api/video/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: draft.prompt,
          negativePrompt: draft.negativePrompt,
          modelId,
          duration,
          audio: effectiveAudio,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Video başlatılamadı");
      const job: Job = {
        id: d.id,
        modelId,
        operation: d.operation,
        meta: {
          title: draft.title,
          description,
          prompt: draft.prompt,
          negativePrompt: draft.negativePrompt,
          duration,
          audio: effectiveAudio,
          createdAt: new Date().toISOString(),
        },
      };
      setJobs((js) => [job, ...js]);
      setSelectedId(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStarting(false);
    }
  }

  function reuse(v: VideoMeta) {
    setDescription(v.description);
    pickModel(v.modelId);
    setDuration(v.duration);
    setAudio(v.audio);
    setDraft({ title: v.title, summaryTr: "", prompt: v.prompt, negativePrompt: v.negativePrompt });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const selected = useMemo(
    () => videos.find((v) => v.id === selectedId) ?? (jobs.length ? null : videos[0] ?? null),
    [videos, selectedId, jobs.length],
  );
  const activeJob = jobs.find((j) => !j.error);

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-6 sm:px-6">
      <header className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-5 place-items-center rounded-[5px] border-2 border-accent" aria-hidden>
            <span className="h-2 w-2 rounded-full bg-accent" />
          </span>
          <h1 className="text-lg font-semibold tracking-tight">Reels Stüdyo</h1>
          <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[11px] text-muted">
            9:16 · 1080×1920
          </span>
        </div>
        <form method="post" action="/api/cikis">
          <button className="text-sm text-muted hover:text-white">Çıkış</button>
        </form>
      </header>

      <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
        {/* Sol: üretim akışı */}
        <section className="space-y-5">
          <Step n={1} title="Videoyu anlat">
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={5}
              placeholder="Örn: Sabah güneşinde İstanbul'da bir kafede barista latte art yapıyor, kamera yavaşça fincana yaklaşıyor, sıcak ve samimi bir hava…"
              className="w-full resize-y rounded-xl border border-line bg-panel p-4 leading-relaxed outline-none placeholder:text-muted/70 focus:border-accent"
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-sm text-muted">Model</span>
                <select
                  value={modelId}
                  onChange={(e) => pickModel(e.target.value)}
                  className="w-full rounded-lg border border-line bg-panel px-3 py-2.5 outline-none focus:border-accent"
                >
                  {MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <span className="block text-xs text-muted">{model.note}</span>
              </label>

              <div className="space-y-1.5">
                <span className="text-sm text-muted">Süre</span>
                <div className="flex flex-wrap gap-1.5">
                  {model.durations.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDuration(d)}
                      aria-pressed={d === duration}
                      className={`rounded-lg border px-3 py-2 font-mono text-sm ${
                        d === duration ? "border-accent bg-accent/10 text-white" : "border-line text-muted hover:text-white"
                      }`}
                    >
                      {d}s
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-2 pt-1 text-sm">
                  <input
                    type="checkbox"
                    checked={effectiveAudio}
                    disabled={model.audio === "always"}
                    onChange={(e) => setAudio(e.target.checked)}
                    className="accent-[var(--color-accent)]"
                  />
                  Sesli {model.audio === "always" && <span className="text-xs text-muted">(bu modelde hep açık)</span>}
                </label>
              </div>
            </div>

            <button
              type="button"
              onClick={() => writePrompt(false)}
              disabled={writing}
              className="rounded-lg bg-white px-4 py-2.5 font-medium text-black disabled:opacity-60"
            >
              {writing && !draft ? "Prompt yazılıyor…" : draft ? "Promptu baştan yaz" : "Prompt oluştur"}
            </button>
          </Step>

          <Step n={2} title="Promptu kontrol et" dim={!draft}>
            {draft ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-line bg-panel p-4">
                  <p className="font-medium">{draft.title}</p>
                  {draft.summaryTr && <p className="mt-1 text-sm text-muted">{draft.summaryTr}</p>}
                </div>
                <label className="block space-y-1.5">
                  <span className="text-sm text-muted">Video promptu (İngilizce, düzenleyebilirsin)</span>
                  <textarea
                    value={draft.prompt}
                    onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
                    rows={9}
                    className="w-full resize-y rounded-xl border border-line bg-panel p-4 font-mono text-[13px] leading-relaxed outline-none focus:border-accent"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-sm text-muted">İstenmeyenler</span>
                  <input
                    value={draft.negativePrompt}
                    onChange={(e) => setDraft({ ...draft, negativePrompt: e.target.value })}
                    className="w-full rounded-lg border border-line bg-panel px-3 py-2.5 font-mono text-[13px] outline-none focus:border-accent"
                  />
                </label>
                <div className="flex gap-2">
                  <input
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    placeholder="Değişiklik iste: daha gece olsun, kamera sabit kalsın…"
                    className="min-w-0 flex-1 rounded-lg border border-line bg-panel px-3 py-2.5 text-sm outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => writePrompt(true)}
                    disabled={writing || !feedback.trim()}
                    className="rounded-lg border border-line px-3 py-2.5 text-sm disabled:opacity-50"
                  >
                    {writing ? "Yazılıyor…" : "Revize et"}
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted">Açıklamayı yazıp “Prompt oluştur”a bas; Claude video modeline uygun detaylı bir prompt hazırlar.</p>
            )}
          </Step>

          <Step n={3} title="Videoyu üret" dim={!draft}>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={startVideo}
                disabled={!draft || starting}
                className="rounded-lg bg-accent px-5 py-3 font-medium text-black disabled:opacity-40"
              >
                {starting ? "Başlatılıyor…" : "Videoyu üret"}
              </button>
              <span className="font-mono text-sm text-muted">
                {model.label} · {duration}s · 1080×1920{effectiveAudio ? " · sesli" : ""}
                {cost != null ? ` · ≈ $${cost.toFixed(2)}` : " · token bazlı fiyat"}
              </span>
            </div>
          </Step>

          {error && (
            <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
              {error}
            </p>
          )}

          {jobs.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-sm font-medium text-muted">Üretimde</h2>
              {jobs.map((j) => (
                <div key={j.id} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{j.meta.title}</p>
                    <p className="font-mono text-xs text-muted">
                      {getModel(j.modelId)?.label} · {j.meta.duration}s ·{" "}
                      {j.error ? <span className="text-red-300">{j.error}</span> : `${elapsed(j.meta.createdAt, now)} geçti`}
                    </p>
                  </div>
                  {j.error ? (
                    <button
                      onClick={() => setJobs((js) => js.filter((x) => x.id !== j.id))}
                      className="text-sm text-muted hover:text-white"
                    >
                      Kaldır
                    </button>
                  ) : (
                    <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-line border-t-accent" aria-label="Üretiliyor" />
                  )}
                </div>
              ))}
              <p className="text-xs text-muted">Üretim genelde 1-5 dakika sürer. Sayfayı kapatsan da kaldığı yerden devam eder.</p>
            </div>
          )}
        </section>

        {/* Sağ: telefon önizleme */}
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <div className="mx-auto w-full max-w-[340px] rounded-[2.2rem] border border-line bg-panel p-2.5 shadow-2xl">
            <div className="relative aspect-[9/16] overflow-hidden rounded-[1.7rem] bg-black">
              {selected ? (
                <video
                  key={selected.id}
                  src={selected.videoUrl}
                  controls
                  autoPlay
                  loop
                  playsInline
                  className="h-full w-full object-cover"
                />
              ) : activeJob ? (
                <div className="grid h-full place-items-center p-6 text-center">
                  <div className="space-y-3">
                    <span className="mx-auto block h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent" />
                    <p className="text-sm">{activeJob.meta.title}</p>
                    <p className="font-mono text-xs text-muted">{elapsed(activeJob.meta.createdAt, now)}</p>
                  </div>
                </div>
              ) : (
                <div className="grid h-full place-items-center p-8 text-center text-sm text-muted">
                  Ürettiğin Reels burada oynayacak.
                </div>
              )}
            </div>
          </div>
          {selected && <SelectedInfo v={selected} onReuse={() => reuse(selected)} />}
        </aside>
      </div>

      {videos.length > 0 && (
        <section className="mt-14">
          <h2 className="mb-4 text-sm font-medium text-muted">Videolarım ({videos.length})</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {videos.map((v) => (
              <button
                key={v.id}
                onClick={() => {
                  setSelectedId(v.id);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className={`group overflow-hidden rounded-xl border text-left ${
                  selected?.id === v.id ? "border-accent" : "border-line"
                }`}
              >
                <video src={`${v.videoUrl}#t=0.5`} muted playsInline preload="metadata" className="aspect-[9/16] w-full bg-black object-cover" />
                <p className="truncate px-2 py-1.5 text-xs">{v.title}</p>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Step({ n, title, dim, children }: { n: number; title: string; dim?: boolean; children: React.ReactNode }) {
  return (
    <div className={`space-y-3 transition-opacity ${dim ? "opacity-55" : ""}`}>
      <h2 className="flex items-center gap-2.5 font-medium">
        <span className="grid h-6 w-6 place-items-center rounded-full border border-line font-mono text-xs">{n}</span>
        {title}
      </h2>
      {children}
    </div>
  );
}

function SelectedInfo({ v, onReuse }: { v: VideoMeta; onReuse: () => void }) {
  const [res, setRes] = useState<string | null>(null);
  useEffect(() => {
    const el = document.createElement("video");
    el.preload = "metadata";
    el.src = v.videoUrl;
    el.onloadedmetadata = () => setRes(`${el.videoWidth}×${el.videoHeight}`);
    return () => {
      el.removeAttribute("src");
      el.load();
    };
  }, [v.videoUrl]);
  const fullHd = res === "1080×1920";
  return (
    <div className="mx-auto mt-4 max-w-[340px] space-y-3">
      <div>
        <p className="font-medium">{v.title}</p>
        <p className="font-mono text-xs text-muted">
          {getModel(v.modelId)?.label ?? v.modelId} · {v.duration}s · {(v.sizeBytes / 1e6).toFixed(1)} MB
          {res && (
            <>
              {" · "}
              <span className={fullHd ? "text-emerald-400" : "text-amber-300"}>{res}</span>
            </>
          )}
        </p>
      </div>
      <div className="flex gap-2">
        <a
          href={v.videoUrl}
          download={`${slug(v.title)}.mp4`}
          className="flex-1 rounded-lg bg-white px-3 py-2 text-center text-sm font-medium text-black"
        >
          İndir
        </a>
        <button onClick={onReuse} className="flex-1 rounded-lg border border-line px-3 py-2 text-sm">
          Promptu tekrar kullan
        </button>
      </div>
      <details className="text-xs text-muted">
        <summary className="cursor-pointer">Kullanılan prompt</summary>
        <p className="mt-2 whitespace-pre-wrap font-mono leading-relaxed">{v.prompt}</p>
      </details>
    </div>
  );
}

function elapsed(iso: string, now: number) {
  const s = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function slug(s: string) {
  return (
    s
      .toLocaleLowerCase("tr")
      .replace(/ı/g, "i")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "reels"
  );
}
