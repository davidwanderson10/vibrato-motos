import "server-only";
import { addDays, subDays } from "date-fns";
import { prisma } from "@/lib/prisma";
import { chaveDia, datasVencimento, type Frequencia } from "@/lib/pagamentos";
import { hojeLocal, diasEntre } from "@/lib/cobranca";
import { categoriaLabel } from "@/lib/enums";
import { vencimentosEmAberto, DIAS_AVISO, type Vencimento } from "@/lib/vencimentos";
import { alertasRastreio, type AlertaRastreio } from "@/lib/rastreio";
import {
  buscarAtrasados,
  dadosCobranca,
  pendenciasPorLocacao,
} from "@/app/(app)/checklist/cobranca";

// Alertas do sininho do topo: rastreamento + pendências financeiras + licenciamento/IPVA.

export interface AlertaFinanceiro {
  id: string;
  titulo: string;
  detalhe: string;
  valor: number;
  dia: string | null; // aaaa-mm-dd
  dias: number | null; // até vencer (negativo = vencido)
  href: string;
}

export type AlertaDocumento = Vencimento & { chave: string };

export interface Alertas {
  documentos: AlertaDocumento[];
  financeiro: AlertaFinanceiro[];
  rastreio: AlertaRastreio[];
}

const JANELA_ATRASO = 45; // mesmo recorte do "Em atraso" do Checklist

/** Alertas do sininho, sem os que este usuário já apagou. */
export async function buscarAlertas(locadoraId: string, usuarioId: string): Promise<Alertas> {
  const [todos, dispensados] = await Promise.all([
    montarAlertas(locadoraId),
    prisma.alertaDispensado.findMany({ where: { usuarioId }, select: { chave: true } }),
  ]);
  const fora = new Set(dispensados.map((d) => d.chave));
  return {
    documentos: todos.documentos.filter((d) => !fora.has(d.chave)),
    financeiro: todos.financeiro.filter((f) => !fora.has(f.id)),
    rastreio: todos.rastreio.filter((r) => !fora.has(r.id)),
  };
}

async function montarAlertas(locadoraId: string): Promise<Alertas> {
  const hojeTxt = hojeLocal();
  const [y, m, d] = hojeTxt.split("-").map(Number);
  const hoje = new Date(y, m - 1, d);
  const limite = addDays(hoje, DIAS_AVISO);
  const limiteFim = new Date(limite.getFullYear(), limite.getMonth(), limite.getDate(), 23, 59, 59);

  const [documentos, cobranca, pendencias, despesas, transacoes, rastreio] = await Promise.all([
    vencimentosEmAberto(locadoraId),
    dadosCobranca(locadoraId, ""),
    pendenciasPorLocacao(locadoraId),
    prisma.despesaRecorrente.findMany({
      where: { locadoraId, ativa: true, tipoValor: "fixo" },
      include: { veiculo: { select: { placa: true } } },
    }),
    // Lançamentos pendentes em Finanças que vencem até o limite (os encargos de
    // aluguel já entram junto dos aluguéis em atraso).
    prisma.transacao.findMany({
      where: {
        locadoraId,
        status: "pendente",
        dataVencimento: { lte: limiteFim },
        NOT: { categoria: "multa_atraso", locacaoId: { not: null } },
      },
      include: { veiculo: { select: { placa: true } } },
      orderBy: { dataVencimento: "asc" },
      take: 50,
    }),
    // Se a RM falhar, o resto do sininho continua funcionando.
    alertasRastreio(locadoraId).catch((e) => {
      console.error("alertas de rastreio", e);
      return [];
    }),
  ]);

  const financeiro: AlertaFinanceiro[] = [];

  // 1) Aluguéis em atraso (e encargos em aberto).
  const atrasados = await buscarAtrasados(locadoraId, cobranca, pendencias, JANELA_ATRASO);
  for (const a of atrasados) {
    financeiro.push({
      id: `aluguel-${a.locacaoId}-${a.dia ?? "enc"}`,
      titulo: a.dia ? `Aluguel atrasado · ${a.veicPlaca}` : `Encargos em aberto · ${a.veicPlaca}`,
      detalhe: a.clienteNome,
      valor: a.total,
      dia: a.dia,
      dias: a.dia ? -a.atraso.dias : null,
      href: "/checklist",
    });
  }

  // 2) Despesas recorrentes (valor fixo) não pagas: vencidas ou vencendo em breve.
  if (despesas.length) {
    const inicio = subDays(hoje, JANELA_ATRASO);
    const pagas = await prisma.transacao.findMany({
      where: {
        locadoraId,
        despesaRecorrenteId: { in: despesas.map((x) => x.id) },
        dataVencimento: { gte: subDays(inicio, 1) },
      },
      select: { despesaRecorrenteId: true, veiculoId: true, dataVencimento: true },
    });
    const feitas = new Set(
      pagas.map((p) => `${p.despesaRecorrenteId}|${p.veiculoId ?? ""}|${chaveDia(p.dataVencimento!)}`),
    );
    for (const x of despesas) {
      for (const dd of datasVencimento(x.primeiraData, x.frequencia as Frequencia, inicio, limiteFim)) {
        const dia = chaveDia(dd);
        if (feitas.has(`${x.id}|${x.veiculoId ?? ""}|${dia}`)) continue;
        const cat = categoriaLabel[x.categoria] ?? x.categoria;
        financeiro.push({
          id: `despesa-${x.id}-${dia}`,
          titulo: `Despesa a pagar · ${cat}${x.veiculo ? ` · ${x.veiculo.placa}` : ""}`,
          detalhe: x.descricao ?? "Despesa recorrente",
          valor: Number(x.valor),
          dia,
          dias: diasEntre(hojeTxt, dia),
          href: `/checklist?aba=despesas&mes=${dia.slice(0, 7)}`,
        });
      }
    }
  }

  // 3) Lançamentos pendentes em Finanças.
  for (const t of transacoes) {
    const dia = t.dataVencimento ? chaveDia(t.dataVencimento) : null;
    const cat = categoriaLabel[t.categoria] ?? t.categoria;
    financeiro.push({
      id: `transacao-${t.id}`,
      titulo: `${t.tipo === "entrada" ? "A receber" : "A pagar"} · ${cat}${t.veiculo ? ` · ${t.veiculo.placa}` : ""}`,
      detalhe: t.observacao ?? "Lançamento pendente em Finanças",
      valor: Number(t.valor),
      dia,
      dias: dia ? diasEntre(hojeTxt, dia) : null,
      href: "/financas",
    });
  }

  financeiro.sort((a, b) => (a.dia ?? "").localeCompare(b.dia ?? ""));
  return {
    documentos: documentos.map((d) => ({ ...d, chave: `doc-${d.veiculoId}-${d.tipo}-${d.ano}-${d.parcela}` })),
    financeiro,
    rastreio,
  };
}
