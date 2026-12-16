import "server-only";
import { addDays } from "date-fns";
import { prisma } from "@/lib/prisma";
import { chaveDia } from "@/lib/pagamentos";
import { hojeLocal, diasEntre } from "@/lib/cobranca";

// Licenciamento e IPVA pelo calendário do Detran-CE: o vencimento de cada moto
// sai do último dígito da placa (final 1 a 0) e do calendário cadastrado do ano.

export type TipoDocumento = "licenciamento" | "ipva";

/** Quantos dias antes do vencimento o item entra no sininho. */
export const DIAS_AVISO = 15;

/** Último dígito da placa (ABC1234 → 4, ABC1D23 → 3), ou null. */
export function finalDaPlaca(placa: string): number | null {
  const m = placa.match(/(\d)\D*$/);
  return m ? Number(m[1]) : null;
}

export interface Vencimento {
  veiculoId: string;
  placa: string;
  modelo: string | null;
  tipo: TipoDocumento;
  ano: number;
  parcela: number; // 0 no licenciamento
  vencimento: string; // aaaa-mm-dd
  dias: number; // dias até vencer (negativo = vencido)
  pagoEm: string | null; // aaaa-mm-dd
  valor: string | null;
}

export function tituloVencimento(v: Pick<Vencimento, "tipo" | "ano" | "parcela">): string {
  return v.tipo === "licenciamento"
    ? `Licenciamento ${v.ano}`
    : `IPVA ${v.ano} · parcela ${v.parcela}`;
}

const chavePg = (veiculoId: string, tipo: string, ano: number, parcela: number) =>
  `${veiculoId}|${tipo}|${ano}|${parcela}`;

/**
 * Vencimentos (licenciamento e parcelas do IPVA) das motos da locadora,
 * já cruzados com o que foi pago.
 * - `ate`: só vencimentos até esta data (aaaa-mm-dd).
 * - `veiculoId`: só de uma moto.
 */
export async function vencimentosDasMotos(
  locadoraId: string,
  opts: { ate?: string; veiculoId?: string; veiculoWhere?: Record<string, unknown> } = {},
): Promise<Vencimento[]> {
  const hoje = hojeLocal();
  const ateData = opts.ate
    ? (() => {
        const [y, m, d] = opts.ate!.split("-").map(Number);
        return new Date(y, m - 1, d, 23, 59, 59);
      })()
    : undefined;
  const filtroData = ateData ? { vencimento: { lte: ateData } } : {};

  const [veiculos, lic, ipva] = await Promise.all([
    prisma.veiculo.findMany({
      where: {
        locadoraId,
        ...(opts.veiculoId ? { id: opts.veiculoId } : {}),
        ...(opts.veiculoWhere ?? {}),
      },
      select: {
        id: true,
        placa: true,
        marca: true,
        modelo: true,
        pagamentosDocumento: {
          select: { tipo: true, ano: true, parcela: true, dataPagamento: true, valor: true },
        },
      },
    }),
    prisma.vencimentoLicenciamento.findMany({ where: { locadoraId, ...filtroData } }),
    prisma.parcelaIpva.findMany({ where: { locadoraId, ...filtroData } }),
  ]);

  const out: Vencimento[] = [];
  for (const v of veiculos) {
    const final = finalDaPlaca(v.placa);
    if (final == null) continue;
    const pagos = new Map(
      v.pagamentosDocumento.map((p) => [chavePg(v.id, p.tipo, p.ano, p.parcela), p]),
    );
    const modelo = [v.marca, v.modelo].filter(Boolean).join(" ") || null;
    const add = (tipo: TipoDocumento, ano: number, parcela: number, venc: Date) => {
      const dia = chaveDia(venc);
      const pg = pagos.get(chavePg(v.id, tipo, ano, parcela));
      out.push({
        veiculoId: v.id,
        placa: v.placa,
        modelo,
        tipo,
        ano,
        parcela,
        vencimento: dia,
        dias: diasEntre(hoje, dia),
        pagoEm: pg ? chaveDia(pg.dataPagamento) : null,
        valor: pg?.valor?.toString() ?? null,
      });
    };
    for (const l of lic) if (l.final === final) add("licenciamento", l.ano, 0, l.vencimento);
    for (const p of ipva) if (p.final === final) add("ipva", p.ano, p.parcela, p.vencimento);
  }
  out.sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.placa.localeCompare(b.placa));
  return out;
}

/** Não pagos que vencem em até DIAS_AVISO dias, e os já vencidos. */
export async function vencimentosEmAberto(locadoraId: string): Promise<Vencimento[]> {
  const [y, m, d] = hojeLocal().split("-").map(Number);
  const ate = chaveDia(addDays(new Date(y, m - 1, d), DIAS_AVISO));
  const todos = await vencimentosDasMotos(locadoraId, { ate });
  return todos.filter((v) => !v.pagoEm);
}
