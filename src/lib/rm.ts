// Cliente da API v3 da RM Rastreamento (plataforma Rastrosystem).
// Documentação: https://rm.rastrosystem.com.br/api/v3/docs/
//
// Várias contas: cada par RM_USUARIO_n / RM_SENHA_n (n = 1, 2, ...) é uma conta da RM
// (ex.: 1 = motos da locadora, 2 = motos de investidores). A integração só LÊ dados:
// nunca chama comandos (bloqueio de motor etc.).

import "server-only";

const BASE = (process.env.RM_BASE_URL || "https://rm.rastrosystem.com.br/api/v3").replace(/\/+$/, "");
const MAX_CONTAS = 9;

export interface ContaRM {
  numero: number;
  nome: string; // RM_NOME_n ou "Conta n"
  usuario: string;
  senha: string;
}

/** Contas configuradas nas variáveis de ambiente. */
export function contasRM(): ContaRM[] {
  const out: ContaRM[] = [];
  for (let n = 1; n <= MAX_CONTAS; n++) {
    const usuario = process.env[`RM_USUARIO_${n}`]?.trim();
    const senha = process.env[`RM_SENHA_${n}`];
    if (usuario && senha) out.push({ numero: n, nome: process.env[`RM_NOME_${n}`]?.trim() || `Conta ${n}`, usuario, senha });
  }
  // Aceita também RM_USUARIO/RM_SENHA sem número como conta 1.
  if (!out.some((c) => c.numero === 1) && process.env.RM_USUARIO?.trim() && process.env.RM_SENHA) {
    out.unshift({
      numero: 1,
      nome: process.env.RM_NOME?.trim() || "Conta 1",
      usuario: process.env.RM_USUARIO.trim(),
      senha: process.env.RM_SENHA,
    });
  }
  return out;
}

export class ErroRM extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = "ErroRM";
  }
}

// ---------------------------------------------------------------------------
// Autenticação (JWT): POST /auth/token/ com usuário e senha; renovação pelo refresh.
// Os tokens ficam só na memória do servidor (nada é gravado no banco).
// ---------------------------------------------------------------------------

interface Tokens {
  usuario: string;
  access: string;
  refresh: string | null;
  expira: number; // ms
}
const cache = new Map<number, Tokens>();
const MARGEM_MS = 2 * 60 * 1000; // renova 2 min antes de vencer

