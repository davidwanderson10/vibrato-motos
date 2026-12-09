"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, CheckCircle2, Download, FileSignature, X } from "lucide-react";
import {
  carregarContrato,
  gerarContrato,
  type ContratoInicial,
  type FotoSalva,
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

const MAX_FOTOS = 20;
const LADO_MAX = 1600; // px

/** Reduz a foto (celular tira 4000px+) para JPEG de até 1600px, já na orientação certa. */
async function comprimir(arquivo: File): Promise<File> {
  const bmp = await createImageBitmap(arquivo, { imageOrientation: "from-image" });
  const escala = Math.min(1, LADO_MAX / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * escala);
  canvas.height = Math.round(bmp.height * escala);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.82));
  if (!blob) throw new Error("falha ao converter");
  return new File([blob], arquivo.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
}

type FotoNova = { chave: string; arquivo: File; url: string };

function FotosVistoria({
  salvas,
  onSalvas,
  novas,
  onNovas,
}: {
  salvas: FotoSalva[];
  onSalvas: (f: FotoSalva[]) => void;
  novas: FotoNova[];
  onNovas: (f: FotoNova[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [processando, setProcessando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const total = salvas.length + novas.length;

  async function adicionar(lista: FileList | null) {
    if (!lista?.length) return;
    setErro(null);
    setProcessando(true);
    const adicionadas: FotoNova[] = [];
    const falhas: string[] = [];
    for (const f of Array.from(lista).slice(0, Math.max(0, MAX_FOTOS - total))) {
      try {
        const arquivo = await comprimir(f);
        adicionadas.push({ chave: crypto.randomUUID(), arquivo, url: URL.createObjectURL(arquivo) });
      } catch {
        falhas.push(f.name);
      }
    }
    if (lista.length > MAX_FOTOS - total) setErro(`Máximo de ${MAX_FOTOS} fotos.`);
    if (falhas.length) setErro(`Não foi possível ler: ${falhas.join(", ")}. Use fotos JPG ou PNG.`);
    onNovas([...novas, ...adicionadas]);
    setProcessando(false);
    if (input.current) input.current.value = "";
  }

  return (
    <div>
      <p className="mb-2 text-xs text-muted">
        As fotos entram numa página no final do contrato, mostrando como a moto foi entregue.
      </p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {salvas.map((f) => (
          <Miniatura key={f.id} url={f.url} titulo={f.nome} onRemover={() => onSalvas(salvas.filter((x) => x.id !== f.id))} />
        ))}
        {novas.map((f) => (
          <Miniatura
            key={f.chave}
            url={f.url}
            titulo={f.arquivo.name}
            onRemover={() => {
              URL.revokeObjectURL(f.url);
              onNovas(novas.filter((x) => x.chave !== f.chave));
            }}
          />
        ))}
        {total < MAX_FOTOS && (
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={processando}
            className="flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-border text-xs text-muted hover:border-brand hover:text-brand disabled:opacity-60"
          >
            <Camera className="h-5 w-5" />
            {processando ? "Preparando..." : "Adicionar fotos"}
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        aria-label="Fotos da vistoria"
        onChange={(e) => adicionar(e.target.files)}
      />
      {erro && <p className="mt-2 text-xs text-danger">{erro}</p>}
    </div>
  );
}

function Miniatura({ url, titulo, onRemover }: { url: string; titulo: string; onRemover: () => void }) {
  return (
    <div className="relative aspect-square overflow-hidden rounded-lg border border-border bg-surface">
      {/* eslint-disable-next-line @next/next/no-img-element -- prévia local/URL assinada */}
      <img src={url} alt={titulo} title={titulo} className="h-full w-full object-cover" />
      <button
        type="button"
        onClick={onRemover}
        title="Remover foto"
        className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white hover:bg-black/80"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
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
  const [fotosSalvas, setFotosSalvas] = useState<FotoSalva[]>(inicial.fotos);
  const [fotosNovas, setFotosNovas] = useState<FotoNova[]>([]);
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
    <form
      action={(fd) => {
        for (const f of fotosSalvas) fd.append("fotosExistentes", f.id);
        for (const f of fotosNovas) fd.append("fotos", f.arquivo);
        action(fd);
      }}
    >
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
      <h4 className="mb-2 mt-4 border-b border-border pb-1 text-sm font-semibold">
        Fotos da vistoria {fotosSalvas.length + fotosNovas.length > 0 && `(${fotosSalvas.length + fotosNovas.length})`}
      </h4>
      <FotosVistoria
        salvas={fotosSalvas}
        onSalvas={setFotosSalvas}
        novas={fotosNovas}
        onNovas={setFotosNovas}
      />
      <div className="mb-3" />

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

/** Modal do contrato: carrega os dados da locação ao montar. */
export function ContratoModal({
  locacaoId,
  titulo,
  onClose,
}: {
  locacaoId: string;
  titulo: string;
  onClose: () => void;
}) {
  const [inicial, setInicial] = useState<ContratoInicial | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, start] = useTransition();

  useEffect(() => {
    start(async () => {
      const r = await carregarContrato(locacaoId);
      if ("error" in r) setErro(r.error);
      else setInicial(r);
    });
  }, [locacaoId]);

  return (
    <Modal open onClose={onClose} title={`Contrato — ${titulo}`} wide>
      {carregando || (!inicial && !erro) ? (
        <p className="py-6 text-center text-sm text-muted">Carregando dados...</p>
      ) : erro ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{erro}</p>
      ) : (
        <ContratoForm locacaoId={locacaoId} inicial={inicial!} onDone={onClose} />
      )}
    </Modal>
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
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} title="Gerar contrato">
        <FileSignature className="h-4 w-4" />
      </Button>
      {open && <ContratoModal locacaoId={locacaoId} titulo={titulo} onClose={() => setOpen(false)} />}
    </>
  );
}
