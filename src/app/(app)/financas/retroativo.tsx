"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { History } from "lucide-react";
import {
  previaRetroativo,
  lancarRetroativo,
  desfazerRetroativo,
  type PreviaRetroativo,
} from "./retroativo-actions";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { formatBRL } from "@/lib/utils";

const CORTE_PADRAO = "2026-12-01";
const br = (d: string) => d.split("-").reverse().join("/");

/** Lança de uma vez os aluguéis antigos das motos próprias como pagos no vencimento. */
export function RetroativoButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [ate, setAte] = useState(CORTE_PADRAO);
  const [previa, setPrevia] = useState<PreviaRetroativo | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function carregar(data = ate) {
    setMsg(null);
    start(async () => setPrevia(await previaRetroativo(data)));
  }
  function abrir() {
    setOpen(true);
    setPrevia(null);
    carregar();
  }
  function lancar() {
    start(async () => {
      const r = await lancarRetroativo(ate);
      setMsg(`${r.criados} aluguéis lançados como pagos.`);
      setPrevia(await previaRetroativo(ate));
      router.refresh();
    });
  }
  function desfazer() {
    if (!confirm("Remover todos os aluguéis retroativos lançados por aqui?")) return;
    start(async () => {
      const r = await desfazerRetroativo();
      setMsg(`${r.removidos} lançamentos retroativos removidos.`);
      setPrevia(await previaRetroativo(ate));
      router.refresh();
    });
  }

  return (
    <>
      <Button variant="outline" onClick={abrir} title="Aluguéis retroativos das motos próprias">
        <History className="h-4 w-4" /> Retroativos
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Aluguéis retroativos — motos próprias" wide>
        <p className="mb-3 text-sm text-muted">
          Lança como <b>pagos</b> os aluguéis das motos próprias desde o início de cada locação
          até a data de corte, com a data de pagamento igual à do vencimento (como se tivesse
          marcado no Checklist). Semanas que já têm aluguel lançado são puladas. Locações e
          contratos não são alterados.
        </p>
        <div className="flex items-end gap-2">
          <Field label="Lançar vencimentos antes de" htmlFor="corte" className="mb-0">
            <Input
              id="corte"
              type="date"
              value={ate}
              onChange={(e) => {
                setAte(e.target.value);
                if (e.target.value) carregar(e.target.value);
              }}
            />
          </Field>
        </div>

        {msg && <p className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{msg}</p>}

        {!previa ? (
          <p className="py-6 text-center text-sm text-muted">Calculando...</p>
        ) : (
          <>
            <div className="mt-3 max-h-[50vh] overflow-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-surface text-left text-xs uppercase text-muted">
                  <tr>
                    <th className="px-3 py-2">Moto</th>
                    <th className="px-3 py-2">Locatário</th>
                    <th className="px-3 py-2">Período</th>
                    <th className="px-3 py-2 text-right">Aluguel</th>
                    <th className="px-3 py-2 text-right">Já lançados</th>
                    <th className="px-3 py-2 text-right">A lançar</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {previa.linhas.map((l) => (
                    <tr key={l.locacaoId} className="border-t border-border">
                      <td className="px-3 py-2 font-medium">{l.placa}</td>
                      <td className="px-3 py-2">{l.cliente}</td>
                      <td className="px-3 py-2 text-xs">
                        {br(l.inicio)} → {l.fim ? br(l.fim) : "ativa"}
                        {l.primeiro && (
                          <div className="text-muted">
                            vencimentos {br(l.primeiro)} a {br(l.ultimo!)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">{formatBRL(l.valor)}</td>
                      <td className="px-3 py-2 text-right text-muted">{l.jaLancados}</td>
                      <td className="px-3 py-2 text-right font-medium">{l.aLancar}</td>
                      <td className="px-3 py-2 text-right">{formatBRL(l.aLancar * l.valor)}</td>
                    </tr>
                  ))}
                  {previa.linhas.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-3 py-6 text-center text-muted">
                        Nenhuma locação de moto própria antes dessa data.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-sm">
              <b>{previa.quantidade}</b> aluguéis a lançar, total <b>{formatBRL(previa.total)}</b>.
            </p>
            <div className="mt-4 flex flex-wrap justify-between gap-2">
              <div>
                {previa.feitosAntes > 0 && (
                  <Button variant="outline" onClick={desfazer} disabled={pending}>
                    Desfazer retroativos ({previa.feitosAntes})
                  </Button>
                )}
              </div>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setOpen(false)}>
                  Fechar
                </Button>
                <Button onClick={lancar} disabled={pending || previa.quantidade === 0}>
                  {pending ? "Processando..." : `Lançar ${previa.quantidade} aluguéis`}
                </Button>
              </div>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
