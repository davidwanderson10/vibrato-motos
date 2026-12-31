import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Download,
  FileText,
  LogOut,
  MessageCircle,
} from "lucide-react";
import { requireClientePortal } from "@/lib/portal";
import { arquivosPortal, dadosPortal } from "@/lib/portal-dados";
import { tokenPagamento } from "@/lib/link-pagamento";
import { hojeLocal, linkWhatsApp, telefoneWhatsApp } from "@/lib/cobranca";
import { presignedGetUrl } from "@/lib/storage";
import { frequenciaLabel } from "@/lib/enums";
import { formatBRL, formatDate } from "@/lib/utils";
import { buscarAtrasados, dadosCobranca, pendenciasPorLocacao } from "@/app/(app)/checklist/cobranca";
import { sairPortal } from "./actions";
import { vencimentosDasMotos } from "@/lib/vencimentos";

export const dynamic = "force-dynamic";

const dataBR = (iso: string) => iso.split("-").reverse().join("/");
const diaSemana = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("pt-BR", { weekday: "long" });
};

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="mb-4 rounded-2xl border border-border bg-surface p-4 shadow-sm">
      <h2 className="mb-2 text-sm font-semibold text-muted">{titulo}</h2>
      {children}
    </section>
  );
}

function Info({ rotulo, valor }: { rotulo: string; valor: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-border py-2 text-sm last:border-0">
      <span className="text-muted">{rotulo}</span>
      <span className="text-right font-medium">{valor || "—"}</span>
    </div>
  );
}

