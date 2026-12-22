"use client";

import { useState } from "react";
import type { PanelState } from "@/lib/types";
import { api, messageOf } from "./api";
import { Button, ErrorNote, Field, Input } from "./ui";

export function Connections({ state, notice, onChange }: { state: PanelState; notice: string | null; onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const hf = state.higgsfield;

  const run = (fn: () => Promise<unknown>) => async () => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const connect = run(async () => {
    window.location.assign((await api<{ url: string }>("/api/higgsfield/connect", {})).url);
  });

  return (
    <div className="max-w-2xl space-y-10">
      <ErrorNote>{error ?? notice}</ErrorNote>
      <section className="space-y-3">
        <h2 className="font-semibold">Higgsfield</h2>
        {hf.connected ? (
          <p className="text-sm">
            Bağlı{hf.plan && ` · ${hf.plan} plan`}
            {hf.credits !== undefined && ` · ${hf.credits} kredi`}
          </p>
        ) : (
          <p className="text-sm leading-relaxed text-muted">
            Kendi hesabınla giriş yapıp onay verirsin; şifren panele gelmez. Bağlanınca canlı model listesi, fiyat, otomatik üretim ve Higgsfield
            geçmişinden sonuç alma açılır.
          </p>
        )}
        <ErrorNote>{hf.error}</ErrorNote>
        <div className="flex gap-2">
          <Button look={hf.connected && !hf.error ? "ghost" : "primary"} disabled={busy} onClick={connect}>
            {hf.connected ? "Yeniden bağla" : "Higgsfield'ı bağla"}
          </Button>
          {hf.connected && (
            <Button look="quiet" disabled={busy} onClick={run(async () => (await api("/api/higgsfield/connect", {}, "DELETE"), onChange()))}>
              Bağlantıyı kes
            </Button>
          )}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="font-semibold">Instagram</h2>
        {state.instagram.length > 0 && (
          <ul className="divide-y divide-line border-y border-line text-sm">
            {state.instagram.map((a) => (
              <li key={a.id} className="flex items-center gap-3 py-2">
                <span className="flex-1">
                  @{a.username}{" "}
                  <span className="text-xs text-muted">anahtar {new Date(a.expiresAt).toLocaleDateString("tr-TR")} tarihine kadar geçerli, kendisi yenilenir</span>
                </span>
                <Button look="quiet" disabled={busy} onClick={run(async () => (await api("/api/instagram/accounts", { id: a.id }, "DELETE"), onChange()))}>
                  Kaldır
                </Button>
              </li>
            ))}
          </ul>
        )}
        <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-muted">
          <li>Instagram hesabın İşletme ya da İçerik Üreticisi türünde olmalı (Instagram ayarları, Hesap türü).</li>
          <li>
            <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer" className="text-white underline underline-offset-2">
              Meta for Developers
            </a>
            {" "}
            sayfasında bir uygulama oluştur ve Instagram ürününü ekle.
          </li>
          <li>Instagram girişli API kurulumunda hesabını ekle ve erişim anahtarı üret (içerik yayınlama izni açık olsun).</li>
          <li>Anahtarı buraya yapıştır. Şifreli saklanır.</li>
        </ol>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api("/api/instagram/accounts", { token });
              setToken("");
              await onChange();
            })();
          }}
        >
          <div className="flex-1">
            <Field label="Erişim anahtarı">
              <Input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
            </Field>
          </div>
          <Button type="submit" disabled={busy || token.trim().length < 20}>
            Hesabı ekle
          </Button>
        </form>
        {state.storage === "local" && (
          <p className="text-sm text-amber-300">Panel şu an bilgisayarda çalışıyor. Instagram dosyayı internetten çektiği için paylaşım yalnızca Vercel&apos;de çalışır.</p>
        )}
      </section>
    </div>
  );
}
