// Geração de contratos a partir de modelos .docx com marcadores {{campo}}.
// O texto do contrato fica no Word; aqui só trocamos os marcadores pelos dados.

import "server-only";
import Docxtemplater from "docxtemplater";
import PizZip from "pizzip";

// ---------------------------------------------------------------------------
// Números por extenso (pt-BR)
// ---------------------------------------------------------------------------

const UNIDADES = [
  "zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove",
  "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete",
  "dezoito", "dezenove",
];
const DEZENAS = [
  "", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta",
  "oitenta", "noventa",
];
const CENTENAS = [
  "", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos",
  "seiscentos", "setecentos", "oitocentos", "novecentos",
];

function feminizar(s: string): string {
  return s
    .replace(/\bum\b/g, "uma")
    .replace(/\bdois\b/g, "duas")
    .replace(/entos\b/g, "entas");
}

/** 0–999 por extenso. */
function ate999(n: number, feminino: boolean): string {
  if (n === 100) return "cem";
  const c = Math.floor(n / 100);
  const resto = n % 100;
  const partes: string[] = [];
  if (c) partes.push(CENTENAS[c]);
  if (resto) {
    if (resto < 20) partes.push(UNIDADES[resto]);
    else {
      const d = Math.floor(resto / 10);
      const u = resto % 10;
      partes.push(u ? `${DEZENAS[d]} e ${UNIDADES[u]}` : DEZENAS[d]);
    }
  }
  const s = partes.join(" e ");
  return feminino ? feminizar(s) : s;
}

/** Inteiro por extenso ("duzentas e quatro" com feminino). Até 999.999.999. */
export function numeroPorExtenso(n: number, feminino = false): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return "zero";
  const milhoes = Math.floor(n / 1_000_000);
  const milhares = Math.floor((n % 1_000_000) / 1000);
  const resto = n % 1000;

  const grupos: { texto: string; valor: number }[] = [];
  if (milhoes)
    grupos.push({
      texto: `${ate999(milhoes, false)} ${milhoes === 1 ? "milhão" : "milhões"}`,
      valor: milhoes * 1_000_000,
    });
  if (milhares)
    grupos.push({
      texto: milhares === 1 ? "mil" : `${ate999(milhares, feminino)} mil`,
      valor: milhares * 1000,
    });
  if (resto) grupos.push({ texto: ate999(resto, feminino), valor: resto });

  // "e" antes do último grupo quando ele é < 100 ou centena redonda.
  return grupos
    .map((g, i) => {
      if (i === 0) return g.texto;
      const ultimo = i === grupos.length - 1;
      const usaE = ultimo && (g.valor < 100 || g.valor % 100 === 0);
      return (usaE ? " e " : " ") + g.texto;
    })
    .join("");
}

/** Valor em reais por extenso: "trezentos e cinquenta reais". */
export function reaisPorExtenso(valor: number): string {
  const centavosTotal = Math.round(Math.abs(valor) * 100);
  const reais = Math.floor(centavosTotal / 100);
  const centavos = centavosTotal % 100;
  const partes: string[] = [];
  if (reais) {
    const sufixo =
      reais === 1
        ? "real"
        : reais % 1_000_000 === 0
          ? "de reais"
          : "reais";
    partes.push(`${numeroPorExtenso(reais)} ${sufixo}`);
  }
  if (centavos)
    partes.push(`${numeroPorExtenso(centavos)} ${centavos === 1 ? "centavo" : "centavos"}`);
  return partes.length ? partes.join(" e ") : "zero reais";
}

/** "R$ 350,00" com espaço normal (o Intl usa espaço não separável). */
export function reais(valor: number): string {
  return valor
    .toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    .replace(/ /g, " ");
}

const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho",
  "agosto", "setembro", "outubro", "novembro", "dezembro",
];

