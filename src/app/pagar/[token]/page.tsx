import type { Metadata } from "next";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { CheckCircle2, MessageCircle } from "lucide-react";
import { lerTokenPagamento } from "@/lib/link-pagamento";
import { telefoneWhatsApp, linkWhatsApp } from "@/lib/cobranca";
import { situacaoCobranca, obterPix } from "@/lib/cobranca-pix";
import { presignedGetUrl } from "@/lib/storage";
import { formatBRL } from "@/lib/utils";
import { CopiarPix } from "./copiar";
import { AguardarPagamento } from "./aguardar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Pagamento do aluguel",
  robots: { index: false, follow: false },
};

const dataBR = (iso: string) => iso.split("-").reverse().join("/");

function Linha({ rotulo, valor, destaque }: { rotulo: string; valor: number; destaque?: boolean }) {
  return (
    <div className={`flex justify-between py-1 ${destaque ? "text-base font-semibold" : "text-sm"}`}>
      <span className={destaque ? "" : "text-muted"}>{rotulo}</span>
      <span>{formatBRL(valor)}</span>
    </div>
  );
}

export default async function PagarPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = lerTokenPagamento(token);
  if (!t) notFound();

  const s = await situacaoCobranca(t.locacaoId, t.dia);
  if (!s) notFound();
  const { loc, regra, hoje, valorAluguel, aluguelPago, cancelado, pendente, atraso, total } = s;
  const L = loc.locadora;

  const pix = await obterPix(s, t.dia);
  const codigo = pix?.codigo ?? null;
  const qr = codigo ? await QRCode.toString(codigo, { type: "svg", margin: 1, width: 240 }) : null;
  const logo = L.logoUrl ? await presignedGetUrl(L.logoUrl).catch(() => null) : null;
  const telLocadora = telefoneWhatsApp(L.whatsapp);
  const primeiroNome = loc.cliente.nome.trim().split(/\s+/)[0];
  const nome = primeiroNome.charAt(0).toUpperCase() + primeiroNome.slice(1).toLowerCase();

  return (
    <main className="mx-auto w-full max-w-md flex-1 bg-background px-4 py-6">
      <div className="mb-5 flex items-center gap-3">
        {logo && (
          // eslint-disable-next-line @next/next/no-img-element -- URL assinada do bucket
          <img src={logo} alt="" className="h-12 w-12 rounded-lg border border-border bg-white object-contain" />
        )}
        <div>
          <p className="text-sm text-muted">{L.nome}</p>
          <h1 className="text-lg font-semibold">Pagamento do aluguel</h1>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-surface p-4 shadow-sm">
        <p className="mb-3 text-sm">
          Olá, <strong>{nome}</strong> · moto <strong>{loc.veiculo.placa}</strong>
        </p>

        {t.dia && aluguelPago && (
          <p className="mb-3 flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" /> O aluguel com vencimento em {dataBR(t.dia)} já está pago.
          </p>
        )}

        {t.dia && cancelado && (
          <p className="mb-3 rounded-lg bg-background px-3 py-2 text-sm text-muted">
            A cobrança com vencimento em {dataBR(t.dia)} foi cancelada: a moto foi devolvida
            {loc.dataEncerramento ? ` em ${loc.dataEncerramento.toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza" })}` : ""}.
          </p>
        )}

        {total === 0 ? (
          <p className="py-4 text-center text-sm text-muted">Não há nenhum valor em aberto. Obrigado!</p>
        ) : (
          <>
            <div className="border-b border-border pb-2">
              {atraso && t.dia && (
                <>
                  <Linha rotulo={`Aluguel (venc. ${dataBR(t.dia)})`} valor={valorAluguel} />
                  {atraso.dias > 0 && (
                    <>
                      <Linha rotulo="Multa por atraso" valor={atraso.multa} />
                      <Linha rotulo={`Mora (${atraso.dias} × ${formatBRL(regra.moraDia)})`} valor={atraso.mora} />
                    </>
                  )}
                </>
              )}
              {pendente > 0 && <Linha rotulo="Encargos em aberto de atraso anterior" valor={pendente} />}
            </div>
            <div className="pt-2">
              <Linha rotulo={`Total para pagamento hoje (${dataBR(hoje)})`} valor={total} destaque />
            </div>
            {atraso && atraso.dias > 0 && (
              <p className="mt-1 text-xs text-muted">
                A cada dia de atraso são acrescidos {formatBRL(regra.moraDia)}, conforme o contrato.
              </p>
            )}

            {codigo && qr ? (
              <div className="mt-5">
                <div
                  className="mx-auto mb-4 w-fit rounded-xl border border-border bg-white p-2"
                  // SVG gerado localmente pela biblioteca qrcode a partir do código Pix
                  dangerouslySetInnerHTML={{ __html: qr }}
                />
                {pix?.recebedor && (
                  <p className="mb-2 text-center text-sm">
                    O Pix vai para: <strong>{pix.recebedor}</strong>
                  </p>
                )}
                <CopiarPix codigo={codigo} />
                <p className="mt-2 text-center text-xs text-muted">
                  Abra o app do seu banco, escolha <b>Pix copia e cola</b> e cole o código. O valor já vem preenchido.
                  {pix?.origem === "inter" && <> Código válido até 23h59 de hoje.</>}
                </p>
                {pix?.origem === "inter" && pix.cobrancaId && (
                  <AguardarPagamento token={token} cobrancaId={pix.cobrancaId} />
                )}
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted">Fale com a locadora para receber os dados do Pix.</p>
            )}
          </>
        )}
      </div>

      {telLocadora && total > 0 && pix?.origem !== "inter" && (
        <a
          href={linkWhatsApp(
            telLocadora,
            `Olá! Segue o comprovante do Pix de ${formatBRL(total)} (moto ${loc.veiculo.placa}).`,
          )}
          className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-green-600 px-4 py-3 text-sm font-medium text-green-700"
        >
          <MessageCircle className="h-4 w-4" /> Enviar comprovante pelo WhatsApp
        </a>
      )}
    </main>
  );
}
