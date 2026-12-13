"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, MessageCircle, UserRound } from "lucide-react";
import { resetarSenhaPortal } from "./actions";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

type Situacao = "sem_cpf" | "sem_locacao" | "primeiro_acesso" | "ativo";

const textos: Record<Situacao, { titulo: string; tom: string }> = {
  sem_cpf: { titulo: "Sem acesso: cadastre o CPF do cliente", tom: "text-muted" },
  sem_locacao: { titulo: "Sem acesso: nenhuma locação ativa", tom: "text-muted" },
  primeiro_acesso: { titulo: "Liberado — senha ainda é o CPF (troca no próximo acesso)", tom: "text-amber-700" },
  ativo: { titulo: "Ativo — já criou a própria senha", tom: "text-green-700" },
};

function whatsapp(tel: string | null): string | null {
  let d = (tel ?? "").replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return d.length >= 12 ? d : null;
}

export function PortalCliente({
  clienteId,
  nome,
  telefone,
  situacao,
  ultimoAcesso,
  bloqueado,
}: {
  clienteId: string;
  nome: string;
  telefone: string | null;
  situacao: Situacao;
  ultimoAcesso: string | null;
  bloqueado: boolean;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const t = textos[situacao];
  const liberado = situacao === "primeiro_acesso" || situacao === "ativo";
  const tel = whatsapp(telefone);

  function enviarAcesso() {
    const url = `${window.location.origin}/portal`;
    const primeiro = nome.trim().split(/\s+/)[0];
    const texto =
      `Olá, ${primeiro}! Seu acesso ao portal do locatário está liberado: ${url}\n\n` +
      `Usuário: seu CPF\nSenha (primeiro acesso): seu CPF, só números\n\n` +
      `No primeiro acesso você vai criar uma senha nova. Lá você vê os dados da sua moto, documentos e pagamentos.`;
    window.open(`https://wa.me/${tel}?text=${encodeURIComponent(texto)}`, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <div className="mb-1 flex items-center gap-2">
        <UserRound className="h-4 w-4 text-muted" />
        <h3 className="text-sm font-semibold">Portal do locatário</h3>
      </div>
      <p className={`text-sm ${t.tom}`}>{t.titulo}</p>
      {liberado && (
        <p className="mt-1 text-xs text-muted">
          Último acesso: {ultimoAcesso ? new Date(ultimoAcesso).toLocaleString("pt-BR") : "nunca"}
          {bloqueado && " · bloqueado por tentativas erradas (libera em até 15 min ou ao resetar a senha)"}
        </p>
      )}
      {liberado && (
        <div className="mt-3 flex flex-wrap gap-2">
          {tel && (
            <Button size="sm" variant="outline" onClick={enviarAcesso}>
              <MessageCircle className="h-4 w-4" /> Enviar acesso no WhatsApp
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => setConfirmar(true)}>
            <KeyRound className="h-4 w-4" /> Resetar senha
          </Button>
        </div>
      )}

      <Modal open={confirmar} onClose={() => setConfirmar(false)} title="Resetar senha do portal">
        <p className="text-sm text-muted">
          A senha volta a ser o CPF do cliente e, no próximo acesso, ele cria uma senha nova e aceita os termos de
          novo, como no primeiro acesso. Quem estiver
          logado com a senha antiga é desconectado.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setConfirmar(false)}>
            Cancelar
          </Button>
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
