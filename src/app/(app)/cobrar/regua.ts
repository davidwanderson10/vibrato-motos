import "server-only";
import { prisma } from "@/lib/prisma";
import { formatBRL } from "@/lib/utils";
import { dataBR, hojeLocal, type RegraAtraso } from "@/lib/cobranca";
import {
  buscarAtrasados,
  dadosCobranca,
  pendenciasPorLocacao,
  type Atrasado,
} from "@/app/(app)/checklist/cobranca";

export const ETAPAS = [1, 3, 7] as const;
export type EtapaRegua = (typeof ETAPAS)[number];

const LABEL: Record<EtapaRegua, string> = {
  1: "D+1 · 1 dia (lembrete)",
  3: "D+3 · 3 dias (cobrança com encargos)",
  7: "D+7 · 7 dias (última tentativa)",
};

export interface ItemRegua {
  locacaoId: string;
  dia: string;
  etapa: EtapaRegua;
  clienteNome: string;
  clienteTelefone: string | null;
  veicPlaca: string;
  valorOriginal: number;
  total: number;
  diasAtraso: number;
  mensagem: string;
  linkWhats: string | null;
}

function primeiroNome(nome: string): string {
  const n = nome.trim().split(/\s+/)[0] ?? "";
  return n.charAt(0).toUpperCase() + n.slice(1).toLowerCase();
}

/** Texto da mensagem por etapa, em "você" e sempre com o valor. */
function textoMensagem(
  etapa: EtapaRegua,
  a: Atrasado,
  locadora: string,
  linkPix: string | null,
  regra: RegraAtraso,
): string {
  const nome = primeiroNome(a.clienteNome);
  const dia = a.dia ? dataBR(a.dia) : "—";
  const linhaPix = linkPix
    ? `\n\nPagamento via Pix (QR Code ou copia e cola, com o valor já calculado):\n${linkPix}`
    : "";

  if (etapa === 1) {
    return (
      `Olá, ${nome}! Tudo bem?\n\n` +
      `Passando para lembrar que o aluguel da moto ${a.veicPlaca} venceu ontem (${dia}). ` +
      `O valor é de ${formatBRL(a.valor)}.` +
      linhaPix +
      `\n\nQualquer dúvida, me chama por aqui.\n\nObrigado!\n${locadora}`
    );
  }

  const d = a.atraso.dias;
  if (etapa === 3) {
    return (
      `Olá, ${nome}.\n\n` +
      `O aluguel da moto ${a.veicPlaca} venceu em ${dia} e segue em aberto.\n\n` +
      `Valor original: ${formatBRL(a.valor)}\n` +
      `Multa: ${formatBRL(a.atraso.multa)}\n` +
      `Juros (${d} ${d === 1 ? "dia" : "dias"} × ${formatBRL(regra.moraDia)}): ${formatBRL(a.atraso.mora)}\n` +
      `*Total hoje: ${formatBRL(a.total)}*` +
      linhaPix +
      `\n\nApós o pagamento, me envie o comprovante por aqui.\n\n${locadora}`
    );
  }

  // etapa === 7
  return (
    `Olá, ${nome}.\n\n` +
    `O aluguel da moto ${a.veicPlaca} está com ${d} dias de atraso (${dia}).\n\n` +
    `Valor atualizado hoje: ${formatBRL(a.total)}` +
    linhaPix +
    `\n\nPreciso de uma resposta hoje. Caso contrário, serei obrigado a encerrar ` +
    `a locação e recolher a moto. Se estiver com alguma dificuldade, me conte que ` +
    `vamos tentar resolver juntos.\n\n${locadora}`
  );
}

/** Maior etapa cujo threshold foi atingido e que ainda não foi enviada. */
function etapaPendente(diasAtraso: number, enviadas: Set<number>): EtapaRegua | null {
  for (const e of [7, 3, 1] as EtapaRegua[]) {
    if (diasAtraso >= e && !enviadas.has(e)) return e;
  }
  return null;
}

export async function montarRegua(
  locadoraId: string,
  origem: string,
): Promise<ItemRegua[]> {
  const [cobranca, pendencias] = await Promise.all([
    dadosCobranca(locadoraId, origem),
    pendenciasPorLocacao(locadoraId),
  ]);
  const atrasados = await buscarAtrasados(locadoraId, cobranca, pendencias);
  if (atrasados.length === 0) return [];

  const comDia = atrasados.filter((a) => a.dia && a.atraso.dias >= 1);
  const enviadas = comDia.length
    ? await prisma.cobrancaEnviada.findMany({
        where: {
          locadoraId,
          OR: comDia.map((a) => ({ locacaoId: a.locacaoId, dia: a.dia! })),
        },
        select: { locacaoId: true, dia: true, etapa: true },
      })
    : [];
  const mapa = new Map<string, Set<number>>();
  for (const e of enviadas) {
    const k = `${e.locacaoId}|${e.dia}`;
    if (!mapa.has(k)) mapa.set(k, new Set());
    mapa.get(k)!.add(e.etapa);
  }

  // Busca de uma vez os telefones dos clientes da régua.
  const ids = [...new Set(comDia.map((a) => a.locacaoId))];
  const locs = await prisma.locacao.findMany({
    where: { id: { in: ids } },
    select: { id: true, cliente: { select: { telefone: true } } },
  });
  const tels = new Map<string, string | null>();
  for (const l of locs) {
    const t = l.cliente.telefone?.replace(/\D/g, "") ?? "";
    tels.set(l.id, t ? (t.startsWith("55") ? t : `55${t}`) : null);
  }

  const out: ItemRegua[] = [];
  for (const a of comDia) {
    const k = `${a.locacaoId}|${a.dia}`;
    const etapa = etapaPendente(a.atraso.dias, mapa.get(k) ?? new Set());
    if (!etapa) continue;
    const linkPix = a.whatsapp?.match(/https?:\/\/[^\s%]+/)?.[0] ?? null;
    const msg = textoMensagem(etapa, a, cobranca.locadora, linkPix, cobranca.regra);
    const tel = tels.get(a.locacaoId) ?? null;
    const link = tel
      ? `https://wa.me/${tel}?text=${encodeURIComponent(msg)}`
      : null;
    out.push({
      locacaoId: a.locacaoId,
      dia: a.dia!,
      etapa,
      clienteNome: a.clienteNome,
      clienteTelefone: tel,
      veicPlaca: a.veicPlaca,
      valorOriginal: a.valor,
      total: a.total,
      diasAtraso: a.atraso.dias,
      mensagem: msg,
      linkWhats: link,
    });
  }
  return out.sort((a, b) => b.diasAtraso - a.diasAtraso);
}

export function rotuloEtapa(e: EtapaRegua): string {
  return LABEL[e];
}

export function hoje(): string {
  return hojeLocal();
}
