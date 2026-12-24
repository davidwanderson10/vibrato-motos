"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requirePermissao, requireUser, SemPermissao } from "@/lib/auth";
import { isInvestidor, pode, veiculoWhere } from "@/lib/permissoes";
import { sincronizarDonos } from "@/lib/investidores";
import { veiculoStatusValues } from "@/lib/enums";
import { parseDateOnly } from "@/lib/utils";
import { uploadObject, deleteObject } from "@/lib/storage";
import { chaveModelo } from "@/lib/portal-dados";
import { normalizarChave } from "@/lib/pix";

export type VeiculoFormState = { ok?: boolean; error?: string } | undefined;

const emptyToNull = (v: unknown) =>
  v === "" || v === undefined ? null : v;

const veiculoSchema = z.object({
  id: z.string().optional(),
  tipo: z.enum(["moto", "carro"]),
  placa: z.string().trim().min(1, "Informe a placa"),
  renavam: z.preprocess(emptyToNull, z.string().nullable()),
  chassi: z.preprocess(emptyToNull, z.string().nullable()),
  motor: z.preprocess(emptyToNull, z.string().nullable()),
  marca: z.preprocess(emptyToNull, z.string().nullable()),
  modelo: z.preprocess(emptyToNull, z.string().nullable()),
  cor: z.preprocess(emptyToNull, z.string().nullable()),
  ano: z.preprocess(
    emptyToNull,
    z.coerce.number().int().min(1900).max(2100).nullable(),
  ),
  kmAtual: z.preprocess(
    emptyToNull,
    z.coerce.number().int().min(0).nullable(),
  ),
  valorCompra: z.preprocess(
    emptyToNull,
    z.coerce.number().min(0).nullable(),
  ),
  valorFipe: z.preprocess(emptyToNull, z.coerce.number().min(0).nullable()),
  status: z.enum(veiculoStatusValues as [string, ...string[]]),
  dataAquisicao: z.preprocess(emptyToNull, z.string().nullable()),
  vendedor: z.preprocess(emptyToNull, z.string().nullable()),
  propria: z.preprocess((v) => v !== "nao", z.boolean()),
  donoId: z.preprocess(emptyToNull, z.string().nullable()),
  removerCrlv: z.preprocess((v) => v === "on", z.boolean()),
  pixChave: z.preprocess(emptyToNull, z.string().trim().max(77).nullable()),
  pixTitular: z.preprocess(emptyToNull, z.string().trim().max(60).nullable()),
});

/** Arquivo opcional de um campo do formulário (validado), ou null se vazio. */
function arquivoDe(formData: FormData, campo: string, soImagem = false): File | null | string {
  const f = formData.get(campo);
  if (!(f instanceof File) || f.size === 0) return null;
  if (f.size > MAX_BYTES) return `"${f.name}" acima de 10 MB`;
  const tipos = soImagem ? TIPOS_OK.filter((t) => t.startsWith("image/")) : TIPOS_OK;
  if (f.type && !tipos.includes(f.type))
    return soImagem ? "A foto deve ser uma imagem" : "Documento deve ser imagem ou PDF";
  return f;
}

const nomeSeguro = (n: string) => n.replace(/[^\w.\-]+/g, "_").slice(-80);

