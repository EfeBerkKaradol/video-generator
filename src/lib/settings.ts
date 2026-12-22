// Bağlı hesaplar. Tek bir şifreli belge olarak saklanır.
import type { OAuthClientInformationMixed, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { open, seal } from "./crypto";
import { ConflictError, readDoc, writeDoc } from "./storage";

export type InstagramAccount = { id: string; username: string; token: string; expiresAt: string; refreshedAt: string };

export type Settings = {
  higgsfield?: {
    redirectUrl: string;
    client?: OAuthClientInformationMixed;
    tokens?: OAuthTokens;
    verifier?: string;
    state?: string;
  };
  instagram: InstagramAccount[];
};

type SettingsDoc = { id: string; rev: number; sealed: string };
const COLL = "settings";
const ID = "main";
const TTL = 5 * 60_000;
let cache: { at: number; rev: number; value: Settings } | null = null;

export async function getSettings(fresh = false): Promise<Settings> {
  if (!fresh && cache && Date.now() - cache.at < TTL) return cache.value;
  const doc = await readDoc<SettingsDoc>(COLL, ID);
  const value = (doc && open<Settings>(doc.sealed)) || { instagram: [] };
  cache = { at: Date.now(), rev: doc?.rev ?? 0, value };
  return value;
}

export async function updateSettings(change: (s: Settings) => Settings): Promise<Settings> {
  for (let i = 0; ; i++) {
    const current = await getSettings(true);
    const value = change(structuredClone(current));
    try {
      const saved = await writeDoc<SettingsDoc>(COLL, { id: ID, rev: cache?.rev ?? 0, sealed: seal(value) });
      cache = { at: Date.now(), rev: saved.rev, value };
      return value;
    } catch (e) {
      if (!(e instanceof ConflictError) || i >= 4) throw e;
    }
  }
}
