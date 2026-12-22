"use client";

import { useMemo, useState } from "react";
import { defaultParams, mediaRoles, roleLabel } from "@/lib/fields";
import { controlsFor, MODELS as models } from "@/lib/catalog";
import { createRun, messageOf } from "@/lib/panel";
import { saveMedia } from "@/lib/storage";
import type { Kind, MediaRef, PanelState, Params, Run } from "@/lib/types";
import { ParamFields } from "./ParamFields";
import { Button, Check, ErrorNote, Field, Input, Media, Segmented, Select, Textarea } from "./ui";

export type Seed = { kind: Kind; idea: string; modelId: string; params: Params; medias: MediaRef[] };

export function Composer({
  state,
  seed,
  onCreated,
}: {
  state: PanelState;
  seed: Seed | null;
  onCreated: (r: Run) => void;
}) {
  const [kind, setKind] = useState<Kind>(seed?.kind ?? "video");
  const [idea, setIdea] = useState(seed?.idea ?? "");
  const [modelId, setModelId] = useState(seed?.modelId ?? models[kind][0].id);
  const model = models[kind].find((m) => m.id === modelId) ?? models[kind][0];
  const [params, setParams] = useState<Params>(seed?.params ?? defaultParams(model));
  const [medias, setMedias] = useState<MediaRef[]>(seed?.medias ?? []);
  const [maxAttempts, setMaxAttempts] = useState(3);
  const [minScore, setMinScore] = useState(7.5);
  const [autoStart, setAutoStart] = useState(false);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const roles = mediaRoles(model);

  function pickModel(k: Kind, id: string) {
    const m = models[k].find((x) => x.id === id) ?? models[k][0];
    setKind(k);
    setModelId(m.id);
    setParams(defaultParams(m));
    const ok = mediaRoles(m);
    setMedias((ms) => (ok.length ? ms.map((x) => (ok.includes(x.role) ? x : { ...x, role: ok[0] })) : []));
  }

  function pickKind(k: Kind) {
    if (k === kind) return;
    setFilter("");
    setMaxAttempts(k === "image" ? 1 : 3);
    pickModel(k, models[k][0].id);
  }

  const shown = useMemo(() => {
    const q = filter.trim().toLocaleLowerCase("tr");
    return models[kind].filter((m) => m.id === model.id || !q || `${m.name} ${m.id} ${m.description ?? ""}`.toLowerCase().includes(q));
  }, [kind, filter, model.id]);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const run = await createRun({ kind, idea, modelId: model.id, params, medias, settings: { maxAttempts, minScore, autoStart } });
      setIdea("");
      setMedias([]);
      onCreated(run);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const blocked = idea.trim().length < 3 ? "Fikrini yaz" : !state.ai.connected ? "Bağlantılar sekmesinden AI Gateway anahtarını ekle" : null;

  return (
    <section className="space-y-6" aria-label="Yeni üretim">
      <Segmented
        label="Ne üretilecek"
        value={kind}
        onChange={pickKind}
        options={[
          { value: "video", label: "Video" },
          { value: "image", label: "Görsel" },
        ]}
      />

      <Field label="Fikrin">
        <Textarea
          rows={6}
          value={idea}
          onChange={(e) => setIdea(e.target.value)}
          className="text-base"
          placeholder={
            kind === "video"
              ? "Örn: Yağmurlu bir çatıda iki kurye, biri mavi şimşek biri turuncu ateş kullanıyor. Son paket için yarışıyorlar, saat 00:10'dan geriye sayıyor…"
              : "Örn: Mavi şimşek kullanan kurye kızın karakter sayfası; önden, yandan, arkadan…"
          }
        />
      </Field>

      <div className="space-y-3">
        <div className="flex items-end gap-3">
          <div className="min-w-0 flex-[2]">
            <Field label={`Model · ${models[kind].length} model`}>
              <Select value={model.id} onChange={(e) => pickModel(kind, e.target.value)}>
                {shown.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.supports_unlim ? " · unlimited" : ""}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="min-w-0 flex-1">
            <Field label="Model ara">
              <Input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="kling, anime…" />
            </Field>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-muted">{model.description}</p>
        <ParamFields
          key={`${kind}:${model.id}`}
          model={model}
          controls={controlsFor(model.id)}
          params={params}
          onChange={setParams}
        />
      </div>

      {roles.length > 0 && <References {...{ roles, medias, setMedias }} hint={model.medias?.[0]?.description} />}

      <fieldset className="space-y-3 border-t border-line pt-5">
        <legend className="sr-only">Üretim ve kalite</legend>
        <p className="text-xs leading-relaxed text-muted">
          {model.supports_unlim
            ? "Generate'e Higgsfield sitesinde Unlimited açıkken sen basarsın; panel kredi harcamaz."
            : "Bu model unlimited listesinde görünmüyor. Higgsfield sitesinde kredi harcayabilir; Generate'e basmadan önce fiyatına bak."}
        </p>

        <div className="grid grid-cols-2 gap-3">
          <Field label="En fazla deneme">
            <Select value={maxAttempts} onChange={(e) => setMaxAttempts(Number(e.target.value))}>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          </Field>
          <Field label="Geçme puanı">
            <Select value={minScore} onChange={(e) => setMinScore(Number(e.target.value))}>
              {[6, 6.5, 7, 7.5, 8, 8.5, 9].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          </Field>
        </div>
        <Check checked={autoStart} onChange={setAutoStart}>
          Prompt onayımı bekleme, doğrudan üretim adımına geç
        </Check>
      </fieldset>

      <ErrorNote>{error}</ErrorNote>
      <div className="flex items-center gap-3">
        <Button look="primary" className="min-h-12 px-6 text-base" disabled={busy || Boolean(blocked)} onClick={start}>
          {busy ? "Başlatılıyor…" : "Promptu hazırla"}
        </Button>
        {blocked && idea.trim().length >= 3 && <span className="text-sm text-muted">{blocked}</span>}
      </div>
    </section>
  );
}

function References({
  roles,
  medias,
  setMedias,
  hint,
}: {
  roles: string[];
  medias: MediaRef[];
  setMedias: (f: (m: MediaRef[]) => MediaRef[]) => void;
  hint?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of files) {
        const url = await saveMedia(file);
        setMedias((ms) => [...ms, { role: roles[0], name: file.name, url, mime: file.type }]);
      }
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-xs text-muted" title={hint}>
          Referanslar
        </span>
        <label className="flex min-h-10 cursor-pointer items-center rounded-lg border border-line px-3.5 text-sm focus-within:border-accent hover:border-muted">
          {busy ? "Yükleniyor…" : "Dosya ekle"}
          <input type="file" multiple accept="image/png,image/jpeg,image/webp,video/mp4,audio/mpeg,audio/wav" className="sr-only" disabled={busy} onChange={(e) => add(e.target.files)} />
        </label>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {medias.map((m, i) => (
        <div key={`${m.url}-${i}`} className="flex items-center gap-3">
          {m.mime?.startsWith("image/") ? (
            <Media url={m.url} mime={m.mime} className="size-12 rounded-md object-cover" />
          ) : (
            <span className="grid size-12 place-items-center rounded-md bg-panel text-[10px] text-muted">dosya</span>
          )}
          <span className="min-w-0 flex-1 truncate text-sm">{m.name}</span>
          <Select
            aria-label={`${m.name} rolü`}
            className="!w-40"
            value={m.role}
            onChange={(e) => setMedias((ms) => ms.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))}
          >
            {roles.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}
              </option>
            ))}
          </Select>
          <Button look="quiet" aria-label={`${m.name} sil`} onClick={() => setMedias((ms) => ms.filter((_, j) => j !== i))}>
            Sil
          </Button>
        </div>
      ))}
    </div>
  );
}
