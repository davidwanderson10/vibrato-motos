"use server";
import { prisma } from "@/lib/prisma";
import { uploadObject } from "@/lib/storage";
import { validarTokenUpload } from "@/lib/agente/upload-token";
import { registrarAgenteLog } from "@/lib/agente/log";

const TIPOS_OK = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const LIMITE = 10 * 1024 * 1024; // 10 MB

export type ResultadoAnexo =
  | { ok: true; nome: string }
  | { ok: false; erro: string };

export async function receberAnexo(token: string, formData: FormData): Promise<ResultadoAnexo> {
  const p = validarTokenUpload(token);
  if (!p || (p.escopo ?? "manutencao") !== "manutencao" || !p.manutencaoId) {
    return { ok: false, erro: "Link inválido ou expirado." };
  }

  const arquivo = formData.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) {
    return { ok: false, erro: "Nenhum arquivo enviado." };
  }
  if (arquivo.size > LIMITE) return { ok: false, erro: "Arquivo acima de 10 MB." };
  if (!TIPOS_OK.includes(arquivo.type)) {
    return { ok: false, erro: "Formato não suportado (use PDF, JPG, PNG ou WEBP)." };
  }

  const manut = await prisma.manutencao.findFirst({
    where: { id: p.manutencaoId, locadoraId: p.locadoraId },
    select: { id: true },
  });
  if (!manut) return { ok: false, erro: "Manutenção não encontrada." };

  const ext =
    arquivo.type === "application/pdf" ? "pdf" : arquivo.type.replace("image/", "");
  const key = `manutencoes/${manut.id}/${Date.now()}.${ext}`;
  const buf = Buffer.from(await arquivo.arrayBuffer());
  await uploadObject(key, buf, arquivo.type);
  await prisma.documentoManutencao.create({
    data: { manutencaoId: manut.id, nome: arquivo.name, chave: key },
  });
  await registrarAgenteLog({
    locadoraId: p.locadoraId,
    usuarioId: null,
    ferramenta: "anexar_comprovante_manutencao:upload",
    argumentos: { manutencaoId: manut.id, nome: arquivo.name, tamanho: arquivo.size },
    resultado: `Salvo em ${key}`,
  });
  return { ok: true, nome: arquivo.name };
}
