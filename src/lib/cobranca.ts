// Cobrança de aluguel: encargos por atraso e mensagem de WhatsApp.
// Regra do contrato (cláusula 6.2): multa fixa + mora por dia de atraso.

import { formatBRL } from "@/lib/utils";

export interface RegraAtraso {
  multa: number; // R$ fixo ao passar do vencimento
  moraDia: number; // R$ por dia de atraso
}

export interface Atraso {
  dias: number;
  multa: number;
  mora: number;
  total: number; // aluguel + encargos
}

/** Data de hoje (aaaa-mm-dd) no fuso do Ceará, independente do fuso do servidor. */
export function hojeLocal(agora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Fortaleza",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
}

function diasEntre(de: string, ate: string): number {
  const [y1, m1, d1] = de.split("-").map(Number);
  const [y2, m2, d2] = ate.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

/**
 * Encargos de um aluguel vencido em `vencimento` (aaaa-mm-dd), pago em `pagamento`.
 * O vencimento vale até 23h59 do próprio dia: só há atraso a partir do dia seguinte.
 */
export function calcularAtraso(
  vencimento: string,
  valor: number,
  regra: RegraAtraso,
  pagamento = hojeLocal(),
): Atraso {
  const dias = Math.max(0, diasEntre(vencimento, pagamento));
  if (dias === 0) return { dias: 0, multa: 0, mora: 0, total: valor };
  const multa = regra.multa;
  const mora = Math.round(regra.moraDia * dias * 100) / 100;
  return { dias, multa, mora, total: Math.round((valor + multa + mora) * 100) / 100 };
}

/** Telefone em formato internacional só com dígitos (Brasil por padrão), ou null. */
export function telefoneWhatsApp(tel: string | null | undefined): string | null {
  const d = (tel ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return d;
  return null;
}

const dataBR = (iso: string) => iso.split("-").reverse().join("/");

export function mensagemCobranca(p: {
  cliente: string;
  locadora: string;
  placa: string;
  vencimento: string; // aaaa-mm-dd
  valor: number;
  atraso: Atraso;
  regra: RegraAtraso;
  chavePix: string | null;
  hoje?: string;
}): string {
  const nome = p.cliente.trim().split(/\s+/)[0];
  const primeiro = nome.charAt(0).toUpperCase() + nome.slice(1).toLowerCase();
  const hoje = p.hoje ?? hojeLocal();
  const pix = p.chavePix ? `\n\nChave Pix: ${p.chavePix}` : "";
  const fim = "\n\nDepois de pagar, envie o comprovante por aqui. Obrigado!";

  if (p.atraso.dias === 0) {
    const quando = p.vencimento === hoje ? "vence hoje" : `vence em ${dataBR(p.vencimento)}`;
    return (
      `Olá, ${primeiro}! Aqui é da ${p.locadora}.\n\n` +
      `Lembrete: o aluguel da moto ${p.placa} ${quando}, no valor de ${formatBRL(p.valor)}.` +
      pix +
      fim
    );
  }
  const d = p.atraso.dias;
  return (
    `Olá, ${primeiro}! Aqui é da ${p.locadora}.\n\n` +
    `O aluguel da moto ${p.placa} venceu em ${dataBR(p.vencimento)} e ainda não identificamos o pagamento ` +
    `(${d} ${d === 1 ? "dia" : "dias"} de atraso).\n\n` +
    `Aluguel: ${formatBRL(p.valor)}\n` +
    `Multa por atraso: ${formatBRL(p.atraso.multa)}\n` +
    `Mora (${d} × ${formatBRL(p.regra.moraDia)}): ${formatBRL(p.atraso.mora)}\n` +
    `*Total para pagamento hoje: ${formatBRL(p.atraso.total)}*\n\n` +
    `A cada dia de atraso são acrescidos mais ${formatBRL(p.regra.moraDia)}, conforme o contrato.` +
    pix +
    fim
  );
}

export function linkWhatsApp(telefone: string, texto: string): string {
  return `https://wa.me/${telefone}?text=${encodeURIComponent(texto)}`;
}
