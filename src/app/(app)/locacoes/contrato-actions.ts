"use server";
import { hojeLocal } from "@/lib/cobranca";

import { revalidatePath } from "next/cache";
import { startOfMonth, endOfMonth } from "date-fns";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requirePermissao } from "@/lib/auth";
import { porVeiculoWhere } from "@/lib/permissoes";
import { uploadObject, getObjectBuffer, presignedGetUrl } from "@/lib/storage";
import {
  montarMarcadores,
  preencherModelo,
  erroDeModelo,
  numeroContrato,
  anexarFotos,
  lerImagem,
  type CamposContrato,
  type FotoVistoria,
} from "@/lib/contratos";

const DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Campos de texto do formulário (nome = marcador no modelo). */
const CAMPOS_TEXTO = [
  "numero_contrato",
  "locatario_nome",
  "locatario_nacionalidade",
  "locatario_estado_civil",
  "locatario_profissao",
  "locatario_rg",
  "locatario_cpf",
  "locatario_email",
  "locatario_telefone",
  "locatario_endereco",
  "moto_marca_modelo",
  "moto_placa",
  "moto_renavam",
  "moto_chassi",
  "moto_motor",
  "moto_cor",
  "moto_ano",
  "moto_km",
  "moto_combustivel",
  "moto_acessorios",
  "testemunha1_nome",
  "testemunha1_cpf",
  "testemunha2_nome",
  "testemunha2_cpf",
  "chk_pneus",
  "chk_tracao",
  "chk_freios",
  "chk_iluminacao",
  "chk_retrovisores",
  "chk_carenagens",
  "chk_chaves",
  "chk_oleo",
] as const;

const MAX_FOTOS = 20;
const MAX_FOTO_BYTES = 4 * 1024 * 1024; // já chegam comprimidas (~300 KB)

const CHECKLIST_PADRAO: Record<string, string> = {
  chk_pneus: "NOVOS",
  chk_tracao: "NOVOS",
  chk_freios: "NOVOS",
  chk_iluminacao: "FUNCIONANDO",
  chk_retrovisores: "NOVOS",
  chk_carenagens: "NOVO",
  chk_chaves: "NOVO",
  chk_oleo: "HOJE",
};

export interface ModeloOpcao {
  id: string;
  nome: string;
  compra: boolean;
  investidor: boolean;
}

export interface FotoSalva {
  id: string;
  nome: string;
  url: string;
}

export interface ContratoInicial {
  modelos: ModeloOpcao[];
  modeloSugerido: string | null;
  campos: Record<string, string>;
  fotos: FotoSalva[];
  ultimo: { numero: string; criadoEm: string } | null;
}

async function proximoNumero(locadoraId: string, data: Date) {
  const noMes = await prisma.contratoGerado.count({
    where: {
      locadoraId,
      criadoEm: { gte: startOfMonth(data), lte: endOfMonth(data) },
    },
  });
  return numeroContrato(data, noMes);
}

function enderecoCompleto(c: {
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  estado: string | null;
  cep: string | null;
  endereco: string | null;
}): string {
  const partes = [
    [c.logradouro, c.numero, c.complemento].filter(Boolean).join(", "),
    c.bairro ? `bairro ${c.bairro}` : null,
    [c.cidade, c.estado].filter(Boolean).join("/"),
    c.cep ? `CEP ${c.cep}` : null,
  ].filter(Boolean);
  return partes.length ? partes.join(", ") : (c.endereco ?? "");
}

