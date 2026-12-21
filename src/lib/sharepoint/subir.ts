import "server-only";

// Sube un archivo a una carpeta de SharePoint con Microsoft Graph, con la app de Entra «Financiera» (permiso de
// aplicación de escritura en sitios; ver llm-wiki/procesos/conciliacion-libera.md, 6d). Solo servidor: usa
// ENTRA_CLIENT_SECRET, que nunca sale de .env.local.
// Destino en .env.local con la forma «<sitio>/<ruta en Documentos>», p. ej.
//   SHAREPOINT_CARGAS_LIBERA=FPKTesoreriayCartera902/TESORERIA/CONFIRMING/Archivos carga facturas

const GRAPH = "https://graph.microsoft.com/v1.0";
const HOST = "firplaksa.sharepoint.com";

let token: { valor: string; vence: number } | null = null;
const sitios = new Map<string, string>();

async function tokenDeAplicacion(): Promise<string> {
  if (token && token.vence > Date.now() + 60_000) return token.valor;
  const { ENTRA_TENANT_ID: tenant, ENTRA_CLIENT_ID: cliente, ENTRA_CLIENT_SECRET: secreto } = process.env;
  if (!tenant || !cliente || !secreto) throw new Error("Faltan ENTRA_TENANT_ID, ENTRA_CLIENT_ID o ENTRA_CLIENT_SECRET.");
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: cliente, client_secret: secreto, scope: "https://graph.microsoft.com/.default" }),
  });
  const datos = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!r.ok || !datos.access_token) throw new Error(`Microsoft rechazó la app (${datos.error ?? r.status}).`);
  token = { valor: datos.access_token, vence: Date.now() + (datos.expires_in ?? 3600) * 1000 };
  return token.valor;
}

async function idDelSitio(sitio: string, cabeceras: HeadersInit): Promise<string> {
  const guardado = sitios.get(sitio);
  if (guardado) return guardado;
  const r = await fetch(`${GRAPH}/sites/${HOST}:/sites/${encodeURIComponent(sitio)}?$select=id`, { headers: cabeceras });
  const datos = (await r.json().catch(() => ({}))) as { id?: string };
  if (!r.ok || !datos.id) throw new Error(`No se encontró el sitio de SharePoint «${sitio}» (${r.status}).`);
  sitios.set(sitio, datos.id);
  return datos.id;
}

export function sharepointCargasConfigurado(): boolean {
  return Boolean(process.env.SHAREPOINT_CARGAS_LIBERA?.includes("/") && process.env.ENTRA_CLIENT_SECRET?.trim());
}

/** Sube el archivo a la carpeta de cargas de Libera. Si ya existe uno con ese nombre, SharePoint le cambia el nombre (no sobrescribe). */
export async function subirCargaASharePoint(nombre: string, contenido: Buffer): Promise<{ nombre: string; url: string }> {
  const destino = process.env.SHAREPOINT_CARGAS_LIBERA?.trim() ?? "";
  const barra = destino.indexOf("/");
  if (barra < 1) throw new Error("SHAREPOINT_CARGAS_LIBERA no está configurado.");
  const sitio = destino.slice(0, barra);
  const ruta = [...destino.slice(barra + 1).split("/").filter(Boolean), nombre].map(encodeURIComponent).join("/");
  const cabeceras = { Authorization: `Bearer ${await tokenDeAplicacion()}` };
  const id = await idDelSitio(sitio, cabeceras);
  const r = await fetch(`${GRAPH}/sites/${id}/drive/root:/${ruta}:/content?@microsoft.graph.conflictBehavior=rename`, {
    method: "PUT",
    headers: { ...cabeceras, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
    body: new Uint8Array(contenido),
  });
  const datos = (await r.json().catch(() => ({}))) as { name?: string; webUrl?: string; error?: { code?: string } };
  if (r.status === 401 || r.status === 403) throw new Error("La app de Entra no tiene permiso de escritura en el sitio de SharePoint.");
  if (!r.ok || !datos.webUrl) throw new Error(`SharePoint no guardó el archivo (${r.status}${datos.error?.code ? ` ${datos.error.code}` : ""}).`);
  return { nombre: datos.name ?? nombre, url: datos.webUrl };
}
