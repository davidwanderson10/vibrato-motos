"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireConfigEmpresa } from "@/lib/auth";
import { uploadObject, deleteObject, presignedGetUrl } from "@/lib/storage";
import { validarModelo, erroDeModelo, MARCADORES } from "@/lib/contratos";

export type ModeloState =
  | { ok?: boolean; error?: string; aviso?: string }
  | undefined;

const MAX_BYTES = 10 * 1024 * 1024;
const DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Envia um novo modelo (.docx com marcadores) ou substitui o arquivo de um existente. */
export async function salvarModelo(
  _prev: ModeloState,
  formData: FormData,
): Promise<ModeloState> {
  const usuario = await requireConfigEmpresa();
  const id = String(formData.get("id") ?? "") || null;
  const nome = String(formData.get("nome") ?? "").trim();
  const compra = formData.get("compra") === "on";
  const investidor = formData.get("investidor") === "on";
  const arquivo = formData.get("arquivo");
  const temArquivo = arquivo instanceof File && arquivo.size > 0;

  if (!nome) return { error: "Dê um nome ao modelo" };
  if (!id && !temArquivo) return { error: "Selecione o arquivo .docx do modelo" };

  const existente = id
    ? await prisma.modeloContrato.findFirst({
        where: { id, locadoraId: usuario.locadoraId },
      })
    : null;
  if (id && !existente) return { error: "Modelo não encontrado" };

  let arquivoInfo: { chave: string; nomeArquivo: string } | null = null;
  let aviso: string | undefined;
  if (temArquivo) {
    if (!arquivo.name.toLowerCase().endsWith(".docx"))
      return { error: "O modelo precisa ser um arquivo Word (.docx)" };
    if (arquivo.size > MAX_BYTES) return { error: "Arquivo acima de 10 MB" };

    const buffer = Buffer.from(await arquivo.arrayBuffer());
    let usados: string[];
    try {
      usados = validarModelo(buffer).marcadores;
    } catch (e) {
      return { error: erroDeModelo(e) };
    }
    const conhecidos = new Set(MARCADORES.map((m) => m.chave));
    const desconhecidos = usados.filter((m) => !conhecidos.has(m));
    if (usados.length === 0)
      aviso = "Nenhum marcador {{...}} encontrado: o contrato sairá sem dados preenchidos.";
    else if (desconhecidos.length)
      aviso = `Marcadores desconhecidos (ficarão em branco): ${desconhecidos.join(", ")}`;

    const safeName = arquivo.name.replace(/[^\w.\-]+/g, "_").slice(-80);
    const chave = `modelos-contrato/${usuario.locadoraId}/${crypto.randomUUID()}-${safeName}`;
    await uploadObject(chave, buffer, DOCX);
    arquivoInfo = { chave, nomeArquivo: arquivo.name };
  }

  if (existente) {
    await prisma.modeloContrato.update({
      where: { id: existente.id },
      data: { nome, compra, investidor, ...(arquivoInfo ?? {}) },
    });
    if (arquivoInfo) {
      try {
        await deleteObject(existente.chave);
      } catch {
        // arquivo antigo pode já não existir
      }
    }
  } else {
    await prisma.modeloContrato.create({
      data: {
        locadoraId: usuario.locadoraId,
        nome,
        compra,
        investidor,
        ...arquivoInfo!,
      },
    });
  }

  revalidatePath("/configuracoes");
  return { ok: true, aviso };
}

export async function excluirModelo(id: string) {
  const usuario = await requireConfigEmpresa();
  const modelo = await prisma.modeloContrato.findFirst({
    where: { id, locadoraId: usuario.locadoraId },
  });
  if (!modelo) return;
  await prisma.modeloContrato.delete({ where: { id: modelo.id } });
  try {
    await deleteObject(modelo.chave);
  } catch {
    // ignora falha no storage
  }
  revalidatePath("/configuracoes");
}

/** Link temporário para baixar o .docx do modelo. */
export async function linkModelo(id: string): Promise<string | null> {
  const usuario = await requireConfigEmpresa();
  const modelo = await prisma.modeloContrato.findFirst({
    where: { id, locadoraId: usuario.locadoraId },
    select: { chave: true, nomeArquivo: true },
  });
  return modelo ? presignedGetUrl(modelo.chave, 600, modelo.nomeArquivo) : null;
}
