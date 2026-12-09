// Dados de identificação das motos para filtros e seletores:
// dono (própria ou investidor) e locatário atual.

import type { MotoOpt } from "@/components/moto-filter";

/** `select` do Prisma com o necessário para montar um MotoOpt. */
export const motoInfoSelect = {
  id: true,
  placa: true,
  marca: true,
  modelo: true,
  propria: true,
  proprietario: true,
  investidor: { select: { nome: true } },
  locacoes: {
    where: { status: "ativa" as const },
    select: { cliente: { select: { nome: true } } },
    orderBy: { dataInicio: "desc" as const },
    take: 1,
  },
};

interface MotoInfo {
  id: string;
  placa: string;
  marca: string | null;
  modelo: string | null;
  propria: boolean;
  proprietario: string | null;
  investidor: { nome: string } | null;
  locacoes: { cliente: { nome: string } }[];
}

/** Nome curto (primeiro + último) para caber em tags. */
export function nomeCurto(nome: string): string {
  const partes = nome.trim().split(/\s+/);
  if (partes.length <= 2) return partes.join(" ");
  return `${partes[0]} ${partes[partes.length - 1]}`;
}

/** Rótulo do dono: "Própria" ou o nome do investidor/proprietário. */
export function donoDe(v: Pick<MotoInfo, "propria" | "proprietario" | "investidor">): string {
  if (v.propria) return "Própria";
  const nome = v.investidor?.nome ?? v.proprietario;
  return nome ? nomeCurto(nome) : "Investidor";
}

export function toMotoOpt(v: MotoInfo): MotoOpt {
  return {
    id: v.id,
    placa: v.placa,
    modelo: [v.marca, v.modelo].filter(Boolean).join(" ") || null,
    dono: donoDe(v),
    propria: v.propria,
    locatario: v.locacoes[0]?.cliente.nome ?? null,
  };
}
