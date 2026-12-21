"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, XCircle, RefreshCw } from "lucide-react";
import { sincronizarAgoraRM, statusRM, type StatusRM } from "./rm-actions";
import type { ResultadoSync } from "@/lib/rastreio";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Fortaleza", dateStyle: "short", timeStyle: "short" });

function Item({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      {ok ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
      ) : (
        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
      )}
      <span>{children}</span>
    </li>
  );
}

function Placas({ titulo, placas }: { titulo: string; placas: string[] }) {
  if (!placas.length) return null;
  return (
    <p className="text-xs text-muted">
      <span className="font-medium text-foreground">{titulo}:</span> {placas.join(", ")}
    </p>
  );
}

export function RmCard({ inicial }: { inicial: StatusRM }) {
  const [st, setSt] = useState(inicial);
  const [res, setRes] = useState<ResultadoSync | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const sincronizar = () =>
    start(async () => {
      setErro(null);
      const r = await sincronizarAgoraRM();
      if (r.ok) setRes(r.r);
      else setErro(r.erro);
      setSt(await statusRM());
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Rastreamento (RM)</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="mb-3 text-sm text-muted">
          Busca na RM a última posição, a situação do rastreador e o odômetro de cada moto, pela placa. O km da moto
          é atualizado pelo odômetro (só para cima) e os problemas aparecem no sininho.
        </p>
        {st.contas.length === 0 ? (
          <p className="mb-3 rounded-lg bg-background px-3 py-2 text-sm">
            Nenhuma conta configurada. Na Vercel, cadastre <code>RM_USUARIO_1</code> e <code>RM_SENHA_1</code> (e{" "}
            <code>RM_USUARIO_2</code>/<code>RM_SENHA_2</code> para a segunda conta) e faça o redeploy.
          </p>
        ) : (
          <ul className="mb-3 space-y-1.5">
            {st.contas.map((c) => (
              <Item key={c.numero} ok={c.ultima?.ok ?? false}>
                <span className="font-medium">{c.nome}</span>
                {!c.ultima
                  ? " — ainda não sincronizada"
                  : c.ultima.ok
                    ? ` — ${c.ultima.vinculados} de ${c.ultima.veiculos} motos vinculadas · ${quando(c.ultima.em)}`
                    : ` — erro em ${quando(c.ultima.em)}: ${c.ultima.erro}`}
              </Item>
            ))}
            <Item ok={st.cronSecret}>
              {st.cronSecret
                ? "Sincronização automática liberada (CRON_SECRET)"
                : "Falta CRON_SECRET na Vercel para a sincronização automática"}
            </Item>
          </ul>
        )}

        {res && (
          <div className="mb-3 space-y-1.5 rounded-lg bg-background px-3 py-2">
            {res.contas.map((c) => (
              <div key={c.conta} className="space-y-0.5">
                <p className="text-sm">
                  <span className="font-medium">{c.nome}:</span>{" "}
                  {c.ok ? `${c.veiculos} motos na RM, ${c.vinculados} vinculadas à frota` : `erro — ${c.erro}`}
                </p>
                <Placas titulo="Na RM, mas não na frota" placas={c.semVinculo} />
              </div>
            ))}
            <Placas titulo="Na frota, sem rastreador na RM" placas={res.frotaSemRastreio} />
            <Placas titulo="Placa em mais de uma conta (usada a posição mais recente)" placas={res.duplicadas} />
          </div>
        )}
        {erro && <p className="mb-3 rounded-lg bg-background px-3 py-2 text-sm text-danger">{erro}</p>}

        <div className="flex justify-end">
          <Button variant="outline" onClick={sincronizar} disabled={pending || st.contas.length === 0}>
            <RefreshCw className={pending ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            {pending ? "Sincronizando..." : "Testar conexão e sincronizar"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
