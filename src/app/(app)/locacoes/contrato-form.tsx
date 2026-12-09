"use client";

import Link from "next/link";
import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, FileSignature } from "lucide-react";
import {
  carregarContrato,
  gerarContrato,
  type ContratoInicial,
  type GerarContratoState,
} from "./contrato-actions";
import { Button } from "@/components/ui/button";
import { Input, Select, Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";

const DIAS = [
  [1, "Segunda-feira"],
  [2, "Terça-feira"],
  [3, "Quarta-feira"],
  [4, "Quinta-feira"],
  [5, "Sexta-feira"],
  [6, "Sábado"],
  [0, "Domingo"],
] as const;

type CampoDef = [nome: string, rotulo: string, opts?: { span?: 2 | 3 | 4; placeholder?: string; type?: string }];

const LOCATARIO: CampoDef[] = [
  ["locatario_nome", "Nome", { span: 4 }],
  ["locatario_nacionalidade", "Nacionalidade", { placeholder: "brasileiro" }],
  ["locatario_estado_civil", "Estado civil", { placeholder: "solteiro, casado..." }],
  ["locatario_profissao", "Profissão", { span: 2 }],
  ["locatario_rg", "RG"],
  ["locatario_cpf", "CPF"],
  ["locatario_telefone", "Telefone"],
  ["locatario_email", "E-mail"],
  ["locatario_endereco", "Endereço completo", { span: 4, placeholder: "Rua, nº, bairro, cidade/UF, CEP" }],
];
const MOTO: CampoDef[] = [
  ["moto_marca_modelo", "Marca/modelo", { span: 2 }],
  ["moto_placa", "Placa"],
  ["moto_renavam", "Renavam"],
  ["moto_chassi", "Chassi", { span: 2 }],
  ["moto_motor", "Nº do motor", { span: 2 }],
  ["moto_cor", "Cor"],
  ["moto_ano", "Ano"],
  ["moto_km", "KM na entrega"],
  ["moto_combustivel", "Combustível", { placeholder: "1/4, ALCOOL/GASOLINA..." }],
  ["moto_acessorios", "Acessórios entregues", { span: 4 }],
];
const TESTEMUNHAS: CampoDef[] = [
  ["testemunha1_nome", "Testemunha 1 — nome", { span: 3 }],
  ["testemunha1_cpf", "CPF"],
  ["testemunha2_nome", "Testemunha 2 — nome", { span: 3 }],
  ["testemunha2_cpf", "CPF"],
];
const CHECKLIST: CampoDef[] = [
  ["chk_pneus", "Estado dos pneus", { span: 2 }],
  ["chk_tracao", "Kit de tração/corrente", { span: 2 }],
  ["chk_freios", "Freios", { span: 2 }],
  ["chk_iluminacao", "Iluminação e sinalização", { span: 2 }],
  ["chk_retrovisores", "Retrovisores", { span: 2 }],
  ["chk_oleo", "Óleo do motor — última troca", { span: 2 }],
  ["chk_carenagens", "Carenagens/tanque/paralamas", { span: 4 }],
  ["chk_chaves", "Chaves/documento/acessórios", { span: 4 }],
];

const SPAN = { 1: "col-span-2 sm:col-span-1", 2: "col-span-2", 3: "col-span-2 sm:col-span-3", 4: "col-span-2 sm:col-span-4" };

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <>
      <h4 className="mb-2 mt-4 border-b border-border pb-1 text-sm font-semibold">{titulo}</h4>
      <div className="grid grid-cols-2 gap-x-3 sm:grid-cols-4">{children}</div>
    </>
  );
}

function Campos({ defs, valores }: { defs: CampoDef[]; valores: Record<string, string> }) {
  return (
    <>
      {defs.map(([nome, rotulo, o]) => (
        <Field key={nome} label={rotulo} htmlFor={nome} className={SPAN[o?.span ?? 1]}>
          <Input
            id={nome}
            name={nome}
            type={o?.type ?? "text"}
            defaultValue={valores[nome] ?? ""}
            placeholder={o?.placeholder}
          />
        </Field>
      ))}
    </>
  );
}

