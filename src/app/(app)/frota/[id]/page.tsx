import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireScreen } from "@/lib/auth";
import { veiculoWhere } from "@/lib/permissoes";
import { historicoMesAMes } from "@/lib/rentabilidade";
import { presignedGetUrl } from "@/lib/storage";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, Thead, Th, Tr, Td, EmptyState } from "@/components/ui/table";
import {
  tipoVeiculoLabel,
  veiculoStatusLabel,
  veiculoStatusTone,
  locacaoStatusLabel,
  locacaoStatusTone,
} from "@/lib/enums";
import { formatBRL, formatDate } from "@/lib/utils";
import { EditarLimitado } from "../editar-limitado";
import { DocumentosVeiculo } from "../documentos-veiculo";
import { chaveModelo } from "@/lib/portal-dados";
import { pode } from "@/lib/permissoes";
import { hojeLocal } from "@/lib/cobranca";
import { vencimentosDasMotos, finalDaPlaca, DIAS_AVISO, type Vencimento } from "@/lib/vencimentos";
import { MarcarPago } from "../../vencimentos/marcar-pago";
import { RastreioCard } from "./rastreio-card";

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-border py-2 text-sm last:border-0">
      <span className="text-muted">{label}</span>
      <span className="text-right font-medium">{value || "—"}</span>
    </div>
  );
}

function SituacaoVenc({ v }: { v: Vencimento }) {
  if (v.dias < 0) return <Badge tone="danger" className="ml-2">Vencido há {-v.dias} {v.dias === -1 ? "dia" : "dias"}</Badge>;
  if (v.dias === 0) return <Badge tone="danger" className="ml-2">Vence hoje</Badge>;
  if (v.dias <= DIAS_AVISO) return <Badge tone="warning" className="ml-2">Vence em {v.dias} {v.dias === 1 ? "dia" : "dias"}</Badge>;
  return null;
}

