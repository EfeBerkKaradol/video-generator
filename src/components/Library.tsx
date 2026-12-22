"use client";

import { useState } from "react";
import type { Post, Run } from "@/lib/types";
import type { PublishItem } from "./PublishDialog";
import { Button, Check, Media, Segmented, Spinner } from "./ui";

const STATUS: Record<Post["status"], string> = {
  preparing: "Dosya hazırlanıyor",
  processing: "Instagram işliyor",
  publishing: "Yayınlanıyor",
  published: "Yayında",
  error: "Paylaşılamadı",
  unknown: "Kontrol ediliyor",
};

export function Library({ runs, posts, onOpen, onPublish }: { runs: Run[]; posts: Post[]; onOpen: (id: string) => void; onPublish: (i: PublishItem[]) => void }) {
  const [show, setShow] = useState<"all" | "video" | "image">("all");
  const [liked, setLiked] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const ready = runs.flatMap((run) => {
    const a = run.attempts.find((x) => x.n === run.best && x.mediaUrl);
    return a && (show === "all" || run.kind === show) && (!liked || run.liked) ? [{ run, a }] : [];
  });
  const chosen = picked.flatMap((id) => ready.filter((r) => r.run.id === id).map((r) => ({ run: r.run, attempt: r.a.n })));

  return (
    <div className="space-y-10">
      <section className="space-y-5">
        <div className="flex flex-wrap items-center gap-4">
          <div className="w-72">
            <Segmented
              label="Tür"
              value={show}
              onChange={setShow}
              options={[
                { value: "all", label: "Hepsi" },
                { value: "video", label: "Video" },
                { value: "image", label: "Görsel" },
              ]}
            />
          </div>
          <Check checked={liked} onChange={setLiked}>
            Favoriler
          </Check>
          <Button look="primary" className="ml-auto" disabled={!chosen.length || chosen.length > 10} onClick={() => onPublish(chosen)}>
            {chosen.length > 1 ? `${chosen.length} dosyayı kaydırmalı paylaş` : "Seçileni paylaş"}
          </Button>
        </div>
        {ready.length === 0 && <p className="text-sm text-muted">Tamamlanan video ve görseller burada toplanır.</p>}
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {ready.map(({ run, a }) => {
            const n = picked.indexOf(run.id);
            return (
              <li key={run.id} className="space-y-2">
                <button type="button" onClick={() => onOpen(run.id)} className={`block w-full overflow-hidden rounded-xl border ${n >= 0 ? "border-accent" : "border-line hover:border-muted"}`}>
                  <Media url={a.mediaUrl!} mime={a.mime} className="aspect-[9/16] w-full" />
                  <span className="sr-only">{run.plan?.title} aç</span>
                </button>
                <Check checked={n >= 0} onChange={(v) => setPicked(v ? [...picked, run.id] : picked.filter((x) => x !== run.id))}>
                  <span className="line-clamp-2 text-xs">
                    {n >= 0 && picked.length > 1 && <b>{n + 1}. </b>}
                    {run.plan?.title}
                    {a.qc && <span className="text-muted"> {a.qc.score}/10</span>}
                  </span>
                </Check>
              </li>
            );
          })}
        </ul>
      </section>

      {posts.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">Instagram paylaşımları</h2>
          <ul className="divide-y divide-line border-y border-line">
            {posts.map((p) => (
              <li key={p.id} className="flex items-center gap-4 py-3 text-sm">
                <Media url={p.items[0].url} mime={p.items[0].mime} className="h-14 w-8 shrink-0 rounded" />
                <div className="min-w-0 flex-1">
                  <p className="truncate">{p.caption.split("\n")[0] || "Hikâye"}</p>
                  <p className="text-xs text-muted">
                    @{p.username} · {new Date(p.createdAt).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" })}
                  </p>
                  {p.message && <p className="mt-1 text-xs text-red-300">{p.message}</p>}
                </div>
                {["preparing", "processing", "publishing", "unknown"].includes(p.status) && <Spinner />}
                {p.permalink ? (
                  <a href={p.permalink} target="_blank" rel="noreferrer" className="text-emerald-400 underline underline-offset-2">
                    Yayında, aç
                  </a>
                ) : (
                  <span className={p.status === "error" ? "text-red-300" : p.status === "published" ? "text-emerald-400" : ""}>{STATUS[p.status]}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
