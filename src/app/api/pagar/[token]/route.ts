// Situação da cobrança do link de pagamento (a página consulta enquanto está aberta).

import { prisma } from "@/lib/prisma";
import { lerTokenPagamento } from "@/lib/link-pagamento";
import { verificarCobranca } from "@/lib/cobranca-pix";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const t = lerTokenPagamento(token);
  if (!t) return new Response("não encontrado", { status: 404 });
  const id = new URL(req.url).searchParams.get("cobranca");
  if (!id) return Response.json({ status: "desconhecida" });
  const c = await prisma.cobrancaPix.findFirst({ where: { id, locacaoId: t.locacaoId }, select: { id: true } });
  if (!c) return Response.json({ status: "desconhecida" });
  return Response.json({ status: await verificarCobranca(c.id) });
}
