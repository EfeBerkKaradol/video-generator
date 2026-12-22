"use client";

import { useEffect, useMemo, useState } from "react";
import { defaultParams, mediaRoles, roleLabel } from "@/lib/fields";
import type { CreativeControl, HistoryItem, Kind, MediaRef, ModelDef, PanelState, Params, PayMode, Run } from "@/lib/types";
import { api, messageOf, uploadFile } from "./api";
import { HistoryPicker } from "./HistoryPicker";
import { ParamFields } from "./ParamFields";
import { Button, Check, ErrorNote, Field, Input, Segmented, Select, Textarea } from "./ui";

export type Seed = { kind: Kind; idea: string; modelId: string; params: Params; medias: MediaRef[] };

export function Composer({
  state,
  models,
  seed,
  onCreated,
}: {
  state: PanelState;
  models: Record<Kind, ModelDef[]>;
  seed: Seed | null;
  onCreated: (r: Run) => void;
}) {
  const [kind, setKind] = useState<Kind>(seed?.kind ?? "video");
  const [idea, setIdea] = useState(seed?.idea ?? "");
  const [modelId, setModelId] = useState(seed?.modelId ?? models[kind][0].id);
  const model = models[kind].find((m) => m.id === modelId) ?? models[kind][0];
  const [params, setParams] = useState<Params>(seed?.params ?? defaultParams(model));
  const [medias, setMedias] = useState<MediaRef[]>(seed?.medias ?? []);
  const [mode, setMode] = useState<PayMode>("unlimited");
  const [maxAttempts, setMaxAttempts] = useState(3);
  const [minScore, setMinScore] = useState(7.5);
  const [autoStart, setAutoStart] = useState(false);
  const [controls, setControls] = useState<{ id: string; list: CreativeControl[] }>({ id: "", list: [] });
  const [price, setPrice] = useState<{ key: string; credits?: number; error?: string } | null>(null);
  const [cap, setCap] = useState<number | null>(null);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const roles = mediaRoles(model);
  const connected = state.higgsfield.connected;

  useEffect(() => {
    let live = true;
    api<{ controls: CreativeControl[] }>(`/api/models/${kind}/${model.id}`)
      .then((d) => live && setControls({ id: model.id, list: d.controls }))
      .catch(() => {});
    return () => void (live = false);
  }, [kind, model.id]);

  // Kredi modunda ayar değiştikçe fiyatı sor (ücretsiz)
  const priceKey = JSON.stringify([kind, model.id, params]);
  useEffect(() => {
    if (mode !== "credits" || !connected) return;
    const t = setTimeout(() => {
      api<{ credits: number }>("/api/quote", { kind, modelId: model.id, params })
        .then((d) => setPrice({ key: priceKey, credits: d.credits }))
        .catch((e) => setPrice({ key: priceKey, error: messageOf(e) }));
    }, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- priceKey hepsini kapsıyor
  }, [priceKey, mode, connected]);
  const quoted = price?.key === priceKey ? price : null;
  const fullCost = quoted?.credits !== undefined ? quoted.credits * maxAttempts : null;
  const creditCap = cap ?? fullCost ?? 0;

  function pickModel(k: Kind, id: string) {
    const m = models[k].find((x) => x.id === id) ?? models[k][0];
    setKind(k);
    setModelId(m.id);
    setParams(defaultParams(m));
    setCap(null);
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
  }, [models, kind, filter, model.id]);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const { run } = await api<{ run: Run }>("/api/runs", {
        kind,
        idea,
        mode,
        modelId: model.id,
        params,
        medias,
        settings: { maxAttempts, minScore, autoStart, creditCap: mode === "credits" ? creditCap : 0 },
      });
      setIdea("");
      setMedias([]);
      onCreated(run);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const blocked =
    idea.trim().length < 3
      ? "Fikrini yaz"
      : !state.ai
        ? "AI Gateway anahtarı eksik"
        : mode === "credits" && !connected
          ? "Önce Higgsfield'ı bağla"
          : mode === "credits" && !quoted?.credits
            ? (quoted?.error ?? "Fiyat alınıyor…")
            : null;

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
          controls={controls.id === model.id ? controls.list : []}
          params={params}
          onChange={setParams}
        />
      </div>

      {roles.length > 0 && <References {...{ state, roles, medias, setMedias }} hint={model.medias?.[0]?.description} />}

      <fieldset className="space-y-3 border-t border-line pt-5">
        <legend className="sr-only">Ödeme ve otomasyon</legend>
        <Segmented
          label="Üretim yöntemi"
          value={mode}
          onChange={setMode}
          options={[
            { value: "unlimited", label: "Unlimited" },
            { value: "credits", label: "Kredi · tam otomatik" },
          ]}
        />
        <p className="text-xs leading-relaxed text-muted">
          {mode === "credits"
            ? "Panel üretimi, kalite kontrolü ve yeniden üretimi kendisi yapar; her üretim kredi harcar."
            : state.autoUnlimited && model.supports_unlim
              ? "Bu bağlantıda unlimited hakkın var; panel kredi harcamadan kendisi üretir."
              : "Kredi harcanmaz. Higgsfield, unlimited'ı yalnızca kendi sitesinde açtığı için Generate düğmesine orada sen basarsın; panel sonucu kendisi alır."}
        </p>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field label="En fazla deneme">
            <Select value={maxAttempts} onChange={(e) => (setMaxAttempts(Number(e.target.value)), setCap(null))}>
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
          {mode === "credits" && (
            <Field label="Kredi üst sınırı">
              <Input type="number" min={0} value={creditCap || ""} onChange={(e) => setCap(e.target.value === "" ? 0 : Number(e.target.value))} />
            </Field>
          )}
        </div>
        <Check checked={autoStart} onChange={setAutoStart}>
          Prompt onayımı bekleme, doğrudan üret
        </Check>
        {mode === "credits" && quoted?.credits !== undefined && (
          <p className="text-sm">
            Üretim başına <b>{quoted.credits} kredi</b>, bu çalışma en fazla <b>{creditCap} kredi</b> harcar.
            {state.higgsfield.credits !== undefined && <span className="text-muted"> Bakiyen {state.higgsfield.credits}.</span>}
          </p>
        )}
      </fieldset>

      <ErrorNote>{error}</ErrorNote>
      <div className="flex items-center gap-3">
        <Button look="primary" className="min-h-12 px-6 text-base" disabled={busy || Boolean(blocked)} onClick={start}>
          {busy ? "Başlatılıyor…" : autoStart ? "Yaz ve üret" : "Promptu hazırla"}
        </Button>
        {blocked && idea.trim().length >= 3 && <span className="text-sm text-muted">{blocked}</span>}
      </div>
    </section>
  );
}

function References({
  state,
  roles,
  medias,
  setMedias,
  hint,
}: {
  state: PanelState;
  roles: string[];
  medias: MediaRef[];
  setMedias: (f: (m: MediaRef[]) => MediaRef[]) => void;
  hint?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of files) {
        const url = await uploadFile(file, state.storage);
        setMedias((ms) => [...ms, { role: roles[0], name: file.name, url }]);
      }
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const pick = (h: HistoryItem) => {
    setMedias((ms) => [...ms, { role: roles[0], name: h.prompt.slice(0, 60) || h.model, url: h.url, jobId: h.id }]);
    setPicking(false);
  };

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
        {state.higgsfield.connected && <Button onClick={() => setPicking(!picking)}>Higgsfield geçmişi</Button>}
      </div>
      {picking && <HistoryPicker kind="image" onPick={pick} />}
      <ErrorNote>{error}</ErrorNote>
      {medias.map((m, i) => (
        <div key={`${m.url}-${i}`} className="flex items-center gap-3">
          {/\.(png|jpe?g|webp)(\?|$)/i.test(m.url) ? (
            // eslint-disable-next-line @next/next/no-img-element -- yüklenen dosya
            <img src={m.url} alt="" className="size-12 rounded-md object-cover" />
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
