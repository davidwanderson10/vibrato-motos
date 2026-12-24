"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePermissao, SemPermissao } from "@/lib/auth";
import { isInvestidor } from "@/lib/permissoes";

/** Lançamento retroativo mexe na frota toda: só equipe com permissão de criar em Finanças. */
async function equipeFinancas() {
  const usuario = await requirePermissao("financas", "criar");
  if (isInvestidor(usuario)) throw new SemPermissao();
  return usuario;
}
import { parseDateOnly } from "@/lib/utils";
import {
  vencimentosDesdeInicio,
  toleranciaDias,
  chaveDia,
  inicioDoDia,
  type Frequencia,
} from "@/lib/pagamentos";

/** Marca dos lançamentos criados aqui (permite desfazer). */
const DIA = 24 * 60 * 60 * 1000;
const MARCA = "Aluguel retroativo (motos próprias)";

export interface LinhaRetroativo {
  locacaoId: string;
  placa: string;
  cliente: string;
  inicio: string;
  fim: string | null;
  valor: number;
  aLancar: number;
  jaLancados: number;
  primeiro: string | null;
  ultimo: string | null;
}

export interface PreviaRetroativo {
  ate: string;
  linhas: LinhaRetroativo[];
  total: number;
  quantidade: number;
  feitosAntes: number; // lançamentos retroativos já existentes
}

type Novo = { locacaoId: string; veiculoId: string; valor: number; venc: Date };

async function calcular(locadoraId: string, ate: Date) {
  const locacoes = await prisma.locacao.findMany({
    where: {
      locadoraId,
      veiculo: { propria: true },
      dataInicio: { lt: ate },
      status: { in: ["ativa", "encerrada"] },
    },
    include: {
      veiculo: { select: { placa: true } },
      cliente: { select: { nome: true } },
    },
    orderBy: { dataInicio: "asc" },
  });
  const existentes = await prisma.transacao.findMany({
    where: {
      locadoraId,
      categoria: "aluguel",
      tipo: "entrada",
      locacaoId: { in: locacoes.map((l) => l.id) },
    },
    select: { locacaoId: true, dataVencimento: true, dataPagamento: true },
  });
  const porLocacao = new Map<string, Date[]>();
  for (const t of existentes) {
    const d = t.dataVencimento ?? t.dataPagamento;
    if (!t.locacaoId || !d) continue;
    porLocacao.set(t.locacaoId, [...(porLocacao.get(t.locacaoId) ?? []), d]);
  }

  const linhas: LinhaRetroativo[] = [];
  const novos: Novo[] = [];
  for (const l of locacoes) {
    const freq = l.frequenciaPagamento as Frequencia;
    // Encerrada: os vencimentos vão até o dia anterior à devolução.
    const devolucao = l.dataEncerramento ? inicioDoDia(l.dataEncerramento) : null;
    const limite = devolucao && devolucao < ate ? devolucao : ate;
    const datas = vencimentosDesdeInicio(l.dataInicio, l.dataProximoPagamento, freq, limite);
    const tol = toleranciaDias(freq);
    const feitos = porLocacao.get(l.id) ?? [];
    const valor = Number(l.valorAluguel);
    // Cada lançamento existente cobre no máximo um vencimento (o mais próximo).
    const coberto = new Set<number>();
    for (const f of feitos) {
      let melhor = -1;
      let dist = Infinity;
      datas.forEach((d, i) => {
        const dd = Math.abs(f.getTime() - d.getTime());
        if (!coberto.has(i) && dd <= (tol + 0.5) * DIA && dd < dist) {
          melhor = i;
          dist = dd;
        }
      });
      if (melhor >= 0) coberto.add(melhor);
    }
    const faltam = datas.filter((_, i) => !coberto.has(i));
    for (const venc of faltam) novos.push({ locacaoId: l.id, veiculoId: l.veiculoId, valor, venc });
    linhas.push({
      locacaoId: l.id,
      placa: l.veiculo.placa,
      cliente: l.cliente.nome,
      inicio: chaveDia(l.dataInicio),
      fim: l.dataEncerramento ? chaveDia(l.dataEncerramento) : null,
      valor,
      aLancar: faltam.length,
      jaLancados: datas.length - faltam.length,
      primeiro: faltam[0] ? chaveDia(faltam[0]) : null,
      ultimo: faltam.length ? chaveDia(faltam[faltam.length - 1]) : null,
    });
  }
  return { linhas, novos };
}

function dataCorte(ate: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ate)) throw new Error("Data inválida");
  const d = parseDateOnly(ate);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Mostra o que seria lançado, sem gravar nada. */
export async function previaRetroativo(ate: string): Promise<PreviaRetroativo> {
  const usuario = await equipeFinancas();
  const { linhas, novos } = await calcular(usuario.locadoraId, dataCorte(ate));
  const feitosAntes = await prisma.transacao.count({
    where: { locadoraId: usuario.locadoraId, observacao: MARCA },
  });
  return {
    ate,
    linhas: linhas.filter((l) => l.aLancar > 0 || l.jaLancados > 0),
    total: novos.reduce((s, n) => s + n.valor, 0),
    quantidade: novos.length,
    feitosAntes,
  };
}

/** Lança como pagos (na data do vencimento) os aluguéis que faltam até a data de corte. */
export async function lancarRetroativo(ate: string): Promise<{ criados: number }> {
  const usuario = await equipeFinancas();
  const { novos } = await calcular(usuario.locadoraId, dataCorte(ate));
  if (novos.length) {
    await prisma.transacao.createMany({
      data: novos.map((n) => ({
        locadoraId: usuario.locadoraId,
        locacaoId: n.locacaoId,
        veiculoId: n.veiculoId,
        tipo: "entrada" as const,
        categoria: "aluguel" as const,
        valor: n.valor,
        dataVencimento: n.venc,
        dataPagamento: n.venc,
        status: "pago" as const,
        observacao: MARCA,
      })),
    });
  }
  for (const p of ["/financas", "/checklist", "/dashboard", "/locacoes"]) revalidatePath(p);
  return { criados: novos.length };
}

/** Remove todos os lançamentos criados por aqui. */
export async function desfazerRetroativo(): Promise<{ removidos: number }> {
  const usuario = await equipeFinancas();
  const r = await prisma.transacao.deleteMany({
    where: { locadoraId: usuario.locadoraId, observacao: MARCA },
  });
  for (const p of ["/financas", "/checklist", "/dashboard", "/locacoes"]) revalidatePath(p);
  return { removidos: r.count };
}
