import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireScreen } from "@/lib/auth";
import { isInvestidor, pode, veiculoWhere } from "@/lib/permissoes";
import { PageHeader } from "@/components/app-shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Table, Thead, Th, Tr, Td, EmptyState } from "@/components/ui/table";
import { chaveDia } from "@/lib/pagamentos";
import { hojeLocal } from "@/lib/cobranca";
import { vencimentosDasMotos, finalDaPlaca, DIAS_AVISO, type Vencimento } from "@/lib/vencimentos";
import { CalendarioForm } from "./calendario-form";
import { MarcarPago } from "./marcar-pago";

// Datas que aparecem na arte "Licenciamento 2026" do Detran-CE. Só servem para
// pré-preencher o formulário de 2026 enquanto nada foi salvo; os outros finais
// a locadora cadastra.
const DETRAN_2026: Record<number, string> = {
  1: "2026-03-10",
  3: "2026-05-10",
  4: "2026-06-10",
  5: "2026-07-10",
  6: "2026-07-10",
};

const dataBR = (iso: string) => iso.split("-").reverse().join("/");

function Situacao({ v }: { v: Vencimento }) {
  if (v.pagoEm) return null;
  if (v.dias < 0)
    return <Badge tone="danger">Vencido há {-v.dias} {v.dias === -1 ? "dia" : "dias"}</Badge>;
  if (v.dias === 0) return <Badge tone="danger">Vence hoje</Badge>;
  if (v.dias <= DIAS_AVISO) return <Badge tone="warning">Vence em {v.dias} {v.dias === 1 ? "dia" : "dias"}</Badge>;
  return null;
}

export default async function VencimentosPage({
  searchParams,
}: {
  searchParams: Promise<{ ano?: string }>;
}) {
  const usuario = await requireScreen("vencimentos");
  const sp = await searchParams;
  const anoAtual = Number(hojeLocal().slice(0, 4));
  const ano = sp.ano && /^\d{4}$/.test(sp.ano) ? Number(sp.ano) : anoAtual;

  const [licRows, ipvaRows, todos] = await Promise.all([
    prisma.vencimentoLicenciamento.findMany({ where: { locadoraId: usuario.locadoraId, ano } }),
    prisma.parcelaIpva.findMany({ where: { locadoraId: usuario.locadoraId, ano } }),
    vencimentosDasMotos(usuario.locadoraId, { veiculoWhere: veiculoWhere(usuario) }),
  ]);
  const podeEditar = pode(usuario, "vencimentos", "editar");

  const lic: Record<number, string> = {};
  for (const l of licRows) lic[l.final] = chaveDia(l.vencimento);
  const ipva: Record<string, string> = {};
  for (const p of ipvaRows) ipva[`${p.final}_${p.parcela}`] = chaveDia(p.vencimento);

  const sugestao = ano === 2026 && licRows.length === 0;
  if (sugestao) Object.assign(lic, DETRAN_2026);

  // Motos e o que vence no ano escolhido.
  const doAno = todos.filter((v) => v.ano === ano);
  const motos = await prisma.veiculo.findMany({
    where: { locadoraId: usuario.locadoraId, ...veiculoWhere(usuario) },
    select: { id: true, placa: true, marca: true, modelo: true },
    orderBy: { placa: "asc" },
  });

  return (
    <>
      <PageHeader
        title="Licenciamento e IPVA"
        subtitle="Calendário do Detran-CE pelo final da placa. Cada moto pega o vencimento pelo último número da placa."
      />

      <div className="mb-4 flex items-center gap-2">
        <Link
          href={`/vencimentos?ano=${ano - 1}`}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface hover:bg-background"
          aria-label="Ano anterior"
        >
          <ChevronLeft className="h-4 w-4" />
        </Link>
        <span className="min-w-20 text-center text-lg font-semibold">{ano}</span>
        <Link
          href={`/vencimentos?ano=${ano + 1}`}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface hover:bg-background"
          aria-label="Próximo ano"
        >
          <ChevronRight className="h-4 w-4" />
        </Link>
      </div>

      <h2 className="mb-2 text-sm font-semibold text-muted">Datas de vencimento de {ano}</h2>
      {podeEditar && !isInvestidor(usuario) && (
        <CalendarioForm key={ano} ano={ano} lic={lic} ipva={ipva} sugestao={sugestao} />
      )}

      <h2 className="mb-2 mt-8 text-sm font-semibold text-muted">Motos em {ano}</h2>
      {motos.length === 0 ? (
        <EmptyState>Nenhuma moto cadastrada.</EmptyState>
      ) : (
        <Table>
          <Thead>
            <tr>
              <Th>Moto</Th>
              <Th>Final</Th>
              <Th>Vencimento</Th>
              <Th>Situação</Th>
              <Th className="text-right">Pagamento</Th>
            </tr>
          </Thead>
          <tbody>
            {motos.map((m) => {
              const itens = doAno.filter((v) => v.veiculoId === m.id);
              const final = finalDaPlaca(m.placa);
              const nome = (
                <Link href={`/frota/${m.id}`} className="font-medium hover:underline">
                  {m.placa}
                  <span className="block text-xs font-normal text-muted">
                    {[m.marca, m.modelo].filter(Boolean).join(" ")}
                  </span>
                </Link>
              );
              if (itens.length === 0)
                return (
                  <Tr key={m.id}>
                    <Td>{nome}</Td>
                    <Td>{final ?? "—"}</Td>
                    <Td colSpan={3} className="text-sm text-muted">
                      {final == null
                        ? "A placa não termina em número."
                        : `Nenhuma data cadastrada para o final ${final} em ${ano}.`}
                    </Td>
                  </Tr>
                );
              return itens.map((v, i) => (
                <Tr key={`${m.id}-${v.tipo}-${v.parcela}`}>
                  <Td>{i === 0 ? nome : null}</Td>
                  <Td>{i === 0 ? final : null}</Td>
                  <Td className="whitespace-nowrap">
                    <span className="block text-xs text-muted">
                      {v.tipo === "licenciamento" ? "Licenciamento" : `IPVA · ${v.parcela}ª parcela`}
                    </span>
                    {dataBR(v.vencimento)}
                  </Td>
                  <Td>
                    <Situacao v={v} />
                  </Td>
                  <Td className="text-right">
                    {podeEditar ? (
                      <MarcarPago item={v} compacto />
                    ) : v.pagoEm ? (
                      <span className="text-sm text-success">Pago em {dataBR(v.pagoEm)}</span>
                    ) : (
                      <span className="text-sm text-muted">Em aberto</span>
                    )}
                  </Td>
                </Tr>
              ));
            })}
          </tbody>
        </Table>
      )}
      <p className="mt-4 text-xs text-muted">
        O que vence em até {DIAS_AVISO} dias, e o que já venceu, aparece no sininho do topo até ser marcado como pago.
      </p>
    </>
  );
}
