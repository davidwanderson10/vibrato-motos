import { MessageCircle } from "lucide-react";
import { subDays } from "date-fns";
import { prisma } from "@/lib/prisma";
import { datasVencimento, chaveDia, fimDasCobrancas, type Frequencia } from "@/lib/pagamentos";
import {
  calcularAtraso,
  hojeLocal,
  linkWhatsApp,
  mensagemCobranca,
  telefoneWhatsApp,
  type Atraso,
  type RegraAtraso,
} from "@/lib/cobranca";
import { tokenPagamento } from "@/lib/link-pagamento";
import { cn } from "@/lib/utils";


export interface DadosCobranca {
  regra: RegraAtraso;
  chavePix: string | null;
  pixCidade: string;
  locadora: string;
  origem: string; // https://host do app, para montar o link de pagamento
  cobrarDesde: Date | null; // aluguéis vencidos antes disso são ignorados
}

export async function dadosCobranca(locadoraId: string, origem: string): Promise<DadosCobranca> {
  const l = await prisma.locadora.findUniqueOrThrow({
    where: { id: locadoraId },
    select: { nome: true, multaAtraso: true, moraDiaria: true, chavePix: true, pixCidade: true, cobrarDesde: true },
  });
  return {
    regra: { multa: Number(l.multaAtraso), moraDia: Number(l.moraDiaria) },
    chavePix: l.chavePix,
    pixCidade: l.pixCidade,
    locadora: l.nome,
    origem,
    cobrarDesde: l.cobrarDesde,
  };
}

export interface Pendencia {
  id: string;
  valor: number;
  obs: string;
}

/** Encargos (multa/mora) lançados como pendentes, por locação. */
export async function pendenciasPorLocacao(
  locadoraId: string,
): Promise<Map<string, Pendencia[]>> {
  const out = new Map<string, Pendencia[]>();
  const ts = await prisma.transacao.findMany({
    where: {
      locadoraId,
      tipo: "entrada",
      categoria: "multa_atraso",
      status: "pendente",
      locacaoId: { not: null },
    },
    select: { id: true, locacaoId: true, valor: true, observacao: true },
    orderBy: { dataVencimento: "asc" },
  });
  for (const t of ts) {
    const arr = out.get(t.locacaoId!) ?? [];
    arr.push({ id: t.id, valor: Number(t.valor), obs: t.observacao ?? "Encargos em aberto" });
    out.set(t.locacaoId!, arr);
  }
  return out;
}

export const somaPendencias = (ps: Pendencia[] | undefined) =>
  Math.round((ps ?? []).reduce((s, p) => s + p.valor, 0) * 100) / 100;

/** Encargos de hoje + link do WhatsApp com a mensagem pronta para um aluguel pendente. */
export function cobrancaDe(
  c: DadosCobranca,
  p: {
    locacaoId: string;
    cliente: string;
    telefone: string | null;
    placa: string;
    dia: string | null; // null = cobrar só os encargos em aberto
    valor: number;
    pendente?: number;
  },
): { atraso: Atraso; total: number; whatsapp: string | null; linkPix: string | null } {
  const hoje = hojeLocal();
  const atraso = p.dia
    ? calcularAtraso(p.dia, p.valor, c.regra, hoje)
    : { dias: 0, multa: 0, mora: 0, total: 0 };
  const total = Math.round((atraso.total + (p.pendente ?? 0)) * 100) / 100;
  // A página decide o destino do Pix (locadora/Inter ou conta do dono da moto).
  const link = total > 0 ? `${c.origem}/pagar/${tokenPagamento(p.locacaoId, p.dia)}` : null;
  const tel = telefoneWhatsApp(p.telefone);
  const texto = mensagemCobranca({
    cliente: p.cliente,
    locadora: c.locadora,
    placa: p.placa,
    vencimento: p.dia,
    valor: p.valor,
    atraso,
    regra: c.regra,
    pendente: p.pendente,
    link,
    hoje,
  });
  return { atraso, total, whatsapp: tel ? linkWhatsApp(tel, texto) : null, linkPix: link };
}

export interface Atrasado {
  locacaoId: string;
  dia: string | null; // null = só encargos em aberto
  pendente: number;
  total: number;
  clienteNome: string;
  veicPlaca: string;
  valor: number;
  atraso: Atraso;
  whatsapp: string | null;
  linkPix: string | null;
}

/**
 * Aluguéis vencidos e não recebidos nos últimos `janela` dias, de todos os meses
 * (mesma sequência de vencimentos do Checklist).
 */
