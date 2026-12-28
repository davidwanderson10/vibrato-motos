import "server-only";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { Workbook } from "exceljs";
import JSZip from "jszip";

// Backup completo da locadora: uma "tabela" por aba/CSV, com os campos mais úteis.
// Tudo é pensado para abrir direto no Excel/Google Sheets.

type Linha = Record<string, string | number | null>;

interface Tabela {
  nome: string;
  colunas: string[];
  linhas: Linha[];
}

function fmtDt(d: Date | null | undefined): string {
  if (!d) return "";
  return d.toLocaleString("pt-BR", { timeZone: "America/Fortaleza" });
}
function fmtData(d: Date | null | undefined): string {
  if (!d) return "";
  return d.toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza" });
}
function fmtNum(v: Prisma.Decimal | number | null | undefined): number | string {
  if (v == null) return "";
  return typeof v === "number" ? v : Number(v);
}

async function montarTabelas(locadoraId: string): Promise<Tabela[]> {
  const [clientes, veiculos, locacoes, transacoes, manutencoes, documentos, investidores, cobrancas] = await Promise.all([
    prisma.cliente.findMany({ where: { locadoraId }, orderBy: { nome: "asc" } }),
    prisma.veiculo.findMany({ where: { locadoraId }, include: { dono: { select: { nome: true } } }, orderBy: { placa: "asc" } }),
    prisma.locacao.findMany({
      where: { locadoraId },
      include: {
        cliente: { select: { nome: true, cpf: true } },
        veiculo: { select: { placa: true } },
      },
      orderBy: { criadoEm: "desc" },
    }),
    prisma.transacao.findMany({
      where: { locadoraId },
      include: { veiculo: { select: { placa: true } }, contaBancaria: { select: { banco: true } } },
      orderBy: { dataVencimento: "desc" },
    }),
    prisma.manutencao.findMany({
      where: { locadoraId },
      include: { veiculo: { select: { placa: true } } },
      orderBy: { data: "desc" },
    }),
    prisma.documento.findMany({
      where: { locadoraId },
      include: { veiculo: { select: { placa: true } }, locacao: { select: { id: true } } },
      orderBy: { criadoEm: "desc" },
    }),
    prisma.investidor.findMany({
      where: { locadoraId },
      include: { usuario: { select: { email: true } }, _count: { select: { veiculos: true } } },
      orderBy: { nome: "asc" },
    }),
    prisma.cobrancaPix.findMany({
      where: { locadoraId },
      orderBy: { criadoEm: "desc" },
    }),
  ]);

  return [
    {
      nome: "clientes",
      colunas: ["id", "nome", "cpf", "rg", "telefone", "email", "endereco", "criado_em"],
      linhas: clientes.map((c) => ({
        id: c.id,
        nome: c.nome,
        cpf: c.cpf,
        rg: c.rg ?? "",
        telefone: c.telefone ?? "",
        email: c.email ?? "",
        endereco: c.endereco ?? "",
        criado_em: fmtDt(c.criadoEm),
      })),
    },
    {
      nome: "motos",
      colunas: ["id", "placa", "marca", "modelo", "ano", "cor", "chassi", "renavam", "km_atual", "status", "propria", "dono", "valor_compra", "valor_fipe"],
      linhas: veiculos.map((v) => ({
        id: v.id,
        placa: v.placa,
        marca: v.marca ?? "",
        modelo: v.modelo ?? "",
        ano: v.ano ?? "",
        cor: v.cor ?? "",
        chassi: v.chassi ?? "",
        renavam: v.renavam ?? "",
        km_atual: v.kmAtual ?? "",
        status: v.status,
        propria: v.propria ? "sim" : "não",
        dono: v.dono?.nome ?? "",
        valor_compra: fmtNum(v.valorCompra),
        valor_fipe: fmtNum(v.valorFipe),
      })),
    },
    {
      nome: "locacoes",
      colunas: ["id", "cliente", "cpf", "moto", "valor_aluguel", "frequencia", "data_inicio", "proximo_pagamento", "status", "data_encerramento", "criado_em"],
      linhas: locacoes.map((l) => ({
        id: l.id,
        cliente: l.cliente.nome,
        cpf: l.cliente.cpf,
        moto: l.veiculo.placa,
        valor_aluguel: fmtNum(l.valorAluguel),
        frequencia: l.frequenciaPagamento,
        data_inicio: fmtData(l.dataInicio),
        proximo_pagamento: fmtData(l.dataProximoPagamento),
        status: l.status,
        data_encerramento: fmtData(l.dataEncerramento),
        criado_em: fmtDt(l.criadoEm),
      })),
    },
    {
      nome: "financas",
      colunas: ["id", "tipo", "categoria", "valor", "status", "data_vencimento", "data_pagamento", "forma", "moto", "conta", "observacao"],
      linhas: transacoes.map((t) => ({
        id: t.id,
        tipo: t.tipo,
        categoria: t.categoria,
        valor: fmtNum(t.valor),
        status: t.status,
        data_vencimento: fmtData(t.dataVencimento),
        data_pagamento: fmtData(t.dataPagamento),
        forma: t.formaPagamento ?? "",
        moto: t.veiculo?.placa ?? "",
        conta: t.contaBancaria?.banco ?? "",
        observacao: (t.observacao ?? "").replace(/\s+/g, " "),
      })),
    },
    {
      nome: "manutencoes",
      colunas: ["id", "moto", "data", "km", "oficina", "descricao", "pecas", "valor", "status"],
      linhas: manutencoes.map((m) => ({
        id: m.id,
        moto: m.veiculo.placa,
        data: fmtData(m.data),
        km: m.kmVeiculo ?? "",
        oficina: m.oficina ?? "",
        descricao: (m.descricao ?? "").replace(/\s+/g, " "),
        pecas: (m.pecasServicos ?? "").replace(/\s+/g, " "),
        valor: fmtNum(m.valor),
        status: m.status,
      })),
    },
    {
      nome: "documentos",
      colunas: ["id", "nome", "descricao", "moto", "locacao_id", "compartilhado", "criado_em"],
      linhas: documentos.map((d) => ({
        id: d.id,
        nome: d.nome,
        descricao: d.descricao ?? "",
        moto: d.veiculo?.placa ?? "",
        locacao_id: d.locacao?.id ?? "",
        compartilhado: d.compartilhado ? "sim" : "não",
        criado_em: fmtDt(d.criadoEm),
      })),
    },
    {
      nome: "investidores",
      colunas: ["id", "nome", "cpf_cnpj", "telefone", "email", "login", "motos", "ativo"],
      linhas: investidores.map((i) => ({
        id: i.id,
        nome: i.nome,
        cpf_cnpj: i.cpfCnpj ?? "",
        telefone: i.telefone ?? "",
        email: i.email ?? "",
        login: i.usuario?.email ?? "",
        motos: i._count.veiculos,
        ativo: i.ativo ? "sim" : "não",
      })),
    },
    {
      nome: "cobrancas_pix",
      colunas: ["id", "txid", "valor", "status", "dia_vencimento", "paga_em", "expira_em", "criado_em"],
      linhas: cobrancas.map((c) => ({
        id: c.id,
        txid: c.txid,
        valor: fmtNum(c.valor),
        status: c.status,
        dia_vencimento: c.dia ?? "",
        paga_em: fmtDt(c.pagaEm),
        expira_em: fmtDt(c.expiraEm),
        criado_em: fmtDt(c.criadoEm),
      })),
    },
  ];
}

