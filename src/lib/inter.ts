// Cliente da API Pix do Banco Inter (PJ): OAuth2 client_credentials com mTLS.
// Credenciais só por variáveis de ambiente (nunca no banco nem no código):
//   INTER_CLIENT_ID, INTER_CLIENT_SECRET
//   INTER_CERT, INTER_KEY  → conteúdo do .crt e do .key (PEM, ou o PEM em base64)
//   INTER_CONTA_CORRENTE   → opcional (só se a integração tiver mais de uma conta)
//   INTER_AMBIENTE         → "producao" (padrão) ou "sandbox"
//   INTER_BASE_URL         → opcional, sobrescreve a URL (testes)

import "server-only";
import http from "node:http";
import https from "node:https";

const BASES = {
  producao: "https://cdpj.partners.bancointer.com.br",
  sandbox: "https://cdpj-sandbox.partners.uatinter.co",
};
const ESCOPOS = "cob.write cob.read pix.read webhook.read webhook.write";

function pem(valor: string | undefined): string | undefined {
  if (!valor) return undefined;
  const v = valor.trim();
  // Arquivos do Windows vêm com \r\n; "\n" literal quando colado numa linha só.
  if (v.includes("-----BEGIN")) return v.replace(/\\n/g, "\n").replace(/\r/g, "");
  try {
    const dec = Buffer.from(v, "base64").toString("utf8");
    return dec.includes("-----BEGIN") ? dec.replace(/\r/g, "") : undefined;
  } catch {
    return undefined;
  }
}

function config() {
  const ambiente = process.env.INTER_AMBIENTE === "sandbox" ? "sandbox" : "producao";
  return {
    clientId: process.env.INTER_CLIENT_ID,
    clientSecret: process.env.INTER_CLIENT_SECRET,
    cert: pem(process.env.INTER_CERT),
    key: pem(process.env.INTER_KEY),
    conta: process.env.INTER_CONTA_CORRENTE || undefined,
    ambiente,
    base: (process.env.INTER_BASE_URL || BASES[ambiente]).replace(/\/$/, ""),
  };
}

/** Quais variáveis faltam (vazio = integração configurada). */
export function interFaltando(): string[] {
  const c = config();
  const falta: string[] = [];
  if (!c.clientId) falta.push("INTER_CLIENT_ID");
  if (!c.clientSecret) falta.push("INTER_CLIENT_SECRET");
  if (!c.cert) falta.push("INTER_CERT");
  if (!c.key) falta.push("INTER_KEY");
  return falta;
}

export const interConfigurado = () => interFaltando().length === 0;
export const interAmbiente = () => config().ambiente;

export class ErroInter extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = "ErroInter";
  }
}

function requisicao(
  metodo: string,
  caminho: string,
  opts: { corpo?: string; tipo?: string; token?: string } = {},
): Promise<{ status: number; json: unknown }> {
  const c = config();
  const url = new URL(c.base + caminho);
  const headers: Record<string, string> = { Accept: "application/json" };
  if (opts.corpo != null) {
    headers["Content-Type"] = opts.tipo ?? "application/json";
    headers["Content-Length"] = String(Buffer.byteLength(opts.corpo));
  }
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (c.conta) headers["x-conta-corrente"] = c.conta;

  const mod = url.protocol === "http:" ? http : https;
  return new Promise((resolve, reject) => {
    const req = mod.request(
      url,
      {
        method: metodo,
        headers,
        timeout: 15000,
        ...(url.protocol === "https:" ? { cert: c.cert, key: c.key } : {}),
      },
      (res) => {
        const partes: Buffer[] = [];
        res.on("data", (b: Buffer) => partes.push(b));
        res.on("end", () => {
          const texto = Buffer.concat(partes).toString("utf8");
          let json: unknown = null;
          try {
            json = texto ? JSON.parse(texto) : null;
          } catch {
            json = { texto };
          }
          resolve({ status: res.statusCode ?? 0, json });
        });
      },
    );
    req.on("timeout", () => req.destroy(new ErroInter("Tempo esgotado falando com o Inter")));
    req.on("error", (e) => reject(e instanceof ErroInter ? e : new ErroInter(`Falha de conexão com o Inter: ${e.message}`)));
    if (opts.corpo != null) req.write(opts.corpo);
    req.end();
  });
}

const cacheToken = globalThis as unknown as { interToken?: { token: string; expira: number } };

