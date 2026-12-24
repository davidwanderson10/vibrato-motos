"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Pencil } from "lucide-react";
import { saveUsuario, type UsuarioFormState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input, Select, Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ACAO_LABEL, TELAS_CONFIG, acoesDaTela, type Acao } from "@/lib/permissoes";

export interface InvestidorOpt {
  id: string;
  nome: string;
  /** Login já ligado a este investidor (outro usuário), se houver. */
  usuarioId: string | null;
  motos: number;
}

export interface UsuarioDTO {
  id: string;
  nome: string;
  email: string;
  cargo: string;
  acessos: string[];
  acessoPersonalizado: boolean;
  investidorId: string | null;
}

const ACOES: Acao[] = ["ver", "criar", "editar", "excluir"];
const PADRAO_INVESTIDOR = ["dashboard:ver", "frota:ver", "locacoes:ver", "financas:ver"];

/** Grade de telas × ações. Marcar qualquer ação marca "Ver"; desmarcar "Ver" limpa a linha. */
function GradeAcessos({ investidor, inicial }: { investidor: boolean; inicial: string[] }) {
  const [marcados, setMarcados] = useState(() => new Set(inicial));
  const telas = TELAS_CONFIG.filter((t) => !investidor || t.investidor);

  function alternar(tela: string, acao: Acao, on: boolean) {
    setMarcados((atual) => {
      const n = new Set(atual);
      if (acao === "ver" && !on) {
        for (const a of ACOES) n.delete(`${tela}:${a}`);
      } else if (on) {
        n.add(`${tela}:${acao}`);
        n.add(`${tela}:ver`);
      } else {
        n.delete(`${tela}:${acao}`);
      }
      return n;
    });
  }

  function linhaToda(tela: string, acoes: Acao[], on: boolean) {
    setMarcados((atual) => {
      const n = new Set(atual);
      for (const a of acoes) {
        if (on) n.add(`${tela}:${a}`);
        else n.delete(`${tela}:${a}`);
      }
      return n;
    });
  }

  return (
    <div className="overflow-x-auto">
      {[...marcados].map((m) => (
        <input key={m} type="hidden" name="acessos" value={m} />
      ))}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-muted">
            <th className="py-1 pr-2 font-medium">Tela</th>
            {ACOES.map((a) => (
              <th key={a} className="px-2 py-1 text-center font-medium">
                {ACAO_LABEL[a]}
              </th>
            ))}
            <th className="px-2 py-1" />
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {telas.map((t) => {
            const acoes = acoesDaTela(t, investidor);
            const tudo = acoes.every((a) => marcados.has(`${t.tela}:${a}`));
            return (
              <tr key={t.tela}>
                <td className="py-1.5 pr-2">
                  <span className="font-medium">{t.label}</span>
                  {t.dica && (
                    <span className="block text-xs text-muted">
                      {Object.entries(t.dica)
                        .filter(([a]) => acoes.includes(a as Acao))
                        .map(([a, d]) => `${ACAO_LABEL[a as Acao]}: ${d}`)
                        .join(" · ")}
                    </span>
                  )}
                </td>
                {ACOES.map((a) => (
                  <td key={a} className="px-2 py-1.5 text-center">
                    {acoes.includes(a) ? (
                      <input
                        type="checkbox"
                        aria-label={`${t.label}: ${ACAO_LABEL[a]}`}
                        className="h-4 w-4"
                        checked={marcados.has(`${t.tela}:${a}`)}
                        onChange={(e) => alternar(t.tela, a, e.target.checked)}
                      />
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                ))}
                <td className="px-2 py-1.5 text-right">
                  <button
                    type="button"
                    className="text-xs text-brand hover:underline"
                    onClick={() => linhaToda(t.tela, acoes, !tudo)}
                  >
                    {tudo ? "Limpar" : "Tudo"}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function UsuarioForm({
  investidores,
  usuario,
  souEu,
  onDone,
}: {
  investidores: InvestidorOpt[];
  usuario?: UsuarioDTO;
  souEu?: boolean;
  onDone: () => void;
}) {
  const isEdit = !!usuario;
  const router = useRouter();
  const [state, action, pending] = useActionState<UsuarioFormState, FormData>(saveUsuario, undefined);
  const [cargo, setCargo] = useState(usuario?.cargo ?? "operador");
  const [personalizado, setPersonalizado] = useState(usuario?.acessoPersonalizado ?? false);

  useEffect(() => {
    if (state?.ok) {
      onDone();
      router.refresh();
    }
  }, [state, onDone, router]);

  const u = usuario;
  const investidor = cargo === "investidor";
  const admin = cargo === "admin";
  const disponiveis = investidores.filter((i) => !i.usuarioId || i.usuarioId === u?.id);
  // Ao trocar entre investidor e equipe a grade recomeça (as telas disponíveis mudam).
  const inicialGrade =
    u && (u.cargo === "investidor") === investidor && u.acessoPersonalizado
      ? u.acessos
      : investidor
        ? PADRAO_INVESTIDOR
        : [];

  return (
    <form action={action}>
      {isEdit && <input type="hidden" name="id" value={u!.id} />}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Nome" htmlFor="nome">
          <Input id="nome" name="nome" required defaultValue={u?.nome ?? ""} />
        </Field>
        <Field label="Cargo" htmlFor="cargo" hint={souEu ? "Você não pode mudar o seu próprio cargo." : undefined}>
          <Select id="cargo" name="cargo" value={cargo} disabled={souEu} onChange={(e) => setCargo(e.target.value)}>
            <option value="admin">Administrador</option>
            <option value="socio">Sócio</option>
            <option value="diretor">Diretor</option>
            <option value="gerente">Gerente</option>
            <option value="operador">Operador</option>
            <option value="investidor">Investidor</option>
          </Select>
          {souEu && <input type="hidden" name="cargo" value={cargo} />}
        </Field>
        <Field label="E-mail de acesso" htmlFor="email">
          <Input id="email" name="email" type="email" required defaultValue={u?.email ?? ""} />
        </Field>
        <Field
          label={isEdit ? "Nova senha" : "Senha inicial"}
          htmlFor="senha"
          hint={isEdit ? "Deixe em branco para manter a atual" : undefined}
        >
          <Input id="senha" name="senha" type="password" required={!isEdit} placeholder={isEdit ? "••••••" : ""} />
        </Field>
      </div>

      {investidor && (
        <div className="mt-2 rounded-lg border border-border bg-background/50 p-3">
          <Field
            label="Este login é do investidor"
            htmlFor="investidorId"
            hint="Ele só vê as motos deste investidor (e as locações, clientes, finanças... delas)."
          >
            <Select id="investidorId" name="investidorId" required defaultValue={u?.investidorId ?? ""}>
              <option value="">Escolha o investidor...</option>
              {disponiveis.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.nome} ({i.motos} moto{i.motos === 1 ? "" : "s"})
                </option>
              ))}
            </Select>
          </Field>
          {disponiveis.length === 0 && (
            <p className="text-xs text-muted">
              Nenhum investidor livre. Cadastre o investidor na tela Investidores primeiro.
            </p>
          )}
        </div>
      )}

      {admin ? (
        <p className="mt-2 rounded-lg bg-background px-3 py-2 text-sm text-muted">
          Administrador vê e faz tudo, inclusive gerenciar usuários.
        </p>
      ) : (
        <div className="mt-3 rounded-lg border border-border p-3">
          <p className="mb-2 text-sm font-semibold">O que pode ver e fazer</p>
          {!investidor && (
            <div className="mb-3 flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="acessoPersonalizado"
                  value="nao"
                  checked={!personalizado}
                  onChange={() => setPersonalizado(false)}
                />
                Acesso total (tudo, menos Usuários)
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="acessoPersonalizado"
                  value="sim"
                  checked={personalizado}
                  onChange={() => setPersonalizado(true)}
                />
                Escolher telas e ações
              </label>
            </div>
          )}
          {(investidor || personalizado) && (
            <GradeAcessos key={investidor ? "inv" : "eq"} investidor={investidor} inicial={inicialGrade} />
          )}
          {!investidor && personalizado && (
            <p className="mt-2 text-xs text-muted">
              Com acesso escolhido, as configurações da empresa (Inter, RM, modelos de contrato) ficam só com o
              administrador.
            </p>
          )}
        </div>
      )}

      {state?.error && (
        <p className="mb-3 mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{state.error}</p>
      )}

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

export function NovoUsuarioButton({ investidores }: { investidores: InvestidorOpt[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Novo usuário
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Novo usuário" wide>
        <UsuarioForm investidores={investidores} onDone={() => setOpen(false)} />
      </Modal>
    </>
  );
}

export function EditarUsuarioButton({
  investidores,
  usuario,
  souEu,
}: {
  investidores: InvestidorOpt[];
  usuario: UsuarioDTO;
  souEu: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label="Editar">
        <Pencil className="h-4 w-4" />
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Editar ${usuario.nome}`} wide>
        <UsuarioForm investidores={investidores} usuario={usuario} souEu={souEu} onDone={() => setOpen(false)} />
      </Modal>
    </>
  );
}
