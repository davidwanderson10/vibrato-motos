"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  updateLocadora,
  updateCobranca,
  updateCerca,
  alterarPerfil,
  alterarEmail,
  alterarSenha,
  type CfgState,
} from "./actions";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

function Feedback({ state }: { state: CfgState }) {
  if (state?.error)
    return (
      <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">
        {state.error}
      </p>
    );
  if (state?.ok)
    return (
      <p className="mb-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-success">
        Alterações salvas.
      </p>
    );
  return null;
}

export function DadosLocadoraForm({
  locadora,
  logoUrl,
}: {
  locadora: {
    nome: string;
    cnpj: string | null;
    responsavel: string | null;
    whatsapp: string | null;
    endereco: string | null;
  };
  logoUrl: string | null;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState<CfgState, FormData>(
    updateLocadora,
    undefined,
  );
  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Dados da locadora</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action}>
          <Feedback state={state} />

          <div className="mb-4 flex items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={logoUrl || "/logo-vibrato.png"}
              alt="Logo"
              className="h-16 w-16 rounded-lg border border-border object-contain p-1"
            />
            <Field label="Logotipo" htmlFor="logo" className="mb-0 flex-1">
              <Input id="logo" name="logo" type="file" accept="image/*" />
            </Field>
          </div>

          <Field label="Nome da empresa" htmlFor="nome">
            <Input id="nome" name="nome" required defaultValue={locadora.nome} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="CNPJ" htmlFor="cnpj">
              <Input id="cnpj" name="cnpj" defaultValue={locadora.cnpj ?? ""} />
            </Field>
            <Field label="Responsável" htmlFor="responsavel">
              <Input
                id="responsavel"
                name="responsavel"
                defaultValue={locadora.responsavel ?? ""}
              />
            </Field>
            <Field label="WhatsApp" htmlFor="whatsapp">
              <Input
                id="whatsapp"
                name="whatsapp"
                defaultValue={locadora.whatsapp ?? ""}
              />
            </Field>
            <Field label="Endereço" htmlFor="endereco">
              <Input
                id="endereco"
                name="endereco"
                defaultValue={locadora.endereco ?? ""}
              />
            </Field>
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Salvando..." : "Salvar alterações"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function PerfilForm({ nomeAtual }: { nomeAtual: string }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<CfgState, FormData>(
    alterarPerfil,
    undefined,
  );
  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Meu perfil</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action}>
          <Feedback state={state} />
          <Field label="Nome" htmlFor="nome">
            <Input id="nome" name="nome" required defaultValue={nomeAtual} />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Salvando..." : "Salvar"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function EmailForm({ emailAtual }: { emailAtual: string }) {
  const [state, action, pending] = useActionState<CfgState, FormData>(
    alterarEmail,
    undefined,
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>E-mail de acesso</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action}>
          <Feedback state={state} />
          <p className="mb-3 text-sm text-muted">
            Atual: <strong className="text-foreground">{emailAtual}</strong>
          </p>
          <Field label="Novo e-mail" htmlFor="novoEmail">
            <Input id="novoEmail" name="novoEmail" type="email" required />
          </Field>
          <Field label="Senha atual (confirmação)" htmlFor="senhaAtualEmail">
            <Input
              id="senhaAtualEmail"
              name="senhaAtual"
              type="password"
              required
            />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Alterando..." : "Alterar e-mail"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function SenhaForm() {
  const [state, action, pending] = useActionState<CfgState, FormData>(
    alterarSenha,
    undefined,
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Alterar senha</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action}>
          <Feedback state={state} />
          <Field label="Senha atual" htmlFor="senhaAtual">
            <Input id="senhaAtual" name="senhaAtual" type="password" required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nova senha" htmlFor="novaSenha">
              <Input id="novaSenha" name="novaSenha" type="password" required />
            </Field>
            <Field label="Confirmar nova senha" htmlFor="confirmar">
              <Input id="confirmar" name="confirmar" type="password" required />
            </Field>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Alterando..." : "Alterar senha"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function CobrancaForm({
  multaAtraso,
  moraDiaria,
  chavePix,
  pixCidade,
  cobrarDesde,
}: {
  multaAtraso: string;
  moraDiaria: string;
  chavePix: string | null;
  pixCidade: string;
  cobrarDesde: string | null;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState<CfgState, FormData>(
    updateCobranca,
    undefined,
  );
  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cobrança de aluguel</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action}>
          <Feedback state={state} />
          <p className="mb-3 text-sm text-muted">
            Encargos por atraso usados no Checklist e na mensagem de cobrança pelo
            WhatsApp (cláusula de atraso do contrato). Com a chave Pix, a mensagem leva
            um Pix copia e cola com o valor total já preenchido.
          </p>
          <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-4">
            <Field label="Multa por atraso (R$)" htmlFor="multaAtraso">
              <Input id="multaAtraso" name="multaAtraso" type="number" step="0.01" min="0" required defaultValue={multaAtraso} />
            </Field>
            <Field label="Mora por dia (R$)" htmlFor="moraDiaria">
              <Input id="moraDiaria" name="moraDiaria" type="number" step="0.01" min="0" required defaultValue={moraDiaria} />
            </Field>
            <Field label="Chave Pix" htmlFor="chavePix">
              <Input id="chavePix" name="chavePix" defaultValue={chavePix ?? ""} placeholder="CNPJ, e-mail, telefone..." />
            </Field>
            <Field label="Cidade (Pix)" htmlFor="pixCidade">
              <Input id="pixCidade" name="pixCidade" required defaultValue={pixCidade} />
            </Field>
          </div>
          <Field label="Cobrar aluguéis a partir de" htmlFor="cobrarDesde">
            <Input id="cobrarDesde" name="cobrarDesde" type="date" defaultValue={cobrarDesde ?? ""} />
            <p className="mt-1 text-xs text-muted">
              Vencimentos anteriores a esta data não aparecem como atrasados no portal
              nem no checklist. Deixe em branco para considerar todo o histórico.
            </p>
          </Field>
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Salvando..." : "Salvar"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}


