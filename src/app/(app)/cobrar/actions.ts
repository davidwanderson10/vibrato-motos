"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePermissao } from "@/lib/auth";
import { porVeiculoWhere } from "@/lib/permissoes";

/** Marca a etapa da régua como enviada para este aluguel+dia. */
export async function marcarEnviada(
  locacaoId: string,
  dia: string,
  etapa: number,
) {
  const usuario = await requirePermissao("checklist", "editar");
  if (![1, 3, 7].includes(etapa)) return;
  const loc = await prisma.locacao.findFirst({
    where: { id: locacaoId, locadoraId: usuario.locadoraId, ...porVeiculoWhere(usuario) },
    select: { id: true },
  });
  if (!loc) return;
  await prisma.cobrancaEnviada.upsert({
    where: { locacaoId_dia_etapa: { locacaoId, dia, etapa } },
    update: { enviadaEm: new Date(), enviadaPorId: usuario.id },
    create: { locadoraId: usuario.locadoraId, locacaoId, dia, etapa, enviadaPorId: usuario.id },
  });
  revalidatePath("/cobrar");
}

/** Desfaz a marcação da etapa (volta para a lista). */
export async function desfazerEnviada(locacaoId: string, dia: string, etapa: number) {
  const usuario = await requirePermissao("checklist", "editar");
  if (![1, 3, 7].includes(etapa)) return;
  await prisma.cobrancaEnviada.deleteMany({
    where: { locacaoId, dia, etapa, locadoraId: usuario.locadoraId },
  });
  revalidatePath("/cobrar");
}
