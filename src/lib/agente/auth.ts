import "server-only";
import { prisma } from "@/lib/prisma";
import type { Usuario, Locadora } from "@/generated/prisma/client";

export type UsuarioComLocadora = Usuario & { locadora: Locadora };

/**
 * Autentica uma requisição do agente MCP pelo header Authorization: Bearer <token>.
 *
 * O token vive em `process.env.MCP_TOKEN`. O usuário que o agente "atua como" é
 * identificado por `process.env.MCP_USER_EMAIL` (por padrão, o admin principal).
 *
 * Retorna o usuário ou lança um erro com status (401 ou 500) para o handler.
 */
export async function authenticateAgent(req: Request): Promise<UsuarioComLocadora> {
  const token = (req.headers.get("authorization") ?? "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  const expected = process.env.MCP_TOKEN;
  if (!expected) {
    const err: Error & { status?: number } = new Error("MCP_TOKEN não configurado no servidor");
    err.status = 500;
    throw err;
  }
  if (!token || token !== expected) {
    const err: Error & { status?: number } = new Error("Token inválido");
    err.status = 401;
    throw err;
  }
  const email = process.env.MCP_USER_EMAIL;
  if (!email) {
    const err: Error & { status?: number } = new Error("MCP_USER_EMAIL não configurado no servidor");
    err.status = 500;
    throw err;
  }
  const usuario = await prisma.usuario.findFirst({
    where: { email: email.toLowerCase(), ativo: true },
    include: { locadora: true },
  });
  if (!usuario) {
    const err: Error & { status?: number } = new Error(`Usuário ${email} não existe ou está inativo`);
    err.status = 401;
    throw err;
  }
  return usuario;
}
