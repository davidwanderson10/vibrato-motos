"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { normalizarAcessos } from "@/lib/permissoes";
import { sincronizarDonos } from "@/lib/investidores";

export type UsuarioFormState = { ok?: boolean; error?: string } | undefined;

const CARGOS = ["admin", "socio", "diretor", "gerente", "operador", "investidor"];

const schema = z.object({
  id: z.string().optional(),
  nome: z.string().trim().min(1, "Informe o nome"),
  email: z.string().email("E-mail inválido"),
  senha: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().min(6, "A senha deve ter ao menos 6 caracteres").optional(),
  ),
  cargo: z.enum(CARGOS as [string, ...string[]]),
});

export async function saveUsuario(
  _prev: UsuarioFormState,
  formData: FormData,
): Promise<UsuarioFormState> {
  const admin = await requireUser();
  if (admin.cargo !== "admin") return { error: "Sem permissão" };

  const parsed = schema.safeParse({
    id: formData.get("id") || undefined,
    nome: formData.get("nome"),
    email: formData.get("email"),
    senha: formData.get("senha"),
    cargo: formData.get("cargo"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }
  const d = parsed.data;
  const email = d.email.toLowerCase().trim();
  const isInvestidor = d.cargo === "investidor";
  const isAdminCargo = d.cargo === "admin";

  // Não dá para tirar o próprio cargo de administrador (evita ficar sem acesso).
  if (d.id === admin.id && d.cargo !== "admin") return { error: "Você não pode mudar o seu próprio cargo." };

  // Acesso: admin tudo; investidor sempre pela lista; equipe escolhe total ou lista.
  const acessoPersonalizado = isAdminCargo ? false : isInvestidor || formData.get("acessoPersonalizado") === "sim";
  const acessos = acessoPersonalizado ? normalizarAcessos(formData.getAll("acessos").map(String), isInvestidor) : [];
  // Campo antigo (telas do investidor), mantido em dia por compatibilidade.
  const permissoes = isInvestidor ? acessos.filter((a) => a.endsWith(":ver")).map((a) => a.split(":")[0]) : [];

  // Investidor: qual cadastro de investidor é dele.
  const investidorId = isInvestidor ? String(formData.get("investidorId") ?? "") : "";
  if (isInvestidor) {
    if (!investidorId) return { error: "Escolha de qual investidor é este login." };
    const inv = await prisma.investidor.findFirst({
      where: { id: investidorId, locadoraId: admin.locadoraId },
      select: { usuarioId: true },
    });
    if (!inv) return { error: "Investidor não encontrado." };
    if (inv.usuarioId && inv.usuarioId !== d.id) return { error: "Este investidor já tem outro login." };
  }

  // E-mail único
  const jaExiste = await prisma.usuario.findFirst({
    where: { email, ...(d.id ? { id: { not: d.id } } : {}) },
    select: { id: true },
  });
  if (jaExiste) return { error: "Já existe um usuário com esse e-mail" };

  let usuarioId = d.id;
  const dadosAcesso = { cargo: d.cargo as never, permissoes, acessos, acessoPersonalizado };

  if (d.id) {
    const data: Record<string, unknown> = { nome: d.nome, email, ...dadosAcesso };
    if (d.senha) data.senhaHash = await bcrypt.hash(d.senha, 10);
    await prisma.usuario.update({
      where: { id: d.id, locadoraId: admin.locadoraId },
      data,
    });
  } else {
    if (!d.senha) return { error: "Informe uma senha inicial" };
    const novo = await prisma.usuario.create({
      data: {
        locadoraId: admin.locadoraId,
        nome: d.nome,
        email,
        senhaHash: await bcrypt.hash(d.senha, 10),
        ...dadosAcesso,
      },
    });
    usuarioId = novo.id;
  }

  // Liga o login ao cadastro do investidor (e desliga de qualquer outro).
  await prisma.investidor.updateMany({
    where: { locadoraId: admin.locadoraId, usuarioId, ...(investidorId ? { id: { not: investidorId } } : {}) },
    data: { usuarioId: null },
  });
  if (investidorId) {
    await prisma.investidor.update({ where: { id: investidorId }, data: { usuarioId } });
  }
  await sincronizarDonos(admin.locadoraId);

  revalidatePath("/usuarios");
  revalidatePath("/frota");
  revalidatePath("/investidores");
  return { ok: true };
}

export async function toggleUsuarioAtivo(id: string, ativo: boolean) {
  const admin = await requireUser();
  if (admin.cargo !== "admin") return;
  if (id === admin.id) return; // não desativa a si mesmo
  await prisma.usuario.updateMany({
    where: { id, locadoraId: admin.locadoraId },
    data: { ativo },
  });
  revalidatePath("/usuarios");
}
