// Resumo diário de cada moto (km, tempo ligada, velocidade máxima, partidas, paradas),
// calculado a partir do histórico de rotas da RM e guardado em rastreio_dia.
// Preenchido aos poucos pela sincronização (dentro de um tempo máximo por execução)
// e também quando alguém abre o detalhe de uma moto num dia.

import "server-only";
import { prisma } from "@/lib/prisma";
import { contasRM, historicoRotasRM, ErroRM } from "@/lib/rm";
import { processarPercurso, type ResumoPercurso } from "@/lib/percurso";

/** Dias para trás que a sincronização mantém calculados (hoje incluído). */
export const DIAS_RESUMO = 7;
/** De quanto em quanto tempo o resumo de hoje é recalculado. */
const HOJE_VALIDADE_MS = 20 * 60 * 1000;
const PARALELO = 3;
const FORA = ["perda_total", "apreendido", "furto_roubo"] as const;

/** Data de hoje em Fortaleza (AAAA-MM-DD), deslocada em `dias`. */
export function diaLocal(dias = 0): string {
  return new Date(Date.now() - 3 * 36e5 + dias * 864e5).toISOString().slice(0, 10);
}

export function somarDias(iso: string, dias: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Período do dia em Fortaleza; se for hoje, termina agora. */
export function periodoDia(dia: string): { inicio: Date; fim: Date; completo: boolean } {
  const inicio = new Date(`${dia}T00:00:00-03:00`);
  const fimDia = new Date(`${dia}T23:59:59-03:00`);
  const agora = new Date();
  return fimDia > agora ? { inicio, fim: agora, completo: false } : { inicio, fim: fimDia, completo: true };
}

/** Coluna @db.Date: meia-noite UTC do dia. */
export const dataDia = (dia: string) => new Date(`${dia}T00:00:00Z`);
export const diaDeData = (d: Date) => d.toISOString().slice(0, 10);

export async function salvarResumoDia(veiculoId: string, dia: string, r: ResumoPercurso, completo: boolean) {
  const dados = {
    km: r.km,
    segLigada: r.segLigada,
    velMax: r.velMax,
    partidas: r.partidas,
    paradas: r.paradas,
    completo,
  };
  await prisma.rastreioDia.upsert({
    where: { veiculoId_dia: { veiculoId, dia: dataDia(dia) } },
    create: { veiculoId, dia: dataDia(dia), ...dados },
    update: dados,
  });
}

export interface ResultadoResumos {
  feitos: number;
  pendentes: number;
  erros: string[];
}

/**
 * Calcula os resumos que faltam: hoje (se o último cálculo tiver mais de 20 min) e os
 * dias anteriores ainda não fechados. Para quando o tempo `orcamentoMs` acaba; o que
 * sobrar fica para a próxima execução.
 */
export async function atualizarResumosDiarios(orcamentoMs: number): Promise<ResultadoResumos> {
  const limite = Date.now() + orcamentoMs;
  const contas = new Map(contasRM().map((c) => [c.numero, c]));
  const res: ResultadoResumos = { feitos: 0, pendentes: 0, erros: [] };
  if (!contas.size) return res;

  const hoje = diaLocal();
  const primeiro = somarDias(hoje, -(DIAS_RESUMO - 1));
  const veiculos = await prisma.veiculo.findMany({
    where: { rmConta: { not: null }, rmVeiculoId: { not: null }, status: { notIn: [...FORA] } },
    select: { id: true, placa: true, rmConta: true, rmVeiculoId: true },
  });
  const feitos = await prisma.rastreioDia.findMany({
    where: { veiculoId: { in: veiculos.map((v) => v.id) }, dia: { gte: dataDia(primeiro) } },
    select: { veiculoId: true, dia: true, completo: true, atualizadoEm: true },
  });
  const existente = new Map(feitos.map((f) => [`${f.veiculoId}|${diaDeData(f.dia)}`, f]));

  // Hoje primeiro (é o que aparece na tela), depois os dias anteriores, do mais recente.
  const tarefas: { v: (typeof veiculos)[number]; dia: string }[] = [];
  for (let i = 0; i < DIAS_RESUMO; i++) {
    const dia = somarDias(hoje, -i);
    for (const v of veiculos) {
      if (!contas.has(v.rmConta!)) continue;
      const e = existente.get(`${v.id}|${dia}`);
      const precisa = i === 0 ? !e || Date.now() - e.atualizadoEm.getTime() > HOJE_VALIDADE_MS : !e || !e.completo;
      if (precisa) tarefas.push({ v, dia });
    }
  }

  const contaFalhou = new Set<number>();
  let idx = 0;
  async function trabalhador() {
    while (idx < tarefas.length && Date.now() < limite) {
      const { v, dia } = tarefas[idx++];
      if (contaFalhou.has(v.rmConta!)) continue;
      const { inicio, fim, completo } = periodoDia(dia);
      try {
        const h = await historicoRotasRM(contas.get(v.rmConta!)!, v.rmVeiculoId!, inicio, fim, "completo");
        await salvarResumoDia(v.id, dia, processarPercurso(h.historico).resumo, completo);
        res.feitos++;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // Problema de login/plataforma: não adianta insistir nas outras motos da conta.
        if (e instanceof ErroRM && (e.status === 401 || e.status === 402 || e.status === 403)) contaFalhou.add(v.rmConta!);
        if (res.erros.length < 10) res.erros.push(`${v.placa} ${dia}: ${msg}`);
      }
    }
  }
  await Promise.all(Array.from({ length: PARALELO }, trabalhador));
  res.pendentes = tarefas.length - idx;
  return res;
}
