// Investidores donos de motos: mantém os campos da moto que dependem do dono.
import "server-only";
import { prisma } from "@/lib/prisma";

/**
 * Acerta as motos da locadora conforme o investidor dono (veiculo.donoId):
 * - investidorId = login do investidor (é o que limita o que ele vê no app);
 * - proprietario = nome do investidor (usado nas telas, contratos e Pix);
 * - propria = false.
 * Motos sem dono perdem o vínculo com login de investidor.
 */
export async function sincronizarDonos(locadoraId: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE veiculo v
    SET investidor_id = i.usuario_id, proprietario = i.nome, propria = false
    FROM investidor i
    WHERE v.dono_id = i.id AND v.locadora_id = ${locadoraId}
      AND (v.investidor_id IS DISTINCT FROM i.usuario_id OR v.proprietario IS DISTINCT FROM i.nome OR v.propria)`;
  await prisma.$executeRaw`
    UPDATE veiculo SET investidor_id = NULL
    WHERE locadora_id = ${locadoraId} AND dono_id IS NULL AND investidor_id IS NOT NULL`;
}

/** Investidores ativos para escolher no cadastro da moto. */
export async function opcoesInvestidores(locadoraId: string, incluirId?: string | null) {
  return prisma.investidor.findMany({
    where: { locadoraId, OR: [{ ativo: true }, ...(incluirId ? [{ id: incluirId }] : [])] },
    select: { id: true, nome: true },
    orderBy: { nome: "asc" },
  });
}
