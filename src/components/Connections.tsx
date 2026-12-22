"use client";

import { useState, type ReactNode } from "react";
import { addAccount, messageOf, removeAccount, removeClaudeKey, saveClaudeKey } from "@/lib/panel";
import type { PanelState } from "@/lib/types";
import { Button, ErrorNote, Field, Input } from "./ui";

const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="text-white underline underline-offset-2">
    {children}
  </a>
);

export function Connections({ state, onChange }: { state: PanelState; onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await onChange();
      return true;
    } catch (e) {
      setError(messageOf(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-10">
      <p className="text-sm leading-relaxed text-muted">
        Anahtarlar, çalışmalar ve yüklediğin dosyalar yalnızca bu tarayıcıda durur. Siteye ya da GitHub&apos;a yazılmaz; başka bir cihazda yeniden
        eklemen gerekir. Ortak kullanılan bir bilgisayarda anahtar ekleme.
      </p>
      <ErrorNote>{error}</ErrorNote>

      <section className="space-y-3">
        <h2 className="font-semibold">Claude</h2>
        {state.ai.connected ? (
          <div className="flex items-center gap-3 text-sm">
            <span className="flex-1">{state.ai.error ? "Anahtar kayıtlı" : "Bağlı"}</span>
            <Button look="quiet" disabled={busy} onClick={() => run(removeClaudeKey)}>
              Kaldır
            </Button>
          </div>
        ) : (
          <p className="text-sm leading-relaxed text-muted">
            Prompt yazımı, senaryo denetimi ve kalite kontrol Claude Console bakiyenden harcar.{" "}
            <Out href="https://platform.claude.com/settings/keys">Claude Console</Out>&apos;da bu panel için ayrı bir API anahtarı oluştur ve{" "}
            <Out href="https://platform.claude.com/settings/limits">harcama sınırı</Out> koy.
          </p>
        )}
        <ErrorNote>{state.ai.error}</ErrorNote>
        <KeyForm label="Claude API anahtarı" button={state.ai.connected ? "Değiştir" : "Bağla"} busy={busy} onSave={(k) => run(() => saveClaudeKey(k))} />
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Higgsfield</h2>
        <p className="text-sm leading-relaxed text-muted">
          Bağlantı gerekmez. Higgsfield başka sitelerden gelen istekleri kapattığı için üretimi kendi sitesinde sen başlatır, sonucun adresini panele
          yapıştırırsın.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="font-semibold">Instagram</h2>
        <p className="text-sm leading-relaxed text-muted">
          İsteğe bağlı. Hesap bağlamadan da telefondaki Instagram uygulamasıyla paylaşabilirsin. Panelden tek dokunuşla yayınlamak için:
        </p>
        {state.instagram.length > 0 && (
          <ul className="divide-y divide-line border-y border-line text-sm">
            {state.instagram.map((a) => (
              <li key={a.id} className="flex items-center gap-3 py-2">
                <span className="flex-1">
                  @{a.username}{" "}
                  <span className="text-xs text-muted">
                    anahtar {new Date(a.expiresAt).toLocaleDateString("tr-TR")} tarihine kadar geçerli, panel açıldıkça yenilenir
                  </span>
                </span>
                <Button look="quiet" disabled={busy} onClick={() => run(() => removeAccount(a.id))}>
                  Kaldır
                </Button>
              </li>
            ))}
          </ul>
        )}
        <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-muted">
          <li>Instagram hesabın İşletme ya da İçerik Üreticisi türünde olmalı (Instagram ayarları, Hesap türü).</li>
          <li>
            <Out href="https://developers.facebook.com/apps/">Meta for Developers</Out> sayfasında bir uygulama oluştur ve Instagram ürününü ekle.
          </li>
          <li>Instagram girişli API kurulumunda hesabını ekle ve erişim anahtarı üret (içerik yayınlama izni açık olsun).</li>
          <li>Anahtarı buraya yapıştır.</li>
        </ol>
        <KeyForm label="Instagram erişim anahtarı" button="Hesabı ekle" busy={busy} onSave={(k) => run(() => addAccount(k))} />
      </section>
    </div>
  );
}

function KeyForm({ label, button, busy, onSave }: { label: string; button: string; busy: boolean; onSave: (key: string) => Promise<boolean> }) {
  const [key, setKey] = useState("");
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onSave(key.trim())) setKey("");
      }}
    >
      <div className="flex-1">
        <Field label={label}>
          <Input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
        </Field>
      </div>
      <Button type="submit" disabled={busy || key.trim().length < 20}>
        {button}
      </Button>
    </form>
  );
}
