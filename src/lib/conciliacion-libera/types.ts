// Tipos de la conciliación SAP – Libera. Ficha: llm-wiki/procesos/conciliacion-libera.md

export const RUTA = "/conciliacion-libera";
export const TITULO_MODULO = "Conciliación SAP – Libera";

export type OrigenCufe = "sap" | "xml" | "correo" | "manual" | "facture";
export const ORIGENES_CUFE: OrigenCufe[] = ["facture", "sap", "xml", "correo", "manual"];
export const ORIGEN_CUFE_TEXTO: Record<OrigenCufe, string> = { facture: "Facture (Contabilidad)", sap: "SAP", xml: "XML de la factura", correo: "Correo", manual: "Manual" };

/** Proveedor que Financiera revisa (financiera.libera_proveedores). */
export type Proveedor = {
  id: number;
  codigoSap: string | null;
  nit: string | null;
  nombreSap: string;
  nombreLibera: string | null;
  modelo: 1 | 2 | null;
  dias: number | null;
  usaLibera: boolean | null;
  activo: boolean;
  origenCufe: OrigenCufe;
  marca: "roja" | "amarilla" | null;
  observaciones: string | null;
  actualizadoPor: string;
  actualizadoEl: string;
};

/** Factura de proveedor leída de SAP (PurchaseInvoices / OPCH). */
export type FacturaSap = {
  docEntry: number;
  docNum: number;
  codigoProveedor: string; // CardCode
  nombreProveedor: string; // CardName
  factura: string; // NumAtCard: número de la factura del proveedor
  nit: string | null; // FederalTaxID sin dígito de verificación
  fechaContabilizacion: string; // DocDate (AAAA-MM-DD)
  fechaDocumento: string; // TaxDate
  fechaVencimiento: string | null; // DocDueDate
  valorNeto: number; // DocTotal (pendiente de validar con Financiera)
  abiertaEnSap: boolean; // DocumentStatus = bost_Open (pendiente de pago)
  cufeSap: string | null; // campo de usuario SAP_CAMPO_CUFE, si está configurado
};

export type EstadoRegistro = "pendiente" | "descartada" | "en_carga" | "confirmada";

/** Lo que la app sabe de una factura (financiera.libera_facturas). */
export type RegistroFactura = {
  docEntry: number;
  cufe: string | null;
  cufeOrigen: OrigenCufe | null;
  estado: EstadoRegistro;
  cargaId: number | null;
  motivo: string | null;
  actualizadoPor: string;
  actualizadoEl: string;
};

/** Estado que ve Financiera en la lista de pendientes. */
export type EstadoConciliacion = "lista" | "sin-numero" | "sin-cufe" | "cufe-invalido" | "cufe-duplicado" | "en-carga" | "confirmada" | "en-libera" | "descartada";

export const ESTADO_TEXTO: Record<EstadoConciliacion, string> = {
  lista: "Lista para cargar",
  "sin-numero": "Sin número de factura en SAP",
  "sin-cufe": "Falta el CUFE",
  "cufe-invalido": "CUFE no válido (no tiene 96)",
  "cufe-duplicado": "CUFE repetido",
  "en-carga": "En archivo de carga",
  confirmada: "Cargada en Libera",
  "en-libera": "Ya está en Libera (archivo anterior a la app)",
  descartada: "No se carga",
};

export const ESTADOS_CONCILIACION = Object.keys(ESTADO_TEXTO) as EstadoConciliacion[];

export type FilaConciliacion = FacturaSap & {
  proveedor: Pick<Proveedor, "id" | "nombreSap" | "nombreLibera" | "origenCufe" | "modelo">;
  cufe: string | null;
  cufeOrigen: OrigenCufe | null;
  estado: EstadoConciliacion;
  cargaId: number | null;
  motivo: string | null;
  /** Archivo de carga histórico (SharePoint) donde ya aparece la factura, si aparece. */
  historial: { archivo: string; fecha: string } | null;
};

export type ResumenConciliacion = {
  proveedoresActivos: number;
  proveedoresSinIdentificar: number; // sin código SAP ni NIT: no se pueden consultar
  facturas: number;
  porEstado: Record<EstadoConciliacion, number>;
  valorListas: number;
};

export type EstadoCarga = "generada" | "confirmada" | "anulada";
export const ESTADO_CARGA_TEXTO: Record<EstadoCarga, string> = { generada: "Generada, sin confirmar", confirmada: "Confirmada en Libera", anulada: "Anulada" };

export type Carga = {
  id: number;
  fecha: string;
  archivo: string;
  estado: EstadoCarga;
  facturas: number;
  valorTotal: number;
  generadaPor: string;
  generadaEl: string;
  cerradaPor: string | null;
  cerradaEl: string | null;
  observacion: string | null;
};

/** Una fila del archivo de carga, tal como se entregó (financiera.libera_carga_facturas). */
export type FilaCarga = {
  docEntry: number;
  orden: number;
  docNum: number | null;
  codigoProveedor: string;
  factura: string;
  nit: string | null;
  proveedor: string;
  valorNeto: number;
  fechaDocumento: string;
  fechaVencimiento: string | null;
  cufe: string;
};

export type Evento = {
  id: number;
  entidad: "proveedor" | "factura" | "carga";
  clave: string;
  accion: string;
  detalle: Record<string, unknown> | null;
  actor: string;
  fecha: string;
};

/** Un intento de subir una carga a Libera con el robot (financiera.libera_envios). */
export type EstadoEnvio = "en_cola" | "en_proceso" | "esperando_ingreso" | "enviada" | "revisar" | "error";
/** Estados de un envío que todavía no termina. */
export const ENVIO_ACTIVO: EstadoEnvio[] = ["en_cola", "en_proceso", "esperando_ingreso"];
export const ESTADO_ENVIO_TEXTO: Record<EstadoEnvio, string> = {
  en_cola: "Esperando el robot de Libera del PC",
  en_proceso: "Subiendo a Libera",
  esperando_ingreso: "Esperando que marques «No soy un robot» en Libera",
  enviada: "Enviada a Libera",
  revisar: "Revisar en Libera",
  error: "No se pudo subir",
};
export type Evidencia = { ruta: string; nombre: string; url?: string | null };
export type Envio = {
  id: number;
  cargaId: number;
  intento: number;
  estado: EstadoEnvio;
  paso: string | null;
  mensaje: string | null;
  cantidadLibera: number | null;
  archivos: Evidencia[];
  iniciadoPor: string;
  iniciadoEl: string;
  terminadoEl: string | null;
  /** servidor: el robot corrió donde corre la app; pc: lo corrió el programa local del PC (app en Vercel). */
  modo: "servidor" | "pc";
};
