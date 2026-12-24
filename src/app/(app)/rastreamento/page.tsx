import Link from "next/link";
import { MapPin, Search } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireScreen } from "@/lib/auth";
import { isInvestidor, veiculoWhere } from "@/lib/permissoes";
import { PageHeader } from "@/components/app-shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, Thead, Th, Tr, Td, EmptyState } from "@/components/ui/table";
import { veiculoStatusLabel, veiculoStatusTone } from "@/lib/enums";
import { DIAS_RESUMO, dataDia, diaDeData, diaLocal, somarDias } from "@/lib/rastreio-dia";
import { contasRM } from "@/lib/rm";
import { SITUACAO_LABEL, horasDesde, type Situacao } from "@/lib/rastreio";
import { cn } from "@/lib/utils";
import { MapaFrota, type PontoMapa } from "./mapa";
import { AtualizarRastreio } from "./atualizar";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Filtro = "todas" | "andando" | Situacao | "sem_vinculo";

const COR: Record<Situacao | "sem_vinculo", string> = {
  rastreando: "#16a34a",
  gps_ruim: "#f59e0b",
  sem_posicao: "#dc2626",
  sem_rastreador: "#9ca3af",
  sem_vinculo: "#9ca3af",
};
const TOM: Record<Situacao | "sem_vinculo", "success" | "warning" | "danger" | "neutral"> = {
  rastreando: "success",
  gps_ruim: "warning",
  sem_posicao: "danger",
  sem_rastreador: "neutral",
  sem_vinculo: "neutral",
};
const ROTULO: Record<Situacao | "sem_vinculo", string> = { ...SITUACAO_LABEL, sem_vinculo: "Não encontrada na RM" };

const ANDANDO_KMH = 5;
const ANDANDO_MIN = 15;

