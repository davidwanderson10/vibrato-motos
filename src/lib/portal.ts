import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { prisma } from "@/lib/prisma";

/**
 * Portal do locatário: sessão separada da equipe (cookie próprio), login pelo CPF.
 * Acesso só enquanto o cliente tiver locação ativa.
 */

const COOKIE = "vibrato_portal";
const MAX_AGE = 60 * 60 * 24 * 30; // 30 dias

export const MAX_FALHAS = 5;
export const BLOQUEIO_MIN = 15;

function segredo(): Uint8Array {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET não configurado no ambiente.");
  // Deriva uma chave diferente da sessão da equipe: um token não vale no outro.
  return new TextEncoder().encode(`portal:${s}`);
}

export const soDigitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");

/** Senha do portal: 6+ caracteres, com letras e números, diferente do CPF. */
export function validarSenhaPortal(senha: string, cpf: string): string | null {
  if (senha.length < 6) return "A senha deve ter pelo menos 6 caracteres.";
  if (!/[A-Za-z]/.test(senha) || !/\d/.test(senha))
    return "A senha deve ter letras e números.";
  if (soDigitos(senha) === soDigitos(cpf) && soDigitos(cpf).length > 0)
    return "A senha não pode ser o seu CPF.";
  return null;
}

export async function criarSessaoPortal(clienteId: string, versao: string) {
  const token = await new SignJWT({ clienteId, v: versao })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(segredo());
  const store = await cookies();
  store.set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function encerrarSessaoPortal() {
  const store = await cookies();
  store.delete(COOKIE);
}

/**
 * Versão da senha gravada no token: quando a senha muda (troca ou reset pela
 * locadora), sessões antigas deixam de valer.
 */
export function versaoSenha(hash: string | null): string {
  return hash ? hash.slice(-12) : "cpf";
}

async function lerSessao(): Promise<{ clienteId: string; v: string } | null> {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, segredo());
    if (typeof payload.clienteId === "string" && typeof payload.v === "string")
      return { clienteId: payload.clienteId, v: payload.v };
  } catch {
    // token inválido/expirado
  }
  return null;
}

/** Locação ativa mais recente do cliente (é ela que o portal mostra). */
export function locacaoAtiva(clienteId: string) {
  return prisma.locacao.findFirst({
    where: { clienteId, status: "ativa" },
    orderBy: { dataInicio: "desc" },
    select: { id: true },
  });
}

/** Cliente logado no portal com locação ativa, ou null. Memoizado por request. */
export const getClientePortal = cache(async () => {
  const s = await lerSessao();
  if (!s) return null;
  const cliente = await prisma.cliente.findUnique({
    where: { id: s.clienteId },
    select: {
      id: true,
      locadoraId: true,
      nome: true,
      cpf: true,
      portalSenhaHash: true,
      portalTrocarSenha: true,
      portalAceiteEm: true,
    },
  });
  if (!cliente || versaoSenha(cliente.portalSenhaHash) !== s.v) return null;
  const loc = await locacaoAtiva(cliente.id);
  if (!loc) return null;
  return { ...cliente, locacaoId: loc.id };
});

/** Exige locatário logado; com `permitirTroca`, não força a troca de senha. */
export async function requireClientePortal(permitirTroca = false) {
  const c = await getClientePortal();
  if (!c) redirect("/portal/login");
  if (!permitirTroca && (c.portalTrocarSenha || !c.portalAceiteEm)) redirect("/portal/trocar-senha");
  return c;
}
