// Cobrança Pix do link de pagamento: monta o valor do dia, gera a cobrança no
// Inter (ou o copia e cola estático, se o Inter não estiver configurado),
// confere o pagamento e dá baixa no aluguel e nos encargos em aberto.

import "server-only";
import { randomBytes } from "node:crypto";
import { addDays } from "date-fns";
import { diaDevolucao } from "@/lib/pagamentos";
import { prisma } from "@/lib/prisma";
import { calcularAtraso, hojeLocal, meioDia, marcaEncargos, type Atraso, type RegraAtraso } from "@/lib/cobranca";
import { pixCopiaECola } from "@/lib/pix";
import { criarCob, consultarCob, interConfigurado, ErroInter } from "@/lib/inter";
import { formatBRL } from "@/lib/utils";

const dataBR = (iso: string) => iso.split("-").reverse().join("/");

function inicioDia(dia: string): Date {
  const [y, m, d] = dia.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export async function situacaoCobranca(locacaoId: string, dia: string | null) {
  const loc = await prisma.locacao.findUnique({
    where: { id: locacaoId },
    include: {
      cliente: { select: { nome: true } },
      veiculo: { select: { placa: true, pixChave: true, pixTitular: true, proprietario: true } },
      locadora: {
        select: {
          id: true,
          nome: true,
          logoUrl: true,
          whatsapp: true,
          multaAtraso: true,
          moraDiaria: true,
          chavePix: true,
          pixCidade: true,
        },
      },
    },
  });
  if (!loc) return null;
  const regra: RegraAtraso = { multa: Number(loc.locadora.multaAtraso), moraDia: Number(loc.locadora.moraDiaria) };
  const hoje = hojeLocal();
  const valorAluguel = Number(loc.valorAluguel);

  // Locação encerrada: o aluguel do dia da devolução em diante foi cancelado.
  const cancelado =
    !!dia && loc.status === "encerrada" && !!loc.dataEncerramento && dia >= diaDevolucao(loc.dataEncerramento);

  let aluguelPago = false;
  if (dia) {
    const inicio = inicioDia(dia);
    aluguelPago =
      (await prisma.transacao.count({
        where: {
          locacaoId,
          categoria: "aluguel",
          status: "pago",
          dataVencimento: { gte: inicio, lt: addDays(inicio, 1) },
        },
      })) > 0;
  }
  const pendencias = (
    await prisma.transacao.findMany({
      where: { locacaoId, categoria: "multa_atraso", tipo: "entrada", status: "pendente" },
      select: { id: true, valor: true },
      orderBy: { id: "asc" },
    })
  ).map((p) => ({ id: p.id, valor: Number(p.valor) }));
  const pendente = Math.round(pendencias.reduce((s, p) => s + p.valor, 0) * 100) / 100;
  const atraso: Atraso | null =
    dia && !aluguelPago && !cancelado ? calcularAtraso(dia, valorAluguel, regra, hoje) : null;
  const total = Math.round(((atraso?.total ?? 0) + pendente) * 100) / 100;
  return { loc, regra, hoje, valorAluguel, aluguelPago, cancelado, pendencias, pendente, atraso, total };
}

export type Situacao = NonNullable<Awaited<ReturnType<typeof situacaoCobranca>>>;

interface Composicao {
  aluguel: { valor: number; multa: number; mora: number; dias: number } | null;
  pendencias: string[];
  pendente: number;
}

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
function novoTxid(): string {
  // padrão Pix: 26 a 35 caracteres alfanuméricos
  return "VB" + [...randomBytes(30)].map((b) => BASE62[b % 62]).join("");
}

/** Segundos até 23:59:59 de hoje em Fortaleza (UTC−3, sem horário de verão). */
function segundosAteFimDoDia(hoje: string): number {
  const [y, m, d] = hoje.split("-").map(Number);
  const fim = Date.UTC(y, m - 1, d, 23 + 3, 59, 59);
  return Math.floor((fim - Date.now()) / 1000);
}

export interface PixGerado {
  codigo: string;
  origem: "inter" | "estatico";
  recebedor?: string; // quando o Pix vai para a conta do dono da moto
  cobrancaId?: string;
  expiraEm?: Date;
}

/** Pix do valor de hoje: cobrança do Inter (reaproveitada se já existir) ou estático. */
export async function obterPix(s: Situacao, dia: string | null): Promise<PixGerado | null> {
  const L = s.loc.locadora;
  const V = s.loc.veiculo;
  if (s.total <= 0) return null;
  const txidEstatico = `${V.placa}${(dia ?? s.hoje).replace(/-/g, "")}`;

  // Moto com conta própria (investidor): Pix estático direto para o dono, baixa manual.
  if (V.pixChave) {
    const recebedor = V.pixTitular || V.proprietario || L.nome;
    return {
      origem: "estatico",
      recebedor,
      codigo: pixCopiaECola({ chave: V.pixChave, nome: recebedor, cidade: L.pixCidade, valor: s.total, txid: txidEstatico }),
    };
  }

  if (!L.chavePix) return null;
  const estatico = (): PixGerado => ({
    origem: "estatico",
    codigo: pixCopiaECola({
      chave: L.chavePix!,
      nome: L.nome,
      cidade: L.pixCidade,
      valor: s.total,
      txid: txidEstatico,
    }),
  });
  if (!interConfigurado()) return estatico();

  const existente = await prisma.cobrancaPix.findFirst({
    where: {
      locacaoId: s.loc.id,
      dia,
      status: "ativa",
      valor: s.total,
      expiraEm: { gt: new Date(Date.now() + 2 * 60_000) },
    },
    orderBy: { criadoEm: "desc" },
  });
  if (existente) {
    return { origem: "inter", codigo: existente.copiaECola, cobrancaId: existente.id, expiraEm: existente.expiraEm };
  }

  const composicao: Composicao = {
    aluguel: s.atraso
      ? { valor: s.valorAluguel, multa: s.atraso.multa, mora: s.atraso.mora, dias: s.atraso.dias }
      : null,
    pendencias: s.pendencias.map((p) => p.id),
    pendente: s.pendente,
  };
  const txid = novoTxid();
  const segundos = segundosAteFimDoDia(s.hoje);
  const placa = s.loc.veiculo.placa;
  try {
    const cob = await criarCob({
      txid,
      valor: s.total,
      chave: L.chavePix,
      expiracaoSegundos: segundos,
      solicitacao: dia
        ? `Aluguel moto ${placa} - venc. ${dataBR(dia)}`
        : `Encargos por atraso - moto ${placa}`,
      info: [
        { nome: "Locatario", valor: s.loc.cliente.nome.slice(0, 50) },
        { nome: "Moto", valor: placa },
      ],
    });
    if (!cob.pixCopiaECola) throw new ErroInter("Inter não devolveu o código Pix da cobrança");
    const salva = await prisma.cobrancaPix.create({
      data: {
        locadoraId: L.id,
        locacaoId: s.loc.id,
        dia,
        txid,
        valor: s.total,
        composicao: composicao as object,
        copiaECola: cob.pixCopiaECola,
        expiraEm: new Date(Date.now() + Math.max(300, segundos) * 1000),
      },
    });
    return { origem: "inter", codigo: salva.copiaECola, cobrancaId: salva.id, expiraEm: salva.expiraEm };
  } catch (e) {
    console.error("[inter] falha ao criar cobrança, usando Pix estático:", e instanceof Error ? e.message : e);
    return estatico();
  }
}

/**
 * Baixa de uma cobrança paga: aluguel (com multa e mora) como pago e os
 * encargos em aberto incluídos quitados. Idempotente.
 */
export async function baixarCobranca(
  cobrancaId: string,
  pix: { endToEndId: string; horario: string; valor: string },
): Promise<boolean> {
  const pagaEm = new Date(pix.horario);
  const quando = Number.isNaN(pagaEm.getTime()) ? new Date() : pagaEm;
  // O horário do Pix vem com hora; um Pix depois das 21h em Fortaleza já é
  // "amanhã" em UTC. As baixas guardam só o dia do pagamento em Fortaleza.
  const diaPago = meioDia(hojeLocal(quando));
  return prisma.$transaction(async (tx) => {
    const marcou = await tx.cobrancaPix.updateMany({
      where: { id: cobrancaId, status: { not: "paga" } },
      data: { status: "paga", pagaEm: quando, endToEndId: pix.endToEndId },
    });
    if (marcou.count === 0) return false; // já baixada
    const c = await tx.cobrancaPix.findUniqueOrThrow({
      where: { id: cobrancaId },
      include: { locacao: { select: { veiculoId: true } } },
    });
    const comp = c.composicao as unknown as Composicao;
    const obsBase = `Pix Inter ${c.txid}`;

    if (c.dia && comp.aluguel) {
      const a = comp.aluguel;
      const valor = Math.round((a.valor + a.multa + a.mora) * 100) / 100;
      const obs =
        a.dias > 0
          ? `${obsBase} — com multa ${formatBRL(a.multa)} + mora ${a.dias} dia(s) ${formatBRL(a.mora)}`
          : obsBase;
      const inicio = inicioDia(c.dia);
      const existente = await tx.transacao.findFirst({
        where: {
          locacaoId: c.locacaoId,
          categoria: "aluguel",
          dataVencimento: { gte: inicio, lt: addDays(inicio, 1) },
        },
        select: { id: true, status: true },
      });
      if (existente && existente.status === "pago") {
        // Já tinha baixa manual: registra o Pix à parte para o caixa bater.
        await tx.transacao.create({
          data: {
            locadoraId: c.locadoraId,
            locacaoId: c.locacaoId,
            veiculoId: c.locacao.veiculoId,
            tipo: "entrada",
            categoria: "outras_entradas",
            valor,
            dataVencimento: diaPago,
            dataPagamento: diaPago,
            status: "pago",
            formaPagamento: "pix",
            observacao: `${obsBase} — aluguel de ${dataBR(c.dia)} já estava baixado manualmente; conferir`,
          },
        });
      } else if (existente) {
        await tx.transacao.update({
          where: { id: existente.id },
          data: { valor, status: "pago", dataPagamento: diaPago, formaPagamento: "pix", observacao: obs },
        });
      } else {
        await tx.transacao.create({
          data: {
            locadoraId: c.locadoraId,
            locacaoId: c.locacaoId,
            veiculoId: c.locacao.veiculoId,
            tipo: "entrada",
            categoria: "aluguel",
            valor,
            dataVencimento: inicio,
            dataPagamento: diaPago,
            status: "pago",
            formaPagamento: "pix",
            observacao: obs,
          },
        });
      }
      // Não sobra encargo em aberto deste aluguel.
      await tx.transacao.deleteMany({
        where: { locacaoId: c.locacaoId, categoria: "multa_atraso", status: "pendente", observacao: marcaEncargos(c.dia) },
      });
    }

    if (comp.pendencias.length) {
      await tx.transacao.updateMany({
        where: { id: { in: comp.pendencias }, status: "pendente" },
        data: { status: "pago", dataPagamento: diaPago, formaPagamento: "pix" },
      });
    }
    return true;
  });
}

const ultimaConsulta = globalThis as unknown as { pixConsultas?: Map<string, number> };

/**
 * Pergunta ao Inter como está a cobrança e dá baixa se foi paga.
 * `intervaloMs` evita consultar a mesma cobrança várias vezes seguidas.
 */
export async function verificarCobranca(cobrancaId: string, intervaloMs = 5000): Promise<"paga" | "ativa" | "expirada"> {
  const c = await prisma.cobrancaPix.findUnique({ where: { id: cobrancaId } });
  if (!c) return "expirada";
  if (c.status === "paga") return "paga";
  if (c.status === "expirada") return "expirada";
  if (!interConfigurado()) return "ativa";

  const mapa = (ultimaConsulta.pixConsultas ??= new Map());
  const antes = mapa.get(c.id) ?? 0;
  if (Date.now() - antes < intervaloMs) return "ativa";
  mapa.set(c.id, Date.now());

  try {
    const cob = await consultarCob(c.txid);
    if (cob.status === "CONCLUIDA" && cob.pix?.length) {
      await baixarCobranca(c.id, cob.pix[0]);
      return "paga";
    }
    if (cob.status.startsWith("REMOVIDA") || (cob.status === "ATIVA" && c.expiraEm < new Date(Date.now() - 3600_000))) {
      await prisma.cobrancaPix.update({ where: { id: c.id }, data: { status: "expirada" } });
      return "expirada";
    }
    return "ativa";
  } catch (e) {
    console.error("[inter] falha ao consultar cobrança:", e instanceof Error ? e.message : e);
    return "ativa";
  }
}

/** Confere as cobranças ainda abertas (recentes) de uma locadora. Devolve quantas foram pagas. */
export async function sincronizarCobrancas(locadoraId: string, limite = 30): Promise<number> {
  if (!interConfigurado()) return 0;
  const ativas = await prisma.cobrancaPix.findMany({
    where: { locadoraId, status: "ativa", criadoEm: { gt: addDays(new Date(), -3) } },
    select: { id: true },
    orderBy: { criadoEm: "desc" },
    take: limite,
  });
  let pagas = 0;
  for (const a of ativas) if ((await verificarCobranca(a.id, 60_000)) === "paga") pagas++;
  return pagas;
}

/** Usado pelo webhook: confere cada txid avisado pelo Inter (nunca confia só no aviso). */
export async function processarAvisoPix(txids: string[]): Promise<number> {
  let pagas = 0;
  for (const txid of txids) {
    const c = await prisma.cobrancaPix.findUnique({ where: { txid }, select: { id: true } });
    if (c && (await verificarCobranca(c.id, 0)) === "paga") pagas++;
  }
  return pagas;
}