// --- Serialização --------------------------------------------------------

/** Escapa um valor para CSV padrão Excel-BR: separador ; e aspas duplas. */
function csvCel(v: unknown): string {
  const s = v == null ? "" : String(v);
  if (/[;"\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
function toCsv(t: Tabela): string {
  const linhas = [t.colunas.join(";")];
  for (const l of t.linhas) linhas.push(t.colunas.map((c) => csvCel(l[c])).join(";"));
  // BOM para o Excel abrir em UTF-8 sem perguntar.
  return "\uFEFF" + linhas.join("\r\n");
}

export async function exportarCsvZip(locadoraId: string): Promise<Buffer> {
  const tabelas = await montarTabelas(locadoraId);
  const zip = new JSZip();
  for (const t of tabelas) zip.file(`${t.nome}.csv`, toCsv(t));
  return zip.generateAsync({ type: "nodebuffer" });
}

export async function exportarXlsx(locadoraId: string): Promise<Buffer> {
  const tabelas = await montarTabelas(locadoraId);
  const wb = new Workbook();
  for (const t of tabelas) {
    const ws = wb.addWorksheet(t.nome);
    ws.addRow(t.colunas);
    for (const l of t.linhas) ws.addRow(t.colunas.map((c) => l[c] ?? ""));
    ws.getRow(1).font = { bold: true };
    ws.columns.forEach((col) => {
      const vals = (col.values ?? []) as unknown[];
      const larg = vals.reduce<number>((m, v) => Math.max(m, String(v ?? "").length), 10);
      col.width = Math.min(40, Math.max(10, larg + 2));
    });
  }
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
