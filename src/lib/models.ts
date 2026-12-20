// Panelde seçilebilen video modelleri. Hepsi Vercel AI Gateway üzerinden çalışır
// ve dikey 9:16, 1080p (1080x1920) çıktı verebilir.

export type AudioMode = "optional" | "always";

export type ModelDef = {
  id: string;
  label: string;
  note: string;
  durations: number[];
  defaultDuration: number;
  audio: AudioMode;
  /** 1080p için saniye başı USD (sesli). null: token bazlı fiyat. */
  pricePerSec: number | null;
  /** Sessiz üretim farklı fiyatlıysa saniye başı USD. */
  pricePerSecNoAudio?: number;
  maxPromptChars?: number;
};

export const MODELS: ModelDef[] = [
  {
    id: "google/veo-3.1-fast-generate-001",
    label: "Veo 3.1 Fast",
    note: "Hızlı ve dengeli, sesli. Varsayılan.",
    durations: [4, 6, 8],
    defaultDuration: 8,
    audio: "optional",
    pricePerSec: 0.15,
    pricePerSecNoAudio: 0.1,
  },
  {
    id: "google/veo-3.1-generate-001",
    label: "Veo 3.1",
    note: "En yüksek kalite Veo, daha pahalı.",
    durations: [4, 6, 8],
    defaultDuration: 8,
    audio: "optional",
    pricePerSec: 0.4,
    pricePerSecNoAudio: 0.2,
  },
  {
    id: "google/veo-3.1-lite-generate-001",
    label: "Veo 3.1 Lite",
    note: "En ucuz Veo, deneme için ideal.",
    durations: [4, 6, 8],
    defaultDuration: 8,
    audio: "optional",
    pricePerSec: 0.08,
    pricePerSecNoAudio: 0.05,
  },
  {
    id: "alibaba/wan-v3.0-video",
    label: "Wan 3.0",
    note: "30 saniyeye kadar, sesli.",
    durations: [5, 10, 15, 20, 30],
    defaultDuration: 10,
    audio: "optional",
    pricePerSec: 0.2,
  },
  {
    id: "bytedance/seedance-2.5",
    label: "Seedance 2.5",
    note: "30 saniyeye kadar hikâye anlatımı, sesli.",
    durations: [5, 10, 15, 20, 30],
    defaultDuration: 10,
    audio: "optional",
    pricePerSec: null,
  },
  {
    id: "spacexai/grok-imagine-video-1.5",
    label: "Grok Imagine 1.5",
    note: "15 saniyeye kadar.",
    durations: [6, 10, 15],
    defaultDuration: 10,
    audio: "always",
    pricePerSec: 0.25,
  },
  {
    id: "heygen/heygen-video-1",
    label: "HeyGen Video",
    note: "Konuşmalı sahneler için, her zaman sesli.",
    durations: [5, 10, 15],
    defaultDuration: 10,
    audio: "always",
    pricePerSec: 0.075,
  },
];

export const DEFAULT_MODEL_ID = MODELS[0].id;

export function getModel(id: string): ModelDef | undefined {
  return MODELS.find((m) => m.id === id);
}

export function estimateCost(m: ModelDef, duration: number, audio: boolean): number | null {
  if (m.pricePerSec == null) return null;
  const rate = !audio && m.pricePerSecNoAudio != null ? m.pricePerSecNoAudio : m.pricePerSec;
  return Math.round(rate * duration * 100) / 100;
}

/** Reels: her zaman dikey 9:16 ve Full HD. */
export const REELS_ASPECT = "9:16" as const;
export const REELS_RESOLUTION = "1920x1080" as const; // 9:16 ile birlikte 1080x1920 üretir

/** Modele özgü ayarlar (sunucuda kullanılır). */
export function providerOptionsFor(
  m: ModelDef,
  negativePrompt: string,
): Record<string, Record<string, string | boolean>> {
  const neg = negativePrompt.trim();
  switch (m.id.split("/")[0]) {
    case "google":
      return { vertex: { ...(neg ? { negativePrompt: neg } : {}), personGeneration: "allow_adult" } };
    case "alibaba":
      return { alibaba: { promptExtend: false, watermark: false, ...(neg ? { negativePrompt: neg.slice(0, 500) } : {}) } };
    case "bytedance":
      return { bytedance: { watermark: false } };
    case "spacexai":
      return { xai: { resolution: "1080p" } };
    case "heygen":
      return { heygen: { resolution: "1080p", promptEnhancement: "disabled" } };
    default:
      return {};
  }
}