export default async function PortalPage() {
  const c = await requireClientePortal();
  const dados = await dadosPortal(c.locacaoId);
  if (!dados) redirect("/portal/login");
  const { loc, fotoChave, pagos, proximo } = dados;
  const v = loc.veiculo;
  const L = loc.locadora;

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const cobranca = await dadosCobranca(loc.locadoraId, `${proto}://${host}`);
  const pendencias = await pendenciasPorLocacao(loc.locadoraId);
  const atrasados = await buscarAtrasados(loc.locadoraId, cobranca, pendencias, 120, loc.id);
  const totalAtraso = Math.round(atrasados.reduce((s, a) => s + a.total, 0) * 100) / 100;

  const [arquivos, foto, logo] = await Promise.all([
    arquivosPortal({ clienteId: c.id, locacaoId: loc.id, veiculoId: v.id }),
    fotoChave ? presignedGetUrl(fotoChave, 3600).catch(() => null) : null,
    L.logoUrl ? presignedGetUrl(L.logoUrl, 3600).catch(() => null) : null,
  ]);

  const hoje = hojeLocal();
  // Licenciamento do ano pelo calendário (final da placa). Sem calendário, usa a anotação antiga.
  const licAno = (await vencimentosDasMotos(loc.locadoraId, { veiculoId: v.id })).find(
    (x) => x.tipo === "licenciamento" && x.ano === Number(hoje.slice(0, 4)),
  );
  const licVencido = licAno ? !licAno.pagoEm && licAno.dias < 0 : v.licenciamento ? v.licenciamento < hoje.slice(0, 7) : false;
  const tel = telefoneWhatsApp(L.whatsapp);
  const primeiro = c.nome.trim().split(/\s+/)[0];
  const nome = primeiro.charAt(0).toUpperCase() + primeiro.slice(1).toLowerCase();
  const freq = loc.frequenciaPagamento;
  const quando =
    proximo && freq === "semanal"
      ? `${/^(sábado|domingo)/.test(diaSemana(proximo)) ? "Todo" : "Toda"} ${diaSemana(proximo)}`
      : proximo && freq === "mensal"
        ? `Todo dia ${Number(proximo.slice(8))}`
        : frequenciaLabel[freq];

  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-5">
      <header className="mb-5 flex items-center gap-3">
        {logo && (
          // eslint-disable-next-line @next/next/no-img-element -- URL assinada do bucket
          <img src={logo} alt="" className="h-11 w-11 rounded-lg border border-border bg-white object-contain" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs text-muted">{L.nome}</p>
          <h1 className="truncate text-lg font-semibold">Olá, {nome}!</h1>
        </div>
        <form action={sairPortal}>
          <button className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-muted hover:bg-surface">
            <LogOut className="h-4 w-4" /> Sair
          </button>
        </form>
      </header>

      {/* Pagamentos */}
      {atrasados.length > 0 ? (
        <section className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-4">
          <h2 className="mb-1 flex items-center gap-2 font-semibold text-red-800">
            <AlertTriangle className="h-5 w-5" /> Pagamento em atraso
          </h2>
          <p className="mb-3 text-sm text-red-800">
            Total hoje: <strong>{formatBRL(totalAtraso)}</strong>. A cada dia são acrescidos{" "}
            {formatBRL(cobranca.regra.moraDia)} de mora, conforme o contrato.
          </p>
          <ul className="space-y-2">
            {atrasados.map((a) => (
              <li key={a.dia ?? "x"} className="flex items-center gap-3 rounded-xl bg-white p-3">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium">
                    {a.dia ? `Aluguel de ${dataBR(a.dia)}` : "Encargos em aberto"}
                  </p>
                  <p className="text-xs text-muted">
                    {a.atraso.dias > 0 && `${a.atraso.dias} dia(s) de atraso · `}
                    {formatBRL(a.total)}
                  </p>
                </div>
                <a
                  href={`/pagar/${tokenPagamento(loc.id, a.dia)}`}
                  className="rounded-lg bg-brand px-3 py-2 text-sm font-medium text-brand-fg"
                >
                  Pagar
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section className="mb-4 rounded-2xl border border-border bg-surface p-4 shadow-sm">
          <p className="mb-1 flex items-center gap-2 text-sm text-green-700">
            <CheckCircle2 className="h-4 w-4" /> Você está em dia. Obrigado!
          </p>
          {proximo && (
            <div className="mt-2 flex items-center gap-3">
              <CalendarClock className="h-8 w-8 shrink-0 text-muted" />
              <div className="flex-1 text-sm">
                <p className="text-muted">Próximo pagamento</p>
                <p className="font-semibold">
                  {dataBR(proximo)} · {formatBRL(loc.valorAluguel.toString())}
                </p>
              </div>
              <a
                href={`/pagar/${tokenPagamento(loc.id, proximo)}`}
                className="rounded-lg border border-border px-3 py-2 text-sm font-medium"
              >
                {proximo === hoje ? "Pagar" : "Pagar antes"}
              </a>
            </div>
          )}
        </section>
      )}

      {/* Moto */}
      <Secao titulo="Minha moto">
        {foto && (
          // eslint-disable-next-line @next/next/no-img-element -- URL assinada do bucket
          <img src={foto} alt={v.modelo ?? "Moto"} className="mb-3 max-h-56 w-full rounded-xl bg-white object-contain" />
        )}
        <p className="mb-1 text-base font-semibold">
          {[v.marca, v.modelo].filter(Boolean).join(" ") || "Moto"}
        </p>
        <Info rotulo="Placa" valor={v.placa} />
        <Info rotulo="Ano" valor={v.ano} />
        <Info rotulo="Cor" valor={v.cor} />
        <Info rotulo="Renavam" valor={v.renavam} />
        <Info rotulo="Chassi" valor={v.chassi} />
        <Info
          rotulo="Licenciamento"
          valor={
            licAno ? (
              <span className={licVencido ? "text-danger" : ""}>
                {licAno.pagoEm
                  ? `${licAno.ano} pago`
                  : `${licVencido ? "Vencido em" : "Vence em"} ${dataBR(licAno.vencimento)}`}
              </span>
            ) : v.licenciamento ? (
              <span className={licVencido ? "text-danger" : ""}>
                {licVencido ? "Vencido em " : "Pago até "}
                {v.licenciamento.slice(5)}/{v.licenciamento.slice(0, 4)}
              </span>
            ) : null
          }
        />
      </Secao>

      {/* Locação */}
      <Secao titulo="Minha locação">
        <Info rotulo="Início" valor={formatDate(loc.dataInicio)} />
        <Info rotulo="Valor do aluguel" valor={`${formatBRL(loc.valorAluguel.toString())} (${frequenciaLabel[freq].toLowerCase()})`} />
        <Info rotulo="Dia de pagamento" valor={quando} />
        {loc.valorCaucao && <Info rotulo="Caução" valor={formatBRL(loc.valorCaucao.toString())} />}
      </Secao>

      {/* Documentos */}
      <Secao titulo={`Documentos (${arquivos.length})`}>
        {arquivos.length === 0 ? (
          <p className="py-2 text-sm text-muted">Nenhum documento disponível.</p>
        ) : (
          <ul className="divide-y divide-border">
            {arquivos.map((a) => (
              <li key={`${a.tipo}-${a.id}`}>
                <a
                  href={`/portal/arquivo/${a.tipo}/${a.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 py-2.5 text-sm"
                >
                  <FileText className="h-5 w-5 shrink-0 text-muted" />
                  <span className="min-w-0 flex-1 truncate">{a.nome}</span>
                  <Download className="h-4 w-4 shrink-0 text-brand" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </Secao>

      {/* Histórico */}
      <Secao titulo="Pagamentos recebidos">
        {pagos.length === 0 ? (
          <p className="py-2 text-sm text-muted">Nenhum pagamento registrado ainda.</p>
        ) : (
          <ul className="max-h-80 divide-y divide-border overflow-y-auto pr-1 text-sm">
            {pagos.map((p) => (
              <li key={p.id} className="flex justify-between py-2">
                <span>
                  {p.dataVencimento ? `Venc. ${formatDate(p.dataVencimento)}` : "Aluguel"}
                  {p.dataPagamento && (
                    <span className="block text-xs text-muted">pago em {formatDate(p.dataPagamento)}</span>
                  )}
                </span>
                <span className="font-medium">{formatBRL(p.valor.toString())}</span>
              </li>
            ))}
          </ul>
        )}
        {pagos.length > 6 && (
          <p className="pt-2 text-xs text-muted">Role para ver os anteriores · {pagos.length} pagamentos no total.</p>
        )}
      </Secao>

      {tel && (
        <a
          href={linkWhatsApp(tel, `Olá! Sou ${c.nome}, locatário da moto ${v.placa}.`)}
          target="_blank"
          rel="noopener noreferrer"
          className="mb-6 flex items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-3 text-sm font-medium text-white"
        >
          <MessageCircle className="h-4 w-4" /> Falar com a locadora
        </a>
      )}
    </main>
  );
}
