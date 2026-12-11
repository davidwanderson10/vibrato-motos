// Link público de pagamento de um aluguel (/pagar/<token>), sem login.
// O token leva a locação e o vencimento, assinados com HMAC para não ser forjado.

import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

function assinar(payload: string): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET não configurado no ambiente.");
  return createHmac("sha256", `${secret}:link-pagamento`).update(payload).digest("base64url").slice(0, 16);
}

/** dia = aaaa-mm-dd do aluguel, ou null para cobrar só os encargos em aberto. */
export function tokenPagamento(locacaoId: string, dia: string | null): string {
  const payload = `${locacaoId}.${dia ? dia.replace(/-/g, "") : "x"}`;
  return `${payload}.${assinar(payload)}`;
}

export function lerTokenPagamento(token: string): { locacaoId: string; dia: string | null } | null {
  const partes = token.split(".");
  if (partes.length !== 3) return null;
  const [locacaoId, d, sig] = partes;
  const esperado = Buffer.from(assinar(`${locacaoId}.${d}`));
  const recebido = Buffer.from(sig);
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) return null;
  if (d === "x") return { locacaoId, dia: null };
  if (!/^\d{8}$/.test(d)) return null;
  return { locacaoId, dia: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` };
}

/** Parte secreta da URL do webhook do Inter (o aviso só é aceito nessa URL). */
export function segredoWebhook(): string {
  return assinar("webhook-inter");
}
