"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { encerrarLocacao, previaEncerramento, type PreviaEncerramento } from "./actions";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { hojeLocal } from "@/lib/cobranca";
import { formatBRL } from "@/lib/utils";

const dataBR = (iso: string) => iso.split("-").reverse().join("/");

export function EncerrarLocacaoButton({
  id,
  label,
}: {
  id: string;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState("");
  const [previa, setPrevia] = useState<PreviaEncerramento | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  // Mostra o que acontece com as cobranças na data escolhida.
  useEffect(() => {
    if (!open || !data) return;
    let vivo = true;
    previaEncerramento(id, data).then((p) => vivo && setPrevia(p));
    return () => {
      vivo = false;
    };
  }, [open, data, id]);

  function abrir() {
    setData(hojeLocal());
    setPrevia(null);
    setErro(null);
    setOpen(true);
  }

  function confirmar() {
    startTransition(async () => {
      const r = await encerrarLocacao(id, data);
      if (r.error) {
        setErro(r.error);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  const aviso = previa?.erro ?? erro;

  return (
    <>
      <Button size="sm" variant="outline" onClick={abrir}>
        Encerrar
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Encerrar locação">
        <p className="text-sm text-muted">
          Encerrar a locação de <strong className="text-foreground">{label}</strong>?
          O veículo voltará para <strong>disponível</strong>.
        </p>

        <div className="mt-4">
          <Field label="Data da devolução da moto" htmlFor="dataEncerramento">
            <Input
              id="dataEncerramento"
              type="date"
              value={data}
              max={hojeLocal()}
              onChange={(e) => {
                setData(e.target.value);
                setErro(null);
              }}
            />
          </Field>
          <p className="-mt-1 text-xs text-muted">
            Do dia da devolução em diante, esta locação não aparece mais no Checklist nem gera cobrança. A semana é
            paga adiantada: o aluguel que vence no próprio dia da devolução não é cobrado.
          </p>
        </div>

        {previa && !previa.erro && previa.aCancelar.length > 0 && (
          <p className="mt-3 rounded-lg bg-background px-3 py-2 text-sm">
            Serão canceladas {previa.aCancelar.length === 1 ? "a cobrança" : "as cobranças"} em aberto de{" "}
            {previa.aCancelar.map((c) => `${dataBR(c.dia)} (${formatBRL(c.valor)})`).join(", ")}.
          </p>
        )}
        {previa && !previa.erro && previa.pagosDepois.length > 0 && (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Atenção: o cliente já pagou{" "}
            {previa.pagosDepois.map((c) => `${dataBR(c.dia)} (${formatBRL(c.valor)})`).join(", ")}, com vencimento
            na devolução ou depois. Esse pagamento não será mexido; veja se precisa devolver ao cliente.
          </p>
        )}
        {aviso && <p className="mt-3 text-sm text-danger">{aviso}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button onClick={confirmar} disabled={pending || !data || !!previa?.erro}>
            {pending ? "Encerrando..." : "Encerrar locação"}
          </Button>
        </div>
      </Modal>
    </>
  );
}
