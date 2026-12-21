import Image from "next/image";
import { CheckCircle2, Landmark } from "lucide-react";
import BrandPeak from "@/components/BrandPeak";
import MicrosoftLogin from "@/app/login/MicrosoftLogin";

const mensajesError: Record<string, string> = {
  dominio: "Solo pueden ingresar cuentas corporativas @firplak.com. Inicia sesión con tu correo de Firplak.",
  missing_code: "No se recibió el código de autenticación. Intenta nuevamente.",
  auth_callback: "No fue posible completar el inicio de sesión. Intenta nuevamente.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next = "/", error } = await searchParams;
  const mensajeError = error ? mensajesError[error] ?? "Ocurrió un error al iniciar sesión. Intenta nuevamente." : "";

  return (
    <main className="login-shell">
      <section className="login-brand-panel">
        <BrandPeak className="brand-peak login-peak" />
        <div className="login-brand-lockup"><Image className="brand-logo" src="/brand/firplak-eslogan-negativo.png" alt="Firplak, inspirando hogares" width={536} height={142} priority /></div>
        <div className="login-brand-content">
          <div className="login-kicker"><Landmark size={15} /> FINANCIERA FIRPLAK</div>
          <h1>De revisar proveedor por proveedor<br /><em>a tenerlo listo cada mañana.</em></h1>
          <p>La plataforma cruza la información de SAP, valida los datos y prepara lo que el área antes armaba a mano.</p>
          <div className="login-points"><span><CheckCircle2 size={15} /> Validaciones automáticas antes de cada carga</span><span><CheckCircle2 size={15} /> Historial de quién hizo qué y cuándo</span></div>
        </div>
        <div className="login-brand-footer">Firplak Colombia <span>·</span> Plataforma interna</div>
      </section>

      <section className="login-form-panel">
        <div className="login-form-wrap">
          <div className="login-mobile-mark"><Image className="brand-logo" src="/brand/firplak-eslogan-positivo.png" alt="Firplak, inspirando hogares" width={536} height={142} priority /></div>
          <div className="login-form-kicker">BIENVENIDO</div>
          <h2>Ingresa a Financiera</h2>
          <p className="login-description">Usa tu cuenta corporativa de Microsoft 365 para ingresar a los procesos de Financiera.</p>
          <MicrosoftLogin next={next} errorInicial={mensajeError} />
          <p className="login-terms">Al continuar, aceptas las políticas internas de uso de la plataforma.</p>
        </div>
      </section>
    </main>
  );
}