/** "07 de dezembro de 2026". */
export function dataPorExtenso(d: Date): string {
  return `${String(d.getDate()).padStart(2, "0")} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;
}

/** Dia da semana do pagamento, com a preposição certa ("às sextas-feiras", "aos sábados"). */
export const DIAS_PAGAMENTO = [
  { valor: 0, rotulo: "Domingo", texto: "aos domingos" },
  { valor: 1, rotulo: "Segunda-feira", texto: "às segundas-feiras" },
  { valor: 2, rotulo: "Terça-feira", texto: "às terças-feiras" },
  { valor: 3, rotulo: "Quarta-feira", texto: "às quartas-feiras" },
  { valor: 4, rotulo: "Quinta-feira", texto: "às quintas-feiras" },
  { valor: 5, rotulo: "Sexta-feira", texto: "às sextas-feiras" },
  { valor: 6, rotulo: "Sábado", texto: "aos sábados" },
] as const;

// ---------------------------------------------------------------------------
// Marcadores
// ---------------------------------------------------------------------------

/** Marcadores aceitos nos modelos (mostrados como ajuda em Configurações). */
export const MARCADORES: { chave: string; descricao: string }[] = [
  { chave: "numero_contrato", descricao: "Número do contrato (AAMM + sequência do mês)" },
  { chave: "data_extenso", descricao: "Data do contrato: 07 de dezembro de 2026" },
  { chave: "locatario_nome", descricao: "Nome do locatário" },
  { chave: "locatario_nacionalidade", descricao: "Nacionalidade" },
  { chave: "locatario_estado_civil", descricao: "Estado civil" },
  { chave: "locatario_profissao", descricao: "Profissão" },
  { chave: "locatario_rg", descricao: "RG" },
  { chave: "locatario_cpf", descricao: "CPF" },
  { chave: "locatario_email", descricao: "E-mail" },
  { chave: "locatario_telefone", descricao: "Telefone" },
  { chave: "locatario_endereco", descricao: "Endereço completo" },
  { chave: "moto_marca_modelo", descricao: "Marca/modelo" },
  { chave: "moto_placa", descricao: "Placa" },
  { chave: "moto_renavam", descricao: "Renavam" },
  { chave: "moto_chassi", descricao: "Chassi" },
  { chave: "moto_motor", descricao: "Nº do motor" },
  { chave: "moto_cor", descricao: "Cor" },
  { chave: "moto_ano", descricao: "Ano" },
  { chave: "moto_km", descricao: "Quilometragem na entrega" },
  { chave: "moto_combustivel", descricao: "Combustível" },
  { chave: "moto_acessorios", descricao: "Acessórios entregues" },
  { chave: "valor_aluguel", descricao: "Aluguel: R$ 350,00" },
  { chave: "valor_aluguel_extenso", descricao: "Aluguel por extenso: trezentos e cinquenta reais" },
  { chave: "dia_pagamento", descricao: "Dia do pagamento: às sextas-feiras" },
  { chave: "valor_caucao", descricao: "Caução: R$ 500,00" },
  { chave: "valor_caucao_extenso", descricao: "Caução por extenso: quinhentos reais" },
  { chave: "semanas", descricao: "Semanas para a opção de compra: 204" },
  { chave: "semanas_extenso", descricao: "Semanas por extenso: duzentas e quatro" },
  { chave: "testemunha1_nome", descricao: "Testemunha 1 — nome" },
  { chave: "testemunha1_cpf", descricao: "Testemunha 1 — CPF" },
  { chave: "testemunha2_nome", descricao: "Testemunha 2 — nome" },
  { chave: "testemunha2_cpf", descricao: "Testemunha 2 — CPF" },
  { chave: "chk_pneus", descricao: "Checklist: estado dos pneus" },
  { chave: "chk_tracao", descricao: "Checklist: kit de tração/corrente" },
  { chave: "chk_freios", descricao: "Checklist: freios" },
  { chave: "chk_iluminacao", descricao: "Checklist: iluminação e sinalização" },
  { chave: "chk_retrovisores", descricao: "Checklist: retrovisores" },
  { chave: "chk_carenagens", descricao: "Checklist: carenagens/tanque/paralamas" },
  { chave: "chk_chaves", descricao: "Checklist: chaves/documento/acessórios" },
  { chave: "chk_oleo", descricao: "Checklist: óleo — última troca" },
];

/** Campos digitados no formulário (os demais marcadores são derivados deles). */
export interface CamposContrato {
  numero_contrato: string;
  data: string; // yyyy-mm-dd
  dia_semana: number;
  aluguel: number;
  caucao: number | null;
  semanas: number | null;
  [campo: string]: string | number | null;
}

/** Monta todos os marcadores a partir dos campos do formulário. */
export function montarMarcadores(c: CamposContrato): Record<string, string> {
  const texto: Record<string, string> = {};
  for (const [k, v] of Object.entries(c)) {
    if (typeof v === "string") texto[k] = v.trim();
  }
  const [y, m, d] = c.data.split("-").map(Number);
  const dia = DIAS_PAGAMENTO.find((x) => x.valor === c.dia_semana) ?? DIAS_PAGAMENTO[5];
  return {
    ...texto,
    data_extenso: dataPorExtenso(new Date(y, m - 1, d)),
    dia_pagamento: dia.texto,
    valor_aluguel: reais(c.aluguel),
    valor_aluguel_extenso: reaisPorExtenso(c.aluguel),
    valor_caucao: c.caucao != null ? reais(c.caucao) : "",
    valor_caucao_extenso: c.caucao != null ? reaisPorExtenso(c.caucao) : "",
    semanas: c.semanas != null ? String(c.semanas) : "",
    semanas_extenso: c.semanas != null ? numeroPorExtenso(c.semanas, true) : "",
  };
}

function abrir(modelo: Buffer | Uint8Array): Docxtemplater {
  return new Docxtemplater(new PizZip(modelo), {
    delimiters: { start: "{{", end: "}}" },
    paragraphLoop: true,
    linebreaks: true,
    nullGetter: () => "",
  });
}

/** Confere se o .docx é um modelo válido; devolve os marcadores usados. */
export function validarModelo(modelo: Buffer): { marcadores: string[] } {
  const doc = abrir(modelo); // lança erro se houver marcador malformado
  const usados = new Set<string>();
  for (const m of doc.getFullText().matchAll(/\{\{\s*([\w]+)\s*\}\}/g)) usados.add(m[1]);
  return { marcadores: [...usados] };
}

/** Preenche o modelo e devolve o .docx pronto. */
export function preencherModelo(
  modelo: Buffer | Uint8Array,
  marcadores: Record<string, string>,
): Buffer {
  const doc = abrir(modelo);
  doc.render(marcadores);
  return doc.getZip().generate({ type: "nodebuffer", compression: "DEFLATE" });
}

/** Descreve o erro do docxtemplater de forma legível. */
export function erroDeModelo(e: unknown): string {
  const props = (e as { properties?: { errors?: { properties?: { explanation?: string } }[] } })
    .properties;
  const detalhes = props?.errors
    ?.map((x) => x.properties?.explanation)
    .filter(Boolean)
    .slice(0, 3);
  if (detalhes?.length) return `Modelo com marcadores inválidos: ${detalhes.join("; ")}`;
  return "Não foi possível ler o arquivo. Envie um .docx válido.";
}

/** Próximo número no formato AAMM + sequência do mês (2 dígitos). */
export function numeroContrato(data: Date, jaGeradosNoMes: number): string {
  const aa = String(data.getFullYear() % 100).padStart(2, "0");
  const mm = String(data.getMonth() + 1).padStart(2, "0");
  return `${aa}${mm}${String(jaGeradosNoMes + 1).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------
// Fotos da vistoria no final do contrato
// ---------------------------------------------------------------------------

export interface FotoVistoria {
  dados: Buffer;
  tipo: "jpeg" | "png";
  largura: number;
  altura: number;
}

/** Lê tipo e dimensões (px) de um JPEG ou PNG; null se não reconhecer. */
export function lerImagem(buf: Buffer): Omit<FotoVistoria, "dados"> | null {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) {
    return { tipo: "png", largura: buf.readUInt32BE(16), altura: buf.readUInt32BE(20) };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null;
      const marca = buf[i + 1];
      if (marca === 0xd8 || marca === 0x01 || (marca >= 0xd0 && marca <= 0xd7)) {
        i += 2;
        continue;
      }
      const tam = buf.readUInt16BE(i + 2);
      // SOF0..SOF15, exceto DHT (C4), JPG (C8) e DAC (CC)
      if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) {
        return { tipo: "jpeg", altura: buf.readUInt16BE(i + 5), largura: buf.readUInt16BE(i + 7) };
      }
      i += 2 + tam;
    }
  }
  return null;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function paragrafoTexto(texto: string, opts: { negrito?: boolean; tamanho?: number; quebraPagina?: boolean }) {
  const ppr = `<w:pPr>${opts.quebraPagina ? "<w:pageBreakBefore/>" : ""}<w:spacing w:after="160"/><w:jc w:val="center"/></w:pPr>`;
  const rpr = `<w:rPr>${opts.negrito ? "<w:b/>" : ""}${opts.tamanho ? `<w:sz w:val="${opts.tamanho}"/>` : ""}</w:rPr>`;
  return `<w:p>${ppr}<w:r>${rpr}<w:t xml:space="preserve">${esc(texto)}</w:t></w:r></w:p>`;
}

