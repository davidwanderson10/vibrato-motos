"use server";

import { revalidatePath } from "next/cache";
import { addDays } from "date-fns";
import { prisma } from "@/lib/prisma";
import { requirePermissao } from "@/lib/auth";
import { porVeiculoWhere } from "@/lib/permissoes";
import { parseDateOnly } from "@/lib/utils";
import { marcaEncargos } from "@/lib/cobranca";

const FORMAS = [
  "pix",
  "boleto",
  "cartao_credito",
  "cartao_debito",
  "ted",
  "especie",
];

function diaRange(dia: string) {
  const [y, m, d] = dia.split("-").map(Number);
  const inicio = new Date(y, m - 1, d);
  return { inicio, fim: addDays(inicio, 1) };
}

/**
 * Registra (ou atualiza) o recebimento de um aluguel esperado, permitindo
 * ajustar o valor real recebido (ex.: com multa/juros), a data e a forma.
 */
export async function receberPagamento(
  locacaoId: string,
  dia: string, // yyyy-mm-dd (vencimento esperado)
  valor: number,
  dataPagamento: string | null, // yyyy-mm-dd
  formaPagamento: string | null,
  observacao: string | null,
  opcoes?: {
    encargosEmAberto?: number; // diferença não paga (multa/mora) que fica pendente
    quitarPendencias?: boolean; // recebeu junto os encargos em aberto anteriores
    reembolso?: {
      valor: number; // quanto o locatário pagou por fora e descontou do aluguel
      descricao: string; // onde foi feito, o que foi feito (vai para a descrição)
    };
  },
) {
  const usuario = await requirePermissao("checklist", "editar");

  const locacao = await prisma.locacao.findFirst({
    where: { id: locacaoId, locadoraId: usuario.locadoraId, ...porVeiculoWhere(usuario) },
    select: { id: true, veiculoId: true },
  });
  if (!locacao) return;

  const valorFinal = Number.isFinite(valor) && valor >= 0 ? valor : 0;
  const forma =
    formaPagamento && FORMAS.includes(formaPagamento) ? formaPagamento : null;
  const pagoEm = dataPagamento ? parseDateOnly(dataPagamento) : new Date();
  const { inicio, fim } = diaRange(dia);

  const existente = await prisma.transacao.findFirst({
    where: {
      locadoraId: usuario.locadoraId,
      locacaoId,
      categoria: "aluguel",
      dataVencimento: { gte: inicio, lt: fim },
    },
    select: { id: true },
  });

  const data = {
    valor: valorFinal,
    dataPagamento: pagoEm,
    status: "pago" as const,
    formaPagamento: forma as never,
    observacao: observacao?.trim() || null,
  };

  if (existente) {
    await prisma.transacao.update({ where: { id: existente.id }, data });
  } else {
    await prisma.transacao.create({
      data: {
        locadoraId: usuario.locadoraId,
        locacaoId,
        veiculoId: locacao.veiculoId,
        tipo: "entrada",
        categoria: "aluguel",
        dataVencimento: inicio,
        ...data,
      },
    });
  }

  // Encargos (multa/mora) não pagos deste aluguel ficam em aberto nas Finanças.
  const marca = marcaEncargos(dia);
  const encargos = await prisma.transacao.findFirst({
    where: { locadoraId: usuario.locadoraId, locacaoId, categoria: "multa_atraso", observacao: marca },
    select: { id: true, status: true },
  });
  const emAberto = Math.round(Math.max(0, opcoes?.encargosEmAberto ?? 0) * 100) / 100;
  if (emAberto > 0) {
    if (!encargos) {
      await prisma.transacao.create({
        data: {
          locadoraId: usuario.locadoraId,
          locacaoId,
          veiculoId: locacao.veiculoId,
          tipo: "entrada",
          categoria: "multa_atraso",
          valor: emAberto,
          dataVencimento: pagoEm,
          status: "pendente",
          observacao: marca,
        },
      });
    } else if (encargos.status === "pendente") {
      await prisma.transacao.update({
        where: { id: encargos.id },
        data: { valor: emAberto, dataVencimento: pagoEm },
      });
    }
  } else if (encargos?.status === "pendente") {
    await prisma.transacao.delete({ where: { id: encargos.id } });
  }

  // Marcador na observação para ligar a manutenção criada por reembolso ao aluguel.
  const marcaReembolso = `[reembolso-manutencao ${dia}]`;
  // Se já havia um reembolso neste dia, apaga: ele é recriado conforme o que foi salvo.
  const antigo = await prisma.manutencao.findFirst({
    where: { locadoraId: usuario.locadoraId, veiculoId: locacao.veiculoId, descricao: { contains: marcaReembolso } },
    select: { id: true, transacaoId: true },
  });
  if (antigo) {
    await prisma.manutencao.delete({ where: { id: antigo.id } });
    if (antigo.transacaoId) await prisma.transacao.delete({ where: { id: antigo.transacaoId } }).catch(() => {});
  }
  const reembolso = opcoes?.reembolso;
  if (reembolso && Number.isFinite(reembolso.valor) && reembolso.valor > 0 && reembolso.descricao.trim()) {
    const texto = reembolso.descricao.trim().slice(0, 240);
    // Cria a manutenção como já paga (o locatário pagou direto na oficina).
    // A despesa casada entra em Finanças como "saida/manutencao" paga.
    const transacao = await prisma.transacao.create({
      data: {
        locadoraId: usuario.locadoraId,
        veiculoId: locacao.veiculoId,
        locacaoId,
        tipo: "saida",
        categoria: "manutencao",
        valor: Math.round(reembolso.valor * 100) / 100,
        dataVencimento: pagoEm,
        dataPagamento: pagoEm,
        status: "pago",
        observacao: `Pago pelo locatário e descontado do aluguel do dia ${dia}.`,
      },
    });
    await prisma.manutencao.create({
      data: {
        locadoraId: usuario.locadoraId,
        veiculoId: locacao.veiculoId,
        data: pagoEm,
        oficina: null,
        descricao: `${texto} ${marcaReembolso}`,
        valor: Math.round(reembolso.valor * 100) / 100,
        status: "finalizada",
        transacaoId: transacao.id,
      },
    });
    // Anexa a observação do abatimento no próprio aluguel, para o histórico.
    const alvo = existente?.id ?? (await prisma.transacao.findFirst({ where: { locadoraId: usuario.locadoraId, locacaoId, categoria: "aluguel", dataVencimento: { gte: inicio, lt: fim } }, select: { id: true } }))?.id;
    if (alvo) {
      const atual = (data.observacao ?? "").trim();
      const extra = `Abatido R$ ${reembolso.valor.toFixed(2).replace(".", ",")} — ${texto}`;
      await prisma.transacao.update({
        where: { id: alvo },
        data: { observacao: atual ? `${atual}\n${extra}` : extra },
      });
    }
    revalidatePath("/manutencoes");
  }

  if (opcoes?.quitarPendencias) {
    await prisma.transacao.updateMany({
      where: {
        locadoraId: usuario.locadoraId,
        locacaoId,
        categoria: "multa_atraso",
        status: "pendente",
        NOT: { observacao: marca },
      },
      data: { status: "pago", dataPagamento: pagoEm, formaPagamento: forma as never },
    });
  }

  revalidatePath("/checklist");
  revalidatePath("/financas");
  revalidatePath("/dashboard");
}

