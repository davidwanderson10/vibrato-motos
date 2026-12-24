"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePermissao, SemPermissao } from "@/lib/auth";
import { isInvestidor, veiculoWhere } from "@/lib/permissoes";
import { parseDateOnly } from "@/lib/utils";
import { finalDaPlaca } from "@/lib/vencimentos";

export type CalendarioState = { ok?: boolean; error?: string } | undefined;

const DATA = /^\d{4}-\d{2}-\d{2}$/;

/** Revalida tudo que mostra vencimentos (inclusive o sininho do layout). */
function revalidar() {
  revalidatePath("/", "layout");
}

/**
 * Salva o calendário de um ano: licenciamento (lic_<final>) e parcelas do IPVA
 * (ipva_<final>_<parcela>). Campo vazio = sem data cadastrada.
 */
export async function salvarCalendario(
  _prev: CalendarioState,
  formData: FormData,
): Promise<CalendarioState> {
  const usuario = await requirePermissao("vencimentos", "editar");
  // O calendário do Detran vale para a frota toda: só a equipe.
  if (isInvestidor(usuario)) throw new SemPermissao();
  const ano = Number(formData.get("ano"));
  if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) return { error: "Ano inválido" };

  const lic: { final: number; vencimento: Date }[] = [];
  const ipva: { final: number; parcela: number; vencimento: Date }[] = [];
  for (const [k, raw] of formData.entries()) {
    const v = typeof raw === "string" ? raw.trim() : "";
    if (!v) continue;
    let m = k.match(/^lic_(\d)$/);
    if (m) {
      if (!DATA.test(v)) return { error: `Data inválida no final ${m[1]}` };
      lic.push({ final: Number(m[1]), vencimento: parseDateOnly(v) });
      continue;
    }
    m = k.match(/^ipva_(\d)_(\d{1,2})$/);
    if (m) {
      if (!DATA.test(v)) return { error: `Data inválida no IPVA, final ${m[1]}` };
      ipva.push({ final: Number(m[1]), parcela: Number(m[2]), vencimento: parseDateOnly(v) });
    }
  }

  const locadoraId = usuario.locadoraId;
  await prisma.$transaction([
    prisma.vencimentoLicenciamento.deleteMany({ where: { locadoraId, ano } }),
    prisma.parcelaIpva.deleteMany({ where: { locadoraId, ano } }),
    prisma.vencimentoLicenciamento.createMany({
      data: lic.map((l) => ({ locadoraId, ano, ...l })),
    }),
    prisma.parcelaIpva.createMany({
      data: ipva.map((p) => ({ locadoraId, ano, ...p })),
    }),
  ]);
  revalidar();
  return { ok: true };
}

/** Busca a data de vencimento do item no calendário (para lançar em Finanças). */
async function vencimentoDo(
  locadoraId: string,
  placa: string,
  tipo: string,
  ano: number,
  parcela: number,
): Promise<Date | null> {
  const final = finalDaPlaca(placa);
  if (final == null) return null;
  if (tipo === "licenciamento") {
    const l = await prisma.vencimentoLicenciamento.findUnique({
      where: { locadoraId_ano_final: { locadoraId, ano, final } },
    });
    return l?.vencimento ?? null;
  }
  const p = await prisma.parcelaIpva.findUnique({
    where: { locadoraId_ano_final_parcela: { locadoraId, ano, final, parcela } },
  });
  return p?.vencimento ?? null;
}

export type PagoState = { ok?: boolean; error?: string } | undefined;

