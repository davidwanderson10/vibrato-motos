import "server-only";
import { addDays, startOfDay } from "date-fns";
import { prisma } from "@/lib/prisma";
import { datasVencimento, chaveDia, fimDasCobrancas, type Frequencia } from "@/lib/pagamentos";
import {
  buscarAtrasados,
  dadosCobranca,
  pendenciasPorLocacao,
} from "@/app/(app)/checklist/cobranca";

export interface MovimentoPrevisto {
  dia: string; // AAAA-MM-DD
  tipo: "entrada" | "saida";
  categoria: string;
  descricao: string;
  valor: number;
}

export interface DiaProjecao {
  dia: string;
  entradas: number;
  saidas: number;
  saldo: number; // saldo acumulado ao fim do dia
}

export interface Projecao {
  saldoInicial: number;
  movimentos: MovimentoPrevisto[];
  dias: DiaProjecao[];
  menorSaldo: { dia: string; valor: number } | null;
  totalEntradas: number;
  totalSaidas: number;
}

/** Saldo real a partir do histórico: entradas pagas - saídas pagas. */
async function saldoAtual(locadoraId: string): Promise<number> {
  const [entradas, saidas] = await prisma.transacao.groupBy({
    by: ["tipo"],
    where: { locadoraId, status: "pago" },
    _sum: { valor: true },
  }).then((rows) => {
    const e = rows.find((r) => r.tipo === "entrada");
    const s = rows.find((r) => r.tipo === "saida");
    return [Number(e?._sum.valor ?? 0), Number(s?._sum.valor ?? 0)];
  });
  return entradas - saidas;
}

