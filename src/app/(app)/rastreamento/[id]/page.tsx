import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ChevronLeft, ChevronRight, MapPin } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireScreen } from "@/lib/auth";
import { PageHeader } from "@/components/app-shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Thead, Th, Tr, Td } from "@/components/ui/table";
import { veiculoStatusLabel } from "@/lib/enums";
import { hojeLocal } from "@/lib/cobranca";
import { contasRM, historicoRotasRM } from "@/lib/rm";
import { SITUACAO_LABEL, horasDesde, type Situacao } from "@/lib/rastreio";
import { processarPercurso, duracao, type Parada } from "@/lib/percurso";
import { MapaPercurso, type ParadaMapa } from "./mapa-percurso";
import { AtualizarRastreio } from "../atualizar";

export const dynamic = "force-dynamic";

const COR: Record<Situacao, string> = {
  rastreando: "#16a34a",
  gps_ruim: "#f59e0b",
  sem_posicao: "#dc2626",
  sem_rastreador: "#9ca3af",
};
const TOM: Record<Situacao, "success" | "warning" | "danger" | "neutral"> = {
  rastreando: "success",
  gps_ruim: "warning",
  sem_posicao: "danger",
  sem_rastreador: "neutral",
};

const hora = (ms: number | null) =>
  ms == null ? "—" : new Date(ms).toLocaleTimeString("pt-BR", { timeZone: "America/Fortaleza", hour: "2-digit", minute: "2-digit" });
const dataHora = (d: Date) =>
  d.toLocaleString("pt-BR", { timeZone: "America/Fortaleza", dateStyle: "short", timeStyle: "short" });
const dataBR = (iso: string) => iso.split("-").reverse().join("/");