export function CercaForm({
  cercaLat,
  cercaLng,
  cercaRaioKm,
}: {
  cercaLat: string | null;
  cercaLng: string | null;
  cercaRaioKm: string | null;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState<CfgState, FormData>(updateCerca, undefined);
  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);

  const temCerca = cercaLat && cercaLng && cercaRaioKm;
  const mapsUrl = temCerca ? `https://www.google.com/maps/search/?api=1&query=${cercaLat},${cercaLng}` : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cerca eletrônica</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action}>
          <Feedback state={state} />
          <p className="mb-3 text-sm text-muted">
            Define um círculo em torno de um ponto (ex.: o centro de Fortaleza). A cada
            sincronização, se alguma moto estiver fora desse raio, cai no sininho.{" "}
            <strong>Para desativar, apague os três campos e salve.</strong>
            {" "}Pegue latitude e longitude no Google Maps: clique com o botão direito no
            ponto, o primeiro item do menu copia as coordenadas.
          </p>
          <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-3">
            <Field label="Latitude" htmlFor="cercaLat">
              <Input id="cercaLat" name="cercaLat" inputMode="decimal" defaultValue={cercaLat ?? ""} placeholder="-3.7580" />
            </Field>
            <Field label="Longitude" htmlFor="cercaLng">
              <Input id="cercaLng" name="cercaLng" inputMode="decimal" defaultValue={cercaLng ?? ""} placeholder="-38.5105" />
            </Field>
            <Field label="Raio (km)" htmlFor="cercaRaioKm">
              <Input id="cercaRaioKm" name="cercaRaioKm" inputMode="decimal" defaultValue={cercaRaioKm ?? ""} placeholder="30" />
            </Field>
          </div>
          <div className="flex items-center justify-between">
            {mapsUrl ? (
              <a href={mapsUrl} target="_blank" rel="noreferrer" className="text-sm text-primary hover:underline">
                Conferir o ponto no Google Maps
              </a>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={pending}>
              {pending ? "Salvando..." : "Salvar"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
