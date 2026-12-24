// Sincronização automática com a RM sem agendador externo: quando alguém abre o app e a
// última sincronização tem mais de RM_HORAS_AUTO horas (padrão 2), ela roda depois que a
// página já foi entregue, sem deixar a tela mais lenta.

import "server-only";
import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { contasRM } from "@/lib/rm";
import { sincronizarRM, TAREFA_SYNC } from "@/lib/rastreio";
import { atualizarResumosDiarios } from "@/lib/rastreio-dia";

const horas = Number(process.env.RM_HORAS_AUTO);
export const INTERVALO_AUTO_H = Number.isFinite(horas) && horas > 0 ? horas : 2;

// Evita consultar o banco a cada página: cada instância do app confere no máximo a cada 5 min.
const CHECAGEM_MS = 5 * 60 * 1000;
let proximaChecagem = 0;

/**
 * Reserva a vez de sincronizar, numa única instrução no banco: só um acesso ganha, mesmo
 * com várias pessoas abrindo o app ao mesmo tempo, e só se o intervalo já passou.
 */
async function reservarVez(): Promise<boolean> {
  const segundos = INTERVALO_AUTO_H * 3600;
  const linhas = await prisma.$queryRaw<{ nome: string }[]>`
    INSERT INTO tarefa_agendada (nome, ultima_em) VALUES (${TAREFA_SYNC}, now())
    ON CONFLICT (nome) DO UPDATE SET ultima_em = now()
    WHERE tarefa_agendada.ultima_em < now() - make_interval(secs => ${segundos}::double precision)
    RETURNING nome`;
  return linhas.length > 0;
}

/** Chamar no layout das telas logadas. Não bloqueia a página. */
export function sincronizarSeAtrasado(): void {
  if (!contasRM().length) return;
  const agora = Date.now();
  if (agora < proximaChecagem) return;
  proximaChecagem = agora + CHECAGEM_MS;
  after(async () => {
    try {
      if (!(await reservarVez())) return;
      await sincronizarRM("auto");
      await atualizarResumosDiarios(25_000);
    } catch (e) {
      console.error("RM sincronização automática", e);
    }
  });
}