function ha(d: Date | null): string {
  const h = horasDesde(d);
  if (h === null) return "—";
  if (h < 1) return `há ${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `há ${Math.round(h)}h`;
  return `há ${Math.round(h / 24)} dias`;
}
const km = (n: number | null | undefined, casas = 0) =>
  n == null ? "—" : `${n.toLocaleString("pt-BR", { maximumFractionDigits: casas })} km`;

/** km de hoje e dos últimos 7 dias (hoje incluído), pelos resumos diários da RM. */
async function kmPorMoto(ids: string[]) {
  const hoje = diaLocal();
  const hojeMap = new Map<string, number>();
  const seteMap = new Map<string, number>();
  if (!ids.length) return { hojeMap, seteMap };
  const linhas = await prisma.rastreioDia.findMany({
    where: { veiculoId: { in: ids }, dia: { gte: dataDia(somarDias(hoje, -(DIAS_RESUMO - 1))) } },
    select: { veiculoId: true, dia: true, km: true },
  });
  for (const l of linhas) {
    seteMap.set(l.veiculoId, (seteMap.get(l.veiculoId) ?? 0) + l.km);
    if (diaDeData(l.dia) === hoje) hojeMap.set(l.veiculoId, l.km);
  }
  return { hojeMap, seteMap };
}

export default async function RastreamentoPage({
  searchParams,
}: {
  searchParams: Promise<{ f?: string; q?: string }>;
}) {
  const usuario = await requireScreen("rastreamento");
  const sp = await searchParams;
  const filtro = (sp.f ?? "todas") as Filtro;
  const q = (sp.q ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const contas = contasRM();

  const veiculos = await prisma.veiculo.findMany({
    where: { locadoraId: usuario.locadoraId, ...veiculoWhere(usuario), tipo: "moto", status: { notIn: ["perda_total"] } },
    select: {
      id: true,
      placa: true,
      marca: true,
      modelo: true,
      status: true,
      propria: true,
      rastreio: true,
      locacoes: {
        where: { status: "ativa" },
        select: { cliente: { select: { nome: true } } },
        take: 1,
      },
    },
    orderBy: { placa: "asc" },
  });

  const ids = veiculos.map((v) => v.id);
  const { hojeMap: kmHoje, seteMap: km7 } = await kmPorMoto(ids);
  const ultimaSync = veiculos.reduce<Date | null>(
    (a, v) => (v.rastreio && (!a || v.rastreio.sincronizadoEm > a) ? v.rastreio.sincronizadoEm : a),
    null,
  );

  const linhas = veiculos.map((v) => {
    const r = v.rastreio;
    const sit: Situacao | "sem_vinculo" = r ? (r.situacao as Situacao) : "sem_vinculo";
    const h = horasDesde(r?.posicaoEm ?? null);
    const andando = !!r && (r.velocidade ?? 0) > ANDANDO_KMH && h !== null && h * 60 <= ANDANDO_MIN;
    return {
      ...v,
      r,
      sit,
      andando,
      locatario: v.locacoes[0]?.cliente.nome ?? null,
      kmHoje: kmHoje.get(v.id) ?? null,
      km7: km7.get(v.id) ?? null,
      conta: r ? (contas.find((c) => c.numero === r.rmConta)?.nome ?? `Conta ${r.rmConta}`) : null,
    };
  });

  const conta = (f: Filtro) =>
    f === "todas" ? linhas.length : f === "andando" ? linhas.filter((l) => l.andando).length : linhas.filter((l) => l.sit === f).length;
  const visiveis = linhas
    .filter((l) =>
      filtro === "todas" ? true : filtro === "andando" ? l.andando : l.sit === filtro,
    )
    .filter((l) => !q || l.placa.toUpperCase().replace(/[^A-Z0-9]/g, "").includes(q) || l.locatario?.toUpperCase().includes(sp.q!.trim().toUpperCase()));

  // Problemas primeiro, depois andando, depois o resto.
  const peso = (l: (typeof linhas)[number]) =>
    l.sit === "sem_posicao" ? 0 : l.sit === "gps_ruim" ? 1 : l.andando ? 2 : l.sit === "rastreando" ? 3 : 4;
  visiveis.sort((a, b) => peso(a) - peso(b) || a.placa.localeCompare(b.placa));

  const pontos: PontoMapa[] = visiveis
    .filter((l) => l.r?.lat != null && l.r?.lon != null)
    .map((l) => ({
      id: l.id,
      placa: l.placa,
      lat: l.r!.lat!,
      lon: l.r!.lon!,
      cor: COR[l.sit],
      andando: l.andando,
      titulo: `${l.placa} · ${ROTULO[l.sit]}`,
      linhas: [
        [l.marca, l.modelo].filter(Boolean).join(" "),
        l.locatario ? `Locatário: ${l.locatario}` : veiculoStatusLabel[l.status],
        `Posição ${ha(l.r!.posicaoEm)}${l.r!.ignicao === null ? "" : ` · ignição ${l.r!.ignicao ? "ligada" : "desligada"}`} · ${Math.round(l.r!.velocidade ?? 0)} km/h`,
        l.r!.endereco ?? "",
      ].filter(Boolean),
    }));

  const filtros: { f: Filtro; label: string; cor?: string }[] = [
    { f: "todas", label: "Todas" },
    { f: "rastreando", label: "Rastreando", cor: COR.rastreando },
    { f: "andando", label: "Andando agora", cor: "#2563eb" },
    { f: "sem_posicao", label: "Sem posição", cor: COR.sem_posicao },
    { f: "gps_ruim", label: "GPS ruim", cor: COR.gps_ruim },
    { f: "sem_rastreador", label: "Sem rastreador", cor: COR.sem_rastreador },
    { f: "sem_vinculo", label: "Não encontradas na RM", cor: COR.sem_vinculo },
  ];
  const href = (f: Filtro) => {
    const u = new URLSearchParams();
    if (f !== "todas") u.set("f", f);
    if (sp.q) u.set("q", sp.q);
    return `/rastreamento${u.size ? `?${u}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="Rastreamento"
        subtitle={
          contas.length === 0
            ? "Integração com a RM não configurada"
            : ultimaSync
              ? `Dados da RM atualizados ${ha(ultimaSync)}`
              : "Ainda sem dados da RM"
        }
        action={contas.length > 0 && !isInvestidor(usuario) ? <AtualizarRastreio /> : undefined}
      />

      {contas.length === 0 ? (
        <Card>
          <CardContent>
            <p className="text-sm text-muted">
              Cadastre as contas da RM na Vercel (<code>RM_USUARIO_1</code>/<code>RM_SENHA_1</code> e, se houver,{" "}
              <code>RM_USUARIO_2</code>/<code>RM_SENHA_2</code>) e sincronize em{" "}
              <Link href="/configuracoes" className="text-brand hover:underline">
                Configurações
              </Link>
              .
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            {filtros.map(({ f, label, cor }) => {
              const n = conta(f);
              if (n === 0 && f !== "todas" && f !== filtro) return null;
              return (
                <Link
                  key={f}
                  href={href(f)}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm",
                    filtro === f ? "border-foreground bg-foreground text-background" : "border-border bg-surface hover:bg-background",
                  )}
                >
                  {cor && <span className="h-2.5 w-2.5 rounded-full" style={{ background: cor }} />}
                  {label}
                  <span className="font-semibold">{n}</span>
                </Link>
              );
            })}
          </div>

          <div className="mb-4">
            <MapaFrota pontos={pontos} />
          </div>

          <form className="mb-3 flex gap-2" action="/rastreamento">
            {filtro !== "todas" && <input type="hidden" name="f" value={filtro} />}
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                name="q"
                defaultValue={sp.q ?? ""}
                placeholder="Buscar por placa ou locatário..."
                className="h-10 w-full rounded-lg border border-border bg-surface pl-9 pr-3 text-sm"
              />
            </div>
          </form>

          {visiveis.length === 0 ? (
            <EmptyState>Nenhuma moto neste filtro.</EmptyState>
          ) : (
            <>
              {/* Celular: cartões */}
              <div className="space-y-3 md:hidden">
                {visiveis.map((l) => (
                  <div key={l.id} className="rounded-xl border border-border bg-surface p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link href={`/rastreamento/${l.id}`} className="text-lg font-bold hover:text-brand hover:underline">
                          {l.placa}
                        </Link>
                        <p className="text-xs text-muted">{l.locatario ?? veiculoStatusLabel[l.status]}</p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <Badge tone={TOM[l.sit]}>{ROTULO[l.sit]}</Badge>
                        {l.andando && <Badge tone="info">Andando · {Math.round(l.r!.velocidade ?? 0)} km/h</Badge>}
                      </div>
                    </div>
                    {l.r && (
                      <div className="mt-2 space-y-0.5 text-sm">
                        <p>
                          Posição {ha(l.r.posicaoEm)}
                          {l.r.ignicao !== null && ` · ignição ${l.r.ignicao ? "ligada" : "desligada"}`}
                        </p>
                        {l.r.lat != null && (
                          <a
                            href={`https://www.google.com/maps?q=${l.r.lat},${l.r.lon}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-brand hover:underline"
                          >
                            <MapPin className="h-3.5 w-3.5" /> {l.r.endereco || "Ver no mapa"}
                          </a>
                        )}
                        <p className="text-muted">
                          Hoje {km(l.kmHoje, 1)} · 7 dias {km(l.km7)} · odômetro {km(l.r.odometroKm)}
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Computador: tabela */}
              <div className="hidden md:block">
                <Table>
                  <Thead>
                    <tr>
                      <Th>Moto</Th>
                      <Th>Locatário / status</Th>
                      <Th>Rastreador</Th>
                      <Th>Última posição</Th>
                      <Th>Local</Th>
                      <Th className="text-right">Hoje</Th>
                      <Th className="text-right">7 dias</Th>
                      <Th className="text-right">Odômetro</Th>
                    </tr>
                  </Thead>
                  <tbody>
                    {visiveis.map((l) => (
                      <Tr key={l.id}>
                        <Td>
                          <Link href={`/rastreamento/${l.id}`} className="font-semibold hover:text-brand hover:underline">
                            {l.placa}
                          </Link>
                          <p className="text-xs text-muted">
                            {[l.marca, l.modelo].filter(Boolean).join(" ")}
                            {l.conta ? ` · ${l.conta}` : ""}
                          </p>
                        </Td>
                        <Td>
                          {l.locatario ? (
                            <span className="text-sm">{l.locatario}</span>
                          ) : (
                            <Badge tone={veiculoStatusTone[l.status]}>{veiculoStatusLabel[l.status]}</Badge>
                          )}
                        </Td>
                        <Td>
                          <div className="flex flex-col items-start gap-1">
                            <Badge tone={TOM[l.sit]}>{ROTULO[l.sit]}</Badge>
                            {l.andando && <Badge tone="info">Andando · {Math.round(l.r!.velocidade ?? 0)} km/h</Badge>}
                          </div>
                        </Td>
                        <Td className="whitespace-nowrap text-sm">
                          {l.r?.posicaoEm ? (
                            <>
                              {ha(l.r.posicaoEm)}
                              {l.r.ignicao !== null && (
                                <p className="text-xs text-muted">Ignição {l.r.ignicao ? "ligada" : "desligada"}</p>
                              )}
                            </>
                          ) : (
                            "—"
                          )}
                        </Td>
                        <Td className="max-w-[16rem] text-sm">
                          {l.r?.lat != null ? (
                            <a
                              href={`https://www.google.com/maps?q=${l.r.lat},${l.r.lon}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-start gap-1 text-brand hover:underline"
                            >
                              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <span className="line-clamp-2">{l.r.endereco || "Ver no mapa"}</span>
                            </a>
                          ) : (
                            "—"
                          )}
                        </Td>
                        <Td className="whitespace-nowrap text-right text-sm">{km(l.kmHoje, 1)}</Td>
                        <Td className="whitespace-nowrap text-right text-sm">{km(l.km7)}</Td>
                        <Td className="whitespace-nowrap text-right text-sm">{km(l.r?.odometroKm)}</Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
