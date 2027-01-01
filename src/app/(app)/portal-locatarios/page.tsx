import { prisma } from "@/lib/prisma";
import { requireScreen } from "@/lib/auth";
import { clienteWhere } from "@/lib/permissoes";
import { PageHeader } from "@/components/app-shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, Thead, Th, Tr, Td, EmptyState } from "@/components/ui/table";
import { AcoesPortal } from "./acoes";

export const dynamic = "force-dynamic";

type SP = { status?: string; q?: string };

const BLOQUEIO_MIN = 15;

function situacao(c: {
  portalSenhaHash: string | null;
  portalAceiteEm: Date | null;
  portalBloqueadoAte: Date | null;
}) {
  const bloqueado = !!(c.portalBloqueadoAte && c.portalBloqueadoAte > new Date());
  const hashDef = c.portalSenhaHash && c.portalAceiteEm;
  if (hashDef) return { chave: "ativo" as const, label: "Entrou", tom: "success" as const, bloqueado };
  return { chave: "pendente" as const, label: "Senha ainda é o CPF", tom: "warning" as const, bloqueado };
}

export default async function PortalLocatariosPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const usuario = await requireScreen("clientes");
  const sp = await searchParams;
  const filtro = sp.status === "pendente" || sp.status === "ativo" || sp.status === "bloqueado" ? sp.status : "todos";

  // Só locatários com locação ativa escopada para o usuário.
  const clientes = await prisma.cliente.findMany({
    where: {
      locadoraId: usuario.locadoraId,
      AND: [clienteWhere(usuario)],
      locacoes: { some: { status: "ativa" } },
    },
    select: {
      id: true,
      nome: true,
      cpf: true,
      telefone: true,
      portalSenhaHash: true,
      portalTrocarSenha: true,
      portalAceiteEm: true,
      portalUltimoAcesso: true,
      portalBloqueadoAte: true,
      portalFalhas: true,
      locacoes: {
        where: { status: "ativa" },
        select: { veiculo: { select: { placa: true } } },
        take: 1,
      },
    },
    orderBy: { nome: "asc" },
  });

  const enriquecidos = clientes.map((c) => ({
    ...c,
    situacao: situacao(c),
    placa: c.locacoes[0]?.veiculo.placa ?? "—",
  }));

  const q = (sp.q ?? "").trim().toLowerCase();
  const filtrados = enriquecidos.filter((c) => {
    if (filtro === "ativo" && c.situacao.chave !== "ativo") return false;
    if (filtro === "pendente" && c.situacao.chave !== "pendente") return false;
    if (filtro === "bloqueado" && !c.situacao.bloqueado) return false;
    if (q) {
      const alvo = `${c.nome} ${c.cpf ?? ""} ${c.placa}`.toLowerCase();
      if (!alvo.includes(q)) return false;
    }
    return true;
  });

  const resumo = {
    total: enriquecidos.length,
    ativos: enriquecidos.filter((c) => c.situacao.chave === "ativo").length,
    pendentes: enriquecidos.filter((c) => c.situacao.chave === "pendente").length,
    bloqueados: enriquecidos.filter((c) => c.situacao.bloqueado).length,
  };

  return (
    <>
      <PageHeader
        title="Portal dos locatários"
        subtitle="Acompanhe quem já criou senha, quem ainda está com o CPF e gerencie acessos."
      />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card><CardContent className="p-4"><p className="text-xs text-muted">LIBERADOS</p><p className="text-2xl font-semibold">{resumo.total}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-muted">JÁ ENTRARAM</p><p className="text-2xl font-semibold text-green-700">{resumo.ativos}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-muted">SENHA AINDA É O CPF</p><p className="text-2xl font-semibold text-amber-700">{resumo.pendentes}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-muted">BLOQUEADOS AGORA</p><p className="text-2xl font-semibold text-danger">{resumo.bloqueados}</p></CardContent></Card>
      </div>

      <form className="mb-4 flex flex-wrap items-end gap-2">
        <Input name="q" placeholder="Buscar por nome, CPF ou placa" defaultValue={sp.q ?? ""} className="max-w-sm" />
        <select
          name="status"
          defaultValue={filtro}
          className="h-10 rounded-lg border border-border bg-surface px-3 text-sm"
        >
          <option value="todos">Todos</option>
          <option value="ativo">Já entraram</option>
          <option value="pendente">Senha ainda é o CPF</option>
          <option value="bloqueado">Bloqueados agora</option>
        </select>
        <button type="submit" className="h-10 rounded-lg border border-border bg-surface px-4 text-sm">
          Filtrar
        </button>
      </form>

      {filtrados.length === 0 ? (
        <EmptyState>Nenhum locatário neste filtro.</EmptyState>
      ) : (
        <Table>
          <Thead>
            <tr>
              <Th>Locatário</Th>
              <Th>Moto</Th>
              <Th>Situação</Th>
              <Th>Último acesso</Th>
              <Th className="text-right">Ações</Th>
            </tr>
          </Thead>
          <tbody>
            {filtrados.map((c) => (
              <Tr key={c.id}>
                <Td className="font-medium">
                  <div>{c.nome}</div>
                  <div className="text-xs text-muted">{c.cpf ?? "sem CPF"}</div>
                </Td>
                <Td>{c.placa}</Td>
                <Td>
                  <Badge tone={c.situacao.tom}>{c.situacao.label}</Badge>
                  {c.situacao.bloqueado && (
                    <div className="mt-1 text-xs text-danger">Bloqueado por tentativas (até {BLOQUEIO_MIN} min)</div>
                  )}
                </Td>
                <Td className="text-sm text-muted">
                  {c.portalUltimoAcesso ? new Date(c.portalUltimoAcesso).toLocaleString("pt-BR") : "Nunca"}
                </Td>
                <Td>
                  <AcoesPortal clienteId={c.id} nome={c.nome} telefone={c.telefone} />
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
