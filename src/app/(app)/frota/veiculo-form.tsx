"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { compressImage } from "@/lib/compress-image";
import { useRouter } from "next/navigation";
import { Plus, Pencil } from "lucide-react";
import { saveVeiculo, type VeiculoFormState } from "./actions";
import { criarInvestidorRapido } from "../investidores/actions";
import { Button } from "@/components/ui/button";
import { Input, Select, Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { veiculoStatusLabel, veiculoStatusValues } from "@/lib/enums";

export interface VeiculoDTO {
  id: string;
  tipo: string;
  placa: string;
  renavam: string | null;
  chassi: string | null;
  motor: string | null;
  marca: string | null;
  modelo: string | null;
  ano: number | null;
  cor: string | null;
  valorCompra: string | null;
  valorFipe: string | null;
  kmAtual: number | null;
  status: string;
  dataAquisicao: string | null; // yyyy-mm-dd
  vendedor: string | null;
  propria: boolean;
  proprietario: string | null;
  donoId: string | null;
  crlvNome: string | null;
  crlvChave: string | null;
  pixChave: string | null;
  pixTitular: string | null;
  modeloIds: string[]; // modelos de contrato que a moto pode usar
}

export interface ModeloOpt {
  id: string;
  nome: string;
}

/** Opções do formulário da moto vindas do servidor. */
export interface OpcoesVeiculo {
  modelos: ModeloOpt[];
  investidores: ModeloOpt[];
  podeCriarInvestidor: boolean;
}

/** Escolha do investidor dono, com cadastro rápido de um novo. */
function DonoSelect({ inicial, opcoes }: { inicial: string | null; opcoes: OpcoesVeiculo }) {
  const [lista, setLista] = useState(opcoes.investidores);
  const [valor, setValor] = useState(inicial ?? "");
  const [novo, setNovo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function cadastrar() {
    if (novo === null) return;
    setSalvando(true);
    const r = await criarInvestidorRapido(novo);
    setSalvando(false);
    if (r.error || !r.id) return setErro(r.error ?? "Não foi possível cadastrar");
    setLista((l) => [...l, { id: r.id!, nome: r.nome! }].sort((a, b) => a.nome.localeCompare(b.nome)));
    setValor(r.id);
    setNovo(null);
    setErro(null);
  }

  return (
    <Field label="Investidor (dono)" htmlFor="donoId">
      <Select
        id="donoId"
        name="donoId"
        required
        value={valor}
        onChange={(e) => {
          if (e.target.value === "__novo") {
            setNovo("");
            return;
          }
          setValor(e.target.value);
        }}
      >
        <option value="">Escolha o investidor...</option>
        {lista.map((i) => (
          <option key={i.id} value={i.id}>
            {i.nome}
          </option>
        ))}
        {opcoes.podeCriarInvestidor && <option value="__novo">+ Cadastrar novo investidor</option>}
      </Select>
      {novo !== null && (
        <div className="mt-2 flex gap-2">
          <Input
            autoFocus
            value={novo}
            onChange={(e) => setNovo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                cadastrar();
              }
            }}
            placeholder="Nome completo do investidor"
          />
          <Button type="button" size="sm" disabled={salvando} onClick={cadastrar}>
            {salvando ? "..." : "Cadastrar"}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => (setNovo(null), setErro(null))}>
            Cancelar
          </Button>
        </div>
      )}
      {erro && <p className="mt-1 text-xs text-danger">{erro}</p>}
    </Field>
  );
}

const arquivoCls =
  "block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border file:border-border file:bg-surface file:px-3 file:py-1.5 file:text-sm";