function ha(d: Date | null): string {
  const h = horasDesde(d);
  if (h === null) return "";
  if (h < 1) return `há ${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `há ${Math.round(h)}h`;
  return `há ${Math.round(h / 24)} dias`;
}

function somarDias(iso: string, dias: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Período do dia escolhido, em Fortaleza, até agora se for hoje. */
function periodo(dia: string) {
  const inicio = new Date(`${dia}T00:00:00-03:00`);
  const fimDia = new Date(`${dia}T23:59:59-03:00`);
  const agora = new Date();
  return { inicio, fim: fimDia > agora ? agora : fimDia };
}

/** Reduz o trajeto para no máximo `max` pontos (mantém o primeiro e o último). */
function reduzir<T>(arr: T[], max: number): T[] {
  if (arr.length <= max) return arr;
  const passo = arr.length / max;
  const out: T[] = [];
  for (let i = 0; i < max; i++) out.push(arr[Math.floor(i * passo)]);
  out.push(arr[arr.length - 1]);
  return out;
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
      <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
      <div className="mt-1 text-lg font-semibold">{children}</div>
    </div>
  );
}

export default async function RastreioMotoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ dia?: string }>;
}) {
  const usuario = await requireScreen("rastreamento");
  const { id } = await params;
  const sp = await searchParams;
  const hoje = hojeLocal();
  const dia = sp.dia && /^\d{4}-\d{2}-\d{2}$/.test(sp.dia) && sp.dia <= hoje ? sp.dia : hoje;

  const v = await prisma.veiculo.findFirst({
    where: { id, locadoraId: usuario.locadoraId },
    select: {
      id: true,
      placa: true,
      marca: true,
      modelo: true,
      status: true,
      rastreio: true,
      locacoes: { where: { status: "ativa" }, select: { cliente: { select: { id: true, nome: true } } }, take: 1 },
    },
  });
  if (!v) notFound();
  const r = v.rastreio;
  const conta = r ? contasRM().find((c) => c.numero === r.rmConta) : undefined;
  const sit = (r?.situacao ?? "sem_rastreador") as Situacao;
  const locatario = v.locacoes[0]?.cliente ?? null;

  // Percurso do dia, direto da RM.
  let erro: string | null = null;
  let percurso: ReturnType<typeof processarPercurso> | null = null;
  let kmRM: number | null = null;
  if (r && conta) {
    const { inicio, fim } = periodo(dia);
    try {
      const h = await historicoRotasRM(conta, r.rmVeiculoId, inicio, fim, "completo");
      percurso = processarPercurso(h.historico);
      const d = Number(h.resumo?.distancia_km);
      kmRM = Number.isFinite(d) ? d : null;
    } catch (e) {
      erro = e instanceof Error ? e.message : String(e);
    }
  } else if (r && !conta) {
    erro = `A conta ${r.rmConta} da RM não está mais configurada.`;
  }

  const trajeto = percurso ? reduzir(percurso.pontos.map((p) => [p.lat, p.lon] as [number, number]), 2000) : [];
  const paradas: Parada[] = percurso?.paradas ?? [];
  const paradasMapa: ParadaMapa[] = paradas.map((p, i) => ({
    n: i + 1,
    lat: p.lat,
    lon: p.lon,
    texto: `${hora(p.inicio)} – ${hora(p.fim)} (${duracao(p.segundos)})${p.endereco ? ` · ${p.endereco}` : ""}`,
  }));
  const atual =
    r?.lat != null && r?.lon != null && dia === hoje
      ? { lat: r.lat, lon: r.lon, cor: COR[sit], texto: `Agora: ${SITUACAO_LABEL[sit]}${r.endereco ? ` · ${r.endereco}` : ""}` }
      : null;
  const res = percurso?.resumo;
  const km = kmRM ?? res?.km ?? null;

  return (
    <>
      <Link href="/rastreamento" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Voltar ao rastreamento
      </Link>
      <PageHeader
        title={v.placa}
        subtitle={[
          [v.marca, v.modelo].filter(Boolean).join(" "),
          locatario ? `Locatário: ${locatario.nome}` : veiculoStatusLabel[v.status],
          conta?.nome,
        ]
          .filter(Boolean)
          .join(" · ")}
        action={
          <div className="flex items-start gap-2">
            <Link
              href={`/frota/${v.id}`}
              className="inline-flex h-10 items-center rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-background"
            >
              Ficha da moto
            </Link>
            {contasRM().length > 0 && <AtualizarRastreio />}
          </div>
        }
      />

      {/* Agora */}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Info label="Rastreador">
          <Badge tone={TOM[sit]}>{SITUACAO_LABEL[sit]}</Badge>
        </Info>
        <Info label="Última posição">
          {r?.posicaoEm ? (
            <>
              {ha(r.posicaoEm)}
              <p className="text-xs font-normal text-muted">{dataHora(r.posicaoEm)}</p>
            </>
          ) : (
            "—"
          )}
        </Info>
        <Info label="Ignição / velocidade">
          {r?.ignicao == null ? "—" : `${r.ignicao ? "Ligada" : "Desligada"} · ${Math.round(r.velocidade ?? 0)} km/h`}
        </Info>
        <Info label="Odômetro">
          {r?.odometroKm != null ? `${r.odometroKm.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} km` : "—"}
        </Info>
      </div>
      {r?.lat != null && r?.lon != null && (
        <p className="-mt-3 mb-6 text-sm">
          <a
            href={`https://www.google.com/maps?q=${r.lat},${r.lon}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-brand hover:underline"
          >
            <MapPin className="h-4 w-4" /> {r.endereco || "Ver posição atual no Google Maps"}
          </a>
        </p>
      )}

      {!r ? (
        <Card>
          <CardContent>
            <p className="text-sm text-muted">
              Esta moto ainda não foi encontrada na RM. Confira se a placa está igual nas duas plataformas e clique em
              Atualizar agora.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center justify-between gap-3">
              <span>Percurso de {dia === hoje ? "hoje" : dataBR(dia)}</span>
              <form action={`/rastreamento/${v.id}`} className="flex items-center gap-1 text-sm font-normal">
                <Link
                  href={`/rastreamento/${v.id}?dia=${somarDias(dia, -1)}`}
                  aria-label="Dia anterior"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-background"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Link>
                <input
                  type="date"
                  name="dia"
                  key={dia}
                  defaultValue={dia}
                  max={hoje}
                  className="h-9 rounded-lg border border-border bg-surface px-2"
                />
                <button type="submit" className="h-9 rounded-lg border border-border px-3 hover:bg-background">
                  Ver
                </button>
                {dia < hoje && (
                  <Link
                    href={`/rastreamento/${v.id}?dia=${somarDias(dia, 1)}`}
                    aria-label="Próximo dia"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-background"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Link>
                )}
              </form>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {erro ? (
              <p className="rounded-lg bg-background px-3 py-2 text-sm text-danger">Não foi possível buscar o percurso na RM: {erro}</p>
            ) : (
              <>
                <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
                  <Info label="Rodou">{km != null ? `${km.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km` : "—"}</Info>
                  <Info label="Tempo ligada">{duracao(res?.segLigada)}</Info>
                  <Info label="Velocidade máx.">{res ? `${res.velMax} km/h` : "—"}</Info>
                  <Info label="Vezes que ligou">{res?.partidas ?? "—"}</Info>
                  <Info label="Paradas">{res?.paradas ?? "—"}</Info>
                </div>
                {res && res.primeiro != null && (
                  <p className="mb-3 text-sm text-muted">
                    Primeiro registro às {hora(res.primeiro)} e último às {hora(res.ultimo)}.
                  </p>
                )}
                {trajeto.length === 0 && paradas.length === 0 ? (
                  <p className="mb-4 rounded-lg bg-background px-3 py-2 text-sm text-muted">
                    Nenhum deslocamento registrado neste dia.
                  </p>
                ) : null}
                <MapaPercurso trajeto={trajeto} paradas={paradasMapa} atual={atual} />

                {paradas.length > 0 && (
                  <div className="mt-6">
                    <h3 className="mb-2 text-sm font-semibold">Paradas</h3>
                    <Table>
                      <Thead>
                        <tr>
                          <Th>#</Th>
                          <Th>Chegou</Th>
                          <Th>Saiu</Th>
                          <Th>Tempo parada</Th>
                          <Th>Com a moto ligada</Th>
                          <Th>Local</Th>
                        </tr>
                      </Thead>
                      <tbody>
                        {paradas.map((p, i) => (
                          <Tr key={i}>
                            <Td className="font-semibold">{i + 1}</Td>
                            <Td>{hora(p.inicio)}</Td>
                            <Td>{hora(p.fim)}</Td>
                            <Td>{duracao(p.segundos)}</Td>
                            <Td>{duracao(p.segIgnicao)}</Td>
                            <Td className="max-w-[18rem] text-sm">
                              <a
                                href={`https://www.google.com/maps?q=${p.lat},${p.lon}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-start gap-1 text-brand hover:underline"
                              >
                                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span className="line-clamp-2">{p.endereco || "Ver no mapa"}</span>
                              </a>
                            </Td>
                          </Tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}
