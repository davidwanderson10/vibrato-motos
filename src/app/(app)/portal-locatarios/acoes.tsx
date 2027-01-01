"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, MessageCircle } from "lucide-react";
import { resetarSenhaPortal } from "../clientes/actions";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

function whatsapp(tel: string | null): string | null {
  let d = (tel ?? "").replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return d.length >= 12 ? d : null;
}

export function AcoesPortal({
  clienteId,
  nome,
  telefone,
}: {
  clienteId: string;
  nome: string;
  telefone: string | null;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const tel = whatsapp(telefone);

  function enviar() {
    const url = `${window.location.origin}/portal`;
    const primeiro = nome.trim().split(/\s+/)[0];
    const texto =
      `Olá, ${primeiro}! Seu acesso ao portal do locatário está liberado: ${url}\n\n` +
      `Usuário: seu CPF\nSenha (primeiro acesso): seu CPF, só números\n\n` +
      `No primeiro acesso você vai criar uma senha nova. Lá você vê os dados da sua moto, documentos e pagamentos.`;
    window.open(`https://wa.me/${tel}?text=${encodeURIComponent(texto)}`, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="flex items-center justify-end gap-1">
      {tel && (
        <Button size="sm" variant="outline" onClick={enviar} title="Enviar acesso no WhatsApp">
          <MessageCircle className="h-4 w-4" />
        </Button>
      )}
      <Button size="sm" variant="outline" onClick={() => setConfirmar(true)} title="Resetar senha">
        <KeyRound className="h-4 w-4" />
      </Button>
      <Modal open={confirmar} onClose={() => setConfirmar(false)} title="Resetar senha do portal">
        <p className="text-sm text-muted">
          A senha volta a ser o CPF do cliente e, no próximo acesso, ele cria uma senha nova e aceita os termos de
          novo. Sessões já abertas são desconectadas.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setConfirmar(false)}>Cancelar</Button>
          <Button
            disabled={pending}
            onClick={() =>
              start(async () => {
                await resetarSenhaPortal(clienteId);
                setConfirmar(false);
                router.refresh();
              })
            }
          >
            Resetar
          </Button>
        </div>
      </Modal>
    </div>
  );
}
