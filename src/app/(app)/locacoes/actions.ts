"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/auth";
import { parseDateOnly } from "@/lib/utils";
import { uploadObject } from "@/lib/storage";

export type LocacaoFormState = { ok?: boolean; id?: string; error?: string } | undefined;

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const TIPOS_OK = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "application/pdf",
];

/** Sobe os anexos do formulário (campo "anexos") como Documentos da locação. Best-effort. */
async function salvarAnexosLocacao(
  formData: FormData,
  locadoraId: string,
  locacaoId: string,
  veiculoId: string,
) {
  const arquivos = formData
    .getAll("anexos")
    .filter((a): a is File => a instanceof File && a.size > 0);
  for (const arquivo of arquivos) {
    if (arquivo.size > MAX_BYTES) continue;
    if (arquivo.type && !TIPOS_OK.includes(arquivo.type)) continue;
    const safeName = arquivo.name.replace(/[^\w.\-]+/g, "_").slice(-80);
    const chave = `documentos/${locadoraId}/${crypto.randomUUID()}-${safeName}`;
    try {
      const buffer = Buffer.from(await arquivo.arrayBuffer());
      await uploadObject(chave, buffer, arquivo.type || undefined);
      await prisma.documento.create({
        data: { locadoraId, locacaoId, veiculoId, nome: arquivo.name, chave },
      });
    } catch {
      // ignora falha de um anexo; não bloqueia a locação
    }
  }
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * Mantém a entrada de "Caução" nas Finanças sincronizada com a locação.
 * Pendente/parcelada => lançamento pendente; caso contrário => pago na data de início.
 * Sem valor => remove o lançamento.
 */
async function sincronizarCaucao(
  tx: Tx,
  locadoraId: string,
  locacaoId: string,
  veiculoId: string,
  valor: number | null,
  dataInicio: Date,
  pendente: boolean,
  statusMudou: boolean,
) {
  const existente = await tx.transacao.findFirst({
    where: { locadoraId, locacaoId, categoria: "caucao", tipo: "entrada" },
    select: { id: true },
  });
  if (!valor || valor <= 0) {
    if (existente) await tx.transacao.delete({ where: { id: existente.id } });
    return;
  }
  const status = pendente ? ("pendente" as const) : ("pago" as const);
  const dataPagamento = pendente ? null : dataInicio;
  if (existente) {
    await tx.transacao.update({
      where: { id: existente.id },
      data: {
        valor,
        veiculoId,
        ...(statusMudou ? { status, dataPagamento } : {}),
      },
    });
  } else {
    await tx.transacao.create({
      data: {
        locadoraId,
        locacaoId,
        veiculoId,
        tipo: "entrada",
        categoria: "caucao",
        valor,
        dataVencimento: dataInicio,
        dataPagamento,
        status,
        observacao: "Caução da locação",
      },
    });
  }
}

const emptyToNull = (v: unknown) => (v === "" || v === undefined ? null : v);
const numNull = z.preprocess(emptyToNull, z.coerce.number().nullable());
const intNull = z.preprocess(emptyToNull, z.coerce.number().int().nullable());
const strNull = z.preprocess(emptyToNull, z.string().nullable());

/**
 * Contrato escolhido na locação: precisa ser da locadora e, se a moto tiver
 * contratos definidos, um deles. Retorna também se é de intenção de compra.
 */
async function modeloEscolhido(
  locadoraId: string,
  veiculoId: string,
  modeloId: string | null,
): Promise<{ id: string; compra: boolean } | null | string> {
  if (!modeloId) return null;
  const m = await prisma.modeloContrato.findFirst({
    where: { id: modeloId, locadoraId },
    select: { id: true, compra: true },
  });
  if (!m) return "Contrato inválido";
  const daMoto = await prisma.modeloContrato.findMany({
    where: { locadoraId, veiculos: { some: { id: veiculoId } } },
    select: { id: true },
  });
  if (daMoto.length && !daMoto.some((x) => x.id === m.id))
    return "Este contrato não está liberado para a moto escolhida.";
  return m;
}

const schema = z
  .object({
    veiculoId: z.string().min(1, "Selecione o veículo"),
    modeloContratoId: strNull,
    // cliente
    clienteMode: z.enum(["existente", "novo"]),
    clienteId: strNull,
    novoNome: strNull,
    novoCpf: strNull,
    novoTelefone: strNull,
    novoEmail: strNull,
    novoCnh: strNull,
    // valores
    valorAluguel: z.coerce.number().min(0, "Informe o valor do aluguel"),
    valorCaucao: numNull,
    multaAtraso: numNull,
    jurosMes: numNull,
    // prazos
    dataInicio: z.string().min(1, "Informe a data de início"),
    dataProximoPagamento: strNull,
    tempoMinimoDias: intNull,
    frequenciaPagamento: z.enum([
      "diario",
      "semanal",
      "quinzenal",
      "mensal",
    ]),
    // operacional
    localRetirada: strNull,
    localDevolucao: strNull,
    kmEntrega: intNull,
    nivelCombustivel: strNull,
    franquiaKmDiaria: intNull,
    raioCirculacao: strNull,
    atendenteId: strNull,
    // flags
    seguroTerceiros: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
    promessaCompra: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
    caucaoPendente: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
    caucaoParcelada: z.preprocess(
      (v) => v === "on" || v === "true",
      z.boolean(),
    ),
    status: z.enum(["ativa", "agendada"]),
  })
  .refine(
    (d) =>
      d.clienteMode === "existente"
        ? !!d.clienteId
        : !!d.novoNome && d.novoNome.trim().length > 0,
    { message: "Selecione ou cadastre um locatário", path: ["clienteId"] },
  );

export async function createLocacao(
  _prev: LocacaoFormState,
  formData: FormData,
): Promise<LocacaoFormState> {
  const usuario = await requireStaff();

  const parsed = schema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }
  const d = parsed.data;

  // Garante que o veículo é da locadora e está disponível.
  const veiculo = await prisma.veiculo.findFirst({
    where: { id: d.veiculoId, locadoraId: usuario.locadoraId },
  });
  if (!veiculo) return { error: "Veículo não encontrado" };
  if (veiculo.status !== "disponivel" && d.status === "ativa") {
    return { error: "Este veículo não está disponível para alugar." };
  }
  const modelo = await modeloEscolhido(usuario.locadoraId, d.veiculoId, d.modeloContratoId);
  if (typeof modelo === "string") return { error: modelo };

  const dataInicio = new Date(d.dataInicio);
  const dataProx = d.dataProximoPagamento
    ? parseDateOnly(d.dataProximoPagamento)
    : dataInicio;

  let novaLocacaoId: string;
  try {
    novaLocacaoId = await prisma.$transaction(async (tx) => {
      // Cliente: usa existente ou cria novo.
      let clienteId = d.clienteId;
      if (d.clienteMode === "novo") {
        const cliente = await tx.cliente.create({
          data: {
            locadoraId: usuario.locadoraId,
            nome: d.novoNome!.trim(),
            cpf: d.novoCpf,
            telefone: d.novoTelefone,
            email: d.novoEmail,
            cnhNumero: d.novoCnh,
          },
        });
        clienteId = cliente.id;
      } else {
        // valida que o cliente é da locadora
        const c = await tx.cliente.findFirst({
          where: { id: clienteId!, locadoraId: usuario.locadoraId },
          select: { id: true },
        });
        if (!c) throw new Error("Cliente inválido");
      }

      const nova = await tx.locacao.create({
        data: {
          locadoraId: usuario.locadoraId,
          veiculoId: d.veiculoId,
          clienteId: clienteId!,
          atendenteId: d.atendenteId || usuario.id,
          valorAluguel: d.valorAluguel,
          valorCaucao: d.valorCaucao,
          multaAtraso: d.multaAtraso,
          jurosMes: d.jurosMes,
          dataInicio,
          dataProximoPagamento: dataProx,
          tempoMinimoDias: d.tempoMinimoDias,
          frequenciaPagamento: d.frequenciaPagamento,
          localRetirada: d.localRetirada,
          localDevolucao: d.localDevolucao,
          kmEntrega: d.kmEntrega,
          nivelCombustivel: d.nivelCombustivel,
          franquiaKmDiaria: d.franquiaKmDiaria,
          raioCirculacao: d.raioCirculacao,
          seguroTerceiros: d.seguroTerceiros,
          // Com contrato escolhido, a intenção de compra vem dele.
          promessaCompra: modelo ? modelo.compra : d.promessaCompra,
          modeloContratoId: modelo?.id ?? null,
          caucaoPendente: d.caucaoPendente,
          caucaoParcelada: d.caucaoParcelada,
          status: d.status,
        },
      });

      // Primeira parcela do aluguel, paga no ato do início da locação.
      if (d.valorAluguel > 0) {
        const paga = d.status === "ativa";
        await tx.transacao.create({
          data: {
            locadoraId: usuario.locadoraId,
            locacaoId: nova.id,
            veiculoId: d.veiculoId,
            tipo: "entrada",
            categoria: "aluguel",
            valor: d.valorAluguel,
            dataVencimento: dataInicio,
            dataPagamento: paga ? dataInicio : null,
            status: paga ? "pago" : "pendente",
            observacao: "Primeiro aluguel (início da locação)",
          },
        });
      }

      await sincronizarCaucao(
        tx,
        usuario.locadoraId,
        nova.id,
        d.veiculoId,
        d.valorCaucao,
        dataInicio,
        d.caucaoPendente || d.caucaoParcelada,
        true,
      );

      // Atualiza o status do veículo.
      await tx.veiculo.update({
        where: { id: d.veiculoId },
        data: {
          status: d.status === "agendada" ? "retirada_agendada" : "alugado",
        },
      });

      return nova.id;
    });
  } catch (e) {
    return {
      error:
        e instanceof Error && e.message === "Cliente inválido"
          ? "Cliente inválido"
          : "Não foi possível criar a locação.",
    };
  }

  // Anexos (fora da transação — evita I/O de storage segurando conexão).
  await salvarAnexosLocacao(formData, usuario.locadoraId, novaLocacaoId, d.veiculoId);

  revalidatePath("/locacoes");
  revalidatePath("/frota");
  revalidatePath("/documentos");
  revalidatePath("/financas");
  revalidatePath("/dashboard");
  return { ok: true, id: novaLocacaoId };
}

