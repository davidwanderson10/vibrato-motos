"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Minus } from "lucide-react";
import { salvarCalendario, type CalendarioState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const FINAIS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];

export function CalendarioForm({
  ano,
  lic,
  ipva,
  sugestao,
}: {
  ano: number;
  lic: Record<number, string>; // final → aaaa-mm-dd
  ipva: Record<string, string>; // "final_parcela" → aaaa-mm-dd
  sugestao: boolean; // datas vieram da arte do Detran, ainda não salvas
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState<CalendarioState, FormData>(salvarCalendario, undefined);
  const maiorParcela = Math.max(0, ...Object.keys(ipva).map((k) => Number(k.split("_")[1])));
  const [parcelas, setParcelas] = useState(Math.max(3, maiorParcela));

  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);

  const cols = Array.from({ length: parcelas }, (_, i) => i + 1);

  return (
    <form action={action} key={ano}>
      <input type="hidden" name="ano" value={ano} />
      {sugestao && (
        <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Preenchi o licenciamento com as datas que aparecem na arte do Detran {ano} (finais 1, 3, 4, 5 e 6).
          Confira, complete os outros finais e clique em <strong>Salvar</strong>.
        </p>
      )}
      <div className="overflow-x-auto rounded-xl border border-border bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2">Final da placa</th>
              <th className="px-3 py-2">Licenciamento</th>
              {cols.map((p) => (
                <th key={p} className="px-3 py-2">
                  IPVA · {p}ª parcela
                </th>
              ))}
              <th className="px-2 py-2">
                <div className="flex gap-1">
                  <button
                    type="button"
                    title="Mais uma parcela"
                    onClick={() => setParcelas((n) => Math.min(12, n + 1))}
                    className="rounded border border-border p-1 hover:bg-surface"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Uma parcela a menos"
                    onClick={() => setParcelas((n) => Math.max(1, n - 1))}
                    className="rounded border border-border p-1 hover:bg-surface"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </th>
            </tr>
          </thead>
          <tbody>
            {FINAIS.map((f) => (
              <tr key={f} className="border-t border-border">
                <td className="whitespace-nowrap px-3 py-2 font-semibold">Final {f}</td>
                <td className="px-3 py-2">
                  <Input
                    type="date"
                    name={`lic_${f}`}
                    defaultValue={lic[f] ?? ""}
                    className="h-9 min-w-36"
                    aria-label={`Licenciamento final ${f}`}
                  />
                </td>
                {cols.map((p) => (
                  <td key={p} className="px-3 py-2">
                    <Input
                      type="date"
                      name={`ipva_${f}_${p}`}
                      defaultValue={ipva[`${f}_${p}`] ?? ""}
                      className="h-9 min-w-36"
                      aria-label={`IPVA final ${f} parcela ${p}`}
                    />
                  </td>
                ))}
                <td />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex items-center justify-end gap-3">
        {state?.ok && !pending && <span className="text-sm text-success">Calendário salvo.</span>}
        {state?.error && <span className="text-sm text-danger">{state.error}</span>}
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando..." : `Salvar calendário de ${ano}`}
        </Button>
      </div>
    </form>
  );
}
