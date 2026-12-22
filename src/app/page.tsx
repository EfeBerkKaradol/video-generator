"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, messageOf } from "@/components/api";
import { Composer, type Seed } from "@/components/Composer";
import { Connections } from "@/components/Connections";
import { Library } from "@/components/Library";
import { PublishDialog, type PublishItem } from "@/components/PublishDialog";
import { RunCard } from "@/components/RunCard";
import { ErrorNote, Spinner } from "@/components/ui";
import { ACTIVE_STAGES, type Kind, type ModelDef, type PanelState, type Post, type Run, type Stage } from "@/lib/types";

type Tab = "uret" | "kutuphane" | "baglantilar";
const TABS: { id: Tab; label: string }[] = [
  { id: "uret", label: "Üret" },
  { id: "kutuphane", label: "Kütüphane" },
  { id: "baglantilar", label: "Bağlantılar" },
];

/** Dış servisi beklediğimiz aşamalar seyrek, diğerleri hemen ilerletilir. */
const WAITING: Stage[] = ["submitting", "manual", "generating"];
const WAIT_MS = 15_000;
const POST_ACTIVE: Post["status"][] = ["preparing", "processing", "publishing", "unknown"];

const without = (map: Record<string, string>, id: string) => Object.fromEntries(Object.entries(map).filter(([k]) => k !== id));