// Status do veículo derivado da situação da locação.
function veicStatusFor(
  locStatus: "ativa" | "agendada" | "encerrada",
): "alugado" | "retirada_agendada" | "disponivel" {
  if (locStatus === "ativa") return "alugado";
  if (locStatus === "agendada") return "retirada_agendada";
  return "disponivel";
}

const updateSchema = z.object({
  id: z.string().min(1),
  veiculoId: z.string().min(1, "Selecione o veículo"),
  modeloContratoId: strNull,
  clienteId: z.string().min(1, "Selecione o locatário"),
  valorAluguel: z.coerce.number().min(0, "Informe o valor do aluguel"),
  valorCaucao: numNull,
  multaAtraso: numNull,
  jurosMes: numNull,
  dataInicio: z.string().min(1, "Informe a data de início"),
  dataProximoPagamento: strNull,
  tempoMinimoDias: intNull,
  frequenciaPagamento: z.enum(["diario", "semanal", "quinzenal", "mensal"]),
  localRetirada: strNull,
  localDevolucao: strNull,
  kmEntrega: intNull,
  nivelCombustivel: strNull,
  franquiaKmDiaria: intNull,
  raioCirculacao: strNull,
  atendenteId: strNull,
  seguroTerceiros: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
  promessaCompra: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
  caucaoPendente: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
  caucaoParcelada: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
  status: z.enum(["ativa", "agendada", "encerrada"]),
});

