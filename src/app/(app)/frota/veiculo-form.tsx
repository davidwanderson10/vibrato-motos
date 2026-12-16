"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { compressImage } from "@/lib/compress-image";
import { useRouter } from "next/navigation";
import { Plus, Pencil } from "lucide-react";
import { saveVeiculo, type VeiculoFormState } from "./actions";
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
  licenciamento: string | null; // aaaa-mm
  crlvNome: string | null;
  pixChave: string | null;
  pixTitular: string | null;
  modeloIds: string[]; // modelos de contrato que a moto pode usar
}

export interface ModeloOpt {
  id: string;
  nome: string;
}

const arquivoCls =
  "block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border file:border-border file:bg-surface file:px-3 file:py-1.5 file:text-sm";

function VeiculoForm({
  veiculo,
  modelos,
  onDone,
}: {
  veiculo?: VeiculoDTO;
  modelos: ModeloOpt[];
  onDone: () => void;
}) {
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Licenciamento pago até (mês)" htmlFor="licenciamento">
            <Input
              id="licenciamento"
              name="licenciamento"
              type="month"
              placeholder="mm/aaaa"
              defaultValue={v?.licenciamento ?? ""}
            />
          </Field>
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
        {!propria && (
          <Field label="Proprietário (dono)" htmlFor="proprietario">
            <Input
              id="proprietario"
              name="proprietario"
              defaultValue={v?.proprietario ?? ""}
              placeholder="Nome do investidor/dono"
            />
          </Field>
        )}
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

export function NovoVeiculoButton({ modelos }: { modelos: ModeloOpt[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Novo veículo
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Novo veículo" wide>
        <VeiculoForm modelos={modelos} onDone={() => setOpen(false)} />
      </Modal>
    </>
  );
}

export function EditarVeiculoButton({ veiculo, modelos }: { veiculo: VeiculoDTO; modelos: ModeloOpt[] }) {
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
        <VeiculoForm veiculo={veiculo} modelos={modelos} onDone={() => setOpen(false)} />
      </Modal>
    </>
  );
}
