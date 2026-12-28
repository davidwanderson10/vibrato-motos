import "server-only";
import { prisma } from "@/lib/prisma";

export async function registrarAgenteLog(args: {
  locadoraId: string;
  usuarioId: string | null;
  ferramenta: string;
  argumentos: unknown;
  resultado?: string | null;
  erro?: string | null;
}) {
  try {
    await prisma.agenteLog.create({
      data: {
        locadoraId: args.locadoraId,
        usuarioId: args.usuarioId,
        ferramenta: args.ferramenta,
        argumentos: (args.argumentos ?? {}) as object,
        resultado: args.resultado ?? null,
        erro: args.erro ?? null,
      },
    });
  } catch {
    // o log é best-effort; não quebra a ferramenta se falhar
  }
}