export default function Home() {
  const [tab, setTab] = useState<Tab>("uret");
  const [notice, setNotice] = useState<string | null>(null);
  const [state, setState] = useState<PanelState | null>(null);
  const [models, setModels] = useState<Record<Kind, ModelDef[]> | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [seed, setSeed] = useState<{ n: number; value: Seed | null }>({ n: 0, value: null });
  const [publishing, setPublishing] = useState<PublishItem[] | null>(null);

  const loadState = useCallback(async () => {
    const d = await api<{ state: PanelState; models: Record<Kind, ModelDef[]> }>("/api/state");
    setState(d.state);
    setModels(d.models);
  }, []);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get("sekme") === "baglantilar") {
      setTab("baglantilar");
      setNotice(q.get("hata"));
      history.replaceState(null, "", "/");
    }
    loadState().catch((e) => setError(messageOf(e)));
    api<{ runs: Run[] }>("/api/runs").then((d) => setRuns(d.runs)).catch((e) => setError(messageOf(e)));
    api<{ posts: Post[] }>("/api/instagram/posts").then((d) => setPosts(d.posts)).catch(() => {});
  }, [loadState]);

  const putRun = useCallback((run: Run) => {
    setProblems((p) => without(p, run.id));
    // Eski bir yanıt yeni sürümün üzerine yazmasın
    setRuns((rs) => (rs.some((r) => r.id === run.id) ? rs.map((r) => (r.id === run.id && run.rev >= r.rev ? run : r)) : [run, ...rs]));
  }, []);

  // Üretim hattını sürdür: her çalışma için aynı anda tek istek
  const inFlight = useRef(new Set<string>());
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const run of runs) {
      if (!ACTIVE_STAGES.includes(run.stage) || problems[run.id] || inFlight.current.has(run.id)) continue;
      if (run.stage === "manual" && !state?.higgsfield.connected) continue;
      timers.push(
        setTimeout(
          async () => {
            if (inFlight.current.has(run.id)) return;
            inFlight.current.add(run.id);
            try {
              putRun((await api<{ run: Run }>(`/api/runs/${run.id}/advance`, { rev: run.rev })).run);
            } catch (e) {
              const fresh = e instanceof ApiError && e.conflict ? await api<{ run: Run }>(`/api/runs/${run.id}`).catch(() => null) : null;
              if (fresh) putRun(fresh.run);
              else setProblems((p) => ({ ...p, [run.id]: messageOf(e) }));
            } finally {
              inFlight.current.delete(run.id);
              setTick((t) => t + 1);
            }
          },
          WAITING.includes(run.stage) ? WAIT_MS : 50,
        ),
      );
    }
    return () => timers.forEach(clearTimeout);
  }, [runs, problems, state?.higgsfield.connected, tick, putRun]);

  const postsInFlight = useRef(new Set<string>());
  useEffect(() => {
    const timers = posts
      .filter((p) => POST_ACTIVE.includes(p.status) && !postsInFlight.current.has(p.id))
      .map((p) =>
        setTimeout(
          async () => {
            postsInFlight.current.add(p.id);
            try {
              const { post } = await api<{ post: Post }>(`/api/instagram/posts/${p.id}/advance`, { rev: p.rev });
              postsInFlight.current.delete(p.id);
              setPosts((ps) => ps.map((x) => (x.id === post.id ? post : x)));
            } catch {
              // Geçici hata ya da başka sekme: güncel listeyi al, sonraki turda devam et
              postsInFlight.current.delete(p.id);
              await new Promise((r) => setTimeout(r, WAIT_MS));
              const d = await api<{ posts: Post[] }>("/api/instagram/posts").catch(() => null);
              setPosts((ps) => d?.posts ?? [...ps]);
            }
          },
          p.status === "preparing" ? 50 : WAIT_MS,
        ),
      );
    return () => timers.forEach(clearTimeout);
  }, [posts]);

  const publishRun = (run: Run) => setPublishing([{ run, attempt: run.best! }]);

  return (
    <div className="mx-auto max-w-7xl px-4 pt-5 pb-24 sm:px-6">
      <header className="mb-8 flex flex-wrap items-center gap-x-8 gap-y-3 border-b border-line pb-4">
        <h1 className="text-lg font-semibold tracking-tight">Reels Stüdyo</h1>
        <nav className="order-last flex w-full gap-6 sm:order-none sm:w-auto" aria-label="Bölümler">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={tab === t.id ? "page" : undefined}
              onClick={() => setTab(t.id)}
              className={`min-h-10 text-sm ${tab === t.id ? "text-white underline decoration-accent decoration-2 underline-offset-8" : "text-muted hover:text-white"}`}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-5 text-sm text-muted">
          {state && (
            <span>
              {state.higgsfield.connected
                ? state.higgsfield.credits !== undefined
                  ? `${Math.floor(state.higgsfield.credits).toLocaleString("tr-TR")} kredi`
                  : "Higgsfield bağlı"
                : "Higgsfield bağlı değil"}
            </span>
          )}
          <form method="post" action="/api/cikis">
            <button className="min-h-10 hover:text-white">Çıkış</button>
          </form>
        </div>
      </header>

      <ErrorNote>{error}</ErrorNote>
      {!state || !models ? (
        !error && <Spinner />
      ) : (
        <>
          {/* Sekme değişince yazılan fikir kaybolmasın diye gizlenir, kaldırılmaz */}
          <div hidden={tab !== "uret"} className="grid items-start gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            <Composer
              key={seed.n}
              {...{ state, models }}
              seed={seed.value}
              onCreated={(r) => setRuns((rs) => [r, ...rs])}
            />
            <section className="space-y-5" aria-label="Çalışmalar">
              {runs.length === 0 && (
                <p className="text-sm leading-relaxed text-muted">
                  Fikrini yaz. Claude promptu hazırlar, ilk 2 saniyeyi ve senaryonun zayıf yerlerini denetler; üretimden sonra sonucu izleyip puanlar ve
                  gerekirse promptu düzeltip yeniden üretir.
                </p>
              )}
              {runs.map((run) => (
                <div key={run.id} id={run.id} className="scroll-mt-4">
                  <RunCard
                    run={run}
                    state={state}
                    model={models[run.kind].find((m) => m.id === run.modelId)}
                    problem={problems[run.id]}
                    onUpdate={putRun}
                    onResume={() => setProblems((p) => without(p, run.id))}
                    onPublish={() => publishRun(run)}
                    onDelete={() =>
                      api(`/api/runs/${run.id}`, {}, "DELETE")
                        .then(() => setRuns((rs) => rs.filter((r) => r.id !== run.id)))
                        .catch((e) => setError(messageOf(e)))
                    }
                    onReuse={() => {
                      setSeed((s) => ({ n: s.n + 1, value: { kind: run.kind, idea: run.idea, modelId: run.modelId, params: run.params, medias: run.medias } }));
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  />
                </div>
              ))}
            </section>
          </div>
          {tab === "kutuphane" && (
            <Library
              {...{ runs, posts }}
              onPublish={setPublishing}
              onOpen={(id) => {
                setTab("uret");
                requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }));
              }}
            />
          )}
          {tab === "baglantilar" && <Connections {...{ state, notice }} onChange={loadState} />}
          {publishing && (
            <PublishDialog
              items={publishing}
              state={state}
              onClose={() => setPublishing(null)}
              onConnect={() => (setPublishing(null), setTab("baglantilar"))}
              onPosted={(p) => {
                setPosts((ps) => [p, ...ps]);
                setPublishing(null);
                setTab("kutuphane");
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
