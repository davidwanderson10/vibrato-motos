// Webhook Pix do Inter. O Inter chama a URL cadastrada (às vezes com "/pix" no fim).
// O aviso só serve de gatilho: cada txid é conferido na API antes da baixa.

import { timingSafeEqual } from "node:crypto";
import { segredoWebhook } from "@/lib/link-pagamento";
import { processarAvisoPix } from "@/lib/cobranca-pix";

export const dynamic = "force-dynamic";

function segredoOk(s: string): boolean {
  const a = Buffer.from(s);
  const b = Buffer.from(segredoWebhook());
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(
  req: Request,
  ctx: { params: Promise<{ segredo: string; resto?: string[] }> },
) {
  const { segredo } = await ctx.params;
  if (!segredoOk(segredo)) return new Response("não encontrado", { status: 404 });
  let corpo: unknown = null;
  try {
    corpo = await req.json();
  } catch {
    return Response.json({ ok: true });
  }
  const pix = (corpo as { pix?: { txid?: string }[] } | null)?.pix ?? [];
  const txids = [...new Set(pix.map((p) => p.txid).filter((t): t is string => !!t))];
  try {
    const pagas = await processarAvisoPix(txids);
    return Response.json({ ok: true, recebidos: txids.length, pagas });
  } catch (e) {
    console.error("[inter] erro no webhook:", e instanceof Error ? e.message : e);
    return Response.json({ ok: false }, { status: 500 }); // o Inter tenta de novo
  }
}
