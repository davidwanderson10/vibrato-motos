"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { Check, Undo2 } from "lucide-react";
import { marcarPago, desfazerPago, type PagoState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";

export interface ItemPagavel {
  veiculoId: string;
  placa: string;
  tipo: "licenciamento" | "ipva";
  ano: number;
  parcela: number;
  vencimento: string; // aaaa-mm-dd
  pagoEm: string | null;
  valor: string | null;
}

const dataBR = (iso: string) => iso.split("-").reverse().join("/");

function hoje(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Fortaleza",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function titulo(i: Pick<ItemPagavel, "tipo" | "ano" | "parcela">) {
  return i.tipo === "licenciamento" ? `Licenciamento ${i.ano}` : `IPVA ${i.ano} · parcela ${i.parcela}`;
}

function FormPago({ item, onDone }: { item: ItemPagavel; onDone: () => void }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<PagoState, FormData>(marcarPago, undefined);
  useEffect(() => {
    if (state?.ok) {
      onDone();
      router.refresh();
    }
  }, [state, onDone, router]);

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="veiculoId" value={item.veiculoId} />
      <input type="hidden" name="tipo" value={item.tipo} />
      <input type="hidden" name="ano" value={item.ano} />
      <input type="hidden" name="parcela" value={item.parcela} />
      <p className="text-sm text-muted">
        {item.placa} · vence em {dataBR(item.vencimento)}
      </p>
      <Field label="Data do pagamento" htmlFor="dataPagamento">
        <Input
          id="dataPagamento"
          name="dataPagamento"
          type="date"
          required
          defaultValue={item.pagoEm ?? hoje()}
        />
      </Field>
      <Field label="Valor pago (opcional — lança a saída em Finanças)" htmlFor="valor">
        <Input id="valor" name="valor" inputMode="decimal" placeholder="Ex.: 180,50" defaultValue={item.valor ?? ""} />
      </Field>
      {state?.error && <p className="text-sm text-danger">{state.error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando..." : "Marcar como pago"}
        </Button>
      </div>
    </form>
  );
}

/** Botão "Marcar como pago" (ou "Pago em dd/mm" + desfazer, quando já pago). */
export function MarcarPago({ item, compacto }: { item: ItemPagavel; compacto?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();

  if (item.pagoEm) {
    return (
      <span className="inline-flex items-center gap-2 text-sm">
        <span className="font-medium text-success">Pago em {dataBR(item.pagoEm)}</span>
        <button
          type="button"
          title="Desfazer (volta a ficar em aberto)"
          disabled={pending}
          className="rounded p-1 text-muted hover:bg-background hover:text-foreground"
          onClick={() => {
            if (!confirm(`Desfazer o pagamento de ${titulo(item)} (${item.placa})?`)) return;
            const fd = new FormData();
            fd.set("veiculoId", item.veiculoId);
            fd.set("tipo", item.tipo);
            fd.set("ano", String(item.ano));
            fd.set("parcela", String(item.parcela));
            start(async () => {
              await desfazerPago(fd);
              router.refresh();
            });
          }}
        >
          <Undo2 className="h-4 w-4" />
        </button>
      </span>
    );
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant={compacto ? "outline" : "primary"}
        className={compacto ? "h-7 px-2 text-xs" : undefined}
        onClick={() => setOpen(true)}
      >
        <Check className="h-3.5 w-3.5" /> Marcar como pago
      </Button>
      {/* Portal: o sininho fica numa barra com blur, que prenderia o modal dentro dela. */}
      {open &&
        createPortal(
          <Modal open onClose={() => setOpen(false)} title={`${titulo(item)} pago`}>
            <FormPago item={item} onDone={() => setOpen(false)} />
          </Modal>,
          document.body,
        )}
    </>
  );
}
