"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

export function CopiarPix({ codigo }: { codigo: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(codigo);
    } catch {
      // navegadores antigos: seleciona o texto para copiar manualmente
      const el = document.getElementById("pix-codigo") as HTMLTextAreaElement | null;
      el?.select();
      document.execCommand("copy");
    }
    setCopiado(true);
    setTimeout(() => setCopiado(false), 3000);
  }
  return (
    <>
      <button
        type="button"
        onClick={copiar}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-3.5 text-base font-semibold text-white shadow-sm active:bg-green-700"
      >
        {copiado ? <Check className="h-5 w-5" /> : <Copy className="h-5 w-5" />}
        {copiado ? "Código copiado!" : "Copiar código Pix"}
      </button>
      <textarea
        id="pix-codigo"
        readOnly
        value={codigo}
        rows={3}
        className="mt-3 w-full resize-none rounded-lg border border-border bg-background p-2 font-mono text-[11px] text-muted"
        onFocus={(e) => e.currentTarget.select()}
      />
    </>
  );
}