export async function saveVeiculo(
  _prev: VeiculoFormState,
  formData: FormData,
): Promise<VeiculoFormState> {
  const usuario = await requirePermissao("frota", formData.get("id") ? "editar" : "criar");
  // O cadastro completo é da equipe; investidor usa a edição limitada.
  if (isInvestidor(usuario)) throw new SemPermissao();

  const parsed = veiculoSchema.safeParse(
    Object.fromEntries(formData.entries()),
  );
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }
  const d = parsed.data;

  const crlv = arquivoDe(formData, "crlv");
  const foto = arquivoDe(formData, "fotoModelo", true);
  if (typeof crlv === "string") return { error: crlv };
  if (typeof foto === "string") return { error: foto };
  let donoId: string | null = null;
  if (!d.propria) {
    if (!d.donoId) return { error: "Escolha o investidor dono da moto." };
    const dono = await prisma.investidor.findFirst({
      where: { id: d.donoId, locadoraId: usuario.locadoraId },
      select: { id: true },
    });
    if (!dono) return { error: "Investidor não encontrado." };
    donoId = dono.id;
  }
  const ckModelo = chaveModelo(d.marca, d.modelo);
  if (foto && !ckModelo) return { error: "Informe o modelo para enviar a foto do modelo." };

  const data = {
    tipo: d.tipo,
    placa: d.placa.toUpperCase(),
    renavam: d.renavam,
    chassi: d.chassi?.toUpperCase() ?? null,
    motor: d.motor?.toUpperCase() ?? null,
    marca: d.marca,
    modelo: d.modelo,
    cor: d.cor,
    ano: d.ano,
    kmAtual: d.kmAtual,
    valorCompra: d.valorCompra,
    valorFipe: d.valorFipe,
    status: d.status as never,
    dataAquisicao: d.dataAquisicao ? parseDateOnly(d.dataAquisicao) : null,
    vendedor: d.vendedor,
    propria: d.propria,
    donoId,
    // Nome e login do dono são preenchidos por sincronizarDonos (abaixo).
    ...(d.propria ? { proprietario: null, investidorId: null } : {}),
    // Conta própria só faz sentido para moto que não é da locadora.
    pixChave: d.propria || !d.pixChave ? null : normalizarChave(d.pixChave),
    pixTitular: d.propria ? null : d.pixTitular,
  };

  let veiculoId: string;
  let crlvAntigo: string | null = null;
  try {
    if (d.id) {
      // Garante que o veículo pertence à locadora do usuário.
      const atual = await prisma.veiculo.update({
        where: { id: d.id, locadoraId: usuario.locadoraId },
        data,
        select: { id: true, crlvChave: true },
      });
      veiculoId = atual.id;
      crlvAntigo = atual.crlvChave;
    } else {
      const novo = await prisma.veiculo.create({
        data: { ...data, locadoraId: usuario.locadoraId },
        select: { id: true },
      });
      veiculoId = novo.id;
    }
  } catch (e: unknown) {
    if (
      typeof e === "object" &&
      e !== null &&
      "code" in e &&
      (e as { code?: string }).code === "P2002"
    ) {
      return { error: "Já existe um veículo com essa placa." };
    }
    throw e;
  }

  // Contratos que a moto pode usar (só modelos da própria locadora).
  const modeloIds = formData.getAll("modeloIds").map(String).filter(Boolean);
  const validos = modeloIds.length
    ? await prisma.modeloContrato.findMany({
        where: { id: { in: modeloIds }, locadoraId: usuario.locadoraId },
        select: { id: true },
      })
    : [];
  await prisma.veiculo.update({
    where: { id: veiculoId },
    data: { modelosContrato: { set: validos.map((m) => ({ id: m.id })) } },
  });

  // Documento da moto (CRLV): substitui o anterior, ou remove.
  if (crlv || (d.removerCrlv && crlvAntigo)) {
    let chave: string | null = null;
    if (crlv) {
      chave = `veiculos/${veiculoId}/crlv-${crypto.randomUUID()}-${nomeSeguro(crlv.name)}`;
      await uploadObject(chave, Buffer.from(await crlv.arrayBuffer()), crlv.type || undefined);
    }
    await prisma.veiculo.update({
      where: { id: veiculoId },
      data: { crlvChave: chave, crlvNome: crlv ? crlv.name : null },
    });
    if (crlvAntigo) await deleteObject(crlvAntigo).catch(() => {});
  }

  // Foto do modelo: vale para todas as motos com a mesma marca/modelo.
  if (foto && ckModelo) {
    const chave = `modelos/${usuario.locadoraId}/${crypto.randomUUID()}-${nomeSeguro(foto.name)}`;
    await uploadObject(chave, Buffer.from(await foto.arrayBuffer()), foto.type || undefined);
    const antiga = await prisma.fotoModelo.findUnique({
      where: { locadoraId_chaveModelo: { locadoraId: usuario.locadoraId, chaveModelo: ckModelo } },
      select: { chave: true },
    });
    await prisma.fotoModelo.upsert({
      where: { locadoraId_chaveModelo: { locadoraId: usuario.locadoraId, chaveModelo: ckModelo } },
      create: { locadoraId: usuario.locadoraId, chaveModelo: ckModelo, marca: d.marca, modelo: d.modelo!, chave },
      update: { chave, marca: d.marca, modelo: d.modelo! },
    });
    if (antiga) await deleteObject(antiga.chave).catch(() => {});
  }

  await sincronizarDonos(usuario.locadoraId);
  revalidatePath("/frota");
  revalidatePath(`/frota/${veiculoId}`);
  revalidatePath("/investidores");
  return { ok: true };
}

export async function deleteVeiculo(id: string) {
  const usuario = await requirePermissao("frota", "excluir");
  if (isInvestidor(usuario)) throw new SemPermissao();
  await prisma.veiculo.delete({
    where: { id, locadoraId: usuario.locadoraId },
  });
  revalidatePath("/frota");
}

