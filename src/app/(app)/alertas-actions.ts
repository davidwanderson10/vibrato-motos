"use server";

import { subDays } from "date-fns";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";

/** Apaga alertas do sininho só para quem apagou. */
export async function dispensarAlertas(chaves: string[]) {
  const usuario = await requireUser();
  const lista = [...new Set(chaves.filter((c) => typeof c === "string" && c.length > 0 && c.length <= 200))].slice(0, 500);
  if (lista.length === 0) return;
  await prisma.alertaDispensado.createMany({
    data: lista.map((chave) => ({ usuarioId: usuario.id, chave })),
    skipDuplicates: true,
  });
  // Alertas antigos já não voltam (a chave inclui a data), então não precisa guardar para sempre.
  await prisma.alertaDispensado.deleteMany({
    where: { usuarioId: usuario.id, criadoEm: { lt: subDays(new Date(), 120) } },
  });
}
