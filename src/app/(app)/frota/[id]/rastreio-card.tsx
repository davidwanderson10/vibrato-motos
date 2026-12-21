import Link from "next/link";
// Card de rastreamento (RM) na página da moto. Componente de servidor.

import { MapPin } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SITUACAO_LABEL, horasDesde, type Situacao } from "@/lib/rastreio";
import { contasRM } from "@/lib/rm";

const TOM: Record<Situacao, "success" | "warning" | "danger" | "neutral"> = {
  rastreando: "success",
  gps_ruim: "warning",
  sem_posicao: "danger",
  sem_rastreador: "neutral",
};

const quando = (d: Date) =>
  d.toLocaleString("pt-BR", { timeZone: "America/Fortaleza", dateStyle: "short", timeStyle: "short" });

function ha(d: Date | null): string {
  const h = horasDesde(d);
  if (h === null) return "";
  if (h < 1) return `há ${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `há ${Math.round(h)}h`;
  return `há ${Math.round(h / 24)} dias`;
}

function Linha({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-border py-2 text-sm last:border-0">
      <span className="text-muted">{label}</span>
      <span className="text-right font-medium">{children || "—"}</span>
    </div>
  );
}

/**
 * km rodados no período, pela diferença do odômetro nas leituras guardadas. Se o
 * histórico ainda não cobre o período todo, diz desde quando conta.
 */
async function kmPeriodo(veiculoId: string, dias: number): Promise<string | null> {
  const inicio = new Date(Date.now() - dias * 864e5);
  const r = await prisma.rastreioSnapshot.aggregate({
    where: { veiculoId, criadoEm: { gte: inicio }, odometroKm: { not: null } },
    _min: { odometroKm: true, criadoEm: true },
    _max: { odometroKm: true },
    _count: true,
  });
  if (r._count < 2 || r._min.odometroKm == null || r._max.odometroKm == null || !r._min.criadoEm) return null;
  const km = `${(r._max.odometroKm - r._min.odometroKm).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;
  const incompleto = r._min.criadoEm.getTime() - inicio.getTime() > 864e5;
  const desde = r._min.criadoEm.toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza", day: "2-digit", month: "2-digit" });
  return incompleto ? `${km} (desde ${desde})` : km;
}

export async function RastreioCard({ veiculoId, completo }: { veiculoId: string; completo: boolean }) {
  if (contasRM().length === 0) return null;
  const s = await prisma.rastreioStatus.findUnique({ where: { veiculoId } });
  const [km7, km30] = s ? await Promise.all([kmPeriodo(veiculoId, 7), kmPeriodo(veiculoId, 30)]) : [null, null];
  const nomeConta = s ? (contasRM().find((c) => c.numero === s.rmConta)?.nome ?? `Conta ${s.rmConta}`) : null;
  const sit = (s?.situacao ?? "sem_rastreador") as Situacao;
  const fmtKm = (n: number | null) => (n === null ? null : `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          <span>Rastreamento</span>
          <Badge tone={TOM[sit]}>{SITUACAO_LABEL[sit] ?? sit}</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {!s ? (
          <p className="text-sm text-muted">
            Esta moto ainda não foi encontrada na RM. Confira se a placa está igual nas duas plataformas e sincronize em
            Configurações.
          </p>
        ) : (
          <>
            {completo && (
              <Linha label="Última posição">
                {s.posicaoEm ? `${quando(s.posicaoEm)} (${ha(s.posicaoEm)})` : null}
              </Linha>
            )}
            {completo && s.lat !== null && s.lon !== null && (
              <Linha label="Local">
                <a
                  href={`https://www.google.com/maps?q=${s.lat},${s.lon}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-brand hover:underline"
                >
                  <MapPin className="h-3.5 w-3.5" />
                  {s.endereco || `${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}`}
                </a>
              </Linha>
            )}
            {completo && (
              <Linha label="Ignição / velocidade">
                {s.ignicao === null ? null : `${s.ignicao ? "Ligada" : "Desligada"} · ${Math.round(s.velocidade ?? 0)} km/h`}
              </Linha>
            )}
            <Linha label="Odômetro (RM)">{fmtKm(s.odometroKm)}</Linha>
            <Linha label="Rodou nos últimos 7 dias">{km7}</Linha>
            <Linha label="Rodou nos últimos 30 dias">{km30}</Linha>
            <Linha label="Conta na RM">{nomeConta}</Linha>
            <p className="mt-2 text-xs text-muted">Atualizado em {quando(s.sincronizadoEm)}.</p>
            {completo && (
              <Link href={`/rastreamento/${veiculoId}`} className="mt-2 inline-block text-sm font-medium text-brand hover:underline">
                Ver percurso e paradas →
              </Link>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
