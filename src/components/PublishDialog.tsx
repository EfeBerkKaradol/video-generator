"use client";

import { useEffect, useRef, useState } from "react";
import type { PanelState, Post, PostType, Run } from "@/lib/types";
import { api, messageOf } from "./api";
import { Button, Check, ErrorNote, Field, Input, Media, Select, Textarea } from "./ui";

export type PublishItem = { run: Run; attempt: number };

const mediaOf = ({ run, attempt }: PublishItem) => run.attempts.find((a) => a.n === attempt)!;

const TYPES: Record<PostType, { label: string; hint: string }> = {
  reels: { label: "Reels + profil akışı", hint: "Reels sekmesinde ve gönderi olarak profil akışında görünür." },
  reels_only: { label: "Yalnızca Reels", hint: "Profil akışına eklenmez, Reels sekmesinde kalır." },
  image: { label: "Gönderi", hint: "Tek görsel. 4:5'ten uzun görseller bulanık zeminle tamamlanır, kırpılmaz." },
  carousel: { label: "Kaydırmalı gönderi", hint: "Seçtiğin sırayla; tüm kareler ilk karenin oranına kırpılır." },
  story: { label: "Hikâye", hint: "24 saat görünür, en fazla 60 sn. Açıklama metni eklenmez." },
};

export function PublishDialog({
  items,
  state,
  onClose,
  onPosted,
  onConnect,
}: {
  items: PublishItem[];
  state: PanelState;
  onClose: () => void;
  onPosted: (p: Post) => void;
  onConnect: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const plan = items[0].run.plan;
  const video = Boolean(mediaOf(items[0]).mime?.startsWith("video/"));
  const types: PostType[] = items.length > 1 ? ["carousel"] : video ? ["reels", "reels_only", "story"] : ["image", "story"];
  const [accountId, setAccountId] = useState(state.instagram[0]?.id ?? "");
  const [type, setType] = useState<PostType>(types[0]);
  const [caption, setCaption] = useState([plan?.caption, plan?.hashtags.join(" ")].filter(Boolean).join("\n\n"));
  const [aiLabel, setAiLabel] = useState(true);
  const [cover, setCover] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => ref.current?.showModal(), []);

  async function publish() {
    setBusy(true);
    setError(null);
    try {
      const { post } = await api<{ post: Post }>("/api/instagram/posts", {
        accountId,
        type,
        caption: type === "story" ? "" : caption,
        aiLabel,
        ...(cover && type.startsWith("reels") ? { coverMs: Math.round(Number(cover) * 1000) } : {}),
        items: items.map((i) => ({ runId: i.run.id, attempt: i.attempt })),
      });
      onPosted(post);
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }

  const account = state.instagram.find((a) => a.id === accountId);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label="Instagram'da paylaş"
      className="m-auto w-[min(720px,calc(100vw-2rem))] rounded-2xl border border-line bg-ink p-5 text-[#ececef] backdrop:bg-black/70"
    >
      <div className="grid gap-5 sm:grid-cols-[200px_1fr]">
        <div className="flex gap-2 overflow-x-auto sm:block sm:space-y-2">
          {items.map((i) => (
            <Media key={`${i.run.id}-${i.attempt}`} url={mediaOf(i).mediaUrl!} mime={mediaOf(i).mime} controls={items.length === 1} className="max-h-80 w-full min-w-24 rounded-xl" />
          ))}
        </div>
        <div className="space-y-4">
          <h2 className="text-lg font-semibold">Instagram&apos;da paylaş</h2>
          {state.instagram.length === 0 ? (
            <div className="space-y-3 text-sm">
              <p>Önce paylaşım yapılacak Instagram hesabını bağla.</p>
              <Button look="primary" onClick={onConnect}>
                Hesap bağla
              </Button>
            </div>
          ) : (
            <>
              <Field label="Hesap">
                <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  {state.instagram.map((a) => (
                    <option key={a.id} value={a.id}>
                      @{a.username}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Paylaşım türü">
                <Select value={type} onChange={(e) => setType(e.target.value as PostType)}>
                  {types.map((t) => (
                    <option key={t} value={t}>
                      {TYPES[t].label}
                    </option>
                  ))}
                </Select>
              </Field>
              <p className="text-xs text-muted">{TYPES[type].hint}</p>
              {type !== "story" && (
                <Field label={`Açıklama · ${caption.length}/2200`}>
                  <Textarea rows={6} maxLength={2200} value={caption} onChange={(e) => setCaption(e.target.value)} />
                </Field>
              )}
              {type.startsWith("reels") && (
                <Field label="Kapak karesi (saniye)">
                  <Input type="number" min={0} step={0.1} value={cover} onChange={(e) => setCover(e.target.value)} placeholder="0" />
                </Field>
              )}
              <Check checked={aiLabel} onChange={setAiLabel}>
                Yapay zekâ ile üretildi etiketi
              </Check>
            </>
          )}
          <ErrorNote>{error}</ErrorNote>
          <div className="flex justify-end gap-2">
            <Button onClick={() => ref.current?.close()}>Vazgeç</Button>
            {account && (
              <Button look="primary" disabled={busy} onClick={publish}>
                {busy ? "Gönderiliyor…" : `@${account.username} hesabında paylaş`}
              </Button>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
