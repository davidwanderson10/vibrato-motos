"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle, Check, Undo2, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { formatBRL } from "@/lib/utils";
import { marcarEnviada, desfazerEnviada } from "./actions";
import type { ItemRegua } from "./regua";

export function LinhaRegua({ item }: { item: ItemRegua }) {
  const [pending, start] = useTransition();
  const [preview, setPreview] = useState(false);
  const router = useRouter();

  const enviar = () => {
    start(async () => {
      await marcarEnviada(item.locacaoId, item.dia, item.etapa);
      if (item.linkWhats) window.open(item.linkWhats, "_blank", "noopener,noreferrer");
      router.refresh();
    });
  };
  const soMarcar = () => {
    start(async () => {
      await marcarEnviada(item.locacaoId, item.dia, item.etapa);
      router.refresh();
    });
  };

  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setPreview(true)} title="Ver mensagem">
        <Eye className="h-4 w-4" />
      </Button>
      <Button size="sm" variant="outline" onClick={enviar} disabled={pending || !item.linkWhats}>
        <MessageCircle className="mr-1 h-4 w-4" />
        {item.linkWhats ? "Abrir WhatsApp" : "Sem telefone"}
      </Button>
      <Button size="sm" variant="ghost" onClick={soMarcar} disabled={pending} title="Já cobrei">
        <Check className="h-4 w-4 text-success" />
      </Button>

      <Modal open={preview} onClose={() => setPreview(false)} title={`Prévia — ${item.clienteNome}`}>
        <div className="space-y-2">
          <p className="text-xs text-muted">
            {item.veicPlaca} · {formatBRL(item.total)} · {item.diasAtraso}{" "}
            {item.diasAtraso === 1 ? "dia" : "dias"} de atraso
          </p>
          <pre className="max-h-80 whitespace-pre-wrap rounded-lg border border-border bg-background p-3 text-sm">
            {item.mensagem}
          </pre>
          <div className="flex justify-end">
            <Button
              variant="outline"
              onClick={() => {
                setPreview(false);
                enviar();
              }}
              disabled={!item.linkWhats}
            >
              Abrir WhatsApp
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

export function DesfazerButton({
  locacaoId,
  dia,
  etapa,
}: {
  locacaoId: string;
  dia: string;
  etapa: number;
}) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={() =>
        start(async () => {
          await desfazerEnviada(locacaoId, dia, etapa);
          router.refresh();
        })
      }
      disabled={pending}
      title="Desfazer envio"
    >
      <Undo2 className="h-4 w-4" />
    </Button>
  );
}
