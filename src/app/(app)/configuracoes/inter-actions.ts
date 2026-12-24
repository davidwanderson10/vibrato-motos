"use server";

import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { requireConfigEmpresa } from "@/lib/auth";
import {
  testarConexao,
  configurarWebhook,
  consultarWebhook,
  interConfigurado,
  interFaltando,
  interAmbiente,
} from "@/lib/inter";
import { normalizarChave } from "@/lib/pix";
import { segredoWebhook } from "@/lib/link-pagamento";

export interface StatusInter {
  configurado: boolean;
  faltando: string[];
  ambiente: string;
  conexao?: { ok: boolean; erro?: string };
  webhook?: { ativo: boolean; url?: string; erro?: string };
}

async function urlWebhook(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}/api/inter/webhook/${segredoWebhook()}`;
}

async function chave(locadoraId: string): Promise<string | null> {
  const l = await prisma.locadora.findUnique({ where: { id: locadoraId }, select: { chavePix: true } });
  return l?.chavePix ? normalizarChave(l.chavePix) : null;
}

/** Testa as credenciais e mostra se o aviso automático (webhook) está ligado. */
export async function verificarInter(): Promise<StatusInter> {
  const usuario = await requireConfigEmpresa();
  const base: StatusInter = { configurado: interConfigurado(), faltando: interFaltando(), ambiente: interAmbiente() };
  if (!base.configurado) return base;
  try {
    await testarConexao();
    base.conexao = { ok: true };
  } catch (e) {
    base.conexao = { ok: false, erro: e instanceof Error ? e.message : String(e) };
    return base;
  }
  const k = await chave(usuario.locadoraId);
  if (!k) {
    base.webhook = { ativo: false, erro: "Cadastre a chave Pix em Cobrança de aluguel." };
    return base;
  }
  try {
    const w = await consultarWebhook(k);
    const esperada = await urlWebhook();
    base.webhook = { ativo: w?.webhookUrl === esperada, url: w?.webhookUrl };
  } catch (e) {
    base.webhook = { ativo: false, erro: e instanceof Error ? e.message : String(e) };
  }
  return base;
}

/** Cadastra no Inter a URL de aviso de Pix recebido desta aplicação. */
export async function ativarWebhookInter(): Promise<{ ok: boolean; erro?: string }> {
  const usuario = await requireConfigEmpresa();
  const k = await chave(usuario.locadoraId);
  if (!k) return { ok: false, erro: "Cadastre a chave Pix em Cobrança de aluguel." };
  try {
    await configurarWebhook(k, await urlWebhook());
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : String(e) };
  }
}
