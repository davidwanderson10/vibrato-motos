"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { ChevronDown, Check, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface MotoOpt {
  id: string;
  placa: string;
  modelo?: string | null;
  /** "Própria" ou nome do investidor. */
  dono?: string | null;
  propria?: boolean;
  /** Locatário da locação ativa, se houver. */
  locatario?: string | null;
}

/** Tag com o dono da moto (própria x investidor). */
export function DonoTag({ dono, propria }: { dono: string; propria?: boolean }) {
  return (
    <span
      className={cn(
        "inline-block max-w-[9rem] truncate rounded-full px-2 py-0.5 text-[11px] font-medium leading-4",
        propria
          ? "bg-slate-100 text-slate-600"
          : "bg-amber-100 text-amber-800",
      )}
      title={propria ? "Moto própria" : `Investidor: ${dono}`}
    >
      {dono}
    </span>
  );
}

/** Filtro de uma ou mais motos (dropdown com checkboxes), refletido na URL (?motos=). */
export function MotoFilter({
  motos,
  selected,
}: {
  motos: MotoOpt[];
  selected: string[];
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const pathname = usePathname();

  const [open, setOpen] = useState(false);
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState<string[]>(selected);
  const ref = useRef<HTMLDivElement>(null);

  // Mantém o estado local sincronizado quando a URL muda por fora.
  const selKey = selected.join(",");
  const [prevKey, setPrevKey] = useState(selKey);
  if (prevKey !== selKey) {
    setPrevKey(selKey);
    setSel(selected);
  }

  // Fecha ao clicar fora ou apertar Esc.
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (motos.length === 0) return null;

  function aplicar(ids: string[]) {
    const p = new URLSearchParams(sp.toString());
    if (ids.length) p.set("motos", ids.join(","));
    else p.delete("motos");
    router.push(`${pathname}?${p.toString()}`);
    setOpen(false);
  }

  function toggle(id: string) {
    setSel((cur) =>
      cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id],
    );
  }

  const termo = busca.trim().toLowerCase();
  const filtradas = termo
    ? motos.filter((m) =>
        [m.placa, m.dono, m.locatario, m.modelo].some((x) =>
          x?.toLowerCase().includes(termo),
        ),
      )
    : motos;

  // Atalhos por dono (só faz sentido com mais de um dono).
  const donos = new Map<string, { ids: string[]; propria: boolean }>();
  for (const m of motos) {
    if (!m.dono) continue;
    const g = donos.get(m.dono) ?? { ids: [], propria: !!m.propria };
    g.ids.push(m.id);
    donos.set(m.dono, g);
  }
  const grupos = [...donos.entries()].sort(([a, ga], [b, gb]) =>
    ga.propria !== gb.propria ? (ga.propria ? -1 : 1) : a.localeCompare(b),
  );

  const placaDe = (id: string) => motos.find((m) => m.id === id)?.placa ?? "";
  const grupoExato = grupos.find(
    ([, g]) =>
      g.ids.length === selected.length &&
      g.ids.every((id) => selected.includes(id)),
  );
  const resumo =
    selected.length === 0
      ? "Todas as motos"
      : grupoExato && selected.length > 1
        ? grupoExato[1].propria
          ? `Motos próprias (${selected.length})`
          : `Motos de ${grupoExato[0]} (${selected.length})`
        : selected.length <= 2
          ? selected.map(placaDe).join(", ")
          : `${selected.length} motos selecionadas`;

  function toggleGrupo(ids: string[]) {
    setSel((cur) => {
      const todos = ids.every((id) => cur.includes(id));
      return todos
        ? cur.filter((id) => !ids.includes(id))
        : [...new Set([...cur, ...ids])];
    });
  }

  return (
    <div className="mb-4">
      <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted">
        Filtrar por moto
      </p>
      <div ref={ref} className="relative inline-block w-full sm:w-80">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex h-10 w-full items-center justify-between rounded-lg border border-border bg-surface px-3 text-sm shadow-sm hover:bg-background"
        >
          <span className={cn(selected.length === 0 && "text-muted")}>
            {resumo}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted" />
        </button>

        {open && (
          <div className="absolute z-30 mt-1 w-full rounded-lg sm:w-96 border border-border bg-surface shadow-xl">
            <div className="border-b border-border p-2">
              <input
                autoFocus
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar placa, investidor ou locatário..."
                className="h-8 w-full rounded-md border border-border bg-background px-2 text-sm focus:outline-none"
              />
            </div>

            {grupos.length > 1 && (
              <div className="border-b border-border p-2">
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted">
                  Selecionar por dono
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {grupos.map(([dono, g]) => {
                    const todos = g.ids.every((id) => sel.includes(id));
                    return (
                      <button
                        key={dono}
                        type="button"
                        onClick={() => toggleGrupo(g.ids)}
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-xs font-medium",
                          todos
                            ? "border-brand bg-brand text-brand-fg"
                            : g.propria
                              ? "border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200"
                              : "border-amber-200 bg-amber-100 text-amber-800 hover:bg-amber-200",
                        )}
                      >
                        {dono} · {g.ids.length}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="max-h-72 overflow-y-auto py-1">
              {filtradas.length === 0 ? (
                <p className="px-3 py-2 text-sm text-muted">
                  Nenhuma moto encontrada.
                </p>
              ) : (
                filtradas.map((m) => {
                  const on = sel.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggle(m.id)}
                      title={
                        [m.modelo, m.locatario && `Locatário: ${m.locatario}`]
                          .filter(Boolean)
                          .join(" · ") || undefined
                      }
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-background"
                    >
                      <span
                        className={cn(
                          "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                          on
                            ? "border-brand bg-brand text-brand-fg"
                            : "border-border",
                        )}
                      >
                        {on && <Check className="h-3 w-3" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{m.placa}</span>
                        <span className="block truncate text-xs text-muted">
                          {m.locatario ?? "Sem locatário"}
                        </span>
                      </span>
                      {m.dono && <DonoTag dono={m.dono} propria={m.propria} />}
                    </button>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border p-2">
              <button
                type="button"
                onClick={() => aplicar([])}
                className="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-muted hover:bg-background"
              >
                <X className="h-3.5 w-3.5" /> Limpar
              </button>
              <button
                type="button"
                onClick={() => aplicar(sel)}
                className="rounded-md bg-brand px-3 py-1 text-sm font-medium text-brand-fg hover:bg-brand/90"
              >
                Aplicar{sel.length ? ` (${sel.length})` : ""}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