async function lerJson(r: Response): Promise<Record<string, unknown> | null> {
  try {
    return (await r.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function msgErro(j: Record<string, unknown> | null, status: number): string {
  const m = (j?.error ?? j?.msg ?? j?.detail) as string | undefined;
  if (status === 402) return m || "Plataforma da RM bloqueada (inadimplência). Fale com a central da RM.";
  if (status === 429) return "Limite de requisições da RM excedido. Tente de novo em instantes.";
  return m ? `${m} (HTTP ${status})` : `HTTP ${status}`;
}

async function pedirToken(corpo: Record<string, string>): Promise<{ access: string; refresh: string | null; expira: number }> {
  const r = await fetch(`${BASE}/auth/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(corpo),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const j = await lerJson(r);
  if (!r.ok || typeof j?.access_token !== "string") throw new ErroRM(`Login na RM: ${msgErro(j, r.status)}`, r.status);
  const exp = typeof j.expires_in === "string" ? Date.parse(j.expires_in) : NaN;
  return {
    access: j.access_token,
    refresh: typeof j.refresh_token === "string" ? j.refresh_token : null,
    // Sem data de expiração legível, considera 50 minutos.
    expira: Number.isFinite(exp) ? exp : Date.now() + 50 * 60 * 1000,
  };
}

async function token(conta: ContaRM, forcarLogin = false): Promise<string> {
  const t = cache.get(conta.numero);
  if (!forcarLogin && t && t.usuario === conta.usuario && t.expira - MARGEM_MS > Date.now()) return t.access;

  // Tenta renovar pelo refresh_token antes de refazer o login.
  if (!forcarLogin && t?.refresh && t.usuario === conta.usuario) {
    try {
      const n = await pedirToken({ grant_type: "refresh_token", auth_token: t.access, refresh_token: t.refresh });
      cache.set(conta.numero, { usuario: conta.usuario, ...n, refresh: n.refresh ?? t.refresh });
      return n.access;
    } catch {
      // cai no login por usuário e senha
    }
  }
  const n = await pedirToken({ grant_type: "password", username: conta.usuario, password: conta.senha });
  cache.set(conta.numero, { usuario: conta.usuario, ...n });
  return n.access;
}

/** GET autenticado. Em 401, refaz o login uma vez. Em 429, espera o Retry-After uma vez. */
export async function rmGet<T>(conta: ContaRM, caminho: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
  const url = `${BASE}${caminho}${qs.size ? `?${qs}` : ""}`;

  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const r = await fetch(url, {
      headers: { Authorization: `Bearer ${await token(conta)}`, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });
    if (r.ok) return (await r.json()) as T;
    if (r.status === 401 && tentativa === 0) {
      cache.delete(conta.numero); // força novo login
      continue;
    }
    if (r.status === 429 && tentativa < 2) {
      const s = Math.min(Number(r.headers.get("retry-after")) || 5, 20);
      await new Promise((ok) => setTimeout(ok, s * 1000));
      continue;
    }
    throw new ErroRM(`RM ${caminho}: ${msgErro(await lerJson(r), r.status)}`, r.status);
  }
  throw new ErroRM(`RM ${caminho}: sem resposta`);
}

// ---------------------------------------------------------------------------
// Recursos usados
// ---------------------------------------------------------------------------

export interface PosicaoRM {
  latitude: number;
  longitude: number;
  endereco?: string | null;
  data?: string | null; // horário do aparelho, no fuso da conta (Fortaleza)
  velocidade?: number | null;
  curso?: number | null;
  ignicao?: boolean;
  valida?: boolean;
}

export interface VeiculoRM {
  id: number;
  placa: string | null;
  marca?: string | null;
  modelo?: string | null;
  status?: number; // 0 inativo, 1 ativo, 2 inadimplente
  equipamento?: { id: number; imei?: string; attributes?: Record<string, unknown> } | null;
  posicao?: PosicaoRM | null;
  odometro?: number | null; // km
  [k: string]: unknown;
}

/** Todas as motos que a conta enxerga (paginado de 200 em 200). */
export async function listarVeiculosRM(conta: ContaRM): Promise<VeiculoRM[]> {
  const out: VeiculoRM[] = [];
  const limit = 200;
  for (let offset = 0; offset < 5000; offset += limit) {
    const pag = await rmGet<VeiculoRM[] | { results?: VeiculoRM[] }>(conta, "/veiculos/", { limit, offset });
    const itens = Array.isArray(pag) ? pag : (pag.results ?? []);
    out.push(...itens);
    if (itens.length < limit) break;
  }
  return out;
}

/** Placa só com letras e números, maiúscula (ABC-1D23 → ABC1D23). */
export function placaNormal(p: string | null | undefined): string {
  return (p ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Datas da RM vêm sem fuso, no horário da conta (Fortaleza, UTC-3, sem horário de
 * verão). Se vier com fuso (Z ou ±hh:mm), respeita.
 */
export function dataRM(s: string | null | undefined): Date | null {
  if (!s) return null;
  const t = s.trim().replace(" ", "T");
  const br = /^(\d{2})\/(\d{2})\/(\d{4})[T ](\d{2}:\d{2}(?::\d{2})?)/.exec(s.trim());
  const iso = br ? `${br[3]}-${br[2]}-${br[1]}T${br[4]}` : t;
  const comFuso = /([zZ]|[+-]\d{2}:?\d{2})$/.test(iso);
  const d = new Date(comFuso ? iso : `${iso}-03:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

// ---------------------------------------------------------------------------
// Histórico de rotas (percurso + paradas) — sob demanda, na tela da moto.
// ---------------------------------------------------------------------------

/** Date → "AAAA-MM-DD HH:MM:SS" no horário de Fortaleza (formato da RM). */
export function fmtRM(d: Date): string {
  return new Date(d.getTime() - 3 * 36e5).toISOString().slice(0, 19).replace("T", " ");
}

export interface HistoricoRM {
  historico?: Record<string, unknown>[];
  resumo?: Record<string, unknown>;
  [k: string]: unknown;
}

/** Percurso no período (máx. 7 dias em "completo", 32 em "paradas"). */
export async function historicoRotasRM(
  conta: ContaRM,
  rmVeiculoId: number,
  inicio: Date,
  fim: Date,
  tipo: "completo" | "paradas" = "completo",
): Promise<HistoricoRM> {
  return rmGet<HistoricoRM>(conta, `/veiculos/${rmVeiculoId}/historico-rotas/`, {
    data_inicio: fmtRM(inicio),
    data_fim: fmtRM(fim),
    tipo,
  });
}
