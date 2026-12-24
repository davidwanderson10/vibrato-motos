import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireScreen } from "@/lib/auth";
import { pode } from "@/lib/permissoes";
import { PageHeader } from "@/components/app-shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, Thead, Th, Tr, Td, EmptyState } from "@/components/ui/table";
import {
  NovoInvestidorButton,
  EditarInvestidorButton,
  ExcluirInvestidorButton,
  JuntarInvestidorButton,
} from "./investidor-form";

export const dynamic = "force-dynamic";

export default async function InvestidoresPage() {
  const usuario = await requireScreen("investidores");
  const podeCriar = pode(usuario, "investidores", "criar");
  const podeEditar = pode(usuario, "investidores", "editar");
  const podeExcluir = pode(usuario, "investidores", "excluir");

  const investidores = await prisma.investidor.findMany({
    where: { locadoraId: usuario.locadoraId },
    include: {
      usuario: { select: { nome: true, email: true, ativo: true } },
      veiculos: { select: { id: true, placa: true }, orderBy: { placa: "asc" } },
    },
    orderBy: { nome: "asc" },
  });
  const opcoes = investidores.map((i) => ({ id: i.id, nome: i.nome }));

  return (
    <>
      <PageHeader
        title="Investidores"
        subtitle="Donos das motos que não são da locadora. Escolha o investidor no cadastro de cada moto."
        action={podeCriar && <NovoInvestidorButton />}
      />
      <Card>
        <Table>
          <Thead>
            <tr>
              <Th>Investidor</Th>
              <Th>Contato</Th>
              <Th>Motos</Th>
              <Th>Login no app</Th>
              <Th className="text-right">Ações</Th>
            </tr>
          </Thead>
          <tbody>
            {investidores.map((i) => (
              <Tr key={i.id}>
                <Td>
                  <p className="font-semibold">{i.nome}</p>
                  <p className="text-xs text-muted">{i.cpfCnpj || "—"}</p>
                  {!i.ativo && <Badge tone="neutral">Inativo</Badge>}
                </Td>
                <Td className="text-sm">
                  {i.telefone || i.email ? (
                    <>
                      {i.telefone && <p>{i.telefone}</p>}
                      {i.email && <p className="text-muted">{i.email}</p>}
                    </>
                  ) : (
                    "—"
                  )}
                </Td>
                <Td className="text-sm">
                  {i.veiculos.length === 0 ? (
                    <span className="text-muted">Nenhuma</span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {i.veiculos.map((v) => (
                        <Link
                          key={v.id}
                          href={`/frota/${v.id}`}
                          className="rounded bg-background px-1.5 py-0.5 font-mono text-xs hover:text-brand"
                        >
                          {v.placa}
                        </Link>
                      ))}
                    </div>
                  )}
                </Td>
                <Td className="text-sm">
                  {i.usuario ? (
                    <>
                      <p>{i.usuario.email}</p>
                      {!i.usuario.ativo && <p className="text-xs text-danger">Login desativado</p>}
                    </>
                  ) : (
                    <span className="text-muted">Sem login</span>
                  )}
                </Td>
                <Td className="whitespace-nowrap text-right">
                  {podeEditar && (
                    <EditarInvestidorButton
                      inv={{
                        id: i.id,
                        nome: i.nome,
                        cpfCnpj: i.cpfCnpj,
                        telefone: i.telefone,
                        email: i.email,
                        observacoes: i.observacoes,
                        ativo: i.ativo,
                      }}
                    />
                  )}
                  {podeExcluir && opcoes.length > 1 && (
                    <JuntarInvestidorButton id={i.id} nome={i.nome} outros={opcoes.filter((o) => o.id !== i.id)} />
                  )}
                  {podeExcluir && <ExcluirInvestidorButton id={i.id} nome={i.nome} />}
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
        {investidores.length === 0 && <EmptyState>Nenhum investidor cadastrado.</EmptyState>}
      </Card>
      <p className="mt-3 text-sm text-muted">
        Para o investidor entrar no app e ver as motos dele, crie um login em Usuários com o cargo Investidor e escolha
        este cadastro.
      </p>
    </>
  );
}
