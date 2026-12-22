// Higgsfield model kataloğu. Higgsfield tarayıcıdan bağlantı kabul etmediği için depodaki kopya kullanılır.
import controls from "@/data/controls.json";
import catalog from "@/data/catalog.json";
import { UserError } from "./storage";
import type { CreativeControl, Kind, ModelDef } from "./types";

/** Panelde ilk sırada gösterilecek modeller; gerisi Higgsfield sırasıyla. */
const FIRST = ["animation_studio_video", "seedance_2_6", "kling4_0", "nano_banana_3", "animation_studio_image"];
const rank = (m: ModelDef) => (FIRST.includes(m.id) ? FIRST.indexOf(m.id) : FIRST.length);
const all = (catalog as unknown as ModelDef[]).toSorted((a, b) => rank(a) - rank(b));

export const MODELS: Record<Kind, ModelDef[]> = {
  video: all.filter((m) => m.output_type === "video"),
  image: all.filter((m) => m.output_type === "image"),
};

export function getModel(kind: Kind, id: string): ModelDef {
  const model = MODELS[kind].find((m) => m.id === id);
  if (!model) throw new UserError("Bilinmeyen model");
  return model;
}

export const controlsFor = (id: string): CreativeControl[] => (controls as unknown as Record<string, CreativeControl[]>)[id] ?? [];
