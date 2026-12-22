"use client";

import { useEffect, useState } from "react";
import type { HistoryItem, Kind } from "@/lib/types";
import { api, messageOf } from "./api";
import { ErrorNote, Media, Spinner } from "./ui";

/** Higgsfield hesabındaki son üretimler. */
export function HistoryPicker({ kind, onPick }: { kind: Kind; onPick: (h: HistoryItem) => void }) {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ items: HistoryItem[] }>(`/api/higgsfield/history?kind=${kind}`)
      .then((d) => setItems(d.items))
      .catch((e) => setError(messageOf(e)));
  }, [kind]);
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!items) return <Spinner />;
  if (!items.length) return <p className="text-sm text-muted">Higgsfield geçmişinde sonuç yok.</p>;
  return (
    <div className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
      {items.map((h) => (
        <button key={h.id} type="button" title={h.prompt} onClick={() => onPick(h)} className="overflow-hidden rounded-lg border border-line text-left hover:border-accent">
          <Media url={h.url} mime={kind === "video" ? "video/mp4" : "image/png"} className="aspect-[3/4] w-full" />
          <span className="block truncate px-2 py-1 text-xs text-muted">
            {new Date(h.createdAt).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
          </span>
        </button>
      ))}
    </div>
  );
}
