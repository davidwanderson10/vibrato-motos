"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requirePermissao } from "@/lib/auth";
import { sincronizarDonos } from "@/lib/investidores";

export type InvestidorFormState = { ok?: boolean; error?: string; id?: string } | undefined;

const vazio = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

const schema = z.object({
  id: z.string().optional(),
  nome: z.string().trim().min(2, "Informe o nome do investidor"),
  cpfCnpj: z.preprocess(vazio, z.string().trim().nullable()),
  telefone: z.preprocess(vazio, z.string().trim().nullable()),
  email: z.preprocess(vazio, z.string().trim().email("E-mail inválido").nullable()),
  observacoes: z.preprocess(vazio, z.string().trim().nullable()),
  ativo: z.preprocess((v) => v !== "nao", z.boolean()),
});

function revalidar() {
  revalidatePath("/investidores");
  revalidatePath("/frota");
}

/** Já existe outro investidor com o mesmo nome (ignorando maiúsculas e espaços)? */
async function nomeEmUso(locadoraId: string, nome: string, exceto?: string) {
  const achado = await prisma.investidor.findFirst({
    where: {
      locadoraId,
      nome: { equals: nome.trim().replace(/\s+/g, " "), mode: "insensitive" },
      ...(exceto ? { id: { not: exceto } } : {}),
    },
    select: { id: true },
  });
  return !!achado;
}

export async function saveInvestidor(_prev: InvestidorFormState, formData: FormData): Promise<InvestidorFormState> {
  const id = (formData.get("id") as string) || undefined;
  const usuario = await requirePermissao("investidores", id ? "editar" : "criar");
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  const d = parsed.data;
  const nome = d.nome.replace(/\s+/g, " ");
  if (await nomeEmUso(usuario.locadoraId, nome, id)) return { error: "Já existe um investidor com esse nome." };

  const dados = { nome, cpfCnpj: d.cpfCnpj, telefone: d.telefone, email: d.email, observacoes: d.observacoes, ativo: d.ativo };
  let salvoId = id;
  if (id) {
    const r = await prisma.investidor.updateMany({ where: { id, locadoraId: usuario.locadoraId }, data: dados });
    if (!r.count) return { error: "Investidor não encontrado." };
  } else {
    salvoId = (await prisma.investidor.create({ data: { locadoraId: usuario.locadoraId, ...dados } })).id;
  }
  await sincronizarDonos(usuario.locadoraId);
  revalidar();
  return { ok: true, id: salvoId };
}

/** Cadastro rápido pelo formulário da moto (só o nome). */
export async function criarInvestidorRapido(nome: string): Promise<{ id?: string; nome?: string; error?: string }> {
  const usuario = await requirePermissao("investidores", "criar");
  const limpo = nome.trim().replace(/\s+/g, " ");
  if (limpo.length < 2) return { error: "Informe o nome do investidor" };
  if (await nomeEmUso(usuario.locadoraId, limpo)) return { error: "Já existe um investidor com esse nome. Escolha na lista." };
  const inv = await prisma.investidor.create({ data: { locadoraId: usuario.locadoraId, nome: limpo } });
  revalidatePath("/investidores");
  return { id: inv.id, nome: inv.nome };
}

export async function deleteInvestidor(id: string): Promise<{ error?: string }> {
  const usuario = await requirePermissao("investidores", "excluir");
  const motos = await prisma.veiculo.count({ where: { donoId: id, locadoraId: usuario.locadoraId } });
  if (motos) return { error: `Este investidor tem ${motos} moto(s). Troque o dono delas ou junte com outro investidor antes.` };
  await prisma.investidor.deleteMany({ where: { id, locadoraId: usuario.locadoraId } });
  revalidar();
  return {};
}

/** Junta dois cadastros do mesmo investidor: as motos (e o login, se houver) passam para o destino. */
export async function juntarInvestidores(origemId: string, destinoId: string): Promise<{ error?: string }> {
  const usuario = await requirePermissao("investidores", "excluir");
  if (origemId === destinoId) return { error: "Escolha outro investidor." };
  const [origem, destino] = await Promise.all([
    prisma.investidor.findFirst({ where: { id: origemId, locadoraId: usuario.locadoraId } }),
    prisma.investidor.findFirst({ where: { id: destinoId, locadoraId: usuario.locadoraId } }),
  ]);
  if (!origem || !destino) return { error: "Investidor não encontrado." };
  if (origem.usuarioId && destino.usuarioId) {
    return { error: "Os dois têm login no app. Tire o login de um deles em Usuários antes de juntar." };
  }
  await prisma.$transaction(async (tx) => {
    await tx.veiculo.updateMany({ where: { donoId: origem.id }, data: { donoId: destino.id } });
    await tx.investidor.delete({ where: { id: origem.id } });
    await tx.investidor.update({
      where: { id: destino.id },
      data: {
        usuarioId: destino.usuarioId ?? origem.usuarioId,
        cpfCnpj: destino.cpfCnpj ?? origem.cpfCnpj,
        telefone: destino.telefone ?? origem.telefone,
        email: destino.email ?? origem.email,
        observacoes: [destino.observacoes, origem.observacoes].filter(Boolean).join("\n") || null,
      },
    });
  });
  await sincronizarDonos(usuario.locadoraId);
  revalidar();
  return {};
}
