import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { veiculoWhere } from "@/lib/permissoes";
import { prisma } from "@/lib/prisma";
import { presignedGetUrl } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Serve um objeto do S3 pela chave, validando que ele pertence a alguma
 * entidade da locadora do usuário autenticado. Retorna um 302 para a URL
 * assinada temporária (10 min).
 */
export async function GET(req: Request) {
  const usuario = await requireUser();
  const url = new URL(req.url);
  const chave = url.searchParams.get("chave");
  if (!chave) return NextResponse.json({ error: "chave ausente" }, { status: 400 });

  const permitido = await chaveAcessivel(usuario.locadoraId, usuario.id, usuario.cargo, chave);
  if (!permitido) return NextResponse.json({ error: "proibido" }, { status: 403 });

  const signed = await presignedGetUrl(chave).catch(() => null);
  if (!signed) return NextResponse.json({ error: "não encontrado" }, { status: 404 });
  return NextResponse.redirect(signed, { status: 302 });
}

async function chaveAcessivel(
  locadoraId: string,
  userId: string,
  cargo: string,
  chave: string,
): Promise<boolean> {
  // DocumentoManutencao
  const dm = await prisma.documentoManutencao.findFirst({
    where: { chave, manutencao: { locadoraId } },
    select: { manutencao: { select: { veiculoId: true } } },
  });
  if (dm) {
    return veiculoLiberado(dm.manutencao.veiculoId, { id: userId, cargo });
  }
  // DocumentoCliente
  const dc = await prisma.documentoCliente.findFirst({
    where: { chave, cliente: { locadoraId } },
    select: { id: true },
  });
  if (dc) return true;
  // DocumentoVeiculo
  const dv = await prisma.documentoVeiculo.findFirst({
    where: { chave, veiculo: { locadoraId } },
    select: { veiculoId: true },
  });
  if (dv) return veiculoLiberado(dv.veiculoId, { id: userId, cargo });
  // CRLV
  const veic = await prisma.veiculo.findFirst({
    where: { crlvChave: chave, locadoraId },
    select: { id: true },
  });
  if (veic) return veiculoLiberado(veic.id, { id: userId, cargo });
  // Documento geral (locacao/veiculo)
  const dg = await prisma.documento.findFirst({
    where: { chave, locadoraId },
    select: { veiculoId: true },
  });
  if (dg) {
    if (!dg.veiculoId) return true;
    return veiculoLiberado(dg.veiculoId, { id: userId, cargo });
  }
  // Transação comprovante
  const tx = await prisma.transacao.findFirst({
    where: { comprovanteUrl: chave, locadoraId },
    select: { veiculoId: true },
  });
  if (tx) {
    if (!tx.veiculoId) return true;
    return veiculoLiberado(tx.veiculoId, { id: userId, cargo });
  }
  return false;
}

async function veiculoLiberado(
  veiculoId: string,
  u: { id: string; cargo: string },
): Promise<boolean> {
  const where = veiculoWhere({ id: u.id, cargo: u.cargo as never });
  if (Object.keys(where).length === 0) return true;
  const v = await prisma.veiculo.findFirst({
    where: { id: veiculoId, ...where },
    select: { id: true },
  });
  return !!v;
}
