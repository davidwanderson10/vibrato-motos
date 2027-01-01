import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { addDays, startOfMonth, endOfMonth, subMonths } from "date-fns";
import { formatBRL, formatDate, parseDateOnly } from "@/lib/utils";
import { montarRegua, ETAPAS } from "@/app/(app)/cobrar/regua";
import { vencimentosDasMotos, tituloVencimento } from "@/lib/vencimentos";
import { alertasRastreio } from "@/lib/rastreio";
import { distanciaKm } from "@/lib/geo";
import { chaveDia } from "@/lib/pagamentos";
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
    const [ultimaManut, rastreio] = await Promise.all([
      prisma.manutencao.findFirst({
        where: { locadoraId: usuario.locadoraId, veiculoId: v.id },
        orderBy: { data: "desc" },
        select: { data: true, descricao: true, valor: true, kmVeiculo: true },
      }),
      prisma.rastreioStatus.findUnique({
        where: { veiculoId: v.id },
        select: { situacao: true, posicaoEm: true, lat: true, lon: true, odometroKm: true, ignicao: true, endereco: true },
      }),
    ]);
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
      ultimaManutencao: ultimaManut
        ? { data: ymd(ultimaManut.data), descricao: ultimaManut.descricao, valor: Number(ultimaManut.valor), km: ultimaManut.kmVeiculo }
        : null,
      rastreio: rastreio
        ? {
            situacao: rastreio.situacao,
            posicaoEm: rastreio.posicaoEm?.toISOString() ?? null,
            lat: rastreio.lat,
            lon: rastreio.lon,
            endereco: rastreio.endereco,
            odometroKm: rastreio.odometroKm,
            ignicao: rastreio.ignicao,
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
    const [todas, totPago, totAberto] = await Promise.all([
      prisma.locacao.findMany({
        where: { locadoraId: usuario.locadoraId, clienteId: c.id },
        orderBy: { dataInicio: "desc" },
        select: { id: true, status: true, valorAluguel: true, dataInicio: true, veiculo: { select: { placa: true } } },
      }),
      prisma.transacao.aggregate({
        where: { locadoraId: usuario.locadoraId, locacao: { clienteId: c.id }, status: "pago" },
        _sum: { valor: true },
      }),
      prisma.transacao.aggregate({
        where: { locadoraId: usuario.locadoraId, locacao: { clienteId: c.id }, status: { not: "pago" } },
        _sum: { valor: true },
      }),
    ]);
    return {
      encontrado: true,
      id: c.id,
      nome: c.nome,
      cpf: c.cpf,
      telefone: c.telefone,
      email: c.email,
      totalPagoHistorico: Number(totPago._sum.valor ?? 0),
      totalEmAberto: Number(totAberto._sum.valor ?? 0),
      locacoes: todas.map((l) => ({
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

const reguaDeHoje: Tool<
  z.ZodObject<{ marcarTodasEnviadas: z.ZodOptional<z.ZodBoolean> }>
> = {
  name: "regua_de_hoje",
  description:
    "Lista as cobranças que precisam ser enviadas hoje (régua D+1, D+3, D+7) com link wa.me pronto. " +
    "Passe marcarTodasEnviadas=true SÓ depois de confirmar com o usuário, para registrar todas como enviadas de uma vez.",
  schema: z.object({
    marcarTodasEnviadas: z.boolean().optional(),
  }),
  async run(usuario, { marcarTodasEnviadas }) {
    const base = (process.env.NEXT_PUBLIC_APP_URL ?? process.env.APP_URL ?? "https://app.vibratomotos.com.br").replace(/\/$/, "");
    const itens = await montarRegua(usuario.locadoraId, base);
    let marcadas = 0;
    if (marcarTodasEnviadas && itens.length) {
      for (const i of itens) {
        try {
          await prisma.cobrancaEnviada.upsert({
            where: { locacaoId_dia_etapa: { locacaoId: i.locacaoId, dia: i.dia, etapa: i.etapa } },
            update: {},
            create: { locadoraId: usuario.locadoraId, locacaoId: i.locacaoId, dia: i.dia, etapa: i.etapa },
          });
          marcadas++;
        } catch {}
      }
    }
    return {
      total: itens.length,
      marcadasEnviadas: marcadas,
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
    reembolsoManutencao: z.ZodOptional<
      z.ZodObject<{ valor: z.ZodNumber; descricao: z.ZodString }>
    >;
    confirmado: z.ZodOptional<z.ZodBoolean>;
  }>
> = {
  name: "registrar_recebimento",
  description:
    "Marca o recebimento de um aluguel como pago. Identifica a locação ativa pela placa. " +
    "Use `dia` (AAAA-MM-DD) para dizer qual vencimento está sendo quitado; se omitido, usa o próximo pagamento esperado da locação. " +
    "Use `reembolsoManutencao` quando o cliente pagou um valor abaixo do aluguel porque desconta uma manutenção que ele mesmo pagou na oficina.",
  schema: z.object({
    placa: z.string(),
    valor: z.number().nonnegative(),
    dia: z.string().optional(),
    forma: z.string().optional(),
    observacao: z.string().optional(),
    reembolsoManutencao: z
      .object({
        valor: z.number().positive(),
        descricao: z.string().min(2),
      })
      .optional(),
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
      reembolsoManutencao: args.reembolsoManutencao
        ? `${formatBRL(args.reembolsoManutencao.valor)} — ${args.reembolsoManutencao.descricao}`
        : null,
    };
    if (!args.confirmado) {
      return {
        ok: true,
        previa: preview,
        proxima_etapa: "Confirme e chame novamente com confirmado=true.",
      };
    }
    const { receberPagamento } = await import("@/app/(app)/checklist/actions");
    await receberPagamento(
      loc.id,
      dia,
      args.valor,
      dia,
      args.forma ?? null,
      args.observacao ?? null,
      args.reembolsoManutencao
        ? { reembolso: { valor: args.reembolsoManutencao.valor, descricao: args.reembolsoManutencao.descricao } }
        : undefined,
    );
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

const resumoDoDia: Tool<z.ZodObject<Record<string, never>>> = {
  name: "resumo_do_dia",
  description:
    "Resumo operacional de hoje: régua de cobrança, próximos vencimentos de IPVA/licenciamento, alertas de rastreamento, motos no pátio. Use como primeira resposta quando o usuário perguntar 'o que preciso fazer hoje'.",
  schema: z.object({}),
  async run(usuario) {
    const hoje = new Date();
    const em7dias = addDays(hoje, 7);
    const [regua, vencs, alertas, patio] = await Promise.all([
      montarRegua(
        usuario.locadoraId,
        (process.env.NEXT_PUBLIC_APP_URL ?? process.env.APP_URL ?? "https://app.vibratomotos.com.br").replace(/\/$/, ""),
      ).catch(() => []),
      vencimentosDasMotos(usuario.locadoraId).then((vs) =>
        vs.filter((v) => !v.pagoEm && v.dias <= 7),
      ),
      alertasRastreio(usuario.locadoraId).catch(() => []),
      prisma.veiculo.count({ where: { locadoraId: usuario.locadoraId, status: "disponivel" } }),
    ]);
    const em7 = vencs.filter((v) => v.dias >= 0 && v.vencimento <= chaveDia(em7dias));
    const atrasados = vencs.filter((v) => v.dias < 0);
    return {
      dia: chaveDia(hoje),
      cobrancasParaEnviarHoje: regua.length,
      exemplosCobranca: regua.slice(0, 5).map((r) => `${r.clienteNome} (${r.veicPlaca}) — D+${r.etapa} · ${formatBRL(r.total)}`),
      vencimentosProximos7dias: em7.length,
      vencimentosExemplos: em7.slice(0, 5).map((v) => `${v.placa} · ${tituloVencimento(v)} · vence em ${v.dias} dia(s)`),
      vencimentosAtrasados: atrasados.length,
      alertasRastreamento: alertas.length,
      alertasExemplos: alertas.slice(0, 5).map((a) => `${a.titulo} — ${a.detalhe}`),
      motosDisponiveisNoPatio: patio,
    };
  },
};

const cadastrarCliente: Tool<
  z.ZodObject<{
    nome: z.ZodString;
    cpf: z.ZodString;
    telefone: z.ZodOptional<z.ZodString>;
    email: z.ZodOptional<z.ZodString>;
    confirmado: z.ZodOptional<z.ZodBoolean>;
  }>
> = {
  name: "cadastrar_cliente",
  description: "Cadastra um novo cliente (CPF obrigatório). Prévia antes de salvar.",
  schema: z.object({
    nome: z.string().min(2),
    cpf: z.string().min(11),
    telefone: z.string().optional(),
    email: z.string().email().optional(),
    confirmado: z.boolean().optional(),
  }),
  async run(usuario, args) {
    const cpf = args.cpf.replace(/\D/g, "");
    if (cpf.length !== 11) return { ok: false, erro: "CPF precisa ter 11 dígitos." };
    const existente = await prisma.cliente.findFirst({
      where: { locadoraId: usuario.locadoraId, cpf },
      select: { id: true, nome: true },
    });
    if (existente) return { ok: false, erro: `Já existe cliente com este CPF: ${existente.nome} (id ${existente.id}).` };
    const tel = args.telefone?.replace(/\D/g, "") ?? null;
    const preview = { nome: args.nome, cpf, telefone: tel, email: args.email ?? null };
    if (!args.confirmado) {
      return { ok: true, previa: preview, proxima_etapa: "Confirme e repita com confirmado=true." };
    }
    const c = await prisma.cliente.create({
      data: {
        locadoraId: usuario.locadoraId,
        nome: args.nome.trim(),
        cpf,
        telefone: tel,
        email: args.email ?? null,
        criadoPorId: usuario.id,
      },
      select: { id: true },
    });
    return { ok: true, salvo: true, clienteId: c.id, ...preview };
  },
};

const lancarDespesa: Tool<
  z.ZodObject<{
    valor: z.ZodNumber;
    categoria: z.ZodOptional<z.ZodString>;
    descricao: z.ZodString;
    data: z.ZodOptional<z.ZodString>;
    pago: z.ZodOptional<z.ZodBoolean>;
    placaVeiculo: z.ZodOptional<z.ZodString>;
    confirmado: z.ZodOptional<z.ZodBoolean>;
  }>
> = {
  name: "lancar_despesa",
  description:
    "Lança uma despesa avulsa em Finanças. Diferente de cadastrar_manutencao: aqui não cria registro em Manutenções, só a saída financeira. Útil para combustível, contador, aluguel do escritório, etc.",
  schema: z.object({
    valor: z.number().positive(),
    categoria: z.string().optional().describe(
      "Categoria. Valores válidos: compra_pecas, seguro, rastreador, impostos, aluguel_espaco, telefone, internet, energia, folha_equipe, encargos, ipva, licenciamento, marketing, guincho, lavagem_veiculo, sistema, contabilidade, outras_saidas. Padrão: outras_saidas.",
    ),
    descricao: z.string().min(2),
    data: z.string().optional(),
    pago: z.boolean().optional(),
    placaVeiculo: z.string().optional(),
    confirmado: z.boolean().optional(),
  }),
  async run(usuario, args) {
    const data = args.data ? parseDateOnly(args.data) : new Date();
    const pago = args.pago ?? true;
    let veiculoId: string | null = null;
    if (args.placaVeiculo) {
      const v = await acharVeiculo(usuario, args.placaVeiculo);
      if (!v) return { ok: false, erro: `Moto ${args.placaVeiculo} não encontrada.` };
      veiculoId = v.id;
    }
    const CATEGORIAS_SAIDA = new Set([
      "compra_pecas","devolucao_caucao","seguro","rastreador","impostos","aluguel_espaco",
      "telefone","internet","energia","folha_equipe","encargos","compra_moto","compra_carro",
      "ipva","licenciamento","marketing","royalties","guincho","taxa_espaco","lavagem_veiculo",
      "taxa_administrativa_financeira","fundo_marketing","sistema","contabilidade","outras_saidas",
    ]);
    const catSolicitada = args.categoria?.toLowerCase() ?? "outras_saidas";
    const categoriaFinal = CATEGORIAS_SAIDA.has(catSolicitada) ? catSolicitada : "outras_saidas";
    const obsFinal =
      catSolicitada !== categoriaFinal
        ? `${args.descricao} [categoria original: ${catSolicitada}]`
        : args.descricao;
    const preview = {
      valor: formatBRL(args.valor),
      categoria: categoriaFinal,
      descricao: obsFinal,
      data: formatDate(data),
      pago,
      placaVeiculo: args.placaVeiculo ?? null,
    };
    if (!args.confirmado) {
      return { ok: true, previa: preview, proxima_etapa: "Confirme e repita com confirmado=true." };
    }
    const t = await prisma.transacao.create({
      data: {
        locadoraId: usuario.locadoraId,
        tipo: "saida",
        categoria: (categoriaFinal as unknown) as never,
        valor: args.valor,
        dataVencimento: data,
        dataPagamento: pago ? data : null,
        status: pago ? "pago" : "pendente",
        observacao: obsFinal,
        veiculoId,
      },
      select: { id: true },
    });
    return { ok: true, salvo: true, transacaoId: t.id, ...preview };
  },
};

const ondeEstaMoto: Tool<z.ZodObject<{ placa: z.ZodString }>> = {
  name: "onde_esta_a_moto",
  description:
    "Devolve a última posição conhecida do rastreador de uma moto (coordenadas, endereço, KM, se está parada/em movimento, há quanto tempo foi a última transmissão).",
  schema: z.object({ placa: z.string() }),
  async run(usuario, { placa }) {
    const v = await acharVeiculo(usuario, placa);
    if (!v) return { ok: false, erro: `Moto ${placa} não encontrada.` };
    const r = await prisma.rastreioStatus.findUnique({ where: { veiculoId: v.id } });
    if (!r) return { ok: true, placa: v.placa, rastreador: "sem rastreador ou nunca sincronizou" };
    const minutosDesde = r.posicaoEm
      ? Math.round((Date.now() - r.posicaoEm.getTime()) / 60000)
      : null;
    return {
      ok: true,
      placa: v.placa,
      situacao: r.situacao,
      ultimaPosicaoEm: r.posicaoEm?.toISOString() ?? null,
      haQuantosMinutos: minutosDesde,
      lat: r.lat,
      lon: r.lon,
      endereco: r.endereco,
      odometroKm: r.odometroKm,
      ignicaoLigada: r.ignicao,
      velocidadeKmh: r.velocidade,
      linkMapa: r.lat && r.lon ? `https://www.google.com/maps?q=${r.lat},${r.lon}` : null,
    };
  },
};

const vencimentosProximos: Tool<
  z.ZodObject<{ dias: z.ZodOptional<z.ZodNumber>; placa: z.ZodOptional<z.ZodString> }>
> = {
  name: "vencimentos_proximos",
  description: "Lista vencimentos de IPVA e licenciamento nos próximos N dias (padrão 30). Opcionalmente filtrado por placa.",
  schema: z.object({
    dias: z.number().int().min(1).max(365).optional(),
    placa: z.string().optional(),
  }),
  async run(usuario, { dias, placa }) {
    const N = dias ?? 30;
    let vs = await vencimentosDasMotos(usuario.locadoraId);
    if (placa) {
      const v = await acharVeiculo(usuario, placa);
      if (!v) return { ok: false, erro: `Moto ${placa} não encontrada.` };
      vs = vs.filter((x) => x.veiculoId === v.id);
    }
    vs = vs.filter((v) => !v.pagoEm && v.dias <= N).sort((a, b) => a.dias - b.dias);
    return {
      ok: true,
      total: vs.length,
      itens: vs.map((v) => ({
        placa: v.placa,
        tipo: v.tipo,
        titulo: tituloVencimento(v),
        vencimento: v.vencimento,
        diasAteVencer: v.dias,
      })),
    };
  },
};

const marcarVencimentoPago: Tool<
  z.ZodObject<{
    placa: z.ZodString;
    tipo: z.ZodString;
    ano: z.ZodNumber;
    parcela: z.ZodOptional<z.ZodNumber>;
    valor: z.ZodNumber;
    dataPagamento: z.ZodOptional<z.ZodString>;
    confirmado: z.ZodOptional<z.ZodBoolean>;
  }>
> = {
  name: "marcar_vencimento_pago",
  description: "Dá baixa num licenciamento ou parcela de IPVA pago. tipo deve ser 'licenciamento' ou 'ipva'. Para IPVA, informe a parcela.",
  schema: z.object({
    placa: z.string(),
    tipo: z.string().describe("'licenciamento' ou 'ipva'"),
    ano: z.number().int().min(2000).max(2100),
    parcela: z.number().int().min(0).max(12).optional(),
    valor: z.number().nonnegative(),
    dataPagamento: z.string().optional(),
    confirmado: z.boolean().optional(),
  }),
  async run(usuario, args) {
    const tipo = args.tipo === "licenciamento" || args.tipo === "ipva" ? args.tipo : null;
    if (!tipo) return { ok: false, erro: "tipo deve ser 'licenciamento' ou 'ipva'" };
    const v = await acharVeiculo(usuario, args.placa);
    if (!v) return { ok: false, erro: `Moto ${args.placa} não encontrada.` };
    const parcela = tipo === "ipva" ? args.parcela ?? 1 : 0;
    const data = args.dataPagamento ? parseDateOnly(args.dataPagamento) : new Date();
    const preview = {
      placa: v.placa,
      tipo,
      ano: args.ano,
      parcela,
      valor: formatBRL(args.valor),
      data: formatDate(data),
    };
    if (!args.confirmado) {
      return { ok: true, previa: preview, proxima_etapa: "Confirme e repita com confirmado=true." };
    }
    const chave = { veiculoId_tipo_ano_parcela: { veiculoId: v.id, tipo, ano: args.ano, parcela } };
    const anterior = await prisma.pagamentoDocumento.findUnique({ where: chave });
    let transacaoId: string | null = anterior?.transacaoId ?? null;
    if (args.valor > 0) {
      const dadosTx = {
        valor: args.valor,
        dataPagamento: data,
        dataVencimento: data,
        status: "pago" as const,
        observacao:
          tipo === "licenciamento"
            ? `Licenciamento ${args.ano} · ${v.placa}`
            : `IPVA ${args.ano} parcela ${parcela} · ${v.placa}`,
      };
      if (transacaoId) {
        await prisma.transacao.update({ where: { id: transacaoId }, data: dadosTx });
      } else {
        const t = await prisma.transacao.create({
          data: {
            ...dadosTx,
            locadoraId: usuario.locadoraId,
            veiculoId: v.id,
            tipo: "saida",
            categoria: ((tipo === "licenciamento" ? "licenciamento" : "ipva") as unknown) as never,
          },
          select: { id: true },
        });
        transacaoId = t.id;
      }
    }
    await prisma.pagamentoDocumento.upsert({
      where: chave,
      update: { dataPagamento: data, valor: args.valor || null, transacaoId },
      create: { veiculoId: v.id, tipo, ano: args.ano, parcela, dataPagamento: data, valor: args.valor || null, transacaoId },
    });
    return { ok: true, salvo: true, ...preview };
  },
};

const alertasAtivos: Tool<z.ZodObject<Record<string, never>>> = {
  name: "alertas_ativos",
  description: "Lista os alertas ativos (o que aparece no sininho): rastreamento, documentos vencendo, financeiros.",
  schema: z.object({}),
  async run(usuario) {
    const { buscarAlertas } = await import("@/lib/alertas");
    const a = await buscarAlertas(usuario.locadoraId, usuario.id);
    return {
      rastreamento: a.rastreio.map((r) => ({ titulo: r.titulo, detalhe: r.detalhe, critico: r.critico })),
      documentos: a.documentos.map((d) => ({ placa: d.placa, titulo: tituloVencimento(d), diasAteVencer: d.dias, vencimento: d.vencimento })),
      financeiros: a.financeiro.map((f) => ({ titulo: f.titulo, detalhe: f.detalhe, valor: f.valor, dia: f.dia })),
      total: a.rastreio.length + a.documentos.length + a.financeiro.length,
    };
  },
};

const motosForaDaCerca: Tool<z.ZodObject<Record<string, never>>> = {
  name: "motos_fora_da_cerca",
  description: "Lista as motos atualmente fora da cerca eletrônica cadastrada. Vazio = todas dentro ou cerca não configurada.",
  schema: z.object({}),
  async run(usuario) {
    const loc = await prisma.locadora.findUnique({
      where: { id: usuario.locadoraId },
      select: { cercaLat: true, cercaLng: true, cercaRaioKm: true },
    });
    if (!loc?.cercaLat || !loc?.cercaLng || !loc?.cercaRaioKm) {
      return { ok: true, cercaConfigurada: false, mensagem: "Cerca eletrônica não configurada." };
    }
    const raio = Number(loc.cercaRaioKm);
    const cLat = Number(loc.cercaLat);
    const cLng = Number(loc.cercaLng);
    const motos = await prisma.rastreioStatus.findMany({
      where: { locadoraId: usuario.locadoraId, lat: { not: null }, lon: { not: null } },
      include: { veiculo: { select: { placa: true, marca: true, modelo: true } } },
    });
    const fora = motos
      .map((m) => ({ m, dist: distanciaKm(cLat, cLng, m.lat!, m.lon!) }))
      .filter((x) => x.dist > raio);
    return {
      ok: true,
      cercaConfigurada: true,
      raioKm: raio,
      total: fora.length,
      motos: fora.map((x) => ({
        placa: x.m.veiculo.placa,
        distanciaKm: Math.round(x.dist * 10) / 10,
        endereco: x.m.endereco,
        posicaoEm: x.m.posicaoEm?.toISOString() ?? null,
        linkMapa: `https://www.google.com/maps?q=${x.m.lat},${x.m.lon}`,
      })),
    };
  },
};

const relatorioMensal: Tool<z.ZodObject<{ mes: z.ZodOptional<z.ZodString> }>> = {
  name: "relatorio_mensal",
  description: "Entradas, saídas e lucro de um mês. Passe mes como AAAA-MM (padrão: mês atual). Inclui top 3 motos mais lucrativas e top 3 categorias de despesa.",
  schema: z.object({
    mes: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  }),
  async run(usuario, { mes }) {
    const [y, m] = mes ? mes.split("-").map(Number) : [new Date().getFullYear(), new Date().getMonth() + 1];
    const inicio = startOfMonth(new Date(y, m - 1, 1));
    const fim = endOfMonth(inicio);
    const txs = await prisma.transacao.findMany({
      where: {
        locadoraId: usuario.locadoraId,
        status: "pago",
        dataPagamento: { gte: inicio, lte: fim },
      },
      select: { tipo: true, categoria: true, valor: true, veiculoId: true, veiculo: { select: { placa: true } } },
    });
    const entradas = txs.filter((t) => t.tipo === "entrada").reduce((s, t) => s + Number(t.valor), 0);
    const saidas = txs.filter((t) => t.tipo === "saida").reduce((s, t) => s + Number(t.valor), 0);
    const porMoto = new Map<string, { placa: string; lucro: number }>();
    for (const t of txs) {
      if (!t.veiculoId) continue;
      const s = porMoto.get(t.veiculoId) ?? { placa: t.veiculo?.placa ?? "?", lucro: 0 };
      s.lucro += (t.tipo === "entrada" ? 1 : -1) * Number(t.valor);
      porMoto.set(t.veiculoId, s);
    }
    const topMotos = [...porMoto.values()].sort((a, b) => b.lucro - a.lucro).slice(0, 3);
    const porCategoria = new Map<string, number>();
    for (const t of txs.filter((x) => x.tipo === "saida")) {
      porCategoria.set(t.categoria, (porCategoria.get(t.categoria) ?? 0) + Number(t.valor));
    }
    const topDespesas = [...porCategoria.entries()]
      .map(([categoria, valor]) => ({ categoria, valor }))
      .sort((a, b) => b.valor - a.valor)
      .slice(0, 3);
    return {
      ok: true,
      mes: `${y}-${String(m).padStart(2, "0")}`,
      entradas: Math.round(entradas * 100) / 100,
      saidas: Math.round(saidas * 100) / 100,
      lucro: Math.round((entradas - saidas) * 100) / 100,
      motosMaisLucrativas: topMotos,
      maioresDespesas: topDespesas,
    };
  },
};

const cadastrarMoto: Tool<
  z.ZodObject<{
    placa: z.ZodString;
    marca: z.ZodString;
    modelo: z.ZodString;
    ano: z.ZodOptional<z.ZodNumber>;
    cor: z.ZodOptional<z.ZodString>;
    renavam: z.ZodOptional<z.ZodString>;
    chassi: z.ZodOptional<z.ZodString>;
    kmAtual: z.ZodOptional<z.ZodNumber>;
    propria: z.ZodOptional<z.ZodBoolean>;
    donoNome: z.ZodOptional<z.ZodString>;
    vendedor: z.ZodOptional<z.ZodString>;
    valorCompra: z.ZodOptional<z.ZodNumber>;
    confirmado: z.ZodOptional<z.ZodBoolean>;
  }>
> = {
  name: "cadastrar_moto",
  description:
    "Cadastra uma moto nova na frota. Campos obrigatórios: placa, marca, modelo. Campos opcionais ao gosto. " +
    "Se a moto é de investidor (propria=false), tenta vincular pelo donoNome; se não achar, retorna lista de investidores para você escolher. " +
    "Depois de cadastrar, chame `anexar_documento_moto` com o veiculoId para o usuário anexar o CRLV e/ou a foto.",
  schema: z.object({
    placa: z.string(),
    marca: z.string(),
    modelo: z.string(),
    ano: z.number().int().min(1950).max(2100).optional(),
    cor: z.string().optional(),
    renavam: z.string().optional(),
    chassi: z.string().optional(),
    kmAtual: z.number().int().min(0).optional(),
    propria: z.boolean().optional().describe("true = da locadora; false = de investidor"),
    donoNome: z.string().optional().describe("Nome do investidor quando propria=false"),
    vendedor: z.string().optional(),
    valorCompra: z.number().positive().optional(),
    confirmado: z.boolean().optional(),
  }),
  async run(usuario, args) {
    const placa = args.placa.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (placa.length < 6) return { ok: false, erro: "Placa inválida." };
    const existente = await prisma.veiculo.findFirst({
      where: { locadoraId: usuario.locadoraId, placa },
      select: { id: true },
    });
    if (existente) return { ok: false, erro: `Já existe moto com placa ${placa} (id ${existente.id}).` };

    const propria = args.propria ?? true;
    let donoId: string | null = null;
    let investidorIdLogin: string | null = null;
    if (!propria) {
      if (!args.donoNome) {
        const invs = await prisma.investidor.findMany({
          where: { locadoraId: usuario.locadoraId },
          select: { id: true, nome: true },
          orderBy: { nome: "asc" },
        });
        return {
          ok: false,
          erro: "Esta moto é de investidor, mas o donoNome não foi informado.",
          investidoresDisponiveis: invs.map((i) => i.nome),
          proxima_etapa: "Pergunte ao usuário qual investidor é o dono e refaça a chamada com donoNome.",
        };
      }
      const dono = await prisma.investidor.findFirst({
        where: { locadoraId: usuario.locadoraId, nome: { contains: args.donoNome, mode: "insensitive" } },
        select: { id: true, usuarioId: true, nome: true },
      });
      if (!dono) {
        const invs = await prisma.investidor.findMany({
          where: { locadoraId: usuario.locadoraId },
          select: { nome: true },
          orderBy: { nome: "asc" },
        });
        return {
          ok: false,
          erro: `Investidor "${args.donoNome}" não encontrado.`,
          investidoresDisponiveis: invs.map((i) => i.nome),
        };
      }
      donoId = dono.id;
      investidorIdLogin = dono.usuarioId;
    }

    const preview = {
      placa,
      marca: args.marca,
      modelo: args.modelo,
      ano: args.ano ?? null,
      cor: args.cor ?? null,
      kmAtual: args.kmAtual ?? null,
      propria,
      dono: propria ? "Própria" : args.donoNome,
      vendedor: args.vendedor ?? null,
      valorCompra: args.valorCompra ? formatBRL(args.valorCompra) : null,
    };
    if (!args.confirmado) {
      return { ok: true, previa: preview, proxima_etapa: "Confirme e repita com confirmado=true." };
    }
    const v = await prisma.veiculo.create({
      data: {
        locadoraId: usuario.locadoraId,
        tipo: "moto",
        placa,
        marca: args.marca,
        modelo: args.modelo,
        ano: args.ano ?? null,
        cor: args.cor ?? null,
        renavam: args.renavam ?? null,
        chassi: args.chassi ?? null,
        kmAtual: args.kmAtual ?? null,
        propria,
        donoId,
        investidorId: investidorIdLogin,
        vendedor: args.vendedor ?? null,
        valorCompra: args.valorCompra ?? null,
        status: "disponivel",
      },
      select: { id: true },
    });
    return {
      ok: true,
      salvo: true,
      veiculoId: v.id,
      ...preview,
      proxima_etapa: "Para anexar CRLV e foto, chame anexar_documento_moto com veiculoId=" + v.id,
    };
  },
};

const anexarDocumentoMoto: Tool<z.ZodObject<{ veiculoId: z.ZodString }>> = {
  name: "anexar_documento_moto",
  description:
    "Gera um link temporário (1 hora) para uma página do app onde o usuário anexa CRLV e/ou foto da moto. Mande a URL para o usuário.",
  schema: z.object({ veiculoId: z.string() }),
  async run(usuario, { veiculoId }) {
    const v = await prisma.veiculo.findFirst({
      where: { id: veiculoId, locadoraId: usuario.locadoraId },
      select: { id: true, placa: true },
    });
    if (!v) return { ok: false, erro: "Moto não encontrada." };
    const token = gerarTokenUpload({
      escopo: "veiculo",
      veiculoId: v.id,
      locadoraId: usuario.locadoraId,
      expiraEm: Date.now() + 60 * 60 * 1000,
    });
    const base =
      process.env.NEXT_PUBLIC_APP_URL ?? process.env.APP_URL ?? "https://app.vibratomotos.com.br";
    return {
      ok: true,
      placa: v.placa,
      url: `${base.replace(/\/$/, "")}/anexar-moto/${token}`,
      expiraEm: "1 hora",
      instrucao: "Abra o link no navegador. A página aceita o CRLV e a foto (pode mandar os dois ou só um).",
    };
  },
};

// --- acessos ao portal ----------------------------------------------

const acessosPortal: Tool<
  z.ZodObject<{
    filtro: z.ZodOptional<z.ZodString>;
  }>
> = {
  name: "acessos_portal",
  description:
    "Lista a situação de acesso ao portal do locatário de cada cliente com locação ativa. " +
    "Mostra se já entrou, se a senha ainda é o CPF, quando foi o último acesso e se está bloqueado por tentativas. " +
    "filtro opcional: 'entrou' | 'pendente' (senha ainda é CPF) | 'bloqueado' | 'nunca' (nunca acessou). Sem filtro lista todos.",
  schema: z.object({ filtro: z.string().optional() }),
  async run(usuario, { filtro }) {
    const clientes = await prisma.cliente.findMany({
      where: {
        locadoraId: usuario.locadoraId,
        locacoes: { some: { status: "ativa" } },
      },
      select: {
        id: true,
        nome: true,
        cpf: true,
        telefone: true,
        portalSenhaHash: true,
        portalAceiteEm: true,
        portalUltimoAcesso: true,
        portalBloqueadoAte: true,
        locacoes: {
          where: { status: "ativa" },
          select: { veiculo: { select: { placa: true } } },
          take: 1,
        },
      },
      orderBy: { nome: "asc" },
    });

    const agora = new Date();
    const itens = clientes.map((c) => {
      const ativo = !!(c.portalSenhaHash && c.portalAceiteEm);
      const bloqueado = !!(c.portalBloqueadoAte && c.portalBloqueadoAte > agora);
      return {
        clienteId: c.id,
        nome: c.nome,
        cpf: c.cpf,
        telefone: c.telefone,
        placa: c.locacoes[0]?.veiculo.placa ?? null,
        situacao: ativo ? "entrou" : "pendente",
        nuncaAcessou: !c.portalUltimoAcesso,
        ultimoAcesso: c.portalUltimoAcesso?.toISOString() ?? null,
        bloqueado,
        bloqueadoAte: c.portalBloqueadoAte?.toISOString() ?? null,
      };
    });

    const f = (filtro ?? "").toLowerCase().trim();
    const filtrados =
      f === "entrou"
        ? itens.filter((i) => i.situacao === "entrou")
        : f === "pendente"
          ? itens.filter((i) => i.situacao === "pendente")
          : f === "bloqueado"
            ? itens.filter((i) => i.bloqueado)
            : f === "nunca"
              ? itens.filter((i) => i.nuncaAcessou)
              : itens;

    return {
      resumo: {
        total: itens.length,
        entraram: itens.filter((i) => i.situacao === "entrou").length,
        pendentes: itens.filter((i) => i.situacao === "pendente").length,
        nuncaAcessaram: itens.filter((i) => i.nuncaAcessou).length,
        bloqueados: itens.filter((i) => i.bloqueado).length,
      },
      itens: filtrados,
    };
  },
};

// --- registro -------------------------------------------------------

export const TOOLS = [
  resumoDoDia,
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
  cadastrarCliente,
  lancarDespesa,
  ondeEstaMoto,
  vencimentosProximos,
  marcarVencimentoPago,
  alertasAtivos,
  motosForaDaCerca,
  relatorioMensal,
  cadastrarMoto,
  anexarDocumentoMoto,
  acessosPortal,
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
