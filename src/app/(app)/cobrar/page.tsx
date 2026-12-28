import Link from "next/link";
import { headers } from "next/headers";
import { requireScreen } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { porVeiculoWhere } from "@/lib/permissoes";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Thead, Th, Tr, Td, EmptyState } from "@/components/ui/table";
import { formatBRL } from "@/lib/utils";
import { dataBR } from "@/lib/cobranca";
import { montarRegua, rotuloEtapa, ETAPAS, type ItemRegua, type EtapaRegua } from "./regua";
import { LinhaRegua, DesfazerButton } from "./linha";

export const dynamic = "force-dynamic";

export default async function CobrarPage() {
  const usuario = await requireScreen("checklist");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");

  const itens = await montarRegua(usuario.locadoraId, `${proto}://${host}`);
  // Para investidor, filtra para as motos dele.
  const where = porVeiculoWhere(usuario);
  let visiveis: ItemRegua[] = itens;
  if (Object.keys(where).length > 0) {
    const ids = new Set(
      (
        await prisma.locacao.findMany({
          where: { locadoraId: usuario.locadoraId, ...where, id: { in: itens.map((i) => i.locacaoId) } },
          select: { id: true },
        })
      ).map((l) => l.id),
    );
    visiveis = itens.filter((i) => ids.has(i.locacaoId));
  }

  // Também mostra o que já foi cobrado hoje, para dar visão do dia e permitir "desfazer".
  const hojeStr = new Date().toISOString().slice(0, 10);
  const enviadasHoje = await prisma.cobrancaEnviada.findMany({
    where: {
      locadoraId: usuario.locadoraId,
      enviadaEm: { gte: new Date(`${hojeStr}T00:00:00Z`) },
    },
    include: {
      locacao: {
        select: {
          id: true,
          cliente: { select: { nome: true } },
          veiculo: { select: { placa: true } },
        },
      },
    },
    orderBy: { enviadaEm: "desc" },
  });

  const porEtapa = new Map<EtapaRegua, ItemRegua[]>();
  for (const e of ETAPAS) porEtapa.set(e, []);
  for (const i of visiveis) porEtapa.get(i.etapa)!.push(i);

  const total = visiveis.length;

  return (
    <>
      <PageHeader
        title="Cobrar"
        subtitle="Régua de cobrança por WhatsApp: D+1 (lembrete), D+3 (com encargos) e D+7 (última tentativa)"
      />

      {total === 0 ? (
        <EmptyState>
          Nenhum aluguel pendente de cobrança por aqui.{" "}
          <Link href="/checklist" className="text-primary hover:underline">
            Abrir Checklist
          </Link>
          .
        </EmptyState>
      ) : (
        <div className="space-y-6">
          {ETAPAS.map((e) => {
            const grupo = porEtapa.get(e) ?? [];
            if (grupo.length === 0) return null;
            return (
              <Card key={e}>
                <CardHeader>
                  <CardTitle>
                    {rotuloEtapa(e)} <span className="text-muted">({grupo.length})</span>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <Table>
                    <Thead>
                      <tr>
                        <Th>Cliente</Th>
                        <Th>Moto</Th>
                        <Th>Vencimento</Th>
                        <Th>Atraso</Th>
                        <Th className="text-right">Total hoje</Th>
                        <Th className="text-right">Ações</Th>
                      </tr>
                    </Thead>
                    <tbody>
                      {grupo.map((i) => (
                        <Tr key={`${i.locacaoId}|${i.dia}|${i.etapa}`}>
                          <Td className="font-medium">{i.clienteNome}</Td>
                          <Td>{i.veicPlaca}</Td>
                          <Td>{dataBR(i.dia)}</Td>
                          <Td>
                            {i.diasAtraso} {i.diasAtraso === 1 ? "dia" : "dias"}
                          </Td>
                          <Td className="text-right font-semibold">{formatBRL(i.total)}</Td>
                          <Td>
                            <div className="flex items-center justify-end gap-1">
                              <LinhaRegua item={i} />
                            </div>
                          </Td>
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {enviadasHoje.length > 0 && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>
              Cobradas hoje <span className="text-muted">({enviadasHoje.length})</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <Thead>
                <tr>
                  <Th>Cliente</Th>
                  <Th>Moto</Th>
                  <Th>Vencimento</Th>
                  <Th>Etapa</Th>
                  <Th className="text-right">Desfazer</Th>
                </tr>
              </Thead>
              <tbody>
                {enviadasHoje.map((e) => (
                  <Tr key={e.id}>
                    <Td className="font-medium">{e.locacao.cliente.nome}</Td>
                    <Td>{e.locacao.veiculo.placa}</Td>
                    <Td>{dataBR(e.dia)}</Td>
                    <Td>D+{e.etapa}</Td>
                    <Td className="text-right">
                      <DesfazerButton locacaoId={e.locacaoId} dia={e.dia} etapa={e.etapa} />
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      )}
    </>
  );
}