export default async function VeiculoDetalhePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const usuario = await requireScreen("frota");
  const { id } = await params;

  const veiculo = await prisma.veiculo.findFirst({
    where: { id, locadoraId: usuario.locadoraId, ...veiculoWhere(usuario) },
    include: {
      investidor: { select: { nome: true } },
      documentos: { orderBy: { criadoEm: "desc" } },
      locacoes: {
        include: { cliente: { select: { nome: true } } },
        orderBy: { dataInicio: "desc" },
      },
    },
  });
  if (!veiculo) notFound();

  const docs = await Promise.all(
    veiculo.documentos.map(async (d) => ({
      id: d.id,
      nome: d.nome,
      url: await presignedGetUrl(d.chave),
      compartilhado: d.compartilhado,
    })),
  );
  const ck = chaveModelo(veiculo.marca, veiculo.modelo);
  const fotoModelo = ck
    ? await prisma.fotoModelo.findUnique({
        where: { locadoraId_chaveModelo: { locadoraId: usuario.locadoraId, chaveModelo: ck } },
        select: { chave: true },
      })
    : null;
  // Licenciamento e IPVA: os do ano em diante e os anteriores ainda em aberto.
  const anoAtual = Number(hojeLocal().slice(0, 4));
  const vencs = (await vencimentosDasMotos(usuario.locadoraId, { veiculoId: veiculo.id })).filter(
    (v) => v.ano >= anoAtual || !v.pagoEm,
  );
  const final = finalDaPlaca(veiculo.placa);
  const podeMarcar = pode(usuario, "vencimentos", "editar");
  const podeEditar = pode(usuario, "frota", "editar");

  const [fotoUrl, crlvUrl] = await Promise.all([
    fotoModelo ? presignedGetUrl(fotoModelo.chave).catch(() => null) : null,
    veiculo.crlvChave ? presignedGetUrl(veiculo.crlvChave).catch(() => null) : null,
  ]);

  const podeFinancas = pode(usuario, "financas");
  const historico = podeFinancas ? await historicoMesAMes(usuario.locadoraId, veiculo.id) : [];
  const totReceita = historico.reduce((s, m) => s + m.receita, 0);
  const totDespesa = historico.reduce((s, m) => s + m.despesa, 0);
  const totDias = historico.reduce((s, m) => s + m.diasOcupada, 0);

  return (
    <>
      <Link
        href="/frota"
        className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Voltar à frota
      </Link>

      <PageHeader
        title={veiculo.placa}
        subtitle={
          [veiculo.marca, veiculo.modelo].filter(Boolean).join(" ") ||
          tipoVeiculoLabel[veiculo.tipo]
        }
        action={
          <Badge tone={veiculoStatusTone[veiculo.status]}>
            {veiculoStatusLabel[veiculo.status]}
          </Badge>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Dados da moto</CardTitle>
          </CardHeader>
          <CardContent>
            {fotoUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- URL assinada do bucket
              <img src={fotoUrl} alt="Foto do modelo" className="mb-2 max-h-48 w-full rounded-lg bg-white object-contain" />
            )}
            <InfoRow label="Tipo" value={tipoVeiculoLabel[veiculo.tipo]} />
            <InfoRow label="Ano" value={veiculo.ano} />
            <InfoRow label="Cor" value={veiculo.cor} />
            <InfoRow
              label="KM atual"
              value={veiculo.kmAtual?.toLocaleString("pt-BR")}
            />
            <InfoRow label="Valor de compra" value={formatBRL(veiculo.valorCompra?.toString())} />
            <InfoRow label="Valor FIPE" value={formatBRL(veiculo.valorFipe?.toString())} />
            <InfoRow label="Renavam" value={veiculo.renavam} />
            <InfoRow label="Chassi" value={veiculo.chassi} />
            <InfoRow label="Nº do motor" value={veiculo.motor} />
            <InfoRow
              label="Documento (CRLV)"
              value={
                crlvUrl ? (
                  <a href={crlvUrl} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">
                    Abrir
                  </a>
                ) : null
              }
            />
            <InfoRow label="Vendedor" value={veiculo.vendedor} />
            <InfoRow
              label="Propriedade"
              value={
                veiculo.propria
                  ? "Da locadora"
                  : `Investidor${veiculo.proprietario ? `: ${veiculo.proprietario}` : veiculo.investidor?.nome ? `: ${veiculo.investidor.nome}` : ""}`
              }
            />
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-2">
          {podeEditar && (
            <EditarLimitado
              id={veiculo.id}
              valorFipe={veiculo.valorFipe?.toString() ?? null}
              kmAtual={veiculo.kmAtual}
              observacoes={veiculo.observacoes}
            />
          )}

          <RastreioCard veiculoId={veiculo.id} completo={pode(usuario, "rastreamento")} />

          <Card>
            <CardHeader>
              <CardTitle>
                Licenciamento e IPVA{final != null ? ` · final ${final}` : ""}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {vencs.length === 0 ? (
                <p className="text-sm text-muted">
                  {final == null
                    ? "A placa não termina em número; não dá para achar o vencimento."
                    : <>Nenhuma data cadastrada para o final {final}. Cadastre em{" "}
                        <Link href="/vencimentos" className="text-brand hover:underline">Licenciamento e IPVA</Link>.</>}
                </p>
              ) : (
                <div className="divide-y divide-border">
                  {vencs.map((v) => (
                    <div key={`${v.tipo}-${v.ano}-${v.parcela}`} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <div>
                        <span className="font-medium">
                          {v.tipo === "licenciamento" ? `Licenciamento ${v.ano}` : `IPVA ${v.ano} · ${v.parcela}ª parcela`}
                        </span>
                        <span className="ml-2 text-muted">vence {v.vencimento.split("-").reverse().join("/")}</span>
                        {!v.pagoEm && <SituacaoVenc v={v} />}
                      </div>
                      {podeMarcar ? (
                        <MarcarPago item={v} compacto />
                      ) : v.pagoEm ? (
                        <span className="text-success">Pago em {v.pagoEm.split("-").reverse().join("/")}</span>
                      ) : (
                        <span className="text-muted">Em aberto</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {veiculo.licenciamento && (
                <p className="mt-2 text-xs text-muted">
                  Anotação antiga do cadastro: licenciamento pago até{" "}
                  {veiculo.licenciamento.slice(5)}/{veiculo.licenciamento.slice(0, 4)}.
                </p>
              )}
            </CardContent>
          </Card>

          <div>
            <DocumentosVeiculo veiculoId={veiculo.id} docs={docs} podeEditar={podeEditar} />
          </div>

          {podeFinancas && (
            <Card>
              <CardHeader>
                <CardTitle>Financeiro — últimos 12 meses</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="mb-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  <div>
                    <p className="text-xs uppercase text-muted">Receita</p>
                    <p className="text-lg font-semibold text-success">{formatBRL(totReceita)}</p>
                  </div>
                  <div>
                    <p className="text-xs uppercase text-muted">Despesa</p>
                    <p className="text-lg font-semibold text-danger">{formatBRL(totDespesa)}</p>
                  </div>
                  <div>
                    <p className="text-xs uppercase text-muted">Lucro</p>
                    <p className={`text-lg font-semibold ${totReceita - totDespesa >= 0 ? "text-success" : "text-danger"}`}>
                      {formatBRL(totReceita - totDespesa)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs uppercase text-muted">Dias ocupada</p>
                    <p className="text-lg font-semibold">{totDias}</p>
                  </div>
                </div>
                <Table>
                  <Thead>
                    <tr>
                      <Th>Mês</Th>
                      <Th className="text-right">Dias ocupada</Th>
                      <Th className="text-right">Receita</Th>
                      <Th className="text-right">Despesa</Th>
                      <Th className="text-right">Lucro</Th>
                    </tr>
                  </Thead>
                  <tbody>
                    {historico.map((m) => (
                      <Tr key={m.mes}>
                        <Td>{m.mes.split("-").reverse().join("/")}</Td>
                        <Td className="text-right">{m.diasOcupada}</Td>
                        <Td className="text-right">{formatBRL(m.receita)}</Td>
                        <Td className="text-right">{formatBRL(m.despesa)}</Td>
                        <Td className={`text-right font-medium ${m.lucro >= 0 ? "text-success" : "text-danger"}`}>
                          {formatBRL(m.lucro)}
                        </Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </CardContent>
            </Card>
          )}

          <div>
            <h3 className="mb-2 text-sm font-semibold text-muted">
              Locações desta moto ({veiculo.locacoes.length})
            </h3>
            {veiculo.locacoes.length === 0 ? (
              <EmptyState>Nenhuma locação registrada.</EmptyState>
            ) : (
              <Table>
                <Thead>
                  <tr>
                    <Th>Locatário</Th>
                    <Th>Aluguel</Th>
                    <Th>Início</Th>
                    <Th>Situação</Th>
                  </tr>
                </Thead>
                <tbody>
                  {veiculo.locacoes.map((l) => (
                    <Tr key={l.id}>
                      <Td className="font-medium">{l.cliente.nome}</Td>
                      <Td>{formatBRL(l.valorAluguel.toString())}</Td>
                      <Td>{formatDate(l.dataInicio)}</Td>
                      <Td>
                        <Badge tone={locacaoStatusTone[l.status]}>
                          {locacaoStatusLabel[l.status]}
                        </Badge>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
