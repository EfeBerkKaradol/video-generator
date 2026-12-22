// Anahtarlar yalnızca bu tarayıcıda durur; siteye ya da repoya yazılmaz.
import { readDoc, writeDoc } from "./storage";

export type InstagramAccount = { id: string; username: string; token: string; expiresAt: string; refreshedAt: string };
export type Settings = { claudeKey?: string; instagram: InstagramAccount[] };

type SettingsDoc = { id: string; rev: number; value: Settings };
const COLL = "settings";
const ID = "main";

export const getSettings = async (): Promise<Settings> => (await readDoc<SettingsDoc>(COLL, ID))?.value ?? { instagram: [] };

export async function updateSettings(change: (s: Settings) => Settings): Promise<void> {
  await navigator.locks.request("settings", async () => {
    const doc = (await readDoc<SettingsDoc>(COLL, ID)) ?? { id: ID, rev: 0, value: { instagram: [] } };
    await writeDoc(COLL, { ...doc, value: change(doc.value) });
  });
}
