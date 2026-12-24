import { requireUser } from "@/lib/auth";
import { Sidebar } from "@/components/app-shell/sidebar";
import { Sininho } from "@/components/app-shell/sininho";
import { canAccess, isInvestidor } from "@/lib/permissoes";
import { navItems } from "@/components/app-shell/nav";
import { buscarAlertas } from "@/lib/alertas";
import { sincronizarSeAtrasado } from "@/lib/rastreio-auto";

// Dá tempo para a sincronização automática com a RM, que roda depois da página entregue.
export const maxDuration = 60;

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const usuario = await requireUser();
  sincronizarSeAtrasado();

  // Sininho de alertas: só para a equipe (investidor não vê pendências da locadora).
  const alertas = isInvestidor(usuario) ? null : await buscarAlertas(usuario.locadoraId, usuario.id);

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <Sidebar
        usuarioNome={usuario.nome}
        locadoraNome={usuario.locadora.nome}
        telas={navItems.filter((i) => canAccess(usuario, i.key)).map((i) => i.key)}
        sino={alertas && <Sininho {...alertas} escuro />}
      />
      <main className="flex-1 overflow-x-hidden">
        {alertas && (
          <header className="sticky top-0 z-30 hidden h-14 items-center justify-end border-b border-border bg-surface/90 px-8 backdrop-blur md:flex">
            <Sininho {...alertas} />
          </header>
        )}
        <div className="mx-auto max-w-7xl px-4 py-6 md:px-8">{children}</div>
      </main>
    </div>
  );
}
