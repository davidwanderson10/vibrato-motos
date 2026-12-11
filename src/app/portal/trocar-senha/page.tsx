import { requireClientePortal } from "@/lib/portal";
import { TrocarSenhaForm } from "./form";

export const dynamic = "force-dynamic";

export default async function TrocarSenhaPage() {
  const c = await requireClientePortal(true);
  const primeiro = c.nome.trim().split(/\s+/)[0];
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-4 py-10">
      <h1 className="text-lg font-semibold">Olá, {primeiro.charAt(0).toUpperCase() + primeiro.slice(1).toLowerCase()}!</h1>
      <p className="mb-5 text-sm text-muted">
        {c.portalTrocarSenha
          ? "Para sua segurança, crie uma senha nova antes de continuar."
          : "Antes de continuar, confirme os termos de uso."}
      </p>
      <TrocarSenhaForm pedirAceite={!c.portalAceiteEm} />
    </main>
  );
}
