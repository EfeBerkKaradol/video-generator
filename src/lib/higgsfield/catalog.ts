// Model kataloğu: bağlıyken Higgsfield'dan canlı, değilken depodaki kopyadan (src/data/catalog.json).
import controlsSnapshot from "@/data/controls.json";
import snapshot from "@/data/catalog.json";
import { UserError } from "../http";
import { getSettings } from "../settings";
import type { CreativeControl, Kind, ModelDef } from "../types";
import { callTool } from "./client";

const TTL = 60 * 60_000;
type Live = { items: ModelDef[]; unlim?: { available?: boolean } };
const cache = new Map<string, { at: number; value: unknown }>();

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}

const isConnected = async () => Boolean((await getSettings()).higgsfield?.tokens);

async function load(kind: Kind): Promise<Live & { live: boolean }> {
  if (await isConnected()) {
    try {
      const r = await cached(`list:${kind}`, () =>
        callTool<Live>("models_explore", { action: "list", type: kind, limit: 100 }),
      );
      if (r.items?.length) return { ...r, live: true };
    } catch (e) {
      console.warn("Canlı katalog alınamadı:", e);
    }
  }
  return { items: (snapshot as unknown as ModelDef[]).filter((m) => m.output_type === kind), live: false };
}

/** Panelde ilk sırada gösterilecek modeller; gerisi Higgsfield sırasıyla. */
const FIRST = ["animation_studio_video", "seedance_2_6", "kling4_0", "nano_banana_3", "animation_studio_image"];

export async function listModels(kind: Kind) {
  const { items, live, unlim } = await load(kind);
  const rank = (m: ModelDef) => (FIRST.includes(m.id) ? FIRST.indexOf(m.id) : FIRST.length);
  return { models: [...items].sort((a, b) => rank(a) - rank(b)), live, autoUnlimited: Boolean(unlim?.available) };
}

export async function getModel(kind: Kind, id: string): Promise<ModelDef> {
  const model = (await load(kind)).items.find((m) => m.id === id);
  if (!model) throw new UserError("Bilinmeyen model");
  return model;
}

export async function getControls(kind: Kind, id: string): Promise<CreativeControl[]> {
  const fallback = (controlsSnapshot as unknown as Record<string, CreativeControl[]>)[id] ?? [];
  if (!(await isConnected())) return fallback;
  try {
    return await cached(`controls:${kind}:${id}`, async () => {
      const get = (controls?: string[]) =>
        callTool<{ creative_controls?: CreativeControl[] }>("models_explore", {
          action: "get",
          type: kind,
          model_id: id,
          ...(controls ? { controls } : {}),
        });
      const keys = (await get()).creative_controls?.map((c) => c.key) ?? [];
      if (!keys.length) return [];
      const full = (await get(keys.slice(0, 10))).creative_controls ?? [];
      return full.filter((c) => Array.isArray(c.options) && c.options.length > 0);
    });
  } catch (e) {
    console.warn("Model seçenekleri alınamadı:", e);
    return fallback;
  }
}
