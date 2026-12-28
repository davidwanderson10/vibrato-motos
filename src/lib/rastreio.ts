// Sincronização com a RM: situação atual de cada moto, histórico próprio de leituras
// e alertas do sininho. Chamado pelo cron (/api/rm/sync) e pelo botão em Configurações.

import "server-only";
import type { VeiculoStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { distanciaKm } from "@/lib/geo";
import { contasRM, dataRM, listarVeiculosRM, placaNormal, type ContaRM, type VeiculoRM } from "@/lib/rm";

/** Nome da tarefa de sincronização em tarefa_agendada. */
export const TAREFA_SYNC = "rm-sync";

const num = (v: string | undefined, padrao: number) => (v && Number.isFinite(Number(v)) ? Number(v) : padrao);

/** Limites (horas), ajustáveis por variável de ambiente. */
export const LIMITES = {
  semPosicaoAviso: num(process.env.RM_HORAS_SEM_POSICAO, 6),
  semPosicaoCritico: num(process.env.RM_HORAS_SEM_POSICAO_CRITICO, 24),
  syncParada: num(process.env.RM_HORAS_SYNC_PARADA, 26), // cron diário da Vercel + folga
  velocidadeMovimento: 10, // km/h para considerar "andando"
  movimentoRecenteMin: 30, // posição de no máximo 30 min atrás
  snapshotMinutos: 60, // grava leitura repetida no máximo 1x por hora
  retencaoDias: 90,
  horasParadaLocacao: num(process.env.RM_HORAS_PARADA_LOCACAO, 48), // moto alugada sem movimento
  kmSemanaAlto: num(process.env.RM_KM_SEMANA_ALTO, 1200), // uso muito acima da média
};

export type Situacao = "rastreando" | "sem_posicao" | "gps_ruim" | "sem_rastreador";

export const SITUACAO_LABEL: Record<Situacao, string> = {
  rastreando: "Rastreando",
  sem_posicao: "Sem posição recente",
  gps_ruim: "GPS sem sinal confiável",
  sem_rastreador: "Sem rastreador na RM",
};

// Status em que a moto não deveria estar andando (sem locação ativa).
const PARADA: VeiculoStatus[] = [
  "disponivel",
  "em_manutencao",
  "reservado",
  "indisponivel",
  "estoque",
  "aguardando_retirada_oficina",
  "aguardando_orcamento",
  "orcamento_aprovado",
  "reservado_venda",
];
// Status em que não faz sentido cobrar rastreio.
const FORA: VeiculoStatus[] = ["perda_total", "apreendido", "furto_roubo"];

export function horasDesde(d: Date | null | undefined, agora = Date.now()): number | null {
  return d ? (agora - d.getTime()) / 36e5 : null;
}

export function situacaoDe(v: VeiculoRM, agora = Date.now()): Situacao {
  if (!v.equipamento) return "sem_rastreador";
  const p = v.posicao;
  const h = horasDesde(dataRM(p?.data), agora);
  if (!p || h === null) return "sem_posicao";
  if (h > LIMITES.semPosicaoAviso) return "sem_posicao";
  if (p.valida === false) return "gps_ruim";
  return "rastreando";
}

// ---------------------------------------------------------------------------
// Sincronização
// ---------------------------------------------------------------------------

export interface ResultadoConta {
  conta: number;
  nome: string;
  ok: boolean;
  erro?: string;
  veiculos: number;
  vinculados: number;
  semVinculo: string[]; // placas da RM que não existem na frota
}

export interface ResultadoSync {
  contas: ResultadoConta[];
  frotaSemRastreio: string[]; // motos da frota que nenhuma conta da RM enxerga
  duplicadas: string[]; // placa em mais de uma conta (usa a de posição mais recente)
}

interface Candidato {
  conta: ContaRM;
  v: VeiculoRM;
}

export async function sincronizarRM(origem: "cron" | "manual" | "auto"): Promise<ResultadoSync> {
  const contas = contasRM();
  const agora = Date.now();
  const resultado: ResultadoSync = { contas: [], frotaSemRastreio: [], duplicadas: [] };
  if (contas.length === 0) return resultado;

  // 1) Busca as motos de todas as contas.
  const porConta = new Map<number, VeiculoRM[] | Error>();
  for (const c of contas) {
    try {
      porConta.set(c.numero, await listarVeiculosRM(c));
    } catch (e) {
      porConta.set(c.numero, e instanceof Error ? e : new Error(String(e)));
    }
  }

  // 2) Agrupa por placa; se a placa está em mais de uma conta, fica a de posição mais recente.
  const porPlaca = new Map<string, Candidato>();
  for (const c of contas) {
    const lista = porConta.get(c.numero);
    if (!Array.isArray(lista)) continue;
    for (const v of lista) {
      const placa = placaNormal(v.placa);
      if (!placa) continue;
      const atual = porPlaca.get(placa);
      if (!atual) {
        porPlaca.set(placa, { conta: c, v });
        continue;
      }
      if (!resultado.duplicadas.includes(placa)) resultado.duplicadas.push(placa);
      const tA = dataRM(atual.v.posicao?.data)?.getTime() ?? 0;
      const tN = dataRM(v.posicao?.data)?.getTime() ?? 0;
      if (tN > tA) porPlaca.set(placa, { conta: c, v });
    }
  }

  // 3) Casa com a frota (todas as locadoras; placa é única por locadora).
  const frota = await prisma.veiculo.findMany({
    select: {
      id: true,
      locadoraId: true,
      placa: true,
      kmAtual: true,
      rmConta: true,
      rmVeiculoId: true,
      status: true,
      rastreio: { select: { posicaoEm: true, odometroKm: true } },
    },
  });
  const frotaPorPlaca = new Map<string, (typeof frota)[number][]>();
  for (const f of frota) {
    const k = placaNormal(f.placa);
    frotaPorPlaca.set(k, [...(frotaPorPlaca.get(k) ?? []), f]);
  }
  const ultimoSnapshot = new Map(
    (
      await prisma.rastreioSnapshot.groupBy({
        by: ["veiculoId"],
        _max: { criadoEm: true },
        where: { criadoEm: { gte: new Date(agora - LIMITES.snapshotMinutos * 60_000) } },
      })
    ).map((s) => [s.veiculoId, s._max.criadoEm]),
  );

  const contagem = new Map<number, { vinculados: number; semVinculo: string[] }>();
  for (const c of contas) contagem.set(c.numero, { vinculados: 0, semVinculo: [] });
  const vistos = new Set<string>();

  for (const [placa, { conta, v }] of porPlaca) {
    const cont = contagem.get(conta.numero)!;
    const candidatos = frotaPorPlaca.get(placa) ?? [];
    if (candidatos.length !== 1) {
      cont.semVinculo.push(v.placa ?? placa);
      continue;
    }
    const f = candidatos[0];
    vistos.add(f.id);
    cont.vinculados++;

    const p = v.posicao ?? null;
    const posicaoEm = dataRM(p?.data);
    const situacao = situacaoDe(v, agora);
    const odometro = typeof v.odometro === "number" && Number.isFinite(v.odometro) ? v.odometro : null;
    const dados = {
      locadoraId: f.locadoraId,
      rmConta: conta.numero,
      rmVeiculoId: v.id,
      imei: v.equipamento?.imei ?? null,
      situacao,
      posicaoEm,
      lat: typeof p?.latitude === "number" ? p.latitude : null,
      lon: typeof p?.longitude === "number" ? p.longitude : null,
      endereco: p?.endereco ?? null,
      velocidade: typeof p?.velocidade === "number" ? p.velocidade : null,
      ignicao: typeof p?.ignicao === "boolean" ? p.ignicao : null,
      gpsValido: typeof p?.valida === "boolean" ? p.valida : null,
      odometroKm: odometro,
      bruto: JSON.parse(JSON.stringify(v)),
      sincronizadoEm: new Date(agora),
    };

    const mudou =
      f.rastreio?.posicaoEm?.getTime() !== posicaoEm?.getTime() || f.rastreio?.odometroKm !== odometro;
    const gravarSnapshot = mudou || !ultimoSnapshot.has(f.id);
    // O odômetro da RM só sobe o km da moto (nunca baixa o que foi digitado).
    const km = odometro !== null ? Math.round(odometro) : null;
    const subirKm = km !== null && (f.kmAtual === null || km > f.kmAtual);

    await prisma.$transaction([
      prisma.rastreioStatus.upsert({
        where: { veiculoId: f.id },
        create: { veiculoId: f.id, ...dados },
        update: dados,
      }),
      prisma.veiculo.update({
        where: { id: f.id },
        data: { rmConta: conta.numero, rmVeiculoId: v.id, ...(subirKm ? { kmAtual: km } : {}) },
      }),
      ...(gravarSnapshot
        ? [
            prisma.rastreioSnapshot.create({
              data: {
                veiculoId: f.id,
                odometroKm: odometro,
                lat: dados.lat,
                lon: dados.lon,
                velocidade: dados.velocidade,
                ignicao: dados.ignicao,
                situacao,
                posicaoEm,
              },
            }),
          ]
        : []),
    ]);
  }

  // 4) Motos da frota que nenhuma conta enxergou (só conclui se todas as contas responderam).
  const todasOk = contas.every((c) => Array.isArray(porConta.get(c.numero)));
  if (todasOk) {
    const sumiram = frota.filter((f) => !vistos.has(f.id) && (f.rmConta !== null || f.rastreio));
    if (sumiram.length) {
      await prisma.rastreioStatus.updateMany({
        where: { veiculoId: { in: sumiram.map((f) => f.id) } },
        data: { situacao: "sem_rastreador", sincronizadoEm: new Date(agora) },
      });
      await prisma.veiculo.updateMany({
        where: { id: { in: sumiram.map((f) => f.id) } },
        data: { rmConta: null, rmVeiculoId: null },
      });
    }
    resultado.frotaSemRastreio = frota
      .filter((f) => !vistos.has(f.id) && !FORA.includes(f.status) && f.status !== "estoque")
      .map((f) => f.placa)
      .sort();
  }

  // 5) Registro por conta + limpeza do histórico antigo.
  for (const c of contas) {
    const lista = porConta.get(c.numero)!;
    const cont = contagem.get(c.numero)!;
    const r: ResultadoConta = Array.isArray(lista)
      ? { conta: c.numero, nome: c.nome, ok: true, veiculos: lista.length, ...cont }
      : { conta: c.numero, nome: c.nome, ok: false, erro: lista.message, veiculos: 0, vinculados: 0, semVinculo: [] };
    r.semVinculo.sort();
    resultado.contas.push(r);
    await prisma.rastreioExecucao.create({
      data: {
        rmConta: r.conta,
        ok: r.ok,
        erro: r.erro ?? null,
        veiculos: r.veiculos,
        vinculados: r.vinculados,
        semVinculo: r.semVinculo,
        origem,
      },
    });
  }
  await prisma.rastreioSnapshot.deleteMany({
    where: { criadoEm: { lt: new Date(agora - LIMITES.retencaoDias * 864e5) } },
  });
  await prisma.rastreioExecucao.deleteMany({ where: { criadoEm: { lt: new Date(agora - 30 * 864e5) } } });
  // Conta como "última sincronização" para a atualização automática esperar o intervalo.
  await prisma.tarefaAgendada.upsert({
    where: { nome: TAREFA_SYNC },
    create: { nome: TAREFA_SYNC, ultimaEm: new Date() },
    update: { ultimaEm: new Date() },
  });

  return resultado;
}

// ---------------------------------------------------------------------------
// Alertas do sininho
// ---------------------------------------------------------------------------

export interface AlertaRastreio {
  id: string;
  titulo: string;
  detalhe: string;
  critico: boolean;
  href: string;
}

function horasTxt(h: number): string {
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${Math.round(h)}h`;
  return `${Math.round(h / 24)} dias`;
}

export async function alertasRastreio(locadoraId: string): Promise<AlertaRastreio[]> {
  const contas = contasRM();
  if (contas.length === 0) return [];
  const agora = Date.now();
  const out: AlertaRastreio[] = [];

  const loc = await prisma.locadora.findUnique({
    where: { id: locadoraId },
    select: { cercaLat: true, cercaLng: true, cercaRaioKm: true },
  });
  const cerca =
    loc?.cercaLat != null && loc.cercaLng != null && loc.cercaRaioKm != null
      ? { lat: Number(loc.cercaLat), lng: Number(loc.cercaLng), raio: Number(loc.cercaRaioKm) }
      : null;

  // Sincronização parada ou com erro.
  for (const c of contas) {
    const ult = await prisma.rastreioExecucao.findFirst({
      where: { rmConta: c.numero },
      orderBy: { criadoEm: "desc" },
    });
    const ultOk = ult?.ok
      ? ult
      : await prisma.rastreioExecucao.findFirst({ where: { rmConta: c.numero, ok: true }, orderBy: { criadoEm: "desc" } });
    const h = horasDesde(ultOk?.criadoEm ?? null, agora);
    if (ult && !ult.ok) {
      out.push({
        id: `rm-erro-${c.numero}-${ultOk?.id ?? "nunca"}`,
        titulo: `Rastreamento · ${c.nome} com erro`,
        detalhe: ult.erro ?? "Falha ao consultar a RM",
        critico: true,
        href: "/configuracoes",
      });
    } else if (h === null || h > LIMITES.syncParada) {
      out.push({
        id: `rm-parada-${c.numero}-${ultOk?.id ?? "nunca"}`,
        titulo: `Rastreamento · ${c.nome} sem sincronizar`,
        detalhe: h === null ? "Nenhuma sincronização ainda" : `Última sincronização há ${horasTxt(h)}`,
        critico: false,
        href: "/configuracoes",
      });
    }
  }

  const status = await prisma.rastreioStatus.findMany({
    where: { locadoraId },
    include: { veiculo: { select: { id: true, placa: true, status: true, rmConta: true } } },
  });

  // Alertas finos extras: moto parada muito tempo com locação ativa e moto rodando
  // muito acima da média da semana. Pré-busca as locações ativas e os RastreioDia
  // dos últimos 7 dias uma vez só.
  const ativas = await prisma.locacao.findMany({
    where: { locadoraId, status: "ativa" },
    select: { veiculoId: true, cliente: { select: { nome: true } } },
  });
  const porMotoAtiva = new Map(ativas.map((l) => [l.veiculoId, l]));
  const inicio7 = new Date(agora - 7 * 24 * 36e5);
  const dias7 = await prisma.rastreioDia.findMany({
    where: { veiculoId: { in: [...porMotoAtiva.keys(), ...status.map((s) => s.veiculo.id)] }, dia: { gte: inicio7 } },
    select: { veiculoId: true, km: true },
  });
  const kmSemana = new Map<string, number>();
  for (const d of dias7) kmSemana.set(d.veiculoId, (kmSemana.get(d.veiculoId) ?? 0) + d.km);
  for (const s of status) {
    const v = s.veiculo;
    if (FORA.includes(v.status)) continue;
    const h = horasDesde(s.posicaoEm, agora);
    const href = `/frota/${v.id}`;

    if (
      PARADA.includes(v.status) &&
      (s.velocidade ?? 0) > LIMITES.velocidadeMovimento &&
      h !== null &&
      h * 60 <= LIMITES.movimentoRecenteMin
    ) {
      out.push({
        id: `rm-mov-${v.id}-${s.posicaoEm?.getTime() ?? 0}`,
        titulo: `Moto andando sem locação · ${v.placa}`,
        detalhe: `${Math.round(s.velocidade ?? 0)} km/h${s.endereco ? ` · ${s.endereco}` : ""}`,
        critico: true,
        href,
      });
    }
    // Moto alugada sem sinal de movimento há mais de N horas: pode ter parado há
    // tempo demais (chave perdida, desaparecido, moto abandonada).
    const ativa = porMotoAtiva.get(v.id);
    if (ativa && h !== null && h >= LIMITES.horasParadaLocacao && s.situacao === "rastreando") {
      out.push({
        id: `rm-paradaloc-${v.id}-${s.posicaoEm?.getTime() ?? 0}`,
        titulo: `Moto alugada sem movimento · ${v.placa}`,
        detalhe: `Sem reportar nova posição há ${horasTxt(h)} · ${ativa.cliente.nome}${s.endereco ? ` · ${s.endereco}` : ""}`,
        critico: h >= LIMITES.horasParadaLocacao * 2,
        href,
      });
    }

    // Moto rodando muito acima do normal nos últimos 7 dias.
    const km7 = kmSemana.get(v.id) ?? 0;
    if (km7 >= LIMITES.kmSemanaAlto) {
      out.push({
        id: `rm-kmalto-${v.id}-${Math.round(km7)}`,
        titulo: `Uso acima do normal · ${v.placa}`,
        detalhe: `${Math.round(km7)} km rodados nos últimos 7 dias (acima de ${LIMITES.kmSemanaAlto} km)`,
        critico: false,
        href,
      });
    }

    if (cerca && s.lat != null && s.lon != null && s.situacao === "rastreando") {
      const d = distanciaKm(cerca.lat, cerca.lng, s.lat, s.lon);
      if (d > cerca.raio) {
        out.push({
          id: `rm-cerca-${v.id}-${s.posicaoEm?.getTime() ?? 0}`,
          titulo: `Fora da área · ${v.placa}`,
          detalhe: `${d.toFixed(1)} km do centro${s.endereco ? ` · ${s.endereco}` : ""}`,
          critico: true,
          href,
        });
      }
    }
    if (v.status === "estoque") continue; // estoque parado sem sinal é normal
    if (s.situacao === "sem_posicao") {
      out.push({
        id: `rm-pos-${v.id}-${s.posicaoEm?.getTime() ?? "nunca"}`,
        titulo: `Sem posição · ${v.placa}`,
        detalhe: h === null ? "O rastreador nunca enviou posição" : `Última posição há ${horasTxt(h)}`,
        critico: h === null || h > LIMITES.semPosicaoCritico,
        href,
      });
    } else if (s.situacao === "gps_ruim") {
      out.push({
        id: `rm-gps-${v.id}`,
        titulo: `GPS sem sinal confiável · ${v.placa}`,
        detalhe: "O rastreador conecta, mas a posição não é confiável (antena ou instalação)",
        critico: false,
        href,
      });
    } else if (s.situacao === "sem_rastreador") {
      out.push({
        id: `rm-sem-${v.id}`,
        titulo: `Sem rastreador na RM · ${v.placa}`,
        detalhe:
          v.rmConta === null
            ? "A moto não aparece em nenhuma conta da RM"
            : "Cadastrada na RM, mas sem rastreador vinculado",
        critico: false,
        href,
      });
    }
  }
  out.sort((a, b) => Number(b.critico) - Number(a.critico));
  return out;
}
