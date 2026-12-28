import { getCurrentUser } from "@/lib/auth";
import { exportarCsvZip } from "@/lib/backup";
import { isAdmin } from "@/lib/permissoes";

export const dynamic = "force-dynamic";

export async function GET() {
  const usuario = await getCurrentUser();
  if (!usuario) return new Response("Não autorizado", { status: 401 });
  if (!isAdmin(usuario)) return new Response("Só admin baixa o backup", { status: 403 });

  const buf = await exportarCsvZip(usuario.locadoraId);
  const nome = `vibrato-backup-${new Date().toISOString().slice(0, 10)}.zip`;
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${nome}"`,
    },
  });
}