/** Dados para abrir o formulário de contrato de uma locação, já pré-preenchidos. */
export async function carregarContrato(
  locacaoId: string,
): Promise<ContratoInicial | { error: string }> {
  const usuario = await requirePermissao("locacoes", "editar");
  const loc = await prisma.locacao.findFirst({
    where: { id: locacaoId, locadoraId: usuario.locadoraId, ...porVeiculoWhere(usuario) },
    include: { cliente: true, veiculo: { include: { modelosContrato: { select: { id: true } } } } },
  });
  if (!loc) return { error: "Locação não encontrada" };

  // Só os contratos liberados para a moto (sem nenhum definido, todos).
  const idsDaMoto = loc.veiculo.modelosContrato.map((m) => m.id);
  const [modelos, anteriorDaLocacao, ultimoGeral] = await Promise.all([
    prisma.modeloContrato.findMany({
      where: { locadoraId: usuario.locadoraId, ...(idsDaMoto.length ? { id: { in: idsDaMoto } } : {}) },
      select: { id: true, nome: true, compra: true, investidor: true },
      orderBy: { nome: "asc" },
    }),
    prisma.contratoGerado.findFirst({
      where: { locadoraId: usuario.locadoraId, locacaoId },
      orderBy: { criadoEm: "desc" },
    }),
    prisma.contratoGerado.findFirst({
      where: { locadoraId: usuario.locadoraId },
      orderBy: { criadoEm: "desc" },
    }),
  ]);

  const hoje = new Date();
  const c = loc.cliente;
  const v = loc.veiculo;
  const diaBase = loc.dataProximoPagamento ?? loc.dataInicio;

  // Base: dados atuais da locação, cliente e moto.
  const campos: Record<string, string> = {
    ...CHECKLIST_PADRAO,
    numero_contrato: await proximoNumero(usuario.locadoraId, hoje),
    data: hojeLocal(), // dia em Fortaleza (o servidor roda em UTC)
    dia_semana: String(diaBase.getDay()),
    aluguel: loc.valorAluguel.toString(),
    caucao: loc.valorCaucao?.toString() ?? "",
    semanas: "",
    locatario_nome: c.nome,
    locatario_nacionalidade: c.nacionalidade ?? "brasileiro",
    locatario_estado_civil: c.estadoCivil ?? "",
    locatario_profissao: c.profissao ?? "",
    locatario_rg: c.rg ?? "",
    locatario_cpf: c.cpf ?? "",
    locatario_email: c.email ?? "",
    locatario_telefone: c.telefone ?? "",
    locatario_endereco: enderecoCompleto(c),
    moto_marca_modelo: [v.marca, v.modelo].filter(Boolean).join(" "),
    moto_placa: v.placa,
    moto_renavam: v.renavam ?? "",
    moto_chassi: v.chassi ?? "",
    moto_motor: v.motor ?? "",
    moto_cor: v.cor ?? "",
    moto_ano: v.ano ? String(v.ano) : "",
    moto_km: String(loc.kmEntrega ?? v.kmAtual ?? ""),
    moto_combustivel: loc.nivelCombustivel ?? "",
    moto_acessorios: "",
  };

  // Do último contrato da locadora: testemunhas e prazo da opção de compra.
  const dadosUltimo = (ultimoGeral?.dados ?? {}) as Record<string, string>;
  for (const k of ["testemunha1_nome", "testemunha1_cpf", "testemunha2_nome", "testemunha2_cpf", "semanas"]) {
    if (dadosUltimo[k]) campos[k] = String(dadosUltimo[k]);
  }

  // Já houve contrato desta locação: reabre com o que foi usado (exceto nº e data).
  let fotos: FotoSalva[] = [];
  if (anteriorDaLocacao) {
    const d = anteriorDaLocacao.dados as Record<string, unknown>;
    for (const [k, val] of Object.entries(d)) {
      if (k === "numero_contrato" || k === "data" || k === "fotos" || val == null) continue;
      campos[k] = String(val);
    }
    // Fotos da vistoria do contrato anterior (as que ainda existem).
    const ids = Array.isArray(d.fotos) ? d.fotos.filter((x): x is string => typeof x === "string") : [];
    if (ids.length) {
      const docs = await prisma.documento.findMany({
        where: { id: { in: ids }, locadoraId: usuario.locadoraId, locacaoId },
        select: { id: true, nome: true, chave: true },
      });
      const porId = new Map(docs.map((x) => [x.id, x]));
      fotos = await Promise.all(
        ids
          .map((id) => porId.get(id))
          .filter((x) => x != null)
          .map(async (x) => ({ id: x.id, nome: x.nome, url: await presignedGetUrl(x.chave, 3600) })),
      );
    }
  }

  // Modelo sugerido: mesmo tipo (compra) e mesma propriedade (investidor).
  const modeloAnterior = anteriorDaLocacao?.modeloId
    ? modelos.find((m) => m.id === anteriorDaLocacao.modeloId)
    : undefined;
  const sugerido =
    modelos.find((m) => m.id === loc.modeloContratoId) ??
    modeloAnterior ??
    modelos.find((m) => m.compra === loc.promessaCompra && m.investidor === !v.propria) ??
    modelos.find((m) => m.investidor === !v.propria) ??
    modelos[0];

  return {
    modelos,
    modeloSugerido: sugerido?.id ?? null,
    campos,
    fotos,
    ultimo: anteriorDaLocacao
      ? { numero: anteriorDaLocacao.numero, criadoEm: anteriorDaLocacao.criadoEm.toISOString() }
      : null,
  };
}

