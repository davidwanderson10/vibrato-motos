"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";

/** Liga/desliga a visibilidade de um documento no portal do locatário. */
export function CompartilharToggle({
  compartilhado,
  onChange,
}: {
  compartilhado: boolean;
  onChange: (v: boolean) => Promise<unknown>;
}) {
  const [valor, setValor] = useState(compartilhado);
  const [pending, start] = useTransition();
  const router = useRouter();

  return (
    <button
      type="button"
      disabled={pending}
      title={valor ? "Visível no portal do locatário (clique para esconder)" : "Só a locadora vê (clique para compartilhar com o locatário)"}
      onClick={() =>
        start(async () => {
          const novo = !valor;
          setValor(novo);
          await onChange(novo);
          router.refresh();
        })
      }
      className={cn(
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-xs",
        valor ? "border-green-200 bg-green-50 text-green-700" : "border-border text-muted",
      )}
    >
      {valor ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
      {valor ? "Locatário vê" : "Privado"}
    </button>
  );
}
