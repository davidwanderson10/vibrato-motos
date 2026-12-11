"use client";

import { startTransition, useActionState, useState } from "react";
import { loginPortal, type PortalFormState } from "../actions";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";

function mascaraCpf(v: string) {
  const d = v.replace(/\D/g, "").slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1-$2");
}

export function LoginPortalForm() {
  const [state, action, pending] = useActionState<PortalFormState, FormData>(loginPortal, undefined);
  const [cpf, setCpf] = useState("");
  const [ver, setVer] = useState(false);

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
          <Field label="CPF" htmlFor="cpf">
            <Input
              id="cpf"
              name="cpf"
              inputMode="numeric"
              autoComplete="username"
              placeholder="000.000.000-00"
              value={cpf}
              onChange={(e) => setCpf(mascaraCpf(e.target.value))}
              required
            />
          </Field>
          <Field label="Senha" htmlFor="senha">
            <div className="relative">
              <Input
                id="senha"
                name="senha"
                type={ver ? "text" : "password"}
                autoComplete="current-password"
                className="pr-16"
                required
              />
              <button
                type="button"
                onClick={() => setVer((v) => !v)}
                className="absolute inset-y-0 right-0 px-3 text-xs font-medium text-muted hover:text-foreground"
              >
                {ver ? "Ocultar" : "Mostrar"}
              </button>
            </div>
          </Field>
          {state?.error && (
            <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{state.error}</p>
          )}
          <Button type="submit" className="w-full" size="lg" disabled={pending}>
            {pending ? "Entrando..." : "Entrar"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
