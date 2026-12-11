import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getClientePortal } from "@/lib/portal";
import { arquivosPortal } from "@/lib/portal-dados";
import { presignedGetUrl } from "@/lib/storage";

/** Abre um documento compartilhado com o locatário (link assinado de 5 minutos). */
export async function GET(req: Request, ctx: { params: Promise<{ tipo: string; id: string }> }) {
  const { tipo, id } = await ctx.params;
  const c = await getClientePortal();
  if (!c) return NextResponse.redirect(new URL("/portal/login", req.url));

  const loc = await prisma.locacao.findUnique({ where: { id: c.locacaoId }, select: { veiculoId: true } });
  if (!loc) return new NextResponse("Não encontrado", { status: 404 });

  const arquivos = await arquivosPortal({ clienteId: c.id, locacaoId: c.locacaoId, veiculoId: loc.veiculoId });
  const a = arquivos.find((x) => x.tipo === tipo && x.id === id);
  if (!a) return new NextResponse("Não encontrado", { status: 404 });

  const ext = a.chave.match(/\.[A-Za-z0-9]{2,5}$/)?.[0] ?? "";
  const nome = a.nome.includes(".") ? a.nome : `${a.nome}${ext}`;
  // Imagens e PDF abrem no navegador; .docx é baixado.
  const baixar = !/\.(pdf|jpe?g|png|webp)$/i.test(nome);
  const url = await presignedGetUrl(a.chave, 300, baixar ? nome : undefined);
  return NextResponse.redirect(url);
}