function ContratoForm({
  locacaoId,
  inicial,
  onDone,
}: {
  locacaoId: string;
  inicial: ContratoInicial;
  onDone: () => void;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState<GerarContratoState, FormData>(
    gerarContrato,
    undefined,
  );
  const [modeloId, setModeloId] = useState(inicial.modeloSugerido ?? "");
  const modelo = inicial.modelos.find((m) => m.id === modeloId);
  const v = inicial.campos;

  useEffect(() => {
    if (state?.ok) {
      router.refresh();
      window.location.href = state.url; // inicia o download
    }
  }, [state, router]);

  if (state?.ok) {
    return (
      <div className="py-4 text-center">
        <CheckCircle2 className="mx-auto mb-2 h-10 w-10 text-success" />
        <p className="font-medium">Contrato gerado</p>
        <p className="mt-1 text-sm text-muted">
          {state.nome} foi salvo nos Documentos da locação. Confira o arquivo e
          envie para assinatura no Autentique.
        </p>
        <div className="mt-4 flex justify-center gap-2">
          <a href={state.url}>
            <Button variant="outline">
              <Download className="h-4 w-4" /> Baixar novamente
            </Button>
          </a>
          <Button onClick={onDone}>Fechar</Button>
        </div>
      </div>
    );
  }

  if (inicial.modelos.length === 0) {
    return (
      <div className="py-2 text-sm">
        <p>Nenhum modelo de contrato cadastrado ainda.</p>
        <p className="mt-1 text-muted">
          Cadastre os modelos em{" "}
          <Link href="/configuracoes" className="text-brand underline">
            Configurações → Modelos de contrato
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <form action={action}>
      <input type="hidden" name="locacaoId" value={locacaoId} />

      {inicial.ultimo && (
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Esta locação já tem o contrato nº {inicial.ultimo.numero} (
          {new Date(inicial.ultimo.criadoEm).toLocaleDateString("pt-BR")}). Os
          dados foram reaproveitados; gerar de novo cria outro arquivo.
        </p>
      )}

      <Field label="Modelo" htmlFor="modeloId">
        <Select
          id="modeloId"
          name="modeloId"
          required
          value={modeloId}
          onChange={(e) => setModeloId(e.target.value)}
        >
          <option value="" disabled>
            Selecione...
          </option>
          {inicial.modelos.map((m) => (
            <option key={m.id} value={m.id}>
              {m.nome}
            </option>
          ))}
        </Select>
      </Field>

      <Secao titulo="Contrato e pagamento">
        <Field label="Nº do contrato" htmlFor="numero_contrato">
          <Input id="numero_contrato" name="numero_contrato" required defaultValue={v.numero_contrato} />
        </Field>
        <Field label="Data" htmlFor="data">
          <Input id="data" name="data" type="date" required defaultValue={v.data} />
        </Field>
        <Field label="Aluguel (R$)" htmlFor="aluguel">
          <Input id="aluguel" name="aluguel" type="number" step="0.01" min="0" required defaultValue={v.aluguel} />
        </Field>
        <Field label="Dia do pagamento" htmlFor="dia_semana">
          <Select id="dia_semana" name="dia_semana" defaultValue={v.dia_semana}>
            {DIAS.map(([n, r]) => (
              <option key={n} value={n}>
                {r}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Caução (R$)" htmlFor="caucao">
          <Input id="caucao" name="caucao" type="number" step="0.01" min="0" defaultValue={v.caucao} />
        </Field>
        {modelo?.compra && (
          <Field label="Semanas p/ opção de compra" htmlFor="semanas">
            <Input id="semanas" name="semanas" type="number" min="1" required defaultValue={v.semanas} />
          </Field>
        )}
      </Secao>

      <Secao titulo="Locatário">
        <Campos defs={LOCATARIO} valores={v} />
      </Secao>
      <Secao titulo="Moto">
        <Campos defs={MOTO} valores={v} />
      </Secao>
      <Secao titulo="Testemunhas">
        <Campos defs={TESTEMUNHAS} valores={v} />
      </Secao>
      <Secao titulo="Checklist de vistoria">
        <Campos defs={CHECKLIST} valores={v} />
      </Secao>

      <label className="mb-3 mt-1 flex items-center gap-2 text-sm">
        <input type="checkbox" name="salvarCadastro" defaultChecked />
        Salvar no cadastro do cliente e da moto o que foi completado aqui
      </label>

      {state?.error && (
        <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{state.error}</p>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Gerando..." : "Gerar contrato"}
        </Button>
      </div>
    </form>
  );
}

export function GerarContratoButton({
  locacaoId,
  titulo,
}: {
  locacaoId: string;
  titulo: string;
}) {
  const [open, setOpen] = useState(false);
  const [inicial, setInicial] = useState<ContratoInicial | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, start] = useTransition();

  function abrir() {
    setOpen(true);
    setInicial(null);
    setErro(null);
    start(async () => {
      const r = await carregarContrato(locacaoId);
      if ("error" in r) setErro(r.error);
      else setInicial(r);
    });
  }

  return (
    <>
      <Button size="sm" variant="ghost" onClick={abrir} title="Gerar contrato">
        <FileSignature className="h-4 w-4" />
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Contrato — ${titulo}`} wide>
        {carregando || (!inicial && !erro) ? (
          <p className="py-6 text-center text-sm text-muted">Carregando dados...</p>
        ) : erro ? (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{erro}</p>
        ) : (
          <ContratoForm locacaoId={locacaoId} inicial={inicial!} onDone={() => setOpen(false)} />
        )}
      </Modal>
    </>
  );
}
