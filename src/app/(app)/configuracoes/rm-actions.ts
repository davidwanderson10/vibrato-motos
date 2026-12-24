"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireConfigEmpresa, requireUser, SemPermissao } from "@/lib/auth";
import { isInvestidor, pode } from "@/lib/permissoes";
import { contasRM } from "@/lib/rm";
import { sincronizarRM, type ResultadoSync } from "@/lib/rastreio";
import { atualizarResumosDiarios } from "@/lib/rastreio-dia";

export interface ContaStatusRM {
  numero: number;
  nome: string;
  ultima?: { ok: boolean; erro: string | null; veiculos: number; vinculados: number; em: string };
}

export interface StatusRM {
  contas: ContaStatusRM[];
  cronSecret: boolean;
}

/** Contas configuradas na Vercel e a última sincronização de cada uma. */
export async function statusRM(): Promise<StatusRM> {
  await requireConfigEmpresa();
  const contas: ContaStatusRM[] = [];
  for (const c of contasRM()) {
    const u = await prisma.rastreioExecucao.findFirst({ where: { rmConta: c.numero }, orderBy: { criadoEm: "desc" } });
    contas.push({
      numero: c.numero,
      nome: c.nome,
      ultima: u
        ? { ok: u.ok, erro: u.erro, veiculos: u.veiculos, vinculados: u.vinculados, em: u.criadoEm.toISOString() }
        : undefined,
    });
  }
  return { contas, cronSecret: Boolean(process.env.CRON_SECRET) };
}

export async function sincronizarAgoraRM(): Promise<{ ok: true; r: ResultadoSync } | { ok: false; erro: string }> {
  // Botão "Atualizar agora": equipe com acesso ao Rastreamento (ou às configurações).
  const usuario = await requireUser();
  if (isInvestidor(usuario) || !pode(usuario, "rastreamento")) throw new SemPermissao();
  try {
    const r = await sincronizarRM("manual");
    // km de hoje e dos últimos dias; o que não couber no tempo fica para a próxima vez.
    await atualizarResumosDiarios(20_000).catch((e) => console.error("RM resumos", e));
    revalidatePath("/", "layout");
    return { ok: true, r };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : String(e) };
  }
}
