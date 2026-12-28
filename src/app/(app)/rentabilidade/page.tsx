import Link from "next/link";
import { requireScreen } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { porVeiculoWhere, veiculoWhere } from "@/lib/permissoes";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Thead, Th, Tr, Td } from "@/components/ui/table";
import { formatBRL, cn } from "@/lib/utils";
import { rentabilidadePorMoto } from "@/lib/rentabilidade";

export const dynamic = "force-dynamic";

const dataBR = (d: Date | null) => (d ? d.toLocaleDateString("pt-BR") : "—");

export default async function RentabilidadePage() {
  const usuario = await requireScreen("financas");
  const todos = await rentabilidadePorMoto(usuario.locadoraId);

  // Para o investidor, filtra só as motos dele.
  const where = veiculoWhere(usuario);
  let linhas = todos;
  if (Object.keys(where).length > 0) {
    const ids = new Set(
      (
        await prisma.veiculo.findMany({
          where: { locadoraId: usuario.locadoraId, ...where },
          select: { id: true },
        })
      ).map((v) => v.id),
    );
    linhas = todos.filter((l) => ids.has(l.veiculoId));
  }
  // Suprime "where unused" warning do lint quando o investidor não entra.
  void porVeiculoWhere;

  const totReceita = linhas.reduce((s, l) => s + l.receita12m, 0);
  const totDespesa = linhas.reduce((s, l) => s + l.despesa12m, 0);
  const totLucro = totReceita - totDespesa;

  return (
    <>
      <PageHeader
        title="Rentabilidade por moto"
        subtitle="Receita, despesa e lucro de cada moto nos últimos 12 meses"
      />

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card>
          <CardContent>
            <p className="text-xs uppercase text-muted">Receita (12m)</p>
            <p className="text-2xl font-bold text-success">{formatBRL(totReceita)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase text-muted">Despesa (12m)</p>
            <p className="text-2xl font-bold text-danger">{formatBRL(totDespesa)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase text-muted">Lucro (12m)</p>
            <p className={cn("text-2xl font-bold", totLucro >= 0 ? "text-success" : "text-danger")}>
              {formatBRL(totLucro)}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Motos ({linhas.length}) · ordenadas por lucro</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <Thead>
              <tr>
                <Th>Moto</Th>
                <Th>Dono</Th>
                <Th>1ª locação</Th>
                <Th className="text-right">Dias ocupada</Th>
                <Th className="text-right">Receita</Th>
                <Th className="text-right">Despesa</Th>
                <Th className="text-right">Lucro</Th>
                <Th className="text-right">Lucro/semana</Th>
              </tr>
            </Thead>
            <tbody>
              {linhas.map((l) => (
                <Tr key={l.veiculoId}>
                  <Td className="font-medium">
                    <Link href={`/frota/${l.veiculoId}`} className="hover:underline">
                      {l.placa}
                    </Link>
                    <span className="block text-xs text-muted">
                      {[l.marca, l.modelo].filter(Boolean).join(" ")}
                    </span>
                  </Td>
                  <Td>{l.propria ? <span className="text-muted">Própria</span> : l.donoNome || "—"}</Td>
                  <Td>{dataBR(l.primeiraLocacao)}</Td>
                  <Td className="text-right">{l.diasOcupada12m}</Td>
                  <Td className="text-right">{formatBRL(l.receita12m)}</Td>
                  <Td className="text-right">{formatBRL(l.despesa12m)}</Td>
                  <Td className={cn("text-right font-semibold", l.lucro12m >= 0 ? "text-success" : "text-danger")}>
                    {formatBRL(l.lucro12m)}
                  </Td>
                  <Td className="text-right text-sm">{formatBRL(l.lucroSemana)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
