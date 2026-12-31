import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { podeConfigurarEmpresa } from "@/lib/permissoes";
import { presignedGetUrl } from "@/lib/storage";
import { PageHeader } from "@/components/app-shell/page-header";
import {
  DadosLocadoraForm,
  CobrancaForm,
  CercaForm,
  PerfilForm,
  EmailForm,
  SenhaForm,
} from "./forms";
import { ModelosContrato } from "./modelos-contrato";
import { BackupCard } from "./backup-card";
import { isAdmin } from "@/lib/permissoes";
import { InterCard } from "./inter-card";
import { RmCard } from "./rm-card";
import { statusRM } from "./rm-actions";
import { interConfigurado, interFaltando, interAmbiente } from "@/lib/inter";
import { MARCADORES } from "@/lib/contratos";

export const maxDuration = 60;

export default async function ConfiguracoesPage() {
  const usuario = await requireUser();
  // Sem acesso às configurações da empresa: só a própria conta.
  const investidor = !podeConfigurarEmpresa(usuario);

  const locadora = await prisma.locadora.findUniqueOrThrow({
    where: { id: usuario.locadoraId },
  });

  const modelos = investidor
    ? []
    : await prisma.modeloContrato.findMany({
        where: { locadoraId: usuario.locadoraId },
        select: { id: true, nome: true, compra: true, investidor: true, nomeArquivo: true },
        orderBy: { nome: "asc" },
      });

  const logoUrl = locadora.logoUrl
    ? await presignedGetUrl(locadora.logoUrl)
    : null;

  return (
    <>
      <PageHeader
        title="Configurações"
        subtitle={
          investidor ? "Sua conta" : "Dados da locadora e da sua conta"
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {!investidor && (
          <div className="lg:col-span-2">
            <DadosLocadoraForm
              locadora={{
                nome: locadora.nome,
                cnpj: locadora.cnpj,
                responsavel: locadora.responsavel,
                whatsapp: locadora.whatsapp,
                endereco: locadora.endereco,
              }}
              logoUrl={logoUrl}
            />
          </div>
        )}
        {!investidor && (
          <div className="lg:col-span-2">
            <CobrancaForm
              multaAtraso={locadora.multaAtraso.toString()}
              moraDiaria={locadora.moraDiaria.toString()}
              chavePix={locadora.chavePix}
              pixCidade={locadora.pixCidade}
              cobrarDesde={locadora.cobrarDesde ? locadora.cobrarDesde.toISOString().slice(0, 10) : null}
            />
          </div>
        )}
        {!investidor && (
          <div className="lg:col-span-2">
            <InterCard
              inicial={{ configurado: interConfigurado(), faltando: interFaltando(), ambiente: interAmbiente() }}
            />
          </div>
        )}
        {!investidor && (
          <div className="lg:col-span-2">
            <RmCard inicial={await statusRM()} />
          </div>
        )}
        {!investidor && (
          <div className="lg:col-span-2">
            <CercaForm
              cercaLat={locadora.cercaLat?.toString() ?? null}
              cercaLng={locadora.cercaLng?.toString() ?? null}
              cercaRaioKm={locadora.cercaRaioKm?.toString() ?? null}
            />
          </div>
        )}
        {!investidor && (
          <div className="lg:col-span-2">
            <ModelosContrato modelos={modelos} marcadores={MARCADORES} />
          </div>
        )}
        {isAdmin(usuario) && (
          <div className="lg:col-span-2">
            <BackupCard />
          </div>
        )}
        <PerfilForm nomeAtual={usuario.nome} />
        <EmailForm emailAtual={usuario.email} />
        <SenhaForm />
      </div>
    </>
  );
}
