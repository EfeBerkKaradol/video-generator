"use client";

import { useEffect, useRef, useState } from "react";
import { canPostDirectly } from "@/lib/instagram";
import { toInstagramImage, toInstagramVideo } from "@/lib/media";
import { createPost, messageOf } from "@/lib/panel";
import { openMedia } from "@/lib/storage";
import type { PanelState, Post, PostType, Run } from "@/lib/types";
import { Button, Check, ErrorNote, Field, Input, Media, Segmented, Select, Textarea } from "./ui";

export type PublishItem = { run: Run; attempt: number };

const mediaOf = ({ run, attempt }: PublishItem) => {
  const a = run.attempts.find((x) => x.n === attempt)!;
  return { runId: run.id, attempt, url: a.mediaUrl!, mime: a.mime! };
};

const TYPES: Record<PostType, { label: string; hint: string }> = {
  reels: { label: "Reels + profil akışı", hint: "Reels sekmesinde ve gönderi olarak profil akışında görünür." },
  reels_only: { label: "Yalnızca Reels", hint: "Profil akışına eklenmez, Reels sekmesinde kalır." },
  image: { label: "Gönderi", hint: "Tek görsel." },
  carousel: { label: "Kaydırmalı gönderi", hint: "Seçtiğin sırayla; tüm kareler ilk karenin oranına kırpılır." },
  story: { label: "Hikâye", hint: "24 saat görünür, en fazla 60 sn. Açıklama metni eklenmez." },
};

type Way = "app" | "direct";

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
  const files = items.map(mediaOf);
  const direct = files.every(canPostDirectly);
  const types: PostType[] = items.length > 1 ? ["carousel"] : files[0].mime.startsWith("video/") ? ["reels", "reels_only", "story"] : ["image", "story"];
  const [way, setWay] = useState<Way>(direct && state.instagram.length ? "direct" : "app");
  const [type, setType] = useState<PostType>(types[0]);
  const [caption, setCaption] = useState([plan?.caption, plan?.hashtags.join(" ")].filter(Boolean).join("\n\n"));

  useEffect(() => ref.current?.showModal(), []);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label="Instagram'da paylaş"
      className="m-auto w-[min(720px,calc(100vw-2rem))] rounded-2xl border border-line bg-ink p-5 text-[#ececef] backdrop:bg-black/70"
    >
      <div className="grid gap-5 sm:grid-cols-[200px_1fr]">
        <div className="flex gap-2 overflow-x-auto sm:block sm:space-y-2">
          {files.map((f) => (
            <Media key={`${f.runId}-${f.attempt}`} url={f.url} mime={f.mime} controls={files.length === 1} className="max-h-80 w-full min-w-24 rounded-xl" />
          ))}
        </div>
        <div className="space-y-4">
          <h2 className="text-lg font-semibold">Instagram&apos;da paylaş</h2>
          <Segmented
            label="Paylaşım yolu"
            value={way}
            onChange={setWay}
            options={[
              { value: "app", label: "Instagram uygulaması" },
              { value: "direct", label: "Panelden yayınla" },
            ]}
          />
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
          {way === "app" ? (
            <AppShare key={type} files={files} caption={type === "story" ? "" : caption} story={type === "story"} />
          ) : state.instagram.length === 0 ? (
            <div className="space-y-3 text-sm">
              <p>Önce paylaşım yapılacak Instagram hesabını bağla.</p>
              <Button look="primary" onClick={onConnect}>
                Hesap bağla
              </Button>
            </div>
          ) : direct ? (
            <DirectShare {...{ state, files, type, caption, onPosted }} />
          ) : (
            <p className="text-sm text-amber-300">
              Instagram dosyayı internetten kendisi çektiği için bu yol yalnızca adresi yapıştırılmış MP4 video ve JPEG görsellerde çalışır. Bu dosyayı
              Instagram uygulamasıyla paylaş.
            </p>
          )}
          <div className="flex justify-end">
            <Button onClick={() => ref.current?.close()}>Kapat</Button>
          </div>
        </div>
      </div>
    </dialog>
  );
}

type FileRef = ReturnType<typeof mediaOf>;

