// Sincronização com a RM Rastreamento, chamada por agendamento:
// - Vercel Cron (1x por dia no plano gratuito) manda "Authorization: Bearer <CRON_SECRET>";
// - pg_cron do Supabase (a cada 5 min) chama com o mesmo cabeçalho.

import { timingSafeEqual } from "node:crypto";
import { sincronizarRM } from "@/lib/rastreio";
import { atualizarResumosDiarios } from "@/lib/rastreio-dia";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function autorizado(req: Request): boolean {
  const segredo = process.env.CRON_SECRET;
  if (!segredo) return false;
  const a = Buffer.from(req.headers.get("authorization") ?? "");
  const b = Buffer.from(`Bearer ${segredo}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function rodar(req: Request) {
  if (!autorizado(req)) return new Response("não autorizado", { status: 401 });
  try {
    const r = await sincronizarRM("cron");
    const resumos = await atualizarResumosDiarios(35_000);
    return Response.json({
      resumos,
      ok: r.contas.every((c) => c.ok),
      contas: r.contas.map(({ conta, ok, erro, veiculos, vinculados, semVinculo }) => ({
        conta,
        ok,
        erro,
        veiculos,
        vinculados,
        semVinculo: semVinculo.length,
      })),
    });
  } catch (e) {
    console.error("RM sync", e);
    return Response.json({ ok: false, erro: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export const GET = rodar;
export const POST = rodar;
