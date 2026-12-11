"use server";

import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import {
  BLOQUEIO_MIN,
  MAX_FALHAS,
  criarSessaoPortal,
  encerrarSessaoPortal,
  getClientePortal,
  locacaoAtiva,
  soDigitos,
  validarSenhaPortal,
  versaoSenha,
} from "@/lib/portal";

export type PortalFormState = { error?: string } | undefined;

const ERRO_LOGIN = "CPF ou senha incorretos.";

export async function loginPortal(_prev: PortalFormState, formData: FormData): Promise<PortalFormState> {
  const cpf = soDigitos(String(formData.get("cpf") ?? ""));
  const senha = String(formData.get("senha") ?? "");
  if (cpf.length !== 11) return { error: "Informe o CPF com 11 números." };
  if (!senha) return { error: "Informe a senha." };

  // O CPF pode estar gravado com ou sem pontuação.
  const ids = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM cliente WHERE regexp_replace(coalesce(cpf, ''), '\\D', '', 'g') = ${cpf}`;
  if (ids.length === 0) return { error: ERRO_LOGIN };

  const clientes = await prisma.cliente.findMany({
    where: { id: { in: ids.map((i) => i.id) } },
    select: { id: true, portalSenhaHash: true, portalFalhas: true, portalBloqueadoAte: true },
  });

  const agora = new Date();
  let semLocacao = false;
  let bloqueado = false;
  for (const c of clientes) {
    if (c.portalBloqueadoAte && c.portalBloqueadoAte > agora) {
      bloqueado = true;
      continue;
    }
    const ok = c.portalSenhaHash
      ? await bcrypt.compare(senha, c.portalSenhaHash)
      : soDigitos(senha) === cpf && /^[\d.\-\s]+$/.test(senha);
    if (!ok) {
      const falhas = c.portalFalhas + 1;
      await prisma.cliente.update({
        where: { id: c.id },
        data:
          falhas >= MAX_FALHAS
            ? { portalFalhas: 0, portalBloqueadoAte: new Date(agora.getTime() + BLOQUEIO_MIN * 60_000) }
            : { portalFalhas: falhas },
      });
      continue;
    }
    if (!(await locacaoAtiva(c.id))) {
      semLocacao = true;
      continue;
    }
    await prisma.cliente.update({
      where: { id: c.id },
      data: { portalFalhas: 0, portalBloqueadoAte: null, portalUltimoAcesso: agora },
    });
    await criarSessaoPortal(c.id, versaoSenha(c.portalSenhaHash));
    redirect("/portal");
  }

  if (semLocacao) return { error: "Seu acesso ao portal não está ativo. Fale com a locadora." };
  if (bloqueado)
    return { error: `Muitas tentativas erradas. Tente de novo em ${BLOQUEIO_MIN} minutos.` };
  return { error: ERRO_LOGIN };
}

export async function trocarSenhaPortal(_prev: PortalFormState, formData: FormData): Promise<PortalFormState> {
  const c = await getClientePortal();
  if (!c) redirect("/portal/login");

  const senha = String(formData.get("senha") ?? "");
  const confirmar = String(formData.get("confirmar") ?? "");
  const erro = validarSenhaPortal(senha, c.cpf ?? "");
  if (erro) return { error: erro };
  if (senha !== confirmar) return { error: "As senhas não conferem." };
  if (!c.portalAceiteEm && formData.get("aceite") !== "on")
    return { error: "Para continuar, aceite os termos de uso." };

  const hash = await bcrypt.hash(senha, 10);
  await prisma.cliente.update({
    where: { id: c.id },
    data: {
      portalSenhaHash: hash,
      portalTrocarSenha: false,
      portalAceiteEm: c.portalAceiteEm ?? new Date(),
    },
  });
  await criarSessaoPortal(c.id, versaoSenha(hash));
  redirect("/portal");
}

export async function sairPortal() {
  await encerrarSessaoPortal();
  redirect("/portal/login");
}
