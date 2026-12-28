"use client";
import { useState, useTransition } from "react";
import { receberAnexo, type ResultadoAnexo } from "./actions";

export function UploadForm({ token }: { token: string }) {
  const [res, setRes] = useState<ResultadoAnexo | null>(null);
  const [pending, start] = useTransition();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => {
      const r = await receberAnexo(token, fd);
      setRes(r);
    });
  }

  if (res?.ok) {
    return (
      <div className="rounded-lg border border-success/40 bg-success/10 p-4 text-sm">
        ✅ Comprovante <strong>{res.nome}</strong> anexado com sucesso. Pode fechar esta janela.
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <input
        name="arquivo"
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp"
        required
        className="block w-full rounded-lg border border-border bg-surface p-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-2 file:text-sm file:text-primary-foreground"
      />
      {res && !res.ok && (
        <p className="text-sm text-danger">⚠️ {res.erro}</p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60"
      >
        {pending ? "Enviando…" : "Anexar comprovante"}
      </button>
    </form>
  );
}
