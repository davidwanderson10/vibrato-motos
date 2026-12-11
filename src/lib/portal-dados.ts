import "server-only";
import { addDays } from "date-fns";
import { prisma } from "@/lib/prisma";
import { chaveDia, datasVencimento, type Frequencia } from "@/lib/pagamentos";
import { hojeLocal } from "@/lib/cobranca";

/** Chave normalizada de um modelo de moto ("Honda" + "CG 160 Start" → "honda|cg 160 start"). */
export function chaveModelo(marca: string | null | undefined, modelo: string | null | undefined): string | null {
  const norm = (s: string | null | undefined) =>
    (s ?? "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  const m = norm(modelo);
  return m ? `${norm(marca)}|${m}` : null;
}

export type TipoArquivoPortal = "crlv" | "doc" | "veic" | "cli";

export interface ArquivoPortal {
  tipo: TipoArquivoPortal;
  id: string;
  nome: string;
  chave: string;
  data: Date | null;
}

/**
 * Arquivos que o locatário pode ver: documento da moto (CRLV) e o que a
 * locadora marcou como compartilhado — da locação atual, da moto atual
 * (sem vínculo com outra locação) e do próprio cliente.
 */
export async function arquivosPortal(p: { clienteId: string; locacaoId: string; veiculoId: string }) {
  const [veic, docs, docsVeic, docsCli] = await Promise.all([
    prisma.veiculo.findUnique({
      where: { id: p.veiculoId },
      select: { crlvChave: true, crlvNome: true, placa: true },
    }),
    prisma.documento.findMany({
      where: {
        compartilhado: true,
        OR: [{ locacaoId: p.locacaoId }, { locacaoId: null, veiculoId: p.veiculoId }],
      },
      select: { id: true, nome: true, chave: true, descricao: true, criadoEm: true },
      orderBy: { criadoEm: "desc" },
    }),
    prisma.documentoVeiculo.findMany({
      where: { veiculoId: p.veiculoId, compartilhado: true },
      select: { id: true, nome: true, chave: true, criadoEm: true },
      orderBy: { criadoEm: "desc" },
    }),
    prisma.documentoCliente.findMany({
      where: { clienteId: p.clienteId, compartilhado: true },
      select: { id: true, nome: true, chave: true, criadoEm: true },
      orderBy: { criadoEm: "desc" },
    }),
  ]);

  const out: ArquivoPortal[] = [];
  if (veic?.crlvChave)
    out.push({
      tipo: "crlv",
      id: p.veiculoId,
      nome: `Documento da moto (CRLV) - ${veic.placa}`,
      chave: veic.crlvChave,
      data: null,
    });
  for (const d of docsVeic) out.push({ tipo: "veic", id: d.id, nome: d.nome, chave: d.chave, data: d.criadoEm });
  for (const d of docs) out.push({ tipo: "doc", id: d.id, nome: d.nome, chave: d.chave, data: d.criadoEm });
  for (const d of docsCli) out.push({ tipo: "cli", id: d.id, nome: d.nome, chave: d.chave, data: d.criadoEm });
  return out;
}

/** Dados da locação ativa mostrados no portal. */
export async function dadosPortal(locacaoId: string) {
  const loc = await prisma.locacao.findUnique({
    where: { id: locacaoId },
    include: {
      cliente: { select: { id: true, nome: true } },
      locadora: { select: { id: true, nome: true, whatsapp: true, logoUrl: true } },
      veiculo: {
        select: {
          id: true,
          placa: true,
          marca: true,
          modelo: true,
          ano: true,
          cor: true,
          renavam: true,
          chassi: true,
          licenciamento: true,
        },
      },
    },
  });
  if (!loc) return null;

  const ck = chaveModelo(loc.veiculo.marca, loc.veiculo.modelo);
  const foto = ck
    ? await prisma.fotoModelo.findUnique({
        where: { locadoraId_chaveModelo: { locadoraId: loc.locadoraId, chaveModelo: ck } },
        select: { chave: true },
      })
    : null;

  const pagos = await prisma.transacao.findMany({
    where: { locacaoId, categoria: "aluguel", status: "pago" },
    select: { id: true, valor: true, dataVencimento: true, dataPagamento: true, formaPagamento: true },
    orderBy: [{ dataVencimento: "desc" }, { dataPagamento: "desc" }],
  });

  // Próximo vencimento ainda não pago, de hoje em diante.
  const [y, m, d] = hojeLocal().split("-").map(Number);
  const hoje = new Date(y, m - 1, d);
  const feitos = new Set(pagos.filter((p) => p.dataVencimento).map((p) => chaveDia(p.dataVencimento!)));
  const freq = loc.frequenciaPagamento as Frequencia;
  const proximos = datasVencimento(loc.dataProximoPagamento ?? loc.dataInicio, freq, hoje, addDays(hoje, 70), 80);
  const proximo = proximos.map(chaveDia).find((k) => !feitos.has(k)) ?? null;

  return { loc, fotoChave: foto?.chave ?? null, pagos, proximo };
}
