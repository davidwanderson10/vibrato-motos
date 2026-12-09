import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { porVeiculoWhere } from "@/lib/permissoes";
import { getObjectBuffer } from "@/lib/storage";

const TIPOS: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
};

/**
 * Baixa um Documento com o nome original (ex.: contrato gerado).
 * O nome também vai na URL (/api/documentos/<id>/<nome>) para o navegador
 * acertar o nome do arquivo mesmo se ignorar o Content-Disposition.
 */
export async function GET(
  _: Request,
  ctx: { params: Promise<{ id: string; nome: string }> },
) {
  const usuario = await getCurrentUser();
  if (!usuario) return new Response("Não autorizado", { status: 401 });
  const { id } = await ctx.params;

  const doc = await prisma.documento.findFirst({
    where: { id, locadoraId: usuario.locadoraId, ...porVeiculoWhere(usuario) },
    select: { nome: true, chave: true },
  });
  if (!doc) return new Response("Documento não encontrado", { status: 404 });

  const conteudo = await getObjectBuffer(doc.chave);
  const ext = doc.nome.split(".").pop()?.toLowerCase() ?? "";
  // Nome sem acentos: o formato filename*=UTF-8 não é entendido por todos os navegadores.
  const ascii = doc.nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\]/g, "");
  return new Response(new Uint8Array(conteudo), {
    headers: {
      "Content-Type": TIPOS[ext] ?? "application/octet-stream",
      "Content-Disposition": `attachment; filename="${ascii}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
