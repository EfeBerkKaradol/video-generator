"use client";

import { useState } from "react";
import { fieldsFor, labelFor, sameValue } from "@/lib/fields";
import type { CreativeControl, ModelDef, ParamDef, Params } from "@/lib/types";
import { Check, Field, Input, Select, Textarea } from "./ui";

/** Seçilen modelin Higgsfield'daki bütün ayarları. */
export function ParamFields({
  model,
  controls,
  params,
  onChange,
}: {
  model: ModelDef;
  controls: CreativeControl[];
  params: Params;
  onChange: (p: Params) => void;
}) {
  const set = (name: string, value: unknown) => {
    const next = { ...params };
    if (value === undefined || value === "") delete next[name];
    else next[name] = value;
    onChange(next);
  };
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-3.5 sm:grid-cols-3">
      {fieldsFor(model).map((f) => {
        const control = controls.find((c) => c.key === f.name && c.options.every((o) => f.name in o.params));
        const wide = !control && ["object", "object_array", "string_array"].includes(f.type);
        return (
          <div key={f.name} className={wide ? "col-span-full" : "min-w-0"}>
            {f.type === "bool" ? (
              <Field label={labelFor(f.name)} hint={f.description}>
                <Select value={String(params[f.name] ?? "")} onChange={(e) => set(f.name, e.target.value === "" ? undefined : e.target.value === "true")}>
                  {params[f.name] === undefined && <option value="">Otomatik</option>}
                  <option value="true">Açık</option>
                  <option value="false">Kapalı</option>
                </Select>
              </Field>
            ) : control ? (
              <Field label={labelFor(f.name)} hint={f.description}>
                <Select
                  value={control.options.findIndex((o) => sameValue(o.params[f.name], params[f.name]))}
                  onChange={(e) => set(f.name, control.options[Number(e.target.value)]?.params[f.name])}
                >
                  <option value={-1}>Otomatik</option>
                  {control.options.map((o, i) => (
                    <option key={o.name} value={i}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <Plain key={model.id} field={f} value={params[f.name]} onChange={(v) => set(f.name, v)} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function Plain({ field: f, value, onChange }: { field: ParamDef; value: unknown; onChange: (v: unknown) => void }) {
  const label = labelFor(f.name) + (f.required === "required" ? " *" : "");
  if (f.options)
    return (
      <Field label={label} hint={f.description}>
        <Select
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value === "" ? undefined : f.type === "number" ? Number(e.target.value) : e.target.value)}
        >
          {(value === undefined || f.default === undefined) && <option value="">Otomatik</option>}
          {f.options.map((o) => (
            <option key={o} value={String(o)}>
              {String(o)}
            </option>
          ))}
        </Select>
      </Field>
    );
  if (f.type === "number")
    return (
      <Field label={f.min !== undefined && f.max !== undefined ? `${label} · ${f.min}–${f.max}` : label} hint={f.description}>
        <Input
          type="number"
          min={f.min}
          max={f.max}
          step="any"
          value={value === undefined ? "" : String(value)}
          placeholder="Otomatik"
          onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
        />
      </Field>
    );
  if (f.type === "string")
    return (
      <Field label={label} hint={f.description}>
        <Input value={String(value ?? "")} placeholder="Otomatik" onChange={(e) => onChange(e.target.value)} />
      </Field>
    );
  return <JsonField label={label} field={f} value={value} onChange={onChange} />;
}

function JsonField({ label, field: f, value, onChange }: { label: string; field: ParamDef; value: unknown; onChange: (v: unknown) => void }) {
  const [text, setText] = useState(value === undefined ? "" : JSON.stringify(value));
  const [bad, setBad] = useState(false);
  const [open, setOpen] = useState(value !== undefined);
  return (
    <div className="space-y-1.5">
      <Check checked={open} onChange={(v) => (setOpen(v), v || (setText(""), setBad(false), onChange(undefined)))}>
        {label} <span className="text-xs text-muted">gelişmiş</span>
      </Check>
      {open && (
        <>
          <p className="text-xs leading-relaxed text-muted">{f.description}</p>
          <Textarea
            rows={3}
            aria-label={label}
            aria-invalid={bad}
            className={`font-mono text-xs ${bad ? "border-red-500/60" : ""}`}
            placeholder={f.type === "object" ? '{ "…": "…" }' : '["…", "…"]'}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              try {
                onChange(e.target.value.trim() ? JSON.parse(e.target.value) : undefined);
                setBad(false);
              } catch {
                setBad(true);
                onChange(undefined);
              }
            }}
          />
          {bad && <p className="text-xs text-red-300">Geçerli JSON değil; düzelene kadar gönderilmez.</p>}
        </>
      )}
    </div>
  );
}