function imagemInline(relId: string, n: number, cx: number, cy: number) {
  return (
    `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" ` +
    `xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
    `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    `xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${9000 + n}" name="Foto da vistoria ${n}"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic><pic:nvPicPr><pic:cNvPr id="${9000 + n}" name="vistoria${n}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>` +
    `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  );
}

/**
 * Acrescenta uma página "Registro fotográfico da vistoria" no fim do contrato,
 * com as fotos em duas colunas.
 */
export function anexarFotos(
  docx: Buffer,
  fotos: FotoVistoria[],
  legenda: string,
): Buffer {
  if (fotos.length === 0) return docx;
  const zip = new PizZip(docx);
  let doc = zip.file("word/document.xml")!.asText();

  // Largura útil da página (twips → EMU; 1 twip = 635 EMU).
  const pgW = Number(/<w:pgSz[^>]*w:w="(\d+)"/.exec(doc)?.[1] ?? 11906);
  const mE = Number(/<w:pgMar[^>]*w:left="(\d+)"/.exec(doc)?.[1] ?? 1134);
  const mD = Number(/<w:pgMar[^>]*w:right="(\d+)"/.exec(doc)?.[1] ?? 1134);
  const util = (pgW - mE - mD) * 635;
  const espaco = 180000; // ~0,5 cm entre as duas fotos
  const maxL = Math.floor((util - espaco) / 2);
  const maxA = 3240000; // 9 cm

  const rels = zip.file("word/_rels/document.xml.rels")!.asText();
  let novasRels = "";
  let corpo =
    paragrafoTexto("REGISTRO FOTOGRÁFICO DA VISTORIA", { negrito: true, tamanho: 24, quebraPagina: true }) +
    paragrafoTexto(legenda, { tamanho: 20 });

  const runs = fotos.map((f, i) => {
    const n = i + 1;
    const relId = `rIdVistoria${n}`;
    const arquivo = `media/vistoria${n}.${f.tipo}`;
    zip.file(`word/${arquivo}`, f.dados);
    novasRels += `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${arquivo}"/>`;
    let cx = maxL;
    let cy = Math.round((cx * f.altura) / Math.max(1, f.largura));
    if (cy > maxA) {
      cx = Math.round((cx * maxA) / cy);
      cy = maxA;
    }
    return imagemInline(relId, n, cx, cy);
  });
  for (let i = 0; i < runs.length; i += 2) {
    const par = runs[i] + (runs[i + 1] ? `<w:r><w:t xml:space="preserve">   </w:t></w:r>${runs[i + 1]}` : "");
    corpo += `<w:p><w:pPr><w:spacing w:after="200"/><w:jc w:val="center"/></w:pPr>${par}</w:p>`;
  }

  // Insere antes do sectPr final do corpo (ou antes de </w:body>).
  const fimBody = doc.lastIndexOf("</w:body>");
  const sect = doc.lastIndexOf("<w:sectPr", fimBody);
  const pos = sect > doc.lastIndexOf("</w:p>", fimBody) ? sect : fimBody;
  doc = doc.slice(0, pos) + corpo + doc.slice(pos);
  zip.file("word/document.xml", doc);
  zip.file("word/_rels/document.xml.rels", rels.replace("</Relationships>", `${novasRels}</Relationships>`));

  let tipos = zip.file("[Content_Types].xml")!.asText();
  for (const [ext, mime] of [["jpeg", "image/jpeg"], ["png", "image/png"]]) {
    if (!new RegExp(`Extension="${ext}"`, "i").test(tipos)) {
      tipos = tipos.replace(/(<Types[^>]*>)/, `$1<Default Extension="${ext}" ContentType="${mime}"/>`);
    }
  }
  zip.file("[Content_Types].xml", tipos);
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
}
