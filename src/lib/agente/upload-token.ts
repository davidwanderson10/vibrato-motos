import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Token assinado (HMAC-SHA256) usado para autorizar o upload de um comprovante
 * de manutenção via link. Não precisa de tabela: carrega manutencaoId + locadoraId
 * + expiraEm no próprio token.
 *
 * Formato: base64url(payload) + "." + base64url(assinatura)
 */

function b64u(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64uDecode(s: string): Buffer {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

function segredo(): string {
  const s = process.env.MCP_TOKEN ?? process.env.SESSION_SECRET;
  if (!s) throw new Error("MCP_TOKEN/SESSION_SECRET ausente");
  return s;
}

export type EscopoUpload = "manutencao" | "veiculo";

export interface PayloadUpload {
  escopo?: EscopoUpload; // default: manutencao (compat com tokens antigos)
  manutencaoId?: string;
  veiculoId?: string;
  locadoraId: string;
  expiraEm: number; // epoch ms
}

export function gerarTokenUpload(p: PayloadUpload): string {
  const corpo = b64u(Buffer.from(JSON.stringify(p)));
  const sig = b64u(createHmac("sha256", segredo()).update(corpo).digest());
  return `${corpo}.${sig}`;
}

export function validarTokenUpload(token: string): PayloadUpload | null {
  const [corpo, sig] = token.split(".");
  if (!corpo || !sig) return null;
  const esperada = b64u(createHmac("sha256", segredo()).update(corpo).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(esperada);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(b64uDecode(corpo).toString()) as PayloadUpload;
    if (typeof p.locadoraId !== "string") return null;
    if (typeof p.expiraEm !== "number" || p.expiraEm < Date.now()) return null;
    const escopo = p.escopo ?? "manutencao";
    if (escopo === "manutencao" && typeof p.manutencaoId !== "string") return null;
    if (escopo === "veiculo" && typeof p.veiculoId !== "string") return null;
    return { ...p, escopo };
  } catch {
    return null;
  }
}
