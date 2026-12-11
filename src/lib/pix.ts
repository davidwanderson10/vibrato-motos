// Pix "copia e cola" estático com valor (padrão EMV do BR Code / Banco Central).
// Não depende de banco: usa a chave Pix da locadora. Não confirma pagamento.

function campo(id: string, valor: string): string {
  return id + String(valor.length).padStart(2, "0") + valor;
}

/** CRC16-CCITT (polinômio 0x1021, inicial 0xFFFF), exigido no campo 63. */
export function crc16(texto: string): string {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(texto)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Texto sem acentos, só A-Z 0-9 e espaço, em maiúsculas, com limite de tamanho. */
function limpo(s: string, max: number): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase()
    .slice(0, max)
    .trim();
}

/** Normaliza a chave como o DICT espera (CPF/CNPJ só dígitos, telefone +55...). */
export function normalizarChave(chave: string): string {
  const c = chave.trim();
  if (c.includes("@")) return c.toLowerCase();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c)) return c.toLowerCase();
  const d = c.replace(/\D/g, "");
  if (c.startsWith("+")) return `+${d}`;
  if (/^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(c) || /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(c)) return d;
  if (/^\(?\d{2}\)?\s?9?\d{4}-?\d{4}$/.test(c) && /[()\s-]/.test(c)) return `+55${d}`; // (85) 99999-9999
  return d.length === 11 || d.length === 14 ? d : c;
}

export function pixCopiaECola(p: {
  chave: string;
  nome: string;
  cidade: string;
  valor: number;
  txid?: string; // até 25 letras/números; "***" quando não houver
}): string {
  const conta = campo("00", "br.gov.bcb.pix") + campo("01", normalizarChave(p.chave));
  const txid = (p.txid ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***";
  const corpo =
    campo("00", "01") +
    campo("26", conta) +
    campo("52", "0000") +
    campo("53", "986") +
    campo("54", p.valor.toFixed(2)) +
    campo("58", "BR") +
    campo("59", limpo(p.nome, 25) || "RECEBEDOR") +
    campo("60", limpo(p.cidade, 15) || "BRASIL") +
    campo("62", campo("05", txid)) +
    "6304";
  return corpo + crc16(corpo);
}