async function token(): Promise<string> {
  const atual = cacheToken.interToken;
  if (atual && atual.expira > Date.now() + 60_000) return atual.token;
  const c = config();
  if (!interConfigurado()) throw new ErroInter(`Integração Inter não configurada (${interFaltando().join(", ")})`);
  const corpo = new URLSearchParams({
    client_id: c.clientId!,
    client_secret: c.clientSecret!,
    grant_type: "client_credentials",
    scope: ESCOPOS,
  }).toString();
  const r = await requisicao("POST", "/oauth/v2/token", { corpo, tipo: "application/x-www-form-urlencoded" });
  const j = r.json as { access_token?: string; expires_in?: number } | null;
  if (r.status !== 200 || !j?.access_token) {
    throw new ErroInter(`Inter recusou a autenticação (HTTP ${r.status}): ${detalhe(r.json)}`, r.status);
  }
  cacheToken.interToken = { token: j.access_token, expira: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return j.access_token;
}

function detalhe(j: unknown): string {
  if (!j || typeof j !== "object") return String(j ?? "");
  const o = j as Record<string, unknown>;
  const v = o.detail ?? o.title ?? o.message ?? o.error_description ?? o.error ?? o.texto;
  const viol = Array.isArray(o.violacoes)
    ? (o.violacoes as { razao?: string; propriedade?: string }[]).map((x) => `${x.propriedade}: ${x.razao}`).join("; ")
    : "";
  return [v, viol].filter(Boolean).join(" — ") || JSON.stringify(j).slice(0, 300);
}

async function api(metodo: string, caminho: string, corpo?: unknown) {
  const t = await token();
  const r = await requisicao(metodo, caminho, { corpo: corpo != null ? JSON.stringify(corpo) : undefined, token: t });
  if (r.status === 401) cacheToken.interToken = undefined;
  return r;
}

export interface CobInter {
  txid: string;
  status: string; // ATIVA | CONCLUIDA | REMOVIDA_PELO_USUARIO_RECEBEDOR | REMOVIDA_PELO_PSP
  pixCopiaECola?: string;
  pix?: { endToEndId: string; txid?: string; valor: string; horario: string }[];
}

/** Cria (PUT /pix/v2/cob/{txid}) uma cobrança imediata com valor fixo. */
export async function criarCob(p: {
  txid: string;
  valor: number;
  chave: string;
  expiracaoSegundos: number;
  solicitacao: string;
  info?: { nome: string; valor: string }[];
}): Promise<CobInter> {
  const r = await api("PUT", `/pix/v2/cob/${p.txid}`, {
    calendario: { expiracao: Math.max(300, Math.round(p.expiracaoSegundos)) },
    valor: { original: p.valor.toFixed(2), modalidadeAlteracao: 0 },
    chave: p.chave,
    solicitacaoPagador: p.solicitacao.slice(0, 140),
    ...(p.info?.length ? { infoAdicionais: p.info.slice(0, 50) } : {}),
  });
  if (r.status !== 200 && r.status !== 201) {
    throw new ErroInter(`Inter não criou a cobrança (HTTP ${r.status}): ${detalhe(r.json)}`, r.status);
  }
  return r.json as CobInter;
}

/** Consulta uma cobrança (GET /pix/v2/cob/{txid}). */
export async function consultarCob(txid: string): Promise<CobInter> {
  const r = await api("GET", `/pix/v2/cob/${txid}`);
  if (r.status !== 200) {
    throw new ErroInter(`Inter não encontrou a cobrança (HTTP ${r.status}): ${detalhe(r.json)}`, r.status);
  }
  return r.json as CobInter;
}

/** Cancela uma cobrança ainda não paga (PATCH /pix/v2/cob/{txid}). */
export async function removerCob(txid: string): Promise<void> {
  const r = await api("PATCH", `/pix/v2/cob/${txid}`, { status: "REMOVIDA_PELO_USUARIO_RECEBEDOR" });
  if (r.status !== 200) {
    throw new ErroInter(`Inter não cancelou a cobrança (HTTP ${r.status}): ${detalhe(r.json)}`, r.status);
  }
}

/** Cadastra a URL que o Inter chama quando um Pix da chave é recebido. */
export async function configurarWebhook(chave: string, url: string): Promise<void> {
  const r = await api("PUT", `/pix/v2/webhook/${encodeURIComponent(chave)}`, { webhookUrl: url });
  if (r.status !== 200 && r.status !== 201 && r.status !== 204) {
    throw new ErroInter(`Inter não aceitou o webhook (HTTP ${r.status}): ${detalhe(r.json)}`, r.status);
  }
}

export async function consultarWebhook(chave: string): Promise<{ webhookUrl?: string } | null> {
  const r = await api("GET", `/pix/v2/webhook/${encodeURIComponent(chave)}`);
  if (r.status === 404) return null;
  if (r.status !== 200) throw new ErroInter(`Falha ao consultar o webhook (HTTP ${r.status}): ${detalhe(r.json)}`, r.status);
  return r.json as { webhookUrl?: string };
}

/** Só autentica, para conferir as credenciais. */
export async function testarConexao(): Promise<void> {
  cacheToken.interToken = undefined;
  await token();
}