export async function projetarCaixa(locadoraId: string, dias = 30): Promise<Projecao> {
  const hoje = startOfDay(new Date());
  const fim = addDays(hoje, dias);

  const [saldoInicial, cobranca, pendencias] = await Promise.all([
    saldoAtual(locadoraId),
    dadosCobranca(locadoraId, ""),
    pendenciasPorLocacao(locadoraId),
  ]);

  const movimentos: MovimentoPrevisto[] = [];

  // 1) Aluguéis esperados: vencimentos futuros das locações ativas, no período.
  const locacoes = await prisma.locacao.findMany({
    where: { locadoraId, status: "ativa" },
    select: {
      id: true,
      valorAluguel: true,
      dataInicio: true,
      dataProximoPagamento: true,
      dataEncerramento: true,
      frequenciaPagamento: true,
      cliente: { select: { nome: true } },
      veiculo: { select: { placa: true } },
    },
  });
  for (const l of locacoes) {
    const anchor = l.dataProximoPagamento ?? l.dataInicio;
    const fimEnc = l.dataEncerramento ? fimDasCobrancas(l.dataEncerramento) : null;
    const limite = fimEnc && fimEnc < fim ? fimEnc : fim;
    for (const d of datasVencimento(anchor, l.frequenciaPagamento as Frequencia, hoje, limite)) {
      movimentos.push({
        dia: chaveDia(d),
        tipo: "entrada",
        categoria: "aluguel",
        descricao: `${l.cliente.nome} · ${l.veiculo.placa}`,
        valor: Number(l.valorAluguel),
      });
    }
  }

  // 2) Transações pendentes cadastradas (entrada e saída).
  const pendentes = await prisma.transacao.findMany({
    where: {
      locadoraId,
      status: "pendente",
      dataVencimento: { gte: hoje, lte: fim },
    },
    select: {
      tipo: true,
      categoria: true,
      valor: true,
      dataVencimento: true,
      observacao: true,
      veiculo: { select: { placa: true } },
    },
  });
  for (const t of pendentes) {
    movimentos.push({
      dia: chaveDia(t.dataVencimento!),
      tipo: t.tipo,
      categoria: t.categoria,
      descricao: `${t.categoria}${t.veiculo ? ` · ${t.veiculo.placa}` : ""}${t.observacao ? ` — ${t.observacao}` : ""}`,
      valor: Number(t.valor),
    });
  }

  // 3) Despesas recorrentes fixas (não lançadas ainda) no período.
  const despesas = await prisma.despesaRecorrente.findMany({
    where: { locadoraId, ativa: true, tipoValor: "fixo" },
    include: { veiculo: { select: { placa: true } } },
  });
  if (despesas.length) {
    const dPagas = await prisma.transacao.findMany({
      where: {
        locadoraId,
        despesaRecorrenteId: { in: despesas.map((d) => d.id) },
        dataVencimento: { gte: hoje, lte: fim },
      },
      select: { despesaRecorrenteId: true, veiculoId: true, dataVencimento: true },
    });
    const feitas = new Set(
      dPagas.map((t) => `${t.despesaRecorrenteId}|${t.veiculoId ?? ""}|${chaveDia(t.dataVencimento!)}`),
    );
    for (const x of despesas) {
      for (const d of datasVencimento(x.primeiraData, x.frequencia as Frequencia, hoje, fim)) {
        const dia = chaveDia(d);
        if (feitas.has(`${x.id}|${x.veiculoId ?? ""}|${dia}`)) continue;
        movimentos.push({
          dia,
          tipo: "saida",
          categoria: x.categoria,
          descricao: `${x.descricao ?? x.categoria}${x.veiculo ? ` · ${x.veiculo.placa}` : ""}`,
          valor: Number(x.valor),
        });
      }
    }
  }

  // 4) Licenciamento e IPVA no período.
  const vencsLic = await prisma.vencimentoLicenciamento.findMany({
    where: { locadoraId, vencimento: { gte: hoje, lte: fim } },
  });
  const vencsIpva = await prisma.parcelaIpva.findMany({
    where: { locadoraId, vencimento: { gte: hoje, lte: fim } },
  });
  // Simplificado: assume ~R$ 150 por veículo para licenciamento e usa o campo valor do IPVA.
  // (A lógica real vive em /vencimentos; aqui entra como sinal de que há saída prevista.)
  for (const l of vencsLic) {
    movimentos.push({
      dia: chaveDia(l.vencimento),
      tipo: "saida",
      categoria: "licenciamento",
      descricao: `Licenciamento ${l.ano} · final ${l.final}`,
      valor: 0, // valor exato só é conhecido ao pagar
    });
  }
  for (const p of vencsIpva) {
    movimentos.push({
      dia: chaveDia(p.vencimento),
      tipo: "saida",
      categoria: "ipva",
      descricao: `IPVA ${p.ano} · parcela ${p.parcela} · final ${p.final}`,
      valor: 0,
    });
  }

  // 5) Já em atraso (atrasados do checklist) vão para o dia de hoje.
  const atrasados = await buscarAtrasados(locadoraId, cobranca, pendencias);
  for (const a of atrasados) {
    if (!a.dia) continue; // só encargos — ignora para não contar duplicado com pendentes
    movimentos.push({
      dia: chaveDia(hoje),
      tipo: "entrada",
      categoria: "aluguel_atrasado",
      descricao: `(atrasado) ${a.clienteNome} · ${a.veicPlaca}`,
      valor: a.total,
    });
  }

  movimentos.sort((a, b) => a.dia.localeCompare(b.dia));

  // Agrega por dia e monta a linha de saldo acumulado.
  const diasArr: DiaProjecao[] = [];
  const porDia = new Map<string, { entradas: number; saidas: number }>();
  for (let i = 0; i <= dias; i++) {
    const d = addDays(hoje, i);
    porDia.set(chaveDia(d), { entradas: 0, saidas: 0 });
  }
  for (const m of movimentos) {
    const r = porDia.get(m.dia);
    if (!r) continue;
    if (m.tipo === "entrada") r.entradas += m.valor;
    else r.saidas += m.valor;
  }
  let saldo = saldoInicial;
  let menor: { dia: string; valor: number } | null = null;
  let totE = 0;
  let totS = 0;
  for (const [dia, { entradas, saidas }] of porDia) {
    saldo += entradas - saidas;
    totE += entradas;
    totS += saidas;
    diasArr.push({ dia, entradas, saidas, saldo });
    if (menor === null || saldo < menor.valor) menor = { dia, valor: saldo };
  }

  return { saldoInicial, movimentos, dias: diasArr, menorSaldo: menor, totalEntradas: totE, totalSaidas: totS };
}
