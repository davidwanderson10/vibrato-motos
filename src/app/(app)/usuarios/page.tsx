import { prisma } from "@/lib/prisma";
import { requireScreen } from "@/lib/auth";
import { TELAS_CONFIG } from "@/lib/permissoes";
import { PageHeader } from "@/components/app-shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Table, Thead, Th, Tr, Td } from "@/components/ui/table";
import { NovoUsuarioButton, EditarUsuarioButton, type UsuarioDTO, type InvestidorOpt } from "./usuario-form";
import { AtivoToggle } from "./ativo-toggle";

const cargoLabel: Record<string, string> = {
  admin: "Administrador",
  socio: "Sócio",
  diretor: "Diretor",
  gerente: "Gerente",
  operador: "Operador",
  investidor: "Investidor",
};

const telaLabel = new Map(TELAS_CONFIG.map((t) => [t.tela as string, t.label]));

/** Resumo do acesso, para a tabela. */
function resumoAcesso(u: { cargo: string; acessoPersonalizado: boolean; acessos: string[] }): string {
  if (u.cargo === "admin") return "Tudo";
  if (u.cargo !== "investidor" && !u.acessoPersonalizado) return "Tudo, menos Usuários";
  const telas = u.acessos.filter((a) => a.endsWith(":ver")).map((a) => telaLabel.get(a.split(":")[0]) ?? a);
  return telas.length ? telas.join(", ") : "Nenhuma tela";
}

export default async function UsuariosPage() {
  const admin = await requireScreen("usuarios");

  const [usuarios, investidores] = await Promise.all([
    prisma.usuario.findMany({
      where: { locadoraId: admin.locadoraId },
      include: { investidor: { select: { id: true, nome: true, _count: { select: { veiculos: true } } } } },
      orderBy: { criadoEm: "asc" },
    }),
    prisma.investidor.findMany({
      where: { locadoraId: admin.locadoraId },
      select: { id: true, nome: true, usuarioId: true, _count: { select: { veiculos: true } } },
      orderBy: { nome: "asc" },
    }),
  ]);

  const opcoes: InvestidorOpt[] = investidores.map((i) => ({
    id: i.id,
    nome: i.nome,
    usuarioId: i.usuarioId,
    motos: i._count.veiculos,
  }));

  return (
    <>
      <PageHeader
        title="Usuários"
        subtitle="Equipe e investidores: quem entra no app e o que cada um pode ver e fazer"
        action={<NovoUsuarioButton investidores={opcoes} />}
      />

      <Table>
        <Thead>
          <tr>
            <Th>Nome</Th>
            <Th>E-mail</Th>
            <Th>Cargo</Th>
            <Th>Acesso</Th>
            <Th>Situação</Th>
            <Th className="text-right">Ações</Th>
          </tr>
        </Thead>
        <tbody>
          {usuarios.map((u) => {
            const dto: UsuarioDTO = {
              id: u.id,
              nome: u.nome,
              email: u.email,
              cargo: u.cargo,
              acessos: u.acessos,
              acessoPersonalizado: u.acessoPersonalizado,
              investidorId: u.investidor?.id ?? null,
            };
            return (
              <Tr key={u.id}>
                <Td className="font-medium">
                  {u.nome}
                  {u.id === admin.id && <span className="ml-1 text-xs text-muted">(você)</span>}
                </Td>
                <Td>{u.email}</Td>
                <Td>
                  <Badge tone={u.cargo === "investidor" ? "warning" : u.cargo === "admin" ? "brand" : "neutral"}>
                    {cargoLabel[u.cargo] ?? u.cargo}
                  </Badge>
                </Td>
                <Td className="max-w-xs text-sm">
                  {u.cargo === "investidor" && (
                    <p className="font-medium">
                      {u.investidor
                        ? `${u.investidor.nome} · ${u.investidor._count.veiculos} moto${u.investidor._count.veiculos === 1 ? "" : "s"}`
                        : "Sem investidor ligado (não vê nenhuma moto)"}
                    </p>
                  )}
                  <p className="text-muted">{resumoAcesso(u)}</p>
                </Td>
                <Td>
                  <Badge tone={u.ativo ? "success" : "neutral"}>{u.ativo ? "Ativo" : "Inativo"}</Badge>
                </Td>
                <Td>
                  <div className="flex items-center justify-end gap-1">
                    <EditarUsuarioButton investidores={opcoes} usuario={dto} souEu={u.id === admin.id} />
                    <AtivoToggle id={u.id} ativo={u.ativo} disabled={u.id === admin.id} />
                  </div>
                </Td>
              </Tr>
            );
          })}
        </tbody>
      </Table>
    </>
  );
}
