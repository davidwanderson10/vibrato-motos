"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, XCircle, PlugZap } from "lucide-react";
import { verificarInter, ativarWebhookInter, type StatusInter } from "./inter-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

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

export function InterCard({ inicial }: { inicial: StatusInter }) {
  const [st, setSt] = useState<StatusInter>(inicial);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const verificar = () =>
    start(async () => {
      setMsg(null);
      setSt(await verificarInter());
    });
  const ativar = () =>
    start(async () => {
      const r = await ativarWebhookInter();
      setMsg(r.ok ? "Aviso automático ativado no Inter." : `Não foi possível ativar: ${r.erro}`);
      setSt(await verificarInter());
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Pix pelo Inter (baixa automática)</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="mb-3 text-sm text-muted">
          Com a integração ativa, o link de pagamento gera um Pix do Inter com valor fixo e o aluguel é
          marcado como pago sozinho quando o Pix cai. Sem ela, o link usa o Pix copia e cola comum.
        </p>
        <ul className="mb-4 space-y-1.5">
          <Item ok={st.configurado}>
            Credenciais no servidor
            {st.configurado ? ` (ambiente: ${st.ambiente})` : ` — faltam: ${st.faltando.join(", ")}`}
          </Item>
          {st.conexao && (
            <Item ok={st.conexao.ok}>
              {st.conexao.ok ? "Conexão com o Inter funcionando" : `Conexão falhou: ${st.conexao.erro}`}
            </Item>
          )}
          {st.webhook && (
            <Item ok={st.webhook.ativo}>
              {st.webhook.ativo
                ? "Aviso automático de pagamento (webhook) ativo"
                : st.webhook.erro
                  ? `Aviso automático: ${st.webhook.erro}`
                  : `Aviso automático não ativado${st.webhook.url ? ` (cadastrado para outra URL: ${st.webhook.url})` : ""}`}
            </Item>
          )}
        </ul>
        {msg && <p className="mb-3 rounded-lg bg-background px-3 py-2 text-sm">{msg}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={verificar} disabled={pending || !st.configurado}>
            {pending ? "Verificando..." : "Testar conexão"}
          </Button>
          {st.conexao?.ok && !st.webhook?.ativo && (
            <Button onClick={ativar} disabled={pending}>
              <PlugZap className="h-4 w-4" /> Ativar aviso automático
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
