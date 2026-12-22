// Higgsfield model tanımından panelde gösterilecek alanları çıkarır ve değerleri doğrular.
import type { CreativeControl, ModelDef, ParamDef, Params } from "./types";

/** Panelin kendisinin yönettiği alanlar. */
const HIDDEN = new Set(["batch_size", "folder_id", "draft_job_id", "draft_upscale_model", "count"]);

/** Higgsfield'ın katalogda listelemediği ama API'nin doğruladığı seçenekler. */
const EXTRA_OPTIONS: Record<string, Record<string, string[]>> = {
  animation_studio_video: {
    tempo: ["auto", "one_take", "slow", "steady", "fast", "rapid"],
    direction: ["auto", "fight", "romance", "family", "thriller"],
  },
};

/** Stüdyonun kendi varsayılanları (Higgsfield varsayılanından farklı olanlar). */
const HOUSE_DEFAULTS: Record<string, Params> = {
  animation_studio_video: {
    style: { source: "higgsfield", id: "seinen" },
    tempo: "rapid",
    direction: "fight",
    language: "en",
    fps: 24,
    duration: 45,
  },
};

export function fieldsFor(model: ModelDef): ParamDef[] {
  const fields: ParamDef[] = [];
  const has = (n: string) => model.parameters.some((p) => p.name === n);
  if (model.aspect_ratios?.length && !has("aspect_ratio")) {
    fields.push({
      name: "aspect_ratio",
      type: "string",
      options: model.aspect_ratios,
      default: model.aspect_ratios.includes("9:16") ? "9:16" : model.aspect_ratios[0],
    });
  }
  if (!has("duration")) {
    if (model.durations?.length)
      fields.push({ name: "duration", type: "number", options: model.durations, default: model.durations[0] });
    else if (model.duration_range)
      fields.push({
        name: "duration",
        type: "number",
        min: model.duration_range.min,
        max: model.duration_range.max,
        default: model.duration_range.min,
      });
  }
  for (const p of model.parameters) {
    if (HIDDEN.has(p.name)) continue;
    const extra = EXTRA_OPTIONS[model.id]?.[p.name];
    fields.push(extra && !p.options ? { ...p, options: extra } : p);
  }
  return fields;
}

export function defaultParams(model: ModelDef): Params {
  const out: Params = {};
  for (const f of fieldsFor(model)) if (f.default !== undefined && f.default !== null) out[f.name] = f.default;
  return { ...out, ...HOUSE_DEFAULTS[model.id] };
}

export function mediaRoles(model: ModelDef): string[] {
  return [...new Set((model.medias ?? []).flatMap((m) => m.roles ?? []))];
}

function clean(f: ParamDef, value: unknown): unknown {
  const fail = (why: string): never => {
    throw new Error(`${f.name}: ${why}`);
  };
  switch (f.type) {
    case "bool":
      return typeof value === "boolean" ? value : fail("açık/kapalı olmalı");
    case "number": {
      const n = Number(value);
      if (!Number.isFinite(n)) fail("sayı olmalı");
      if (f.options && !f.options.map(Number).includes(n)) fail(`geçerli değerler: ${f.options.join(", ")}`);
      if (f.min !== undefined && n < f.min) fail(`en az ${f.min}`);
      if (f.max !== undefined && n > f.max) fail(`en fazla ${f.max}`);
      return n;
    }
    case "string": {
      const s = String(value);
      if (f.options && !f.options.map(String).includes(s)) fail(`geçerli değerler: ${f.options.join(", ")}`);
      return s;
    }
    case "object":
      return typeof value === "object" && !Array.isArray(value) ? value : fail("JSON nesnesi olmalı");
    default:
      return Array.isArray(value) ? value : fail("liste olmalı");
  }
}

/** Bilinmeyen alanları atar, boşları çıkarır, seçenek ve sınırları denetler. */
export function sanitizeParams(model: ModelDef, params: Params): Params {
  const out: Params = {};
  for (const f of fieldsFor(model)) {
    const v = params[f.name];
    if (v === undefined || v === null || v === "") {
      if (f.required === "required") throw new Error(`${f.name}: zorunlu`);
      continue;
    }
    out[f.name] = clean(f, v);
  }
  return out;
}

export function sameValue(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Bir değerin panelde okunur hali ("Realistic Seinen" gibi). */
export function displayValue(name: string, value: unknown, controls: CreativeControl[] = []): string {
  const opt = controls.find((c) => c.key === name)?.options.find((o) => sameValue(o.params[name], value));
  if (opt) return opt.name;
  if (typeof value === "boolean") return value ? "Açık" : "Kapalı";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

const LABELS: Record<string, string> = {
  aspect_ratio: "En boy oranı",
  duration: "Süre (sn)",
  resolution: "Çözünürlük",
  style: "Stil",
  palette: "Renk paleti",
  tempo: "Tempo",
  direction: "Sahne türü",
  language: "Konuşma dili",
  fps: "FPS",
  sound: "Ses",
  generate_audio: "Ses üret",
  mode: "Mod",
  quality: "Kalite",
  genre: "Tür",
  bitrate_mode: "Bit hızı",
  seed: "Seed",
  background: "Arka plan",
  output_format: "Dosya formatı",
  thinking_level: "Düşünme seviyesi",
  enhance_prompt: "Higgsfield prompt iyileştirme",
  multi_shots: "Çoklu çekim",
  multi_prompt: "Çekim promptları",
  speedramp: "Hız rampası",
  slow_motion: "Yavaş çekim",
  cfg_scale: "Prompta bağlılık",
  enable_web_search: "Web araması",
  enable_image_search: "Görsel araması",
};

export const labelFor = (name: string) => LABELS[name] ?? name.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

const ROLES: Record<string, string> = {
  start_image: "Başlangıç karesi",
  end_image: "Bitiş karesi",
  image_references: "Referans görsel",
  video_references: "Referans video",
  audio_references: "Referans ses",
  image: "Görsel",
  mask: "Maske",
  input_video: "Kaynak video",
  input_audio: "Kaynak ses",
};

export const roleLabel = (role: string) => ROLES[role] ?? labelFor(role);
