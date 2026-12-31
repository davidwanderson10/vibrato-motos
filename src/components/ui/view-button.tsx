"use client";

import { useState } from "react";
import { Eye, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

export interface ViewRow {
  label: string;
  value?: string | number | null;
}

export interface ViewAnexo {
  nome: string;
  chave: string;
  tipo?: string | null; // "CRLV", "Foto", "Comprovante" etc.
}

export interface ViewSection {
  titulo: string;
  linhas: string[];
}

/**
 * Botão de visualização (somente leitura). Abre um modal com:
 *  - lista de campos (rows);
 *  - lista opcional de anexos clicáveis (link seguro /api/anexo?chave=...);
 *  - seções extras (titulo + linhas), úteis para listas como "últimas locações".
 */
export function ViewButton({
  title,
  rows,
  anexos,
  sections,
}: {
  title: string;
  rows: ViewRow[];
  anexos?: ViewAnexo[];
  sections?: ViewSection[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        title="Visualizar"
        onClick={() => setOpen(true)}
      >
        <Eye className="h-4 w-4" />
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={title}>
        <dl className="divide-y divide-border">
          {rows.map((r, i) => (
            <div key={i} className="flex justify-between gap-4 py-2 text-sm">
              <dt className="shrink-0 text-muted">{r.label}</dt>
              <dd className="text-right font-medium">
                {r.value === null || r.value === undefined || r.value === ""
                  ? "—"
                  : r.value}
              </dd>
            </div>
          ))}
        </dl>

        {anexos && anexos.length > 0 && (
          <div className="mt-4 border-t border-border pt-3">
            <p className="mb-2 text-xs font-semibold uppercase text-muted">Anexos</p>
            <ul className="space-y-1.5">
              {anexos.map((a, i) => (
                <li key={i} className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted" />
                    <span className="truncate">{a.nome}</span>
                    {a.tipo && (
                      <span className="shrink-0 rounded bg-background px-1.5 py-0.5 text-xs text-muted">
                        {a.tipo}
                      </span>
                    )}
                  </span>
                  <a
                    href={`/api/anexo?chave=${encodeURIComponent(a.chave)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 text-primary underline"
                  >
                    abrir
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        {sections?.map((s, i) => (
          <div key={i} className="mt-4 border-t border-border pt-3">
            <p className="mb-2 text-xs font-semibold uppercase text-muted">{s.titulo}</p>
            <ul className="space-y-1 text-sm">
              {s.linhas.length === 0 ? (
                <li className="text-muted">—</li>
              ) : (
                s.linhas.map((l, j) => (
                  <li key={j} className="rounded bg-background px-2 py-1">
                    {l}
                  </li>
                ))
              )}
            </ul>
          </div>
        ))}
      </Modal>
    </>
  );
}
