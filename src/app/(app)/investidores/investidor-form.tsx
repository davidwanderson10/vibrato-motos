"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Merge, Pencil, Plus, Trash2 } from "lucide-react";
import { saveInvestidor, deleteInvestidor, juntarInvestidores, type InvestidorFormState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input, Select, Field, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";

export interface InvestidorDTO {
  id: string;
  nome: string;
  cpfCnpj: string | null;
  telefone: string | null;
  email: string | null;
  observacoes: string | null;
  ativo: boolean;
}

function InvestidorForm({ inv, onDone }: { inv?: InvestidorDTO; onDone: () => void }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<InvestidorFormState, FormData>(saveInvestidor, undefined);

  useEffect(() => {
    if (state?.ok) {
      onDone();
      router.refresh();
    }
  }, [state, onDone, router]);

  return (
    <form action={action}>
      {inv && <input type="hidden" name="id" value={inv.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome" htmlFor="nome">
          <Input id="nome" name="nome" required defaultValue={inv?.nome ?? ""} placeholder="Nome completo" />
        </Field>
        <Field label="CPF ou CNPJ" htmlFor="cpfCnpj">
          <Input id="cpfCnpj" name="cpfCnpj" defaultValue={inv?.cpfCnpj ?? ""} />
        </Field>
        <Field label="Telefone" htmlFor="telefone">
          <Input id="telefone" name="telefone" defaultValue={inv?.telefone ?? ""} />
        </Field>
        <Field label="E-mail" htmlFor="email">
          <Input id="email" name="email" type="email" defaultValue={inv?.email ?? ""} />
        </Field>
        {inv && (
          <Field label="Situação" htmlFor="ativo">
            <Select id="ativo" name="ativo" defaultValue={inv.ativo ? "sim" : "nao"}>
              <option value="sim">Ativo</option>
              <option value="nao">Inativo (não aparece para escolher na moto)</option>
            </Select>
          </Field>
        )}
      </div>
      <Field label="Observações" htmlFor="observacoes">
        <Textarea id="observacoes" name="observacoes" defaultValue={inv?.observacoes ?? ""} />
      </Field>
      {state?.error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{state.error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando..." : "Salvar"}
        </Button>
      </div>
    </form>
  );
}

export function NovoInvestidorButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Novo investidor
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Novo investidor" wide>
        <InvestidorForm onDone={() => setOpen(false)} />
      </Modal>
    </>
  );
}

export function EditarInvestidorButton({ inv }: { inv: InvestidorDTO }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label="Editar">
        <Pencil className="h-4 w-4" />
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Editar ${inv.nome}`} wide>
        <InvestidorForm inv={inv} onDone={() => setOpen(false)} />
      </Modal>
    </>
  );
}

export function ExcluirInvestidorButton({ id, nome }: { id: string; nome: string }) {
  const [open, setOpen] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label="Excluir">
        <Trash2 className="h-4 w-4 text-danger" />
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Excluir investidor">
        <p className="text-sm text-muted">
          Excluir <strong className="text-foreground">{nome}</strong>?
        </p>
        {erro && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{erro}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await deleteInvestidor(id);
                if (r.error) return setErro(r.error);
                setOpen(false);
                router.refresh();
              })
            }
          >
            {pending ? "Excluindo..." : "Excluir"}
          </Button>
        </div>
      </Modal>
    </>
  );
}

export function JuntarInvestidorButton({
  id,
  nome,
  outros,
}: {
  id: string;
  nome: string;
  outros: { id: string; nome: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [destino, setDestino] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label="Juntar com outro" title="Juntar com outro">
        <Merge className="h-4 w-4" />
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Juntar investidores">
        <p className="mb-3 text-sm text-muted">
          Use quando <strong className="text-foreground">{nome}</strong> é a mesma pessoa de outro cadastro (por
          exemplo, nome digitado diferente). As motos passam para o investidor escolhido e este cadastro é apagado.
        </p>
        <Field label="Juntar com" htmlFor="destino">
          <Select id="destino" value={destino} onChange={(e) => setDestino(e.target.value)}>
            <option value="">Escolha...</option>
            {outros.map((o) => (
              <option key={o.id} value={o.id}>
                {o.nome}
              </option>
            ))}
          </Select>
        </Field>
        {erro && <p className="mt-1 rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{erro}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button
            disabled={pending || !destino}
            onClick={() =>
              start(async () => {
                const r = await juntarInvestidores(id, destino);
                if (r.error) return setErro(r.error);
                setOpen(false);
                router.refresh();
              })
            }
          >
            {pending ? "Juntando..." : "Juntar"}
          </Button>
        </div>
      </Modal>
    </>
  );
}
