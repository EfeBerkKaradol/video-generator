"use client";

import { useEffect, useState } from "react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { isLocalMedia, openMedia } from "@/lib/storage";

const BUTTON = {
  primary: "bg-accent text-black font-medium hover:brightness-110",
  light: "bg-white text-black font-medium hover:bg-white/90",
  ghost: "border border-line hover:border-muted",
  quiet: "text-muted hover:text-white px-1",
};

export function Button({
  look = "ghost",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof BUTTON }) {
  return (
    <button
      type="button"
      {...props}
      className={`min-h-10 rounded-lg px-3.5 text-sm transition disabled:cursor-not-allowed disabled:opacity-45 ${BUTTON[look]} ${className}`}
    />
  );
}

const FIELD = "w-full rounded-lg border border-line bg-panel px-3 text-sm outline-none focus:border-accent placeholder:text-muted/70";

export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={`${FIELD} h-10 ${p.className ?? ""}`} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={`${FIELD} h-10 ${p.className ?? ""}`} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...p} className={`${FIELD} resize-y py-2.5 leading-relaxed ${p.className ?? ""}`} />
);

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1.5" title={hint}>
      <span className="block truncate text-xs text-muted">{label}</span>
      {children}
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg border border-line bg-panel p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={`min-h-8 flex-1 rounded-md px-3 text-sm ${o.value === value ? "bg-white font-medium text-black" : "text-muted hover:text-white"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex min-h-8 items-center gap-2.5 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 shrink-0 accent-accent" />
      <span>{children}</span>
    </label>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2.5 text-sm text-red-300">
      {children}
    </p>
  );
}

export const Spinner = () => (
  <span aria-hidden className="inline-block size-4 shrink-0 animate-spin rounded-full border-2 border-line border-t-accent" />
);

/** Tarayıcıda saklanan dosyayı gösterilebilir adrese çevirir; internet adresi olduğu gibi kalır. */
export function useMediaUrl(ref: string): string | undefined {
  const [local, setLocal] = useState<{ ref: string; url: string } | null>(null);
  useEffect(() => {
    if (!isLocalMedia(ref)) return;
    let url: string | undefined;
    let live = true;
    openMedia(ref)
      .then((file) => {
        if (!live) return;
        url = URL.createObjectURL(file);
        setLocal({ ref, url });
      })
      .catch(() => {});
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [ref]);
  return isLocalMedia(ref) ? (local?.ref === ref ? local.url : undefined) : ref;
}

export function Media({ url: ref, mime, className = "", controls = false }: { url: string; mime?: string; className?: string; controls?: boolean }) {
  const url = useMediaUrl(ref);
  if (!url) return <div className={`bg-black ${className}`} />;
  if (mime?.startsWith("video/"))
    return (
      <video
        src={controls ? url : `${url}#t=0.5`}
        controls={controls}
        muted={!controls}
        loop={controls}
        playsInline
        preload="metadata"
        className={`bg-black object-contain ${className}`}
      />
    );
  // eslint-disable-next-line @next/next/no-img-element -- adresler çalışma anında belli oluyor
  return <img src={url} alt="" loading="lazy" className={`bg-black object-contain ${className}`} />;
}
