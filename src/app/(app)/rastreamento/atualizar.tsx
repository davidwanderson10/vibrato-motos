"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { sincronizarAgoraRM } from "../configuracoes/rm-actions";

export function AtualizarRastreio() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant="outline"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setErro(null);
            const r = await sincronizarAgoraRM();
            if (!r.ok) setErro(r.erro);
            else {
              const falhas = r.r.contas.filter((c) => !c.ok);
              if (falhas.length) setErro(falhas.map((c) => `${c.nome}: ${c.erro}`).join(" · "));
            }
            router.refresh();
          })
        }
      >
        <RefreshCw className={pending ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
        {pending ? "Atualizando..." : "Atualizar agora"}
      </Button>
      {erro && <p className="max-w-xs text-right text-xs text-danger">{erro}</p>}
    </div>
  );
}