// ===== Ações permitidas ao investidor (escopadas à moto dele) =====

/** Moto que o usuário pode editar: precisa de "editar" na Frota; investidor só a dele. */
async function veiculoEditavel(veiculoId: string, usuario: Awaited<ReturnType<typeof requireUser>>) {
  if (!pode(usuario, "frota", "editar")) return null;
  return prisma.veiculo.findFirst({
    where: { id: veiculoId, locadoraId: usuario.locadoraId, ...veiculoWhere(usuario) },
    select: { id: true },
  });
}

const limitadoSchema = z.object({
  id: z.string().min(1),
  valorFipe: z.preprocess(emptyToNull, z.coerce.number().min(0).nullable()),
  kmAtual: z.preprocess(emptyToNull, z.coerce.number().int().min(0).nullable()),
  observacoes: z.preprocess(emptyToNull, z.string().nullable()),
});

/** Edição limitada da moto (FIPE, km, observações) — usada por investidor e staff. */
export async function updateVeiculoLimitado(
  _prev: VeiculoFormState,
  formData: FormData,
): Promise<VeiculoFormState> {
  const usuario = await requireUser();
  const parsed = limitadoSchema.safeParse(
    Object.fromEntries(formData.entries()),
  );
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }
  const d = parsed.data;

  const permitido = await veiculoEditavel(d.id, usuario);
  if (!permitido) return { error: "Sem permissão para editar este veículo." };

  await prisma.veiculo.update({
    where: { id: d.id },
    data: {
      valorFipe: d.valorFipe,
      kmAtual: d.kmAtual,
      observacoes: d.observacoes,
    },
  });

  revalidatePath("/frota");
  revalidatePath(`/frota/${d.id}`);
  return { ok: true };
}

const MAX_BYTES = 10 * 1024 * 1024;
const TIPOS_OK = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "application/pdf",
];

/** Upload de documento da moto (nota fiscal, seguro, etc.). */
export async function uploadDocumentoVeiculo(
  formData: FormData,
): Promise<{ error?: string } | void> {
  const usuario = await requireUser();
  const veiculoId = String(formData.get("veiculoId") ?? "");
  const arquivo = formData.get("arquivo");

  const permitido = await veiculoEditavel(veiculoId, usuario);
  if (!permitido) return { error: "Sem permissão" };

  if (!(arquivo instanceof File) || arquivo.size === 0)
    return { error: "Selecione um arquivo" };
  if (arquivo.size > MAX_BYTES) return { error: "Arquivo acima de 10 MB" };
  if (arquivo.type && !TIPOS_OK.includes(arquivo.type))
    return { error: "Tipo não permitido (use imagem ou PDF)" };

  const safeName = arquivo.name.replace(/[^\w.\-]+/g, "_").slice(-80);
  const chave = `veiculos/${veiculoId}/${crypto.randomUUID()}-${safeName}`;
  await uploadObject(chave, Buffer.from(await arquivo.arrayBuffer()), arquivo.type || undefined);
  await prisma.documentoVeiculo.create({
    data: { veiculoId, nome: arquivo.name, chave },
  });

  revalidatePath(`/frota/${veiculoId}`);
}

/** Remove documento da moto. */
export async function deleteDocumentoVeiculo(id: string) {
  const usuario = await requirePermissao("frota", "editar");
  const doc = await prisma.documentoVeiculo.findFirst({
    where: { id, veiculo: { locadoraId: usuario.locadoraId, ...veiculoWhere(usuario) } },
    select: { id: true, chave: true, veiculoId: true },
  });
  if (!doc) return;
  try {
    await deleteObject(doc.chave);
  } catch {
    // ignora falha no storage
  }
  await prisma.documentoVeiculo.delete({ where: { id: doc.id } });
  revalidatePath(`/frota/${doc.veiculoId}`);
}

/** Mostra/esconde um documento da moto no portal do locatário. */
export async function compartilharDocumentoVeiculo(id: string, compartilhado: boolean) {
  const usuario = await requirePermissao("frota", "editar");
  const doc = await prisma.documentoVeiculo.findFirst({
    where: { id, veiculo: { locadoraId: usuario.locadoraId, ...veiculoWhere(usuario) } },
    select: { id: true, veiculoId: true },
  });
  if (!doc) return;
  await prisma.documentoVeiculo.update({ where: { id: doc.id }, data: { compartilhado } });
  revalidatePath(`/frota/${doc.veiculoId}`);
}