/** Remove o recebimento (volta o aluguel para pendente). */
export async function desmarcarPagamento(locacaoId: string, dia: string) {
  const usuario = await requirePermissao("checklist", "editar");
  const loc = await prisma.locacao.findFirst({
    where: { id: locacaoId, locadoraId: usuario.locadoraId, ...porVeiculoWhere(usuario) },
    select: { id: true },
  });
  if (!loc) return;
  const { inicio, fim } = diaRange(dia);
  await prisma.transacao.deleteMany({
    where: {
      locadoraId: usuario.locadoraId,
      locacaoId,
      categoria: "aluguel",
      dataVencimento: { gte: inicio, lt: fim },
    },
  });
  await prisma.transacao.deleteMany({
    where: {
      locadoraId: usuario.locadoraId,
      locacaoId,
      categoria: "multa_atraso",
      status: "pendente",
      observacao: marcaEncargos(dia),
    },
  });
  revalidatePath("/checklist");
  revalidatePath("/financas");
}

/** Confere no Inter as cobranças Pix abertas e dá baixa nas pagas. */
export async function sincronizarPix(): Promise<number> {
  const usuario = await requirePermissao("checklist", "editar");
  const { sincronizarCobrancas } = await import("@/lib/cobranca-pix");
  const pagas = await sincronizarCobrancas(usuario.locadoraId);
  if (pagas > 0) {
    revalidatePath("/checklist");
    revalidatePath("/financas");
    revalidatePath("/dashboard");
  }
  return pagas;
}
