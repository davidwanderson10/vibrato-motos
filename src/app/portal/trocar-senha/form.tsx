"use client";

import { startTransition, useActionState, useState } from "react";
import { trocarSenhaPortal, type PortalFormState } from "../actions";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";

export function TrocarSenhaForm({ pedirAceite }: { pedirAceite: boolean }) {
  const [state, action, pending] = useActionState<PortalFormState, FormData>(trocarSenhaPortal, undefined);
  const [ver, setVer] = useState(false);
  const [aceite, setAceite] = useState(false);

  return (
    <Card>
      <CardContent className="py-6">
        <form
          onSubmit={(e) => {
            // Sem o reset automático do <form action>: mantém o que foi digitado se der erro.
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            startTransition(() => action(fd));
          }}
        >
          <Field label="Nova senha" htmlFor="senha">
            <Input id="senha" name="senha" type={ver ? "text" : "password"} autoComplete="new-password" required minLength={6} />
          </Field>
          <Field label="Repita a nova senha" htmlFor="confirmar">
            <Input id="confirmar" name="confirmar" type={ver ? "text" : "password"} autoComplete="new-password" required />
          </Field>
          <label className="mb-3 flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={ver} onChange={(e) => setVer(e.target.checked)} /> Mostrar senha
          </label>
          <p className="mb-4 text-xs text-muted">
            Pelo menos 6 caracteres, com letras e números. Não pode ser o seu CPF.
          </p>

          {pedirAceite && (
            <label className="mb-4 flex items-start gap-2 rounded-lg border border-border bg-background p-3 text-xs text-muted">
              <input
                type="checkbox"
                name="aceite"
                className="mt-0.5"
                required
                checked={aceite}
                onChange={(e) => setAceite(e.target.checked)}
              />
              <span>
                Li e aceito os termos de uso do portal: meu acesso é pessoal e não deve ser compartilhado. A locadora
                usa meus dados (CPF, contato, dados da locação e pagamentos) só para a gestão do contrato de locação,
                conforme a Lei Geral de Proteção de Dados (LGPD). O acesso ao portal termina quando a locação for encerrada.
              </span>
            </label>
          )}

          {state?.error && (
            <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{state.error}</p>
          )}
          <Button type="submit" className="w-full" size="lg" disabled={pending}>
            {pending ? "Salvando..." : "Salvar e entrar"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
