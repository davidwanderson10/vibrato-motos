import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { formatBRL, formatDate, parseDateOnly } from "@/lib/utils";
import { montarRegua } from "@/app/(app)/cobrar/regua";
import { gerarTokenUpload } from "./upload-token";
import { registrarAgenteLog } from "./log";
import type { UsuarioComLocadora } from "./auth";

/**
 * Cada tool expõe:
 *  - name: id canônico
 *  - description: texto que o LLM lê para decidir se usa
 *  - schema: zod (vira JSON schema para o MCP)
 *  - run(usuario, args): executa e retorna um objeto JSON serializável
 *
 * Operações que escrevem no banco aceitam `confirmado: boolean` (default false).
 * Se false, devolvem só um "preview" para o LLM apresentar ao usuário.
 */

export interface Tool<TSchema extends z.ZodObject<z.ZodRawShape>> {
  name: string;
  description: string;
  schema: TSchema;
  run(usuario: UsuarioComLocadora, args: z.infer<TSchema>): Promise<unknown>;
}

// --- helpers --------------------------------------------------------

async function acharVeiculo(usuario: UsuarioComLocadora, placaOuTexto: string) {
  const q = placaOuTexto.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!q) return null;
  return prisma.veiculo.findFirst({
    where: {
      locadoraId: usuario.locadoraId,
      OR: [{ placa: { contains: q, mode: "insensitive" } }],
    },
    include: {
      dono: { select: { nome: true } },
      investidor: { select: { nome: true } },
      locacoes: {
        where: { status: "ativa" },
        orderBy: { dataInicio: "desc" },
        take: 1,
        select: {
          id: true,
          cliente: { select: { nome: true, telefone: true } },
          dataInicio: true,
          valorAluguel: true,
          frequenciaPagamento: true,
          dataProximoPagamento: true,
        },
      },
    },
  });
}

