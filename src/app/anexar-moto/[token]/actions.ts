"use server";
import { prisma } from "@/lib/prisma";
import { uploadObject } from "@/lib/storage";
import { validarTokenUpload } from "@/lib/agente/upload-token";
import { registrarAgenteLog } from "@/lib/agente/log";

const TIPOS_OK = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const LIMITE = 10 * 1024 * 1024;

export type ResultadoAnexoMoto =
  | { ok: true; crlvOk: boolean; fotoOk: boolean }
  | { ok: false; erro: string };

export async function receberAnexosMoto(
  token: string,
  formData: FormData,
): Promise<ResultadoAnexoMoto> {
  const p = validarTokenUpload(token);
  if (!p || p.escopo !== "veiculo" || !p.veiculoId) {
    return { ok: false, erro: "Link inválido ou expirado." };
  }

  const v = await prisma.veiculo.findFirst({
    where: { id: p.veiculoId, locadoraId: p.locadoraId },
    select: { id: true, placa: true },
  });
  if (!v) return { ok: false, erro: "Moto não encontrada." };

  const crlv = formData.get("crlv");
  const foto = formData.get("foto");
  if (!(crlv instanceof File) && !(foto instanceof File)) {
    return { ok: false, erro: "Envie pelo menos um arquivo." };
  }

  async function salvar(file: File, slot: "crlv" | "foto"): Promise<boolean> {
    if (file.size === 0) return false;
    if (file.size > LIMITE) throw new Error("Arquivo acima de 10 MB");
    if (!TIPOS_OK.includes(file.type)) throw new Error("Formato não suportado");
    const ext = file.type === "application/pdf" ? "pdf" : file.type.replace("image/", "");
    const key = `veiculos/${v!.id}/${slot}-${Date.now()}.${ext}`;
    const buf = Buffer.from(await file.arrayBuffer());
    await uploadObject(key, buf, file.type);
    if (slot === "crlv") {
      await prisma.veiculo.update({
        where: { id: v!.id },
        data: { crlvChave: key, crlvNome: file.name },
      });
    } else {
      await prisma.documentoVeiculo.create({
        data: { veiculoId: v!.id, nome: file.name, chave: key, compartilhado: false },
      });
    }
    return true;
  }

  let crlvOk = false;
  let fotoOk = false;
  try {
    if (crlv instanceof File) crlvOk = await salvar(crlv, "crlv");
    if (foto instanceof File) fotoOk = await salvar(foto, "foto");
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Falha ao salvar" };
  }
  await registrarAgenteLog({
    locadoraId: p.locadoraId,
    usuarioId: null,
    ferramenta: "anexar_documento_moto:upload",
    argumentos: { veiculoId: v.id, placa: v.placa, crlv: crlvOk, foto: fotoOk },
    resultado: "ok",
  });
  return { ok: true, crlvOk, fotoOk };
}
