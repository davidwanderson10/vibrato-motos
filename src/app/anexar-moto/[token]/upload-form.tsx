"use client";
import { useState, useTransition } from "react";
import { receberAnexosMoto, type ResultadoAnexoMoto } from "./actions";

export function UploadMotoForm({ token }: { token: string }) {
  const [res, setRes] = useState<ResultadoAnexoMoto | null>(null);
  const [pending, start] = useTransition();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => setRes(await receberAnexosMoto(token, fd)));
  }

  if (res?.ok) {
    return (
      <div className="rounded-lg border border-success/40 bg-success/10 p-4 text-sm">
        ✅ Anexado: {[res.crlvOk && "CRLV", res.fotoOk && "foto"].filter(Boolean).join(", ")}.
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <label className="block text-sm">
        <span className="mb-1 block font-medium">CRLV (opcional)</span>
        <input
          name="crlv"
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="block w-full rounded-lg border border-border bg-surface p-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-2 file:text-sm file:text-primary-foreground"
        />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Foto da moto (opcional)</span>
        <input
          name="foto"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="block w-full rounded-lg border border-border bg-surface p-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-2 file:text-sm file:text-primary-foreground"
        />
      </label>
      {res && !res.ok && <p className="text-sm text-danger">⚠️ {res.erro}</p>}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60"
      >
        {pending ? "Enviando…" : "Anexar"}
      </button>
    </form>
  );
}
