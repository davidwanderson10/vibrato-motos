import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { validarTokenUpload } from "@/lib/agente/upload-token";
import { UploadMotoForm } from "./upload-form";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function AnexarMotoPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const p = validarTokenUpload(token);
  if (!p || p.escopo !== "veiculo" || !p.veiculoId) return notFound();

  const v = await prisma.veiculo.findFirst({
    where: { id: p.veiculoId, locadoraId: p.locadoraId },
    select: { placa: true, marca: true, modelo: true, crlvChave: true },
  });
  if (!v) return notFound();

  return (
    <main className="mx-auto max-w-lg px-4 py-10">
      <h1 className="text-2xl font-bold">Anexar documentos da moto</h1>
      <div className="mt-6 rounded-lg border border-border bg-surface p-4 text-sm">
        <p>
          <span className="text-muted">Placa:</span> <strong>{v.placa}</strong>
        </p>
        <p className="mt-1">
          <span className="text-muted">Modelo:</span> {v.marca ?? ""} {v.modelo ?? ""}
        </p>
        {v.crlvChave && (
          <p className="mt-2 text-xs text-muted">
            Esta moto já tem um CRLV anexado. Se enviar um novo, ele substitui.
          </p>
        )}
      </div>

      <div className="mt-6">
        <UploadMotoForm token={token} />
      </div>

      <p className="mt-6 text-xs text-muted">
        Formatos: PDF, JPG, PNG ou WEBP, até 10 MB cada. O link expira em 1 hora.
      </p>
    </main>
  );
}