export async function updateLocacao(
  _prev: LocacaoFormState,
  formData: FormData,
): Promise<LocacaoFormState> {
  const usuario = await requireStaff();

  const parsed = updateSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }
  const d = parsed.data;

  const existente = await prisma.locacao.findFirst({
    where: { id: d.id, locadoraId: usuario.locadoraId },
  });
  if (!existente) return { error: "Locação não encontrada" };

  // Valida veículo e cliente pertencem à locadora.
  const [veic, cli] = await Promise.all([
    prisma.veiculo.findFirst({
      where: { id: d.veiculoId, locadoraId: usuario.locadoraId },
      select: { id: true },
    }),
    prisma.cliente.findFirst({
      where: { id: d.clienteId, locadoraId: usuario.locadoraId },
      select: { id: true },
    }),
  ]);
  if (!veic) return { error: "Veículo inválido" };
  if (!cli) return { error: "Cliente inválido" };
  const modelo = await modeloEscolhido(usuario.locadoraId, d.veiculoId, d.modeloContratoId);
  if (typeof modelo === "string") return { error: modelo };

  const dataInicio = new Date(d.dataInicio);
  const dataProx = d.dataProximoPagamento
    ? parseDateOnly(d.dataProximoPagamento)
    : dataInicio;
  const veiculoMudou = existente.veiculoId !== d.veiculoId;

  try {
    await prisma.$transaction(async (tx) => {
      await tx.locacao.update({
        where: { id: d.id },
        data: {
          veiculoId: d.veiculoId,
          clienteId: d.clienteId,
          atendenteId: d.atendenteId || existente.atendenteId,
          valorAluguel: d.valorAluguel,
          valorCaucao: d.valorCaucao,
          multaAtraso: d.multaAtraso,
          jurosMes: d.jurosMes,
          dataInicio,
          dataProximoPagamento: dataProx,
          tempoMinimoDias: d.tempoMinimoDias,
          frequenciaPagamento: d.frequenciaPagamento,
          localRetirada: d.localRetirada,
          localDevolucao: d.localDevolucao,
          kmEntrega: d.kmEntrega,
          nivelCombustivel: d.nivelCombustivel,
          franquiaKmDiaria: d.franquiaKmDiaria,
          raioCirculacao: d.raioCirculacao,
          seguroTerceiros: d.seguroTerceiros,
          promessaCompra: modelo ? modelo.compra : d.promessaCompra,
          modeloContratoId: modelo?.id ?? null,
          caucaoPendente: d.caucaoPendente,
          caucaoParcelada: d.caucaoParcelada,
          status: d.status,
          dataEncerramento:
            d.status === "encerrada"
              ? (existente.dataEncerramento ?? new Date())
              : null,
        },
      });

      await sincronizarCaucao(
        tx,
        usuario.locadoraId,
        d.id,
        d.veiculoId,
        d.valorCaucao,
        dataInicio,
        d.caucaoPendente || d.caucaoParcelada,
        // Locações antigas não têm o lançamento; mudança nos flags também reaplica o status.
        existente.caucaoPendente !== d.caucaoPendente ||
          existente.caucaoParcelada !== d.caucaoParcelada,
      );

      // Reconcilia status dos veículos.
      if (veiculoMudou) {
        await tx.veiculo.update({
          where: { id: existente.veiculoId },
          data: { status: "disponivel" },
        });
      }
      await tx.veiculo.update({
        where: { id: d.veiculoId },
        data: { status: veicStatusFor(d.status) },
      });
    });
  } catch {
    return { error: "Não foi possível salvar a locação." };
  }

  // Anexos novos (append).
  await salvarAnexosLocacao(formData, usuario.locadoraId, d.id, d.veiculoId);

  revalidatePath("/locacoes");
  revalidatePath("/frota");
  revalidatePath("/documentos");
  revalidatePath("/financas");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function encerrarLocacao(id: string) {
  const usuario = await requireStaff();
  const locacao = await prisma.locacao.findFirst({
    where: { id, locadoraId: usuario.locadoraId },
  });
  if (!locacao) return;

  await prisma.$transaction(async (tx) => {
    await tx.locacao.update({
      where: { id },
      data: { status: "encerrada", dataEncerramento: new Date() },
    });
    await tx.veiculo.update({
      where: { id: locacao.veiculoId },
      data: { status: "disponivel" },
    });
  });

  revalidatePath("/locacoes");
  revalidatePath("/frota");
}
