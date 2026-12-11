"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2 } from "lucide-react";

/** Consulta o pagamento enquanto a página está aberta e avisa quando cair. */
export function AguardarPagamento({ token, cobrancaId }: { token: string; cobrancaId: string }) {
  const router = useRouter();
  const [pago, setPago] = useState(false);

  useEffect(() => {
    let ativo = true;
    const inicio = Date.now();
    async function checar() {
      if (!ativo || Date.now() - inicio > 30 * 60_000) return;
      try {
        const r = await fetch(`/api/pagar/${token}?cobranca=${cobrancaId}`, { cache: "no-store" });
        const j = (await r.json()) as { status?: string };
        if (j.status === "paga") {
          setPago(true);
          setTimeout(() => router.refresh(), 2500);
          return;
        }
      } catch {
        // sem rede: tenta de novo
      }
      if (ativo) setTimeout(checar, document.hidden ? 15_000 : 6_000);
    }
    const t = setTimeout(checar, 4_000);
    return () => {
      ativo = false;
      clearTimeout(t);
    };
  }, [token, cobrancaId, router]);

  return pago ? (
    <p className="mt-4 flex items-center justify-center gap-2 rounded-xl bg-green-50 px-3 py-3 text-sm font-semibold text-green-800">
      <CheckCircle2 className="h-5 w-5" /> Pagamento confirmado! Obrigado.
    </p>
  ) : (
    <p className="mt-3 flex items-center justify-center gap-2 text-xs text-muted">
      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Aguardando o pagamento — esta página confirma sozinha.
    </p>
  );
}
