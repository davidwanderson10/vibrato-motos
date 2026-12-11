"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sincronizarPix } from "./actions";

/** Ao abrir o Checklist, confere no Inter os Pix ainda não confirmados. */
export function SincronizarPix() {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    sincronizarPix()
      .then((n) => {
        if (n > 0) {
          setMsg(`${n} pagamento(s) Pix confirmado(s) pelo Inter.`);
          router.refresh();
        }
      })
      .catch(() => {});
  }, [router]);
  return msg ? (
    <p className="mb-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{msg}</p>
  ) : null;
}