/** Dosyayı Instagram'a uygun hale getirir, telefonda paylaş menüsünü açar; bilgisayarda indirtir. */
function AppShare({ files, caption, story }: { files: FileRef[]; caption: string; story: boolean }) {
  const [ready, setReady] = useState<{ file: File; href: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => ready?.forEach((r) => URL.revokeObjectURL(r.href)), [ready]);

  async function prepare() {
    setBusy(true);
    setError(null);
    try {
      const out: { file: File; href: string }[] = [];
      for (const [i, f] of files.entries()) {
        const source = await openMedia(f.url);
        const video = f.mime.startsWith("video/");
        const blob = video ? await toInstagramVideo(source) : await toInstagramImage(source, story);
        const file = new File([blob], `reels-studyo-${i + 1}.${video ? "mp4" : "jpg"}`, { type: blob.type });
        out.push({ file, href: URL.createObjectURL(file) });
      }
      setReady(out);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(caption);
      setCopied(true);
    } catch {
      setError("Açıklama kopyalanamadı; yukarıdan elle kopyala.");
    }
  }

  const shared = ready?.map((r) => r.file);
  const canShare = Boolean(shared && navigator.canShare?.({ files: shared }));

  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted">Hesabı ve son ayarları Instagram uygulamasında seçersin. Yapay zekâ etiketini de orada açabilirsin.</p>
      <div className="flex flex-wrap gap-2">
        {!ready && (
          <Button look="primary" disabled={busy} onClick={prepare}>
            {busy ? "Hazırlanıyor…" : "Dosyayı hazırla"}
          </Button>
        )}
        {ready && caption && <Button onClick={copy}>{copied ? "Açıklama kopyalandı" : "Açıklamayı kopyala"}</Button>}
        {canShare && (
          <Button
            look="primary"
            onClick={() =>
              navigator.share({ files: shared }).catch((e: unknown) => {
                if (!(e instanceof DOMException && e.name === "AbortError")) setError(messageOf(e));
              })
            }
          >
            Paylaş menüsünü aç
          </Button>
        )}
        {ready?.map((r, i) => (
          <a key={r.href} href={r.href} download={r.file.name} className="flex min-h-10 items-center rounded-lg border border-line px-3.5 hover:border-muted">
            {ready.length > 1 ? `${i + 1}. dosyayı indir` : "Dosyayı indir"}
          </a>
        ))}
        {ready && !canShare && (
          <a href="https://www.instagram.com/" target="_blank" rel="noreferrer" className="flex min-h-10 items-center rounded-lg border border-line px-3.5 hover:border-muted">
            Instagram&apos;ı aç
          </a>
        )}
      </div>
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}

function DirectShare({
  state,
  files,
  type,
  caption,
  onPosted,
}: {
  state: PanelState;
  files: FileRef[];
  type: PostType;
  caption: string;
  onPosted: (p: Post) => void;
}) {
  const [accountId, setAccountId] = useState(state.instagram[0].id);
  const [aiLabel, setAiLabel] = useState(true);
  const [cover, setCover] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function publish() {
    setBusy(true);
    setError(null);
    try {
      onPosted(
        await createPost({
          accountId,
          type,
          caption: type === "story" ? "" : caption,
          aiLabel,
          ...(cover && type.startsWith("reels") ? { coverMs: Math.round(Number(cover) * 1000) } : {}),
          items: files,
        }),
      );
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }

  return (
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
      {type.startsWith("reels") && (
        <Field label="Kapak karesi (saniye)">
          <Input type="number" min={0} step={0.1} value={cover} onChange={(e) => setCover(e.target.value)} placeholder="0" />
        </Field>
      )}
      <Check checked={aiLabel} onChange={setAiLabel}>
        Yapay zekâ ile üretildi etiketi
      </Check>
      <ErrorNote>{error}</ErrorNote>
      <Button look="primary" disabled={busy} onClick={publish}>
        {busy ? "Gönderiliyor…" : `@${state.instagram.find((a) => a.id === accountId)?.username} hesabında paylaş`}
      </Button>
    </>
  );
}
