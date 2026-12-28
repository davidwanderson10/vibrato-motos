"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { receberPagamento, desmarcarPagamento } from "./actions";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Select, Field } from "@/components/ui/input";
import { formatBRL, cn } from "@/lib/utils";
import { formaPagamentoLabel } from "@/lib/enums";
import { calcularAtraso, hojeLocal, type RegraAtraso } from "@/lib/cobranca";

export interface ReceberProps {
  /** Sem permissão de editar o Checklist: só mostra a situação. */
  somenteLeitura?: boolean;
  locacaoId: string;
  dia: string; // yyyy-mm-dd
  clienteNome: string;
  veicPlaca: string;
  valorEsperado: string;
  recebido: boolean;
  recebidoValor?: string | null;
  recebidoData?: string | null; // yyyy-mm-dd
  recebidoForma?: string | null;
  recebidoObs?: string | null;
  atrasoTotal?: number | null; // valor com multa e mora, se atrasado
  atrasoObs?: string | null;
  regra?: RegraAtraso;
  pendente?: number; // encargos em aberto (de outros aluguéis) desta locação
  variant?: "row" | "chip";
}

const hoje = () => hojeLocal();

export function ReceberPagamento(props: ReceberProps) {
  const {
    locacaoId,
    dia,
    clienteNome,
    veicPlaca,
    valorEsperado,
    recebido,
    recebidoValor,
    recebidoData,
    recebidoForma,
    recebidoObs,
    atrasoTotal,
    atrasoObs,
    regra,
    pendente = 0,
    variant = "row",
    somenteLeitura = false,
  } = props;
  const valorSugerido = recebido || atrasoTotal == null ? valorEsperado : String(atrasoTotal);
  const obsSugerida = recebido ? recebidoObs : atrasoObs;

  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();

  const [valor, setValor] = useState(recebidoValor ?? valorSugerido);
  const [data, setData] = useState(recebidoData ?? hoje());
  const [forma, setForma] = useState(recebidoForma ?? "pix");
  const [obs, setObs] = useState(obsSugerida ?? "");
  const [obsManual, setObsManual] = useState(false);
  const [deixarAberto, setDeixarAberto] = useState(true);
  const [quitar, setQuitar] = useState(false);
  const [reembolso, setReembolso] = useState(false);
  const [reembolsoValor, setReembolsoValor] = useState("");
  const [reembolsoDesc, setReembolsoDesc] = useState("");

  // Devido na data do pagamento (aluguel + multa + mora) e o que faltou.
  const devido = regra ? calcularAtraso(dia, Number(valorEsperado), regra, data) : null;
  const falta =
    devido && devido.dias > 0 ? Math.round((devido.total - Number(valor || 0)) * 100) / 100 : 0;
  const encargosFalta = Math.min(falta, devido ? devido.multa + devido.mora : 0);

  /** Observação automática conforme o que foi pago (até o usuário editar). */
  function obsAuto(v: string, d: string): string {
    if (!regra) return obsSugerida ?? "";
    const a = calcularAtraso(dia, Number(valorEsperado), regra, d);
    if (a.dias === 0) return "";
    const enc = `multa ${formatBRL(a.multa)} + mora ${a.dias} dia(s) ${formatBRL(a.mora)}`;
    const pago = Number(v || 0);
    if (pago >= a.total - 0.005) return `Com ${enc}`;
    const faltam = Math.min(a.total - pago, a.multa + a.mora);
    return `Pago sem os encargos (${enc}); ${formatBRL(faltam)} em aberto`;
  }

  function abrir() {
    if (somenteLeitura) return;
    // (re)inicializa os campos ao abrir
    setValor(recebidoValor ?? valorSugerido);
    setData(recebidoData ?? hoje());
    setForma(recebidoForma ?? "pix");
    setObs(recebido ? (recebidoObs ?? "") : obsAuto(valorSugerido, hoje()));
    setObsManual(false);
    setDeixarAberto(true);
    setQuitar(false);
    setReembolso(false);
    setReembolsoValor("");
    setReembolsoDesc("");
    setOpen(true);
  }

  function confirmar() {
    start(async () => {
      await receberPagamento(
        locacaoId,
        dia,
        Number(valor),
        data,
        forma,
        obs,
        {
          encargosEmAberto: deixarAberto && encargosFalta > 0 ? encargosFalta : 0,
          quitarPendencias: !recebido && pendente > 0 && quitar,
          reembolso:
            reembolso && Number(reembolsoValor) > 0 && reembolsoDesc.trim()
              ? { valor: Number(reembolsoValor), descricao: reembolsoDesc.trim() }
              : undefined,
        },
      );
      setOpen(false);
      router.refresh();
    });
  }

  function desmarcar() {
    start(async () => {
      await desmarcarPagamento(locacaoId, dia);
      setOpen(false);
      router.refresh();
    });
  }

  const [y, m, d] = dia.split("-");
  const diaBR = `${d}/${m}/${y}`;
  const comAjuste =
    recebido && recebidoValor && Number(recebidoValor) !== Number(valorEsperado);

  const trigger =
    variant === "chip" ? (
      <button
        type="button"
        onClick={abrir}
        title={`${clienteNome} — clique para ${recebido ? "editar" : "receber"}`}
        className={cn(
          "flex w-full items-center gap-1 truncate rounded px-1.5 py-0.5 text-left text-xs font-medium transition-colors",
          recebido
            ? "bg-green-100 text-green-700"
            : "bg-amber-100 text-amber-700 hover:bg-amber-200",
          pending && "opacity-50",
        )}
      >
        {recebido && <Check className="h-3 w-3 shrink-0" />}
        <span className="truncate">{clienteNome}</span>
        <span className="ml-auto shrink-0">
          {formatBRL(recebido ? recebidoValor : valorEsperado)}
        </span>
      </button>
    ) : recebido ? (
      <button
        type="button"
        onClick={abrir}
        disabled={pending}
        className="inline-flex items-center gap-1 rounded-lg bg-green-100 px-2.5 py-1 text-sm font-medium text-green-700 hover:bg-green-200"
      >
        <Check className="h-4 w-4" />
        {formatBRL(recebidoValor)}
        {comAjuste && <span className="text-xs">(ajustado)</span>}
      </button>
    ) : somenteLeitura ? (
      <span className="text-sm text-muted">Em aberto</span>
    ) : (
      <Button size="sm" variant="outline" onClick={abrir} disabled={pending}>
        Receber
      </Button>
    );

  return (
    <>
      {trigger}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Recebimento — ${clienteNome}`}
      >
        <p className="mb-4 text-sm text-muted">
          {veicPlaca} · vencimento {diaBR} · esperado{" "}
          <strong className="text-foreground">
            {formatBRL(valorEsperado)}
          </strong>
          {!recebido && atrasoTotal != null && (
            <>
              {" "}· com atraso{" "}
              <strong className="text-danger">{formatBRL(atrasoTotal)}</strong>{" "}
              <span className="text-xs">({atrasoObs})</span>
            </>
          )}
        </p>

        <Field label="Valor recebido (R$)" htmlFor="rp-valor" hint="Ajuste se houve multa, juros ou desconto.">
          <Input
            id="rp-valor"
            type="number"
            step="0.01"
            value={valor}
            onChange={(e) => {
              setValor(e.target.value);
              if (!recebido && !obsManual) setObs(obsAuto(e.target.value, data));
            }}
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Data do pagamento" htmlFor="rp-data">
            <Input
              id="rp-data"
              type="date"
              value={data}
              onChange={(e) => {
                setData(e.target.value);
                // ainda não recebido: acompanha o valor devido na nova data
                if (!recebido && regra && e.target.value) {
                  const v = String(calcularAtraso(dia, Number(valorEsperado), regra, e.target.value).total);
                  setValor(v);
                  if (!obsManual) setObs(obsAuto(v, e.target.value));
                }
              }}
            />
          </Field>
          <Field label="Forma de pagamento" htmlFor="rp-forma">
            <Select
              id="rp-forma"
              value={forma}
              onChange={(e) => setForma(e.target.value)}
            >
              {Object.entries(formaPagamentoLabel).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {devido && devido.dias > 0 && (
          <div className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Devido em {data.split("-").reverse().join("/")}:{" "}
            <strong>{formatBRL(devido.total)}</strong> (aluguel + multa {formatBRL(devido.multa)} + mora{" "}
            {devido.dias} dia(s) {formatBRL(devido.mora)})
            {encargosFalta > 0 && (
              <label className="mt-2 flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={deixarAberto}
                  onChange={(e) => setDeixarAberto(e.target.checked)}
                />
                <span>
                  Pagou {formatBRL(Number(valor || 0))}: deixar <strong>{formatBRL(encargosFalta)}</strong> de
                  encargos em aberto para a próxima cobrança
                </span>
              </label>
            )}
          </div>
        )}
        {!recebido && pendente > 0 && (
          <label className="mb-3 flex items-start gap-2 rounded-lg border border-border px-3 py-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={quitar} onChange={(e) => setQuitar(e.target.checked)} />
            <span>
              Recebeu junto os <strong>{formatBRL(pendente)}</strong> de encargos em aberto de atrasos
              anteriores (marca como pagos)
            </span>
          </label>
        )}

        <div className="mb-3 rounded-lg border border-border px-3 py-2 text-sm">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={reembolso}
              onChange={(e) => setReembolso(e.target.checked)}
            />
            <span>
              Pagou menos porque <strong>descontou uma manutenção</strong> paga direto
              numa oficina
            </span>
          </label>
          {reembolso && (
            <div className="mt-2 grid grid-cols-1 gap-2 pl-6 sm:grid-cols-[1fr_2fr]">
              <Input
                type="number"
                step="0.01"
                min="0"
                placeholder="Valor (R$)"
                value={reembolsoValor}
                onChange={(e) => setReembolsoValor(e.target.value)}
              />
              <Input
                placeholder="Onde foi feito e o que (ex.: Oficina 3 Irmãos, troca do pneu traseiro)"
                value={reembolsoDesc}
                onChange={(e) => setReembolsoDesc(e.target.value)}
              />
              <p className="text-xs text-muted sm:col-span-2">
                Entra no histórico da moto em Manutenções como paga (pelo locatário) e
                como despesa já quitada em Finanças. O aluguel ganha uma observação com
                o valor abatido.
              </p>
            </div>
          )}
        </div>

        <Field label="Observação" htmlFor="rp-obs">
          <Input
            id="rp-obs"
            value={obs}
            onChange={(e) => {
              setObs(e.target.value);
              setObsManual(true);
            }}
            placeholder="Ex.: multa por atraso"
          />
        </Field>

        <div className="mt-4 flex items-center justify-between gap-2">
          {recebido ? (
            <Button variant="danger" onClick={desmarcar} disabled={pending}>
              Desmarcar
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={confirmar} disabled={pending}>
              {pending ? "Salvando..." : "Confirmar recebimento"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
