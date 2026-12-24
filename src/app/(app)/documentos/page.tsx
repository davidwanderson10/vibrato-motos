import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireScreen } from "@/lib/auth";
import { pode, porVeiculoWhere, veiculoWhere } from "@/lib/permissoes";
import { PageHeader } from "@/components/app-shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Table, Thead, Th, Tr, Td, EmptyState } from "@/components/ui/table";
import { formatDate } from "@/lib/utils";
import { UploadDocumentoButton, DocumentoRowActions, CompartilharDocumento } from "./documento-manager";

type SP = { moto?: string; locacao?: string };

export default async function DocumentosPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const usuario = await requireScreen("documentos");
  const podeCriar = pode(usuario, "documentos", "criar");
  const podeEditar = pode(usuario, "documentos", "editar");
  const podeExcluir = pode(usuario, "documentos", "excluir");
  const loc = usuario.locadoraId;
  const sp = await searchParams;

  const where: Prisma.DocumentoWhereInput = {
    locadoraId: loc,
    ...porVeiculoWhere(usuario),
  };
  if (sp.moto) where.veiculoId = sp.moto;
  if (sp.locacao) where.locacaoId = sp.locacao;

  const [documentos, veiculos, locacoes] = await Promise.all([
    prisma.documento.findMany({
      where,
      include: {
        veiculo: { select: { placa: true } },
        locacao: {
          select: {
            cliente: { select: { nome: true } },
            veiculo: { select: { placa: true } },
          },
        },
      },
      orderBy: { criadoEm: "desc" },
    }),
    prisma.veiculo.findMany({
      where: { locadoraId: loc, ...veiculoWhere(usuario) },
      select: { id: true, placa: true, marca: true, modelo: true },
      orderBy: { placa: "asc" },
    }),
    prisma.locacao.findMany({
      where: { locadoraId: loc, ...porVeiculoWhere(usuario) },
      select: {
        id: true,
        cliente: { select: { nome: true } },
        veiculo: { select: { placa: true } },
      },
      orderBy: { criadoEm: "desc" },
      take: 100,
    }),
  ]);

  const veiculosOpt = veiculos.map((v) => ({
    id: v.id,
    label: [v.placa, v.marca, v.modelo].filter(Boolean).join(" · "),
  }));
  const locacoesOpt = locacoes.map((l) => ({
    id: l.id,
    label: `${l.cliente.nome} · ${l.veiculo.placa}`,
  }));

  return (
    <>
      <PageHeader
        title="Documentos"
        subtitle="Repositório de documentos vinculados a motos e/ou locações"
        action={
          podeCriar ? <UploadDocumentoButton veiculos={veiculosOpt} locacoes={locacoesOpt} /> : undefined
        }
      />

      <form className="mb-4 flex flex-wrap items-end gap-2">
        <Select name="moto" defaultValue={sp.moto ?? ""} className="w-56">
          <option value="">Todas as motos</option>
          {veiculosOpt.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </Select>
        <Select name="locacao" defaultValue={sp.locacao ?? ""} className="w-64">
          <option value="">Todas as locações</option>
          {locacoesOpt.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </form>

      {documentos.length === 0 ? (
        <EmptyState>
          Nenhum documento.{" "}
          {podeCriar && (
            <>
              Clique em <strong>Novo documento</strong> para enviar arquivos.
            </>
          )}
        </EmptyState>
      ) : (
        <Table>
          <Thead>
            <tr>
              <Th>Documento</Th>
              <Th>Moto</Th>
              <Th>Locação</Th>
              <Th>Enviado em</Th>
              <Th>Portal</Th>
              <Th className="text-right">Ações</Th>
            </tr>
          </Thead>
          <tbody>
            {documentos.map((d) => (
              <Tr key={d.id}>
                <Td className="font-medium">
                  {d.nome}
                  {d.descricao && (
                    <span className="block text-xs text-muted">{d.descricao}</span>
                  )}
                </Td>
                <Td>
                  {d.veiculo ? (
                    <Badge tone="info">{d.veiculo.placa}</Badge>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </Td>
                <Td className="text-sm text-muted">
                  {d.locacao
                    ? `${d.locacao.cliente.nome} · ${d.locacao.veiculo.placa}`
                    : "—"}
                </Td>
                <Td className="whitespace-nowrap text-sm text-muted">
                  {formatDate(d.criadoEm)}
                </Td>
                <Td>
                  {!podeEditar ? (
                    <span className="text-xs text-muted">{d.compartilhado ? "Locatário vê" : "Privado"}</span>
                  ) : (
                    <CompartilharDocumento id={d.id} compartilhado={d.compartilhado} />
                  )}
                </Td>
                <Td>
                  <DocumentoRowActions id={d.id} podeExcluir={podeExcluir} />
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
