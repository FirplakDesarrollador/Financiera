import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // El indicador de desarrollo de Next.js se superpone al perfil de la barra lateral.
  devIndicators: false,
  // El kit del robot de Libera se arma leyendo estos archivos en el servidor (no los importa nadie).
  outputFileTracingIncludes: {
    "/api/conciliacion-libera/robot-kit": ["./scripts/robot-libera-pc.mjs", "./src/lib/conciliacion-libera/robot-libera-nucleo.ts"],
  },
};

export default nextConfig;
