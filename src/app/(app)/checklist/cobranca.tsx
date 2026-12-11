import { MessageCircle } from "lucide-react";
import { subDays } from "date-fns";
import { prisma } from "@/lib/prisma";
import { datasVencimento, chaveDia, type Frequencia } from "@/lib/pagamentos";
import {
  calcularAtraso,
  hojeLocal,
  linkWhatsApp,
  mensagemCobranca,
  telefoneWhatsApp,
  type Atraso,
  type RegraAtraso,
} from "@/lib/cobranca";
import { cn } from "@/lib/utils";

export interface DadosCobranca {
  regra: RegraAtraso;
  chavePix: string | null;
  locadora: string;
}

export async function dadosCobranca(locadoraId: string): Promise<DadosCobranca> {
  const l = await prisma.locadora.findUniqueOrThrow({
    where: { id: locadoraId },
    select: { nome: true, multaAtraso: true, moraDiaria: true, chavePix: true },
  });
  return {
    regra: { multa: Number(l.multaAtraso), moraDia: Number(l.moraDiaria) },
    chavePix: l.chavePix,
    locadora: l.nome,
  };
}

/** Encargos de hoje + link do WhatsApp com a mensagem pronta para um aluguel pendente. */
export function cobrancaDe(
  c: DadosCobranca,
  p: { cliente: string; telefone: string | null; placa: string; dia: string; valor: number },
): { atraso: Atraso; whatsapp: string | null } {
  const hoje = hojeLocal();
  const atraso = calcularAtraso(p.dia, p.valor, c.regra, hoje);
  const tel = telefoneWhatsApp(p.telefone);
  const texto = mensagemCobranca({
    cliente: p.cliente,
    locadora: c.locadora,
    placa: p.placa,
    vencimento: p.dia,
    valor: p.valor,
    atraso,
    regra: c.regra,
    chavePix: c.chavePix,
    hoje,
  });
  return { atraso, whatsapp: tel ? linkWhatsApp(tel, texto) : null };
}

export interface Atrasado {
  locacaoId: string;
  dia: string;
  clienteNome: string;
  veicPlaca: string;
  valor: number;
  atraso: Atraso;
  whatsapp: string | null;
}

/**
 * Aluguéis vencidos e não recebidos nos últimos `janela` dias, de todos os meses
 * (mesma sequência de vencimentos do Checklist).
 */
export async function buscarAtrasados(
  locadoraId: string,
  c: DadosCobranca,
  janela = 45,
): Promise<Atrasado[]> {
  const [y, m, d] = hojeLocal().split("-").map(Number);
  const hoje = new Date(y, m - 1, d);
  const inicio = subDays(hoje, janela);
  const ontem = subDays(hoje, 1);

  const locacoes = await prisma.locacao.findMany({
    where: {
      locadoraId,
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
  for (const l of locacoes) {
    const fim = l.dataEncerramento && l.dataEncerramento < ontem ? l.dataEncerramento : ontem;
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
      const { atraso, whatsapp } = cobrancaDe(c, {
        cliente: l.cliente.nome,
        telefone: l.cliente.telefone,
        placa: l.veiculo.placa,
        dia,
        valor,
      });
      if (atraso.dias === 0) continue;
      out.push({ locacaoId: l.id, dia, clienteNome: l.cliente.nome, veicPlaca: l.veiculo.placa, valor, atraso, whatsapp });
    }
  }
  return out.sort((a, b) => a.dia.localeCompare(b.dia));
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
