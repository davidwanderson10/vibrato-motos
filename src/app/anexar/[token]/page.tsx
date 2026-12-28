import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { validarTokenUpload } from "@/lib/agente/upload-token";
import { formatBRL, formatDate } from "@/lib/utils";
import { UploadForm } from "./upload-form";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function AnexarPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const p = validarTokenUpload(token);
  if (!p) return notFound();

  const manut = await prisma.manutencao.findFirst({
    where: { id: p.manutencaoId, locadoraId: p.locadoraId },
    include: {
      veiculo: { select: { placa: true, marca: true, modelo: true } },
      documentos: { select: { id: true, nome: true, criadoEm: true } },
    },
  });
  if (!manut) return notFound();

  return (
    <main className="mx-auto max-w-lg px-4 py-10">
      <h1 className="text-2xl font-bold">Anexar comprovante</h1>
      <div className="mt-6 rounded-lg border border-border bg-surface p-4 text-sm">
        <p>
          <span className="text-muted">Moto:</span>{" "}
          <strong>{manut.veiculo.placa}</strong>{" "}
          <span className="text-muted">
            ({manut.veiculo.marca ?? ""} {manut.veiculo.modelo ?? ""})
          </span>
        </p>
        <p className="mt-1">
          <span className="text-muted">Serviço:</span> {manut.descricao ?? "—"}
        </p>
        <p className="mt-1">
          <span className="text-muted">Valor:</span>{" "}
          <strong>{formatBRL(Number(manut.valor))}</strong>
        </p>
        <p className="mt-1">
          <span className="text-muted">Data:</span> {formatDate(manut.data)}
        </p>
        {manut.oficina && (
          <p className="mt-1">
            <span className="text-muted">Oficina:</span> {manut.oficina}
          </p>
        )}
        {manut.documentos.length > 0 && (
          <p className="mt-3 text-xs text-muted">
            Já anexados: {manut.documentos.map((d) => d.nome).join(", ")}
          </p>
        )}
      </div>

      <div className="mt-6">
        <UploadForm token={token} />
      </div>

      <p className="mt-6 text-xs text-muted">
        Formatos aceitos: PDF, JPG, PNG ou WEBP, até 10 MB. Este link expira em 1 hora.
      </p>
    </main>
  );
}
