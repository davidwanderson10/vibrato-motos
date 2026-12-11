import Image from "next/image";
import { redirect } from "next/navigation";
import { getClientePortal } from "@/lib/portal";
import { LoginPortalForm } from "./form";

export const dynamic = "force-dynamic";

export default async function LoginPortalPage() {
  if (await getClientePortal()) redirect("/portal");
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-4 py-10">
      <div className="mb-6 flex flex-col items-center text-center">
        <Image src="/logo-vibrato.png" alt="Vibrato Motos" width={120} height={120} priority className="h-24 w-auto" />
        <h1 className="mt-3 text-lg font-semibold">Portal do locatário</h1>
        <p className="text-sm text-muted">Entre com o seu CPF</p>
      </div>
      <LoginPortalForm />
      <p className="mt-4 text-center text-xs text-muted">
        No primeiro acesso, a senha é o seu CPF (só números).
        <br />
        Esqueceu a senha? Fale com a locadora.
      </p>
    </main>
  );
}