/** Marca o licenciamento ou uma parcela do IPVA de uma moto como pago. */
export async function marcarPago(_prev: PagoState, formData: FormData): Promise<PagoState> {
  const usuario = await requirePermissao("vencimentos", "editar");
  const veiculoId = String(formData.get("veiculoId") ?? "");
  const tipo = String(formData.get("tipo") ?? "");
  const ano = Number(formData.get("ano"));
  const parcela = tipo === "ipva" ? Number(formData.get("parcela")) : 0;
  const data = String(formData.get("dataPagamento") ?? "").trim();
  const valorTxt = String(formData.get("valor") ?? "").trim().replace(/\./g, "").replace(",", ".");
  const valor = valorTxt ? Number(valorTxt) : null;

  if (tipo !== "licenciamento" && tipo !== "ipva") return { error: "Tipo inválido" };
  if (!Number.isInteger(ano) || !Number.isInteger(parcela)) return { error: "Dados inválidos" };
  if (!DATA.test(data)) return { error: "Informe a data do pagamento" };
  if (valor != null && (!Number.isFinite(valor) || valor < 0)) return { error: "Valor inválido" };

  const veiculo = await prisma.veiculo.findFirst({
    where: { id: veiculoId, locadoraId: usuario.locadoraId, ...veiculoWhere(usuario) },
    select: { id: true, placa: true },
  });
  if (!veiculo) return { error: "Moto não encontrada" };

  const dataPagamento = parseDateOnly(data);
  const chave = { veiculoId_tipo_ano_parcela: { veiculoId, tipo, ano, parcela } };
  const anterior = await prisma.pagamentoDocumento.findUnique({ where: chave });

  // Com valor, lança (ou atualiza) a saída paga em Finanças, vinculada à moto.
  let transacaoId = anterior?.transacaoId ?? null;
  if (valor && valor > 0) {
    const t = {
      valor,
      dataPagamento,
      status: "pago" as const,
      observacao:
        tipo === "licenciamento"
          ? `Licenciamento ${ano} · ${veiculo.placa}`
          : `IPVA ${ano} parcela ${parcela} · ${veiculo.placa}`,
    };
    const existe = transacaoId
      ? await prisma.transacao.findFirst({ where: { id: transacaoId, locadoraId: usuario.locadoraId } })
      : null;
    if (existe) {
      await prisma.transacao.update({ where: { id: existe.id }, data: t });
    } else {
      const nova = await prisma.transacao.create({
        data: {
          locadoraId: usuario.locadoraId,
          veiculoId,
          tipo: "saida",
          categoria: tipo === "licenciamento" ? "licenciamento" : "ipva",
          dataVencimento: await vencimentoDo(usuario.locadoraId, veiculo.placa, tipo, ano, parcela),
          ...t,
        },
        select: { id: true },
      });
      transacaoId = nova.id;
    }
  } else if (transacaoId) {
    await prisma.transacao.deleteMany({ where: { id: transacaoId, locadoraId: usuario.locadoraId } });
    transacaoId = null;
  }

  await prisma.pagamentoDocumento.upsert({
    where: chave,
    create: { veiculoId, tipo, ano, parcela, dataPagamento, valor, transacaoId },
    update: { dataPagamento, valor, transacaoId },
  });
  revalidar();
  return { ok: true };
}

/** Desfaz o "pago" (volta a aparecer nos alertas). Apaga a saída lançada junto. */
export async function desfazerPago(formData: FormData) {
  const usuario = await requirePermissao("vencimentos", "editar");
  const veiculoId = String(formData.get("veiculoId") ?? "");
  const tipo = String(formData.get("tipo") ?? "");
  const ano = Number(formData.get("ano"));
  const parcela = tipo === "ipva" ? Number(formData.get("parcela")) : 0;

  const pg = await prisma.pagamentoDocumento.findFirst({
    where: { veiculoId, tipo, ano, parcela, veiculo: { locadoraId: usuario.locadoraId, ...veiculoWhere(usuario) } },
  });
  if (!pg) return;
  if (pg.transacaoId) {
    await prisma.transacao.deleteMany({ where: { id: pg.transacaoId, locadoraId: usuario.locadoraId } });
  }
  await prisma.pagamentoDocumento.delete({ where: { id: pg.id } });
  revalidar();
}
