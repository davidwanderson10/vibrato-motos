import "server-only";
import { subMonths, startOfMonth, addMonths, differenceInCalendarDays } from "date-fns";
import { prisma } from "@/lib/prisma";

export interface LinhaMes {
  mes: string; // AAAA-MM
  receita: number;
  despesa: number;
  lucro: number;
  diasOcupada: number;
}

export interface ResumoMoto {
  veiculoId: string;
  placa: string;
  modelo: string;
  marca: string;
  donoNome: string | null;
  propria: boolean;
  primeiraLocacao: Date | null;
  receita12m: number;
  despesa12m: number;
  lucro12m: number;
  lucroSemana: number; // média semanal nos 12 meses
  diasOcupada12m: number;
}

/** Soma receita (entrada) e despesa (saida) da moto no período. */
async function somar(locadoraId: string, veiculoIds: string[], inicio: Date): Promise<Map<string, { receita: number; despesa: number }>> {
  const out = new Map<string, { receita: number; despesa: number }>();
  for (const id of veiculoIds) out.set(id, { receita: 0, despesa: 0 });
  if (veiculoIds.length === 0) return out;
  const trans = await prisma.transacao.groupBy({
    by: ["veiculoId", "tipo"],
    where: {
      locadoraId,
      veiculoId: { in: veiculoIds },
      status: "pago",
      dataPagamento: { gte: inicio },
    },
    _sum: { valor: true },
  });
  for (const t of trans) {
    if (!t.veiculoId) continue;
    const r = out.get(t.veiculoId)!;
    const v = Number(t._sum.valor ?? 0);
    if (t.tipo === "entrada") r.receita += v;
    else r.despesa += v;
  }
  return out;
}

/** Dias ocupada por uma locação dentro do período [inicio, fim]. */
function diasOcupada(locacoes: { dataInicio: Date; dataEncerramento: Date | null }[], inicio: Date, fim: Date): number {
  let dias = 0;
  for (const l of locacoes) {
    const a = l.dataInicio < inicio ? inicio : l.dataInicio;
    const b = l.dataEncerramento && l.dataEncerramento < fim ? l.dataEncerramento : fim;
    if (b > a) dias += Math.max(0, differenceInCalendarDays(b, a) + 1);
  }
  return dias;
}

/** Resumo por moto nos últimos 12 meses (para a tela Rentabilidade). */
export async function rentabilidadePorMoto(locadoraId: string): Promise<ResumoMoto[]> {
  const agora = new Date();
  const inicio = startOfMonth(subMonths(agora, 11));
  const veiculos = await prisma.veiculo.findMany({
    where: { locadoraId },
    select: {
      id: true, placa: true, marca: true, modelo: true, propria: true,
      dono: { select: { nome: true } },
      locacoes: { select: { dataInicio: true, dataEncerramento: true } },
    },
    orderBy: { placa: "asc" },
  });
  const somas = await somar(locadoraId, veiculos.map((v) => v.id), inicio);
  const SEMANAS = 52;
  const out: ResumoMoto[] = veiculos.map((v) => {
    const s = somas.get(v.id)!;
    const primeira = v.locacoes.length === 0 ? null : v.locacoes.map((l) => l.dataInicio).reduce((a, b) => (a < b ? a : b));
    const dias = diasOcupada(v.locacoes, inicio, agora);
    return {
      veiculoId: v.id,
      placa: v.placa,
      marca: v.marca ?? "",
      modelo: v.modelo ?? "",
      donoNome: v.dono?.nome ?? null,
      propria: v.propria,
      primeiraLocacao: primeira,
      receita12m: s.receita,
      despesa12m: s.despesa,
      lucro12m: s.receita - s.despesa,
      lucroSemana: (s.receita - s.despesa) / SEMANAS,
      diasOcupada12m: dias,
    };
  });
  return out.sort((a, b) => b.lucro12m - a.lucro12m);
}

/** Histórico mês a mês dos últimos 12 meses para uma moto. */
export async function historicoMesAMes(locadoraId: string, veiculoId: string): Promise<LinhaMes[]> {
  const agora = new Date();
  const inicio = startOfMonth(subMonths(agora, 11));
  const trans = await prisma.transacao.findMany({
    where: {
      locadoraId,
      veiculoId,
      status: "pago",
      dataPagamento: { gte: inicio },
    },
    select: { tipo: true, valor: true, dataPagamento: true },
  });
  const locacoes = await prisma.locacao.findMany({
    where: { locadoraId, veiculoId },
    select: { dataInicio: true, dataEncerramento: true },
  });

  const map = new Map<string, LinhaMes>();
  for (let i = 0; i < 12; i++) {
    const d = addMonths(inicio, i);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    map.set(k, { mes: k, receita: 0, despesa: 0, lucro: 0, diasOcupada: 0 });
  }
  for (const t of trans) {
    const d = t.dataPagamento!;
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const r = map.get(k);
    if (!r) continue;
    const v = Number(t.valor);
    if (t.tipo === "entrada") r.receita += v;
    else r.despesa += v;
  }
  for (let i = 0; i < 12; i++) {
    const inicioMes = addMonths(inicio, i);
    const fimMes = addMonths(inicioMes, 1);
    const k = `${inicioMes.getFullYear()}-${String(inicioMes.getMonth() + 1).padStart(2, "0")}`;
    const r = map.get(k)!;
    r.diasOcupada = diasOcupada(locacoes, inicioMes, fimMes);
    r.lucro = r.receita - r.despesa;
  }
  return [...map.values()];
}