const numNull = z.preprocess(
  (v) => (v === "" || v == null ? null : String(v).replace(",", ".")),
  z.coerce.number().min(0).nullable(),
);

const schema = z.object({
  locacaoId: z.string().min(1),
  modeloId: z.string().min(1, "Escolha o modelo de contrato"),
  numero_contrato: z.string().trim().min(1, "Informe o número do contrato"),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data do contrato"),
  dia_semana: z.coerce.number().int().min(0).max(6),
  aluguel: z.preprocess(
    (v) => String(v ?? "").replace(",", "."),
    z.coerce.number({ message: "Informe o valor do aluguel" }).min(0),
  ),
  caucao: numNull,
  semanas: z.preprocess(
    (v) => (v === "" || v == null ? null : v),
    z.coerce.number().int().min(1).nullable(),
  ),
  salvarCadastro: z.preprocess((v) => v === "on", z.boolean()),
});

export type GerarContratoState =
  | { ok: true; url: string; nome: string }
  | { ok?: false; error?: string }
  | undefined;

/** Preenche o modelo, salva o .docx nos Documentos da locação e devolve o link. */
export async function gerarContrato(
  _prev: GerarContratoState,
  formData: FormData,
): Promise<GerarContratoState> {
  const usuario = await requirePermissao("locacoes", "editar");
  const parsed = schema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }
  const d = parsed.data;

  const [loc, modelo] = await Promise.all([
    prisma.locacao.findFirst({
      where: { id: d.locacaoId, locadoraId: usuario.locadoraId, ...porVeiculoWhere(usuario) },
      select: { id: true, veiculoId: true, clienteId: true },
    }),
    prisma.modeloContrato.findFirst({
      where: { id: d.modeloId, locadoraId: usuario.locadoraId },
    }),
  ]);
  if (!loc) return { error: "Locação não encontrada" };
  if (!modelo) return { error: "Modelo não encontrado" };
  if (modelo.compra && !d.semanas)
    return { error: "Informe a quantidade de semanas da opção de compra" };

  const textos: Record<string, string> = {};
  for (const k of CAMPOS_TEXTO) textos[k] = String(formData.get(k) ?? "").trim();
  if (!textos.locatario_nome) return { error: "Informe o nome do locatário" };

  // Fotos da vistoria: novas (já comprimidas no navegador) + as mantidas do contrato anterior.
  const novas = formData
    .getAll("fotos")
    .filter((a): a is File => a instanceof File && a.size > 0);
  const mantidas = formData
    .getAll("fotosExistentes")
    .map(String)
    .filter(Boolean);
  if (novas.length + mantidas.length > MAX_FOTOS)
    return { error: `Envie no máximo ${MAX_FOTOS} fotos da vistoria.` };
  const fotosNovas: (FotoVistoria & { nome: string })[] = [];
  for (const f of novas) {
    if (f.size > MAX_FOTO_BYTES) return { error: `A foto "${f.name}" é grande demais.` };
    const dados = Buffer.from(await f.arrayBuffer());
    const info = lerImagem(dados);
    if (!info) return { error: `A foto "${f.name}" não é JPEG nem PNG.` };
    fotosNovas.push({ ...info, dados, nome: f.name });
  }
  const docsMantidos = mantidas.length
    ? await prisma.documento.findMany({
        where: { id: { in: mantidas }, locadoraId: usuario.locadoraId, locacaoId: loc.id },
        select: { id: true, chave: true },
      })
    : [];
  const fotosMantidas: (FotoVistoria & { id: string })[] = [];
  for (const id of mantidas) {
    const doc = docsMantidos.find((x) => x.id === id);
    if (!doc) continue;
    try {
      const dados = await getObjectBuffer(doc.chave);
      const info = lerImagem(dados);
      if (info) fotosMantidas.push({ ...info, dados, id });
    } catch {
      // foto removida do armazenamento: segue sem ela
    }
  }

  const campos: CamposContrato = {
    ...textos,
    numero_contrato: d.numero_contrato,
    data: d.data,
    dia_semana: d.dia_semana,
    aluguel: d.aluguel,
    caucao: d.caucao,
    semanas: d.semanas,
  };

  let arquivo: Buffer;
  try {
    const base = await getObjectBuffer(modelo.chave);
    arquivo = preencherModelo(base, montarMarcadores(campos));
    const [ano, mes, dia] = d.data.split("-");
    arquivo = anexarFotos(
      arquivo,
      [...fotosMantidas, ...fotosNovas],
      `Estado da motocicleta ${textos.moto_placa} na entrega ao locatário — ${dia}/${mes}/${ano}.`,
    );
  } catch (e) {
    return {
      error:
        e instanceof Error && e.name === "TemplateError"
          ? erroDeModelo(e)
          : "Não foi possível gerar o contrato a partir deste modelo.",
    };
  }

  // Fotos novas viram Documentos da locação (aparecem em Documentos e são reaproveitadas).
  const idsFotos = fotosMantidas.map((f) => f.id);
  for (const [i, f] of fotosNovas.entries()) {
    const nomeFoto = `Vistoria ${textos.moto_placa || "moto"} - contrato ${d.numero_contrato} (${fotosMantidas.length + i + 1}).${f.tipo === "png" ? "png" : "jpg"}`;
    const chaveFoto = `documentos/${usuario.locadoraId}/${crypto.randomUUID()}-${nomeFoto.replace(/[^\w.\-]+/g, "_")}`;
    await uploadObject(chaveFoto, f.dados, `image/${f.tipo}`);
    const doc = await prisma.documento.create({
      data: {
        locadoraId: usuario.locadoraId,
        locacaoId: loc.id,
        veiculoId: loc.veiculoId,
        nome: nomeFoto,
        chave: chaveFoto,
        descricao: "Foto da vistoria de entrega",
        compartilhado: true, // o locatário vê no portal
      },
    });
    idsFotos.push(doc.id);
  }

  const nome = `Contrato ${d.numero_contrato} - ${textos.locatario_nome}.docx`;
  const safeName = nome.replace(/[^\w.\-]+/g, "_").slice(-80);
  const chave = `documentos/${usuario.locadoraId}/${crypto.randomUUID()}-${safeName}`;
  await uploadObject(chave, arquivo, DOCX);

  const doc = await prisma.documento.create({
    data: {
      locadoraId: usuario.locadoraId,
      locacaoId: loc.id,
      veiculoId: loc.veiculoId,
      nome,
      chave,
      descricao: `Contrato gerado do modelo "${modelo.nome}"`,
      compartilhado: true, // o locatário vê no portal
    },
  });
  await prisma.contratoGerado.create({
    data: {
      locadoraId: usuario.locadoraId,
      locacaoId: loc.id,
      modeloId: modelo.id,
      documentoId: doc.id,
      numero: d.numero_contrato,
      dados: {
        ...textos,
        data: d.data,
        dia_semana: String(d.dia_semana),
        aluguel: String(d.aluguel),
        caucao: d.caucao != null ? String(d.caucao) : "",
        semanas: d.semanas != null ? String(d.semanas) : "",
        fotos: idsFotos,
      },
    },
  });

  // Guarda no cadastro o que foi completado no contrato (para os próximos).
  if (d.salvarCadastro) {
    const ou = (s: string) => s || null;
    await prisma.cliente.update({
      where: { id: loc.clienteId },
      data: {
        nacionalidade: ou(textos.locatario_nacionalidade),
        estadoCivil: ou(textos.locatario_estado_civil),
        profissao: ou(textos.locatario_profissao),
        ...(textos.locatario_rg ? { rg: textos.locatario_rg } : {}),
        ...(textos.locatario_cpf ? { cpf: textos.locatario_cpf } : {}),
        ...(textos.locatario_email ? { email: textos.locatario_email } : {}),
        ...(textos.locatario_telefone ? { telefone: textos.locatario_telefone } : {}),
      },
    });
    await prisma.veiculo.update({
      where: { id: loc.veiculoId },
      data: {
        ...(textos.moto_renavam ? { renavam: textos.moto_renavam } : {}),
        ...(textos.moto_chassi ? { chassi: textos.moto_chassi.toUpperCase() } : {}),
        ...(textos.moto_motor ? { motor: textos.moto_motor.toUpperCase() } : {}),
        ...(textos.moto_cor ? { cor: textos.moto_cor } : {}),
      },
    });
  }

  revalidatePath("/locacoes");
  revalidatePath("/documentos");
  revalidatePath("/clientes");
  revalidatePath("/frota");
  return {
    ok: true,
    url: `/api/documentos/${doc.id}/${encodeURIComponent(nome)}`,
    nome,
  };
}
