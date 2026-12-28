import Link from "next/link";
import { requireScreen } from "@/lib/auth";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Thead, Th, Tr, Td } from "@/components/ui/table";
import { formatBRL, cn } from "@/lib/utils";
import { projetarCaixa } from "@/lib/previsao-caixa";
import { SaldoChart } from "./saldo-chart";

export const dynamic = "force-dynamic";

const OPCOES = [30, 60, 90] as const;

const dataBR = (iso: string) => iso.split("-").reverse().join("/");

export default async function ProjecaoPage({
  searchParams,
}: {
  searchParams: Promise<{ dias?: string }>;
}) {
  const usuario = await requireScreen("financas");
  const sp = await searchParams;
  const dias = OPCOES.includes(Number(sp.dias) as 30 | 60 | 90) ? (Number(sp.dias) as 30 | 60 | 90) : 30;
  const p = await projetarCaixa(usuario.locadoraId, dias);

  // Agrega por semana para a tabela resumo.
  const semanas: { inicio: string; fim: string; entradas: number; saidas: number; saldo: number }[] = [];
  for (let i = 0; i < p.dias.length; i += 7) {
    const bloco = p.dias.slice(i, i + 7);
    semanas.push({
      inicio: bloco[0].dia,
      fim: bloco[bloco.length - 1].dia,
      entradas: bloco.reduce((s, d) => s + d.entradas, 0),
      saidas: bloco.reduce((s, d) => s + d.saidas, 0),
      saldo: bloco[bloco.length - 1].saldo,
    });
  }

  const linkPara = (d: number) => `/projecao?dias=${d}`;
  const btn = (d: number) =>
    cn(
      "inline-flex h-9 items-center rounded-lg border border-border px-3 text-sm",
      dias === d ? "bg-primary text-primary-foreground border-primary" : "bg-surface hover:bg-background",
    );

  return (
    <>
      <PageHeader
        title="Previsão de caixa"
        subtitle={`Saldo projetado para os próximos ${dias} dias, a partir do saldo atual, das cobranças previstas e das despesas fixas`}
      />

      <div className="mb-4 flex items-center gap-2">
        <span className="text-sm text-muted">Horizonte:</span>
        {OPCOES.map((d) => (
          <Link key={d} href={linkPara(d)} className={btn(d)}>
            {d} dias
          </Link>
        ))}
      </div>

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-xs uppercase text-muted">Saldo hoje</p>
            <p className={cn("text-2xl font-bold", p.saldoInicial >= 0 ? "text-success" : "text-danger")}>
              {formatBRL(p.saldoInicial)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase text-muted">Entradas previstas</p>
            <p className="text-2xl font-bold text-success">{formatBRL(p.totalEntradas)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase text-muted">Saídas previstas</p>
            <p className="text-2xl font-bold text-danger">{formatBRL(p.totalSaidas)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase text-muted">Menor saldo no período</p>
            <p className={cn("text-2xl font-bold", (p.menorSaldo?.valor ?? 0) >= 0 ? "text-success" : "text-danger")}>
              {p.menorSaldo ? formatBRL(p.menorSaldo.valor) : "—"}
            </p>
            {p.menorSaldo && <p className="text-xs text-muted">em {dataBR(p.menorSaldo.dia)}</p>}
          </CardContent>
        </Card>
      </div>

      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Saldo projetado dia a dia</CardTitle>
        </CardHeader>
        <CardContent>
          <SaldoChart data={p.dias.map((d) => ({ dia: d.dia, saldo: d.saldo }))} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Resumo por semana</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <Thead>
              <tr>
                <Th>Semana</Th>
                <Th className="text-right">Entradas</Th>
                <Th className="text-right">Saídas</Th>
                <Th className="text-right">Saldo no fim</Th>
              </tr>
            </Thead>
            <tbody>
              {semanas.map((s) => (
                <Tr key={s.inicio}>
                  <Td>
                    {dataBR(s.inicio)} → {dataBR(s.fim)}
                  </Td>
                  <Td className="text-right text-success">{formatBRL(s.entradas)}</Td>
                  <Td className="text-right text-danger">{formatBRL(s.saidas)}</Td>
                  <Td className={cn("text-right font-semibold", s.saldo >= 0 ? "text-success" : "text-danger")}>
                    {formatBRL(s.saldo)}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
