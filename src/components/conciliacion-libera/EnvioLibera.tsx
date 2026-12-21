"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, UploadCloud } from "lucide-react";
import { enviarALibera, type EstadoAccion } from "@/app/conciliacion-libera/acciones";

const INICIAL: EstadoAccion = { estado: "inicial", mensaje: "" };

/** Abre Libera con el robot y sube el archivo de la carga. */
export function SubirALibera({ id, reintento }: { id: number; reintento: boolean }) {
  const [resultado, enviar, enviando] = useActionState(enviarALibera, INICIAL);
  return (
    <form action={enviar} className="libera-form-linea">
      <input type="hidden" name="id" value={id} />
      <button type="submit" className={reintento ? "billing-secondary-button" : "billing-primary-button"} disabled={enviando}>
        {enviando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <UploadCloud size={16} aria-hidden="true" />}
        {reintento ? "Reintentar subida a Libera" : "Subir a Libera"}
      </button>
      {resultado.estado === "error" && <small className="form-error" role="alert">{resultado.mensaje}</small>}
    </form>
  );
}

/** Mientras el robot trabaja, recarga los datos de la página cada pocos segundos. */
export function SeguirEnvio({ activo }: { activo: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!activo) return;
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [activo, router]);
  return null;
}