async function acharCliente(usuario: UsuarioComLocadora, termo: string) {
  const digitos = termo.replace(/\D/g, "");
  const nome = termo.trim();
  return prisma.cliente.findFirst({
    where: {
      locadoraId: usuario.locadoraId,
      OR: [
        ...(digitos.length >= 6 ? [{ cpf: digitos }, { telefone: { contains: digitos } }] : []),
        ...(nome ? [{ nome: { contains: nome, mode: "insensitive" as const } }] : []),
      ],
    },
    include: {
      locacoes: {
        orderBy: { dataInicio: "desc" },
        take: 3,
        select: {
          id: true,
          status: true,
          valorAluguel: true,
          dataInicio: true,
          veiculo: { select: { placa: true } },
        },
      },
    },
  });
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

// --- consultas ------------------------------------------------------

const consultarMoto: Tool<z.ZodObject<{ placa: z.ZodString }>> = {
  name: "consultar_moto",
  description:
    "Consulta uma moto por placa. Retorna modelo, dono, situação atual (no pátio, alugada) e, se alugada, cliente e valor.",
  schema: z.object({
    placa: z.string().min(3).describe("Placa da moto, pode ter hífen ou não (ex: RIA0H95 ou RIA-0H95)"),
  }),
  async run(usuario, { placa }) {
    const v = await acharVeiculo(usuario, placa);
    if (!v) return { encontrado: false, mensagem: `Nenhuma moto com placa "${placa}".` };
    const loc = v.locacoes[0];
    return {
      encontrado: true,
      placa: v.placa,
      modelo: `${v.marca ?? ""} ${v.modelo ?? ""}`.trim() || null,
      cor: v.cor,
      ano: v.ano,
      km: v.kmAtual,
      status: v.status,
      dono: v.propria ? "Própria" : v.investidor?.nome ?? v.dono?.nome ?? null,
      locacaoAtual: loc
        ? {
            id: loc.id,
            cliente: loc.cliente.nome,
            telefone: loc.cliente.telefone,
            valorAluguel: Number(loc.valorAluguel),
            frequencia: loc.frequenciaPagamento,
            inicio: ymd(loc.dataInicio),
            proximoPagamento: loc.dataProximoPagamento ? ymd(loc.dataProximoPagamento) : null,
          }
        : null,
    };
  },
};

const consultarCliente: Tool<z.ZodObject<{ termo: z.ZodString }>> = {
  name: "consultar_cliente",
  description:
    "Procura um cliente por CPF, nome ou telefone. Retorna dados e últimas 3 locações.",
  schema: z.object({
    termo: z.string().min(2).describe("CPF, nome ou telefone"),
  }),
  async run(usuario, { termo }) {
    const c = await acharCliente(usuario, termo);
    if (!c) return { encontrado: false };
    return {
      encontrado: true,
      id: c.id,
      nome: c.nome,
      cpf: c.cpf,
      telefone: c.telefone,
      email: c.email,
      locacoes: c.locacoes.map((l) => ({
        id: l.id,
        status: l.status,
        valorAluguel: Number(l.valorAluguel),
        inicio: ymd(l.dataInicio),
        placa: l.veiculo.placa,
      })),
    };
  },
};

const listarMotosDisponiveis: Tool<z.ZodObject<Record<string, never>>> = {
  name: "listar_motos_disponiveis",
  description: "Lista as motos disponíveis (status = disponivel) que podem ser alugadas.",
  schema: z.object({}),
  async run(usuario) {
    const motos = await prisma.veiculo.findMany({
      where: { locadoraId: usuario.locadoraId, status: "disponivel" },
      orderBy: { placa: "asc" },
    });
    return {
      total: motos.length,
      motos: motos.map((v) => ({
        placa: v.placa,
        modelo: `${v.marca ?? ""} ${v.modelo ?? ""}`.trim() || null,
        ano: v.ano,
        km: v.kmAtual,
      })),
    };
  },
};

const reguaDeHoje: Tool<z.ZodObject<Record<string, never>>> = {
  name: "regua_de_hoje",
  description:
    "Lista as cobranças que precisam ser enviadas hoje (régua D+1, D+3, D+7). Para cada uma traz o link wa.me pronto para abrir no WhatsApp.",
  schema: z.object({}),
  async run(usuario) {
    const itens = await montarRegua(usuario.locadoraId, "agente");
    return {
      total: itens.length,
      itens: itens.map((i) => ({
        locacaoId: i.locacaoId,
        dia: i.dia,
        etapa: `D+${i.etapa}`,
        cliente: i.clienteNome,
        placa: i.veicPlaca,
        valorOriginal: i.valorOriginal,
        valorComJurosEMulta: i.total,
        diasAtraso: i.diasAtraso,
        linkWhats: i.linkWhats,
        mensagem: i.mensagem,
      })),
    };
  },
};

// --- escritas (precisam de confirmacao) -----------------------------

const cadastrarManutencao: Tool<
  z.ZodObject<{
    placa: z.ZodString;
    valor: z.ZodNumber;
    descricao: z.ZodString;
    oficina: z.ZodOptional<z.ZodString>;
    data: z.ZodOptional<z.ZodString>;
    pago: z.ZodOptional<z.ZodBoolean>;
    km: z.ZodOptional<z.ZodNumber>;
    confirmado: z.ZodOptional<z.ZodBoolean>;
  }>
> = {
  name: "cadastrar_manutencao",
  description:
    "Cadastra uma manutenção numa moto. Cria o registro em Manutenções e, se pago=true, também lança a despesa em Finanças. " +
    "Chame primeiro sem confirmado=true para obter uma prévia; só repita com confirmado=true depois do usuário aprovar.",
  schema: z.object({
    placa: z.string(),
    valor: z.number().positive(),
    descricao: z.string().min(2),
    oficina: z.string().optional(),
    data: z.string().optional().describe("Data no formato AAAA-MM-DD. Omitido = hoje"),
    pago: z.boolean().optional().describe("true = já pago; false (default) = pendente"),
    km: z.number().int().positive().optional(),
    confirmado: z.boolean().optional(),
  }),
  async run(usuario, args) {
    const v = await acharVeiculo(usuario, args.placa);
    if (!v) return { ok: false, erro: `Moto ${args.placa} não encontrada.` };
    const data = args.data ? parseDateOnly(args.data) : new Date();
    const pago = args.pago ?? false;

    const preview = {
      placa: v.placa,
      modelo: `${v.marca ?? ""} ${v.modelo ?? ""}`.trim(),
      descricao: args.descricao,
      valor: formatBRL(args.valor),
      oficina: args.oficina ?? null,
      data: formatDate(data),
      status: pago ? "paga" : "pendente",
    };
    if (!args.confirmado) {
      return {
        ok: true,
        previa: preview,
        proxima_etapa:
          "Confirme com o usuário e chame esta ferramenta novamente com confirmado=true para salvar.",
      };
    }

    const obs =
      `Manutenção${args.oficina ? ` — ${args.oficina}` : ""}` +
      (args.descricao ? `: ${args.descricao}` : "");

    const manutencaoId = await prisma.$transaction(async (tx) => {
      const t = await tx.transacao.create({
        data: {
          locadoraId: usuario.locadoraId,
          tipo: "saida",
          categoria: "manutencao",
          valor: args.valor,
          veiculoId: v.id,
          dataVencimento: data,
          dataPagamento: pago ? data : null,
          status: pago ? "pago" : "pendente",
          observacao: obs,
        },
      });
      const m = await tx.manutencao.create({
        data: {
          locadoraId: usuario.locadoraId,
          veiculoId: v.id,
          data,
          kmVeiculo: args.km ?? null,
          oficina: args.oficina ?? null,
          descricao: args.descricao,
          valor: args.valor,
          status: "finalizada",
          transacaoId: t.id,
        },
        select: { id: true },
      });
      return m.id;
    });

    return { ok: true, salva: true, manutencaoId, ...preview };
  },
};

const registrarRecebimento: Tool<
  z.ZodObject<{
    placa: z.ZodString;
    valor: z.ZodNumber;
    dia: z.ZodOptional<z.ZodString>;
    forma: z.ZodOptional<z.ZodString>;
    observacao: z.ZodOptional<z.ZodString>;
    confirmado: z.ZodOptional<z.ZodBoolean>;
  }>
> = {
  name: "registrar_recebimento",
  description:
    "Marca o recebimento de um aluguel como pago. Identifica a locação ativa pela placa. " +
    "Use `dia` (AAAA-MM-DD) para dizer qual vencimento está sendo quitado; se omitido, usa o próximo pagamento esperado da locação.",
  schema: z.object({
    placa: z.string(),
    valor: z.number().nonnegative(),
    dia: z.string().optional(),
    forma: z.string().optional(),
    observacao: z.string().optional(),
    confirmado: z.boolean().optional(),
  }),
  async run(usuario, args) {
    const v = await acharVeiculo(usuario, args.placa);
    if (!v) return { ok: false, erro: `Moto ${args.placa} não encontrada.` };
    const loc = v.locacoes[0];
    if (!loc) return { ok: false, erro: `Moto ${v.placa} não tem locação ativa.` };
    const dia = args.dia ?? (loc.dataProximoPagamento ? ymd(loc.dataProximoPagamento) : ymd(new Date()));
    const preview = {
      cliente: loc.cliente.nome,
      placa: v.placa,
      dia,
      valor: formatBRL(args.valor),
      forma: args.forma ?? "não informada",
    };
    if (!args.confirmado) {
      return {
        ok: true,
        previa: preview,
        proxima_etapa: "Confirme e chame novamente com confirmado=true.",
      };
    }
    // reutiliza a lógica do checklist
    const { receberPagamento } = await import("@/app/(app)/checklist/actions");
    await receberPagamento(loc.id, dia, args.valor, dia, args.forma ?? null, args.observacao ?? null);
    return { ok: true, salvo: true, ...preview };
  },
};

const marcarReguaEnviada: Tool<
  z.ZodObject<{
    locacaoId: z.ZodString;
    dia: z.ZodString;
    etapa: z.ZodNumber;
  }>
> = {
  name: "marcar_regua_enviada",
  description:
    "Registra que a cobrança D+N de uma locação para um dia específico já foi enviada. Use depois que você gerou o link wa.me e o usuário confirmou que mandou.",
  schema: z.object({
    locacaoId: z.string(),
    dia: z.string(),
    etapa: z.number().int(),
  }),
  async run(usuario, args) {
    const { marcarEnviada } = await import("@/app/(app)/cobrar/actions");
    await marcarEnviada(args.locacaoId, args.dia, args.etapa as 1 | 3 | 7);
    return { ok: true };
  },
};

const anexarComprovante: Tool<z.ZodObject<{ manutencaoId: z.ZodString }>> = {
  name: "anexar_comprovante_manutencao",
  description:
    "Gera um link que o usuário abre no navegador para anexar o comprovante (PDF ou imagem) a uma manutenção já cadastrada. " +
    "Devolve a URL — mande ela ao usuário para que ele abra e faça o upload. O link expira em 1 hora.",
  schema: z.object({
    manutencaoId: z.string().describe("ID da manutenção (retornado por cadastrar_manutencao)"),
  }),
  async run(usuario, { manutencaoId }) {
    const m = await prisma.manutencao.findFirst({
      where: { id: manutencaoId, locadoraId: usuario.locadoraId },
      select: { id: true, descricao: true, valor: true, veiculo: { select: { placa: true } } },
    });
    if (!m) return { ok: false, erro: "Manutenção não encontrada." };
    const token = gerarTokenUpload({
      manutencaoId: m.id,
      locadoraId: usuario.locadoraId,
      expiraEm: Date.now() + 60 * 60 * 1000,
    });
    const base =
      process.env.NEXT_PUBLIC_APP_URL ?? process.env.APP_URL ?? "https://app.vibratomotos.com.br";
    return {
      ok: true,
      url: `${base.replace(/\/$/, "")}/anexar/${token}`,
      manutencao: {
        placa: m.veiculo.placa,
        descricao: m.descricao,
        valor: formatBRL(Number(m.valor)),
      },
      expiraEm: "1 hora",
      instrucao:
        "Abra este link no navegador (celular ou computador) e selecione o arquivo. Não compartilhe o link com ninguém, ele dá acesso para anexar nesta manutenção específica.",
    };
  },
};

const listarManutencoes: Tool<
  z.ZodObject<{ placa: z.ZodString; limite: z.ZodOptional<z.ZodNumber> }>
> = {
  name: "listar_manutencoes",
  description:
    "Lista o histórico de manutenções de uma moto, da mais recente para a mais antiga. Útil para evitar lançamento duplicado.",
  schema: z.object({
    placa: z.string(),
    limite: z.number().int().min(1).max(50).optional().describe("Padrão: 15"),
  }),
  async run(usuario, { placa, limite }) {
    const v = await acharVeiculo(usuario, placa);
    if (!v) return { ok: false, erro: `Moto ${placa} não encontrada.` };
    const itens = await prisma.manutencao.findMany({
      where: { locadoraId: usuario.locadoraId, veiculoId: v.id },
      orderBy: { data: "desc" },
      take: limite ?? 15,
      include: {
        documentos: { select: { id: true } },
        transacao: { select: { status: true, dataPagamento: true, formaPagamento: true } },
      },
    });
    return {
      ok: true,
      placa: v.placa,
      total: itens.length,
      manutencoes: itens.map((m) => ({
        id: m.id,
        data: ymd(m.data),
        descricao: m.descricao,
        oficina: m.oficina,
        valor: Number(m.valor),
        status: m.status,
        pagamento: m.transacao?.status === "pago" ? "paga" : "pendente",
        formaPagamento: m.transacao?.formaPagamento ?? null,
        kmVeiculo: m.kmVeiculo,
        anexos: m.documentos.length,
      })),
    };
  },
};

const extratoLocacao: Tool<z.ZodObject<{ placa: z.ZodString }>> = {
  name: "extrato_locacao",
  description:
    "Mostra o extrato financeiro da locação ativa de uma moto: todos os vencimentos (pagos e em aberto), total pago, total em atraso.",
  schema: z.object({ placa: z.string() }),
  async run(usuario, { placa }) {
    const v = await acharVeiculo(usuario, placa);
    if (!v) return { ok: false, erro: `Moto ${placa} não encontrada.` };
    const loc = v.locacoes[0];
    if (!loc) return { ok: false, erro: `Moto ${v.placa} não tem locação ativa.` };
    const txs = await prisma.transacao.findMany({
      where: {
        locadoraId: usuario.locadoraId,
        locacaoId: loc.id,
        categoria: { in: ["aluguel", "multa_atraso"] },
      },
      orderBy: { dataVencimento: "asc" },
      select: {
        id: true,
        dataVencimento: true,
        dataPagamento: true,
        valor: true,
        status: true,
        categoria: true,
        formaPagamento: true,
        observacao: true,
      },
    });
    const pagos = txs.filter((t) => t.status === "pago");
    const abertos = txs.filter((t) => t.status !== "pago");
    const soma = (ts: typeof txs) => ts.reduce((s, t) => s + Number(t.valor), 0);
    return {
      ok: true,
      cliente: loc.cliente.nome,
      placa: v.placa,
      inicio: ymd(loc.dataInicio),
      valorAluguel: Number(loc.valorAluguel),
      frequencia: loc.frequenciaPagamento,
      totais: {
        pago: soma(pagos),
        emAberto: soma(abertos),
        itens: txs.length,
      },
      itens: txs.map((t) => ({
        id: t.id,
        vencimento: t.dataVencimento ? ymd(t.dataVencimento) : null,
        pagoEm: t.dataPagamento ? ymd(t.dataPagamento) : null,
        valor: Number(t.valor),
        categoria: t.categoria,
        status: t.status,
        forma: t.formaPagamento,
        obs: t.observacao,
      })),
    };
  },
};

// --- registro -------------------------------------------------------

export const TOOLS = [
  consultarMoto,
  consultarCliente,
  listarMotosDisponiveis,
  reguaDeHoje,
  cadastrarManutencao,
  anexarComprovante,
  listarManutencoes,
  extratoLocacao,
  registrarRecebimento,
  marcarReguaEnviada,
] as const;

export async function executarTool(
  usuario: UsuarioComLocadora,
  nome: string,
  args: unknown,
): Promise<{ ok: boolean; resultado?: unknown; erro?: string }> {
  const tool = TOOLS.find((t) => t.name === nome);
  if (!tool) return { ok: false, erro: `Ferramenta "${nome}" não existe` };
  const parsed = tool.schema.safeParse(args ?? {});
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    return { ok: false, erro: `Argumentos inválidos — ${msg}` };
  }
  try {
    const resultado = await tool.run(usuario, parsed.data as never);
    await registrarAgenteLog({
      locadoraId: usuario.locadoraId,
      usuarioId: usuario.id,
      ferramenta: nome,
      argumentos: parsed.data,
      resultado: JSON.stringify(resultado).slice(0, 4000),
    });
    return { ok: true, resultado };
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    await registrarAgenteLog({
      locadoraId: usuario.locadoraId,
      usuarioId: usuario.id,
      ferramenta: nome,
      argumentos: parsed.data,
      erro,
    });
    return { ok: false, erro };
  }
}
