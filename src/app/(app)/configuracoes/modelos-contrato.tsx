"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, FileText, Pencil, Plus, Trash2 } from "lucide-react";
import {
  salvarModelo,
  excluirModelo,
  linkModelo,
  type ModeloState,
} from "./modelos-actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export interface ModeloDTO {
  id: string;
  nome: string;
  compra: boolean;
  investidor: boolean;
  nomeArquivo: string;
}

function ModeloForm({
  modelo,
  onDone,
}: {
  modelo?: ModeloDTO;
  onDone: () => void;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState<ModeloState, FormData>(
    salvarModelo,
    undefined,
  );
  useEffect(() => {
    if (state?.ok) {
      router.refresh();
      if (!state.aviso) onDone();
    }
  }, [state, router, onDone]);

  return (
    <form action={action}>
      {modelo && <input type="hidden" name="id" value={modelo.id} />}
      <Field label="Nome do modelo" htmlFor="modelo-nome">
        <Input
          id="modelo-nome"
          name="nome"
          required
          defaultValue={modelo?.nome ?? ""}
          placeholder="Ex.: Locação com intenção de compra — própria"
        />
      </Field>
      <Field
        label={modelo ? "Substituir arquivo (.docx) — opcional" : "Arquivo do modelo (.docx)"}
        htmlFor="modelo-arquivo"
      >
        <Input
          id="modelo-arquivo"
          name="arquivo"
          type="file"
          accept=".docx"
          required={!modelo}
        />
      </Field>
      {modelo && (
        <p className="-mt-2 mb-3 text-xs text-muted">Atual: {modelo.nomeArquivo}</p>
      )}
      <div className="mb-4 space-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="compra" defaultChecked={modelo?.compra} />
          Com intenção / opção de compra
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="investidor" defaultChecked={modelo?.investidor} />
          Para motos de investidor
        </label>
        <p className="text-xs text-muted">
          Usado para sugerir o modelo certo ao gerar o contrato de uma locação.
        </p>
      </div>

      {state?.error && (
        <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}
      {state?.ok && state.aviso && (
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Modelo salvo. Atenção: {state.aviso}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          {state?.ok ? "Fechar" : "Cancelar"}
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando..." : "Salvar"}
        </Button>
      </div>
    </form>
  );
}

function ModeloButton({ modelo }: { modelo?: ModeloDTO }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {modelo ? (
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)} title="Editar">
          <Pencil className="h-4 w-4" />
        </Button>
      ) : (
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" /> Novo modelo
        </Button>
      )}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={modelo ? `Editar modelo` : "Novo modelo de contrato"}
      >
        {open && <ModeloForm modelo={modelo} onDone={() => setOpen(false)} />}
      </Modal>
    </>
  );
}

function Acoes({ modelo }: { modelo: ModeloDTO }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-1">
      <Button
        size="sm"
        variant="ghost"
        title="Baixar o modelo"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const url = await linkModelo(modelo.id);
            if (url) window.location.href = url;
          })
        }
      >
        <Download className="h-4 w-4" />
      </Button>
      <ModeloButton modelo={modelo} />
      <Button
        size="sm"
        variant="ghost"
        title="Excluir"
        disabled={pending}
        onClick={() => {
          if (!confirm(`Excluir o modelo "${modelo.nome}"? Os contratos já gerados continuam em Documentos.`)) return;
          start(async () => {
            await excluirModelo(modelo.id);
            router.refresh();
          });
        }}
      >
        <Trash2 className="h-4 w-4 text-danger" />
      </Button>
    </div>
  );
}

export function ModelosContrato({
  modelos,
  marcadores,
}: {
  modelos: ModeloDTO[];
  marcadores: { chave: string; descricao: string }[];
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle>Modelos de contrato</CardTitle>
        <ModeloButton />
      </CardHeader>
      <CardContent>
        {modelos.length === 0 ? (
          <p className="text-sm text-muted">
            Nenhum modelo cadastrado. Envie o contrato em Word (.docx) com os
            marcadores no lugar dos dados.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {modelos.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex min-w-0 items-start gap-2">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{m.nome}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <Badge tone={m.compra ? "brand" : "neutral"}>
                        {m.compra ? "Intenção de compra" : "Aluguel"}
                      </Badge>
                      <Badge tone={m.investidor ? "warning" : "neutral"}>
                        {m.investidor ? "Investidor" : "Própria"}
                      </Badge>
                    </div>
                  </div>
                </div>
                <Acoes modelo={m} />
              </li>
            ))}
          </ul>
        )}

        <details className="mt-4 rounded-lg border border-border px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium">
            Marcadores disponíveis
          </summary>
          <p className="mt-2 text-xs text-muted">
            No Word, escreva o marcador entre chaves duplas onde o dado deve
            entrar, por exemplo <code>{"{{locatario_nome}}"}</code>. A
            formatação do texto (negrito, fonte) é mantida.
          </p>
          <ul className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
            {marcadores.map((m) => (
              <li key={m.chave} className="text-xs">
                <code className="rounded bg-background px-1 py-0.5">{`{{${m.chave}}}`}</code>{" "}
                <span className="text-muted">{m.descricao}</span>
              </li>
            ))}
          </ul>
        </details>
      </CardContent>
    </Card>
  );
}