function VeiculoForm({
  veiculo,
  opcoes,
  onDone,
}: {
  veiculo?: VeiculoDTO;
  opcoes: OpcoesVeiculo;
  onDone: () => void;
}) {
  const { modelos } = opcoes;
  const router = useRouter();
  const [state, formAction, pending] = useActionState<
    VeiculoFormState,
    FormData
  >(saveVeiculo, undefined);
  const [propria, setPropria] = useState(veiculo ? veiculo.propria : true);

  useEffect(() => {
    if (state?.ok) {
      onDone();
      router.refresh();
    }
  }, [state, onDone, router]);

  const v = veiculo;

  return (
    <form
      onSubmit={(e) => {
        // Reduz fotos no navegador: a Vercel limita o envio a 4,5 MB.
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        void (async () => {
          for (const campo of ["crlv", "fotoModelo"]) {
            const f = fd.get(campo);
            if (f instanceof File && f.size > 0) fd.set(campo, await compressImage(f));
          }
          startTransition(() => formAction(fd));
        })();
      }}
    >
      {v && <input type="hidden" name="id" value={v.id} />}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Tipo" htmlFor="tipo">
          <Select id="tipo" name="tipo" defaultValue={v?.tipo ?? "moto"}>
            <option value="moto">Moto</option>
            <option value="carro">Carro</option>
          </Select>
        </Field>
        <Field label="Placa" htmlFor="placa">
          <Input
            id="placa"
            name="placa"
            defaultValue={v?.placa ?? ""}
            placeholder="ABC1D23"
            required
            className="uppercase"
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Marca" htmlFor="marca">
          <Input id="marca" name="marca" defaultValue={v?.marca ?? ""} />
        </Field>
        <Field label="Modelo" htmlFor="modelo">
          <Input id="modelo" name="modelo" defaultValue={v?.modelo ?? ""} />
        </Field>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Field label="Ano" htmlFor="ano">
          <Input
            id="ano"
            name="ano"
            type="number"
            defaultValue={v?.ano ?? ""}
            placeholder="2024"
          />
        </Field>
        <Field label="Cor" htmlFor="cor">
          <Input id="cor" name="cor" defaultValue={v?.cor ?? ""} />
        </Field>
        <Field label="KM atual" htmlFor="kmAtual">
          <Input
            id="kmAtual"
            name="kmAtual"
            type="number"
            defaultValue={v?.kmAtual ?? ""}
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Valor de compra (R$)" htmlFor="valorCompra">
          <Input
            id="valorCompra"
            name="valorCompra"
            type="number"
            step="0.01"
            defaultValue={v?.valorCompra ?? ""}
          />
        </Field>
        <Field label="Valor FIPE (R$)" htmlFor="valorFipe">
          <Input
            id="valorFipe"
            name="valorFipe"
            type="number"
            step="0.01"
            defaultValue={v?.valorFipe ?? ""}
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Renavam" htmlFor="renavam">
          <Input id="renavam" name="renavam" defaultValue={v?.renavam ?? ""} />
        </Field>
        <Field label="Chassi" htmlFor="chassi">
          <Input id="chassi" name="chassi" defaultValue={v?.chassi ?? ""} />
        </Field>
        <Field label="Nº do motor" htmlFor="motor">
          <Input id="motor" name="motor" defaultValue={v?.motor ?? ""} />
        </Field>
        <Field label="Data de aquisição" htmlFor="dataAquisicao">
          <Input
            id="dataAquisicao"
            name="dataAquisicao"
            type="date"
            defaultValue={v?.dataAquisicao ?? ""}
          />
        </Field>
      </div>

      <div className="mb-3 rounded-xl border border-border bg-background p-3">
        <p className="mb-2 text-sm font-semibold">Documento e foto (aparecem no portal do locatário)</p>
        <p className="mb-2 text-xs text-muted">
          O licenciamento e o IPVA agora seguem o calendário do menu Licenciamento e IPVA, pelo final da placa.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Documento da moto — CRLV (imagem ou PDF)" htmlFor="crlv">
            <input id="crlv" name="crlv" type="file" accept="image/*,application/pdf" className={arquivoCls} />
            {v?.crlvNome && (
              <span className="mt-1 flex items-center gap-2 text-xs text-muted">
                Atual: {v.crlvNome}
                <label className="flex items-center gap-1">
                  <input type="checkbox" name="removerCrlv" /> remover
                </label>
              </span>
            )}
          </Field>
        </div>
        <Field label="Foto do modelo (vale para todas as motos deste modelo)" htmlFor="fotoModelo">
          <input id="fotoModelo" name="fotoModelo" type="file" accept="image/*" className={arquivoCls} />
        </Field>
      </div>

      <Field label="Vendedor (onde/de quem comprou)" htmlFor="vendedor">
        <Input
          id="vendedor"
          name="vendedor"
          defaultValue={v?.vendedor ?? ""}
          placeholder="Ex.: Concessionária X, particular João..."
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Própria?" htmlFor="propria">
          <Select
            id="propria"
            name="propria"
            value={propria ? "sim" : "nao"}
            onChange={(e) => setPropria(e.target.value === "sim")}
          >
            <option value="sim">Sim, é da locadora</option>
            <option value="nao">Não, é de investidor/terceiro</option>
          </Select>
        </Field>
        {!propria && <DonoSelect inicial={v?.donoId ?? null} opcoes={opcoes} />}
      </div>

      {!propria && (
        <div className="mb-3 rounded-xl border border-border bg-background p-3">
          <p className="mb-1 text-sm font-semibold">Conta de destino do aluguel (Pix do dono)</p>
          <p className="mb-2 text-xs text-muted">
            Com a chave preenchida, o link de pagamento desta moto gera o Pix com o valor total direto para a conta do
            dono. A baixa é manual (o locatário envia o comprovante). Em branco, vai para a conta da locadora.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Chave Pix" htmlFor="pixChave">
              <Input id="pixChave" name="pixChave" defaultValue={v?.pixChave ?? ""} placeholder="CPF, e-mail, telefone ou aleatória" />
            </Field>
            <Field label="Nome do titular da conta" htmlFor="pixTitular">
              <Input id="pixTitular" name="pixTitular" defaultValue={v?.pixTitular ?? ""} placeholder="Como aparece no banco" />
            </Field>
          </div>
        </div>
      )}

      {modelos.length > 0 && (
        <div className="mb-3 rounded-xl border border-border bg-background p-3">
          <p className="mb-1 text-sm font-semibold">Contratos desta moto</p>
          <p className="mb-2 text-xs text-muted">
            Na nova locação, só os contratos marcados aparecem para esta moto. Sem nenhum marcado, aparecem todos.
          </p>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {modelos.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="modeloIds"
                  value={m.id}
                  defaultChecked={v?.modeloIds.includes(m.id)}
                />
                {m.nome}
              </label>
            ))}
          </div>
        </div>
      )}

      <Field label="Status" htmlFor="status">
        <Select
          id="status"
          name="status"
          defaultValue={v?.status ?? "disponivel"}
        >
          {veiculoStatusValues.map((s) => (
            <option key={s} value={s}>
              {veiculoStatusLabel[s]}
            </option>
          ))}
        </Select>
      </Field>

      {state?.error && (
        <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}

      <div className="mt-2 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando..." : "Salvar"}
        </Button>
      </div>
    </form>
  );
}

export function NovoVeiculoButton({ opcoes }: { opcoes: OpcoesVeiculo }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Novo veículo
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Novo veículo" wide>
        <VeiculoForm opcoes={opcoes} onDone={() => setOpen(false)} />
      </Modal>
    </>
  );
}

export function EditarVeiculoButton({ veiculo, opcoes }: { veiculo: VeiculoDTO; opcoes: OpcoesVeiculo }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <Pencil className="h-4 w-4" />
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Editar ${veiculo.placa}`}
        wide
      >
        <VeiculoForm veiculo={veiculo} opcoes={opcoes} onDone={() => setOpen(false)} />
      </Modal>
    </>
  );
}