export async function buscarAtrasados(
  locadoraId: string,
  c: DadosCobranca,
  pendencias: Map<string, Pendencia[]>,
  janela = 45,
  soLocacao?: string, // portal do locatário: só esta locação
): Promise<Atrasado[]> {
  const [y, m, d] = hojeLocal().split("-").map(Number);
  const hoje = new Date(y, m - 1, d);
  let inicio = subDays(hoje, janela);
  // Respeita a data de corte configurada na locadora (nada antes disso vira atraso).
  if (c.cobrarDesde && c.cobrarDesde > inicio) inicio = c.cobrarDesde;
  const ontem = subDays(hoje, 1);

  const locacoes = await prisma.locacao.findMany({
    where: {
      locadoraId,
      ...(soLocacao ? { id: soLocacao } : {}),
      dataInicio: { lte: ontem },
      OR: [{ status: "ativa" }, { status: "encerrada", dataEncerramento: { gte: inicio } }],
    },
    include: {
      cliente: { select: { nome: true, telefone: true } },
      veiculo: { select: { placa: true } },
    },
  });
  if (locacoes.length === 0) return [];
  const pagos = await prisma.transacao.findMany({
    where: {
      locadoraId,
      categoria: "aluguel",
      locacaoId: { in: locacoes.map((l) => l.id) },
      dataVencimento: { gte: subDays(inicio, 1) },
    },
    select: { locacaoId: true, dataVencimento: true },
  });
  const feitos = new Set(pagos.map((p) => `${p.locacaoId}|${chaveDia(p.dataVencimento!)}`));

  const out: Atrasado[] = [];
  const comAtraso = new Set<string>();
  for (const l of locacoes) {
    // Encerrada: não cobra o dia da devolução em diante (a semana é paga adiantada).
    const fimEnc = l.dataEncerramento ? fimDasCobrancas(l.dataEncerramento) : null;
    const fim = fimEnc && fimEnc < ontem ? fimEnc : ontem;
    const datas = datasVencimento(
      l.dataProximoPagamento ?? l.dataInicio,
      l.frequenciaPagamento as Frequencia,
      inicio,
      new Date(fim.getFullYear(), fim.getMonth(), fim.getDate(), 23, 59),
    );
    for (const dd of datas) {
      const dia = chaveDia(dd);
      if (feitos.has(`${l.id}|${dia}`)) continue;
      const valor = Number(l.valorAluguel);
      // Os encargos em aberto entram na cobrança do primeiro aluguel atrasado.
      const pendente = comAtraso.has(l.id) ? 0 : somaPendencias(pendencias.get(l.id));
      const { atraso, total, whatsapp, linkPix } = cobrancaDe(c, {
        locacaoId: l.id,
        cliente: l.cliente.nome,
        telefone: l.cliente.telefone,
        placa: l.veiculo.placa,
        dia,
        valor,
        pendente,
      });
      if (atraso.dias === 0) continue;
      comAtraso.add(l.id);
      out.push({ locacaoId: l.id, dia, pendente, total, clienteNome: l.cliente.nome, veicPlaca: l.veiculo.placa, valor, atraso, whatsapp, linkPix });
    }
  }

  // Locações sem aluguel atrasado, mas com encargos em aberto.
  const semAtraso = [...pendencias.keys()].filter(
    (id) => !comAtraso.has(id) && (!soLocacao || id === soLocacao),
  );
  if (semAtraso.length) {
    const ls = await prisma.locacao.findMany({
      where: { id: { in: semAtraso }, locadoraId },
      include: { cliente: { select: { nome: true, telefone: true } }, veiculo: { select: { placa: true } } },
    });
    for (const l of ls) {
      const pendente = somaPendencias(pendencias.get(l.id));
      const { atraso, total, whatsapp, linkPix } = cobrancaDe(c, {
        locacaoId: l.id,
        cliente: l.cliente.nome,
        telefone: l.cliente.telefone,
        placa: l.veiculo.placa,
        dia: null,
        valor: 0,
        pendente,
      });
      out.push({ locacaoId: l.id, dia: null, pendente, total, clienteNome: l.cliente.nome, veicPlaca: l.veiculo.placa, valor: 0, atraso, whatsapp, linkPix });
    }
  }
  return out.sort((a, b) => (a.dia ?? "0").localeCompare(b.dia ?? "0"));
}

/** Botão que abre o WhatsApp do locatário com a mensagem de cobrança pronta. */
export function CobrarWhatsApp({ href, atrasado }: { href: string | null; atrasado: boolean }) {
  if (!href) {
    return (
      <span
        title="Cliente sem telefone válido no cadastro"
        className="inline-flex cursor-not-allowed items-center gap-1 whitespace-nowrap rounded-lg border border-border px-2 py-1 text-xs text-muted opacity-60"
      >
        <MessageCircle className="h-3.5 w-3.5" /> Sem telefone
      </span>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={atrasado ? "Cobrar pelo WhatsApp (com multa e mora)" : "Enviar lembrete pelo WhatsApp"}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-xs font-medium",
        atrasado
          ? "bg-green-600 text-white hover:bg-green-700"
          : "border border-green-600 text-green-700 hover:bg-green-50",
      )}
    >
      <MessageCircle className="h-3.5 w-3.5" /> {atrasado ? "Cobrar" : "Lembrar"}
    </a>
  );
}
