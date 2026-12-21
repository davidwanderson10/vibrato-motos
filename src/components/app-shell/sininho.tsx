"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, MapPinOff } from "lucide-react";
import { cn, formatBRL } from "@/lib/utils";
import { MarcarPago, titulo, type ItemPagavel } from "@/app/(app)/vencimentos/marcar-pago";

export interface AlertaDoc extends ItemPagavel {
  modelo: string | null;
  dias: number;
}

export interface AlertaFin {
  id: string;
  titulo: string;
  detalhe: string;
  valor: number;
  dia: string | null;
  dias: number | null;
  href: string;
}

export interface AlertaRastreio {
  id: string;
  titulo: string;
  detalhe: string;
  critico: boolean;
  href: string;
}

const dataBR = (iso: string) => iso.split("-").reverse().join("/");

function Prazo({ dias }: { dias: number | null }) {
  if (dias == null) return null;
  const txt =
    dias < 0
      ? `vencido há ${-dias} ${dias === -1 ? "dia" : "dias"}`
      : dias === 0
        ? "vence hoje"
        : `vence em ${dias} ${dias === 1 ? "dia" : "dias"}`;
  return <span className={cn("text-xs font-medium", dias <= 0 ? "text-danger" : "text-amber-600")}>{txt}</span>;
}

export function Sininho({
  documentos,
  financeiro,
  rastreio,
  escuro,
}: {
  documentos: AlertaDoc[];
  financeiro: AlertaFin[];
  rastreio: AlertaRastreio[];
  escuro?: boolean; // ícone claro, para a barra escura do celular
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const total = documentos.length + financeiro.length + rastreio.length;

  useEffect(() => {
    if (!open) return;
    const fora = (e: MouseEvent) => {
      // Cliques dentro de um modal aberto pelo painel não fecham o painel.
      const alvo = e.target as HTMLElement;
      if (ref.current?.contains(alvo) || alvo.closest('[role="dialog"]') || alvo.closest(".fixed.inset-0")) return;
      setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Alertas (${total})`}
        className={cn(
          "relative flex h-9 w-9 items-center justify-center rounded-lg",
          escuro ? "text-white hover:bg-white/10" : "text-foreground hover:bg-background",
        )}
      >
        <Bell className="h-5 w-5" />
        {total > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold leading-none text-white">
            {total > 99 ? "99+" : total}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-2 top-14 z-40 max-h-[75vh] md:absolute md:inset-x-auto md:right-0 md:top-11 md:w-[26rem] overflow-y-auto rounded-xl border border-border bg-surface text-foreground shadow-xl">
          {total === 0 && <p className="px-4 py-6 text-center text-sm text-muted">Nada pendente por aqui.</p>}

          {rastreio.length > 0 && (
            <section>
              <h3 className="sticky top-0 border-b border-border bg-background px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted">
                Rastreamento ({rastreio.length})
              </h3>
              <ul className="divide-y divide-border">
                {rastreio.map((r) => (
                  <li key={r.id}>
                    <Link
                      href={r.href}
                      onClick={() => setOpen(false)}
                      className="flex items-start gap-2 px-4 py-2.5 hover:bg-background"
                    >
                      <MapPinOff className={cn("mt-0.5 h-4 w-4 shrink-0", r.critico ? "text-danger" : "text-amber-600")} />
                      <div className="min-w-0">
                        <p className={cn("text-sm font-medium", r.critico && "text-danger")}>{r.titulo}</p>
                        <p className="text-xs text-muted">{r.detalhe}</p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {documentos.length > 0 && (
            <section>
              <h3 className="sticky top-0 border-b border-border bg-background px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted">
                Licenciamento e IPVA ({documentos.length})
              </h3>
              <ul className="divide-y divide-border">
                {documentos.map((d) => (
                  <li key={`${d.veiculoId}-${d.tipo}-${d.ano}-${d.parcela}`} className="px-4 py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/frota/${d.veiculoId}`} onClick={() => setOpen(false)} className="min-w-0 hover:underline">
                        <p className="text-sm font-medium">
                          {titulo(d)} · {d.placa}
                        </p>
                        <p className="text-xs text-muted">
                          {d.modelo ? `${d.modelo} · ` : ""}vencimento {dataBR(d.vencimento)}
                        </p>
                      </Link>
                      <Prazo dias={d.dias} />
                    </div>
                    <div className="mt-1.5">
                      <MarcarPago item={d} compacto />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {financeiro.length > 0 && (
            <section>
              <h3 className="sticky top-0 border-b border-border bg-background px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted">
                Pendências financeiras ({financeiro.length})
              </h3>
              <ul className="divide-y divide-border">
                {financeiro.map((f) => (
                  <li key={f.id}>
                    <Link
                      href={f.href}
                      onClick={() => setOpen(false)}
                      className="flex items-start justify-between gap-2 px-4 py-2.5 hover:bg-background"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{f.titulo}</p>
                        <p className="truncate text-xs text-muted">
                          {f.detalhe}
                          {f.dia ? ` · ${dataBR(f.dia)}` : ""}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-semibold">{formatBRL(f.valor)}</p>
                        <Prazo dias={f.dias} />
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
