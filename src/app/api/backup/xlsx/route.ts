import { getCurrentUser } from "@/lib/auth";
import { exportarXlsx } from "@/lib/backup";
import { isAdmin } from "@/lib/permissoes";

export const dynamic = "force-dynamic";

export async function GET() {
  const usuario = await getCurrentUser();
  if (!usuario) return new Response("Não autorizado", { status: 401 });
  if (!isAdmin(usuario)) return new Response("Só admin baixa o backup", { status: 403 });

  const buf = await exportarXlsx(usuario.locadoraId);
  const nome = `vibrato-backup-${new Date().toISOString().slice(0, 10)}.xlsx`;
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${nome}"`,
    },
  });
}
