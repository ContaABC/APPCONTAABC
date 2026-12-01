"use server";

import { createClient } from "@supabase/supabase-js";
import {
  getEmpresasPermitidas,
  getEmpresaActivaUsuario,
  setEmpresaActivaUsuario,
} from "@/app/actions/accionesEmpresas";
import { construirCodigoArticulo } from "@/app/inventarios/codificacion/formatoCodigo";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

const TARIFAS_IVA_PERMITIDAS = new Set([5, 10, 19, 30]);

function getDb() {
  return createClient(supabaseUrl, supabaseAnonKey);
}

export interface OpcionSelect {
  id: number;
  nombre: string;
  empresa_id?: number;
}

export interface ProveedorOption {
  id: number;
  nombre: string;
  nit: string;
  etiqueta: string;
}

export interface ClaseItem {
  id: number;
  codigo: string;
  nombre: string;
  tipo_uso: string;
}

export interface CodigoParametroItem {
  id: number;
  empresa_id: number;
  clase_id: number | null;
  clase_codigo: string;
  nombre_clase: string;
  codigo_tipo: string;
  nombre_codigo: string;
  tipo_uso_sugerido: string;
  prefijo: string;
  separador: string;
  longitud_consecutivo: number;
  siguiente_consecutivo: number;
  incluir_clase_en_codigo: boolean;
  proximo_codigo_generado: string;
}

export interface FilaImportacionArticulo {
  codigo_parametro: string;
  nombre: string;
  foto_url?: string;
  presentacion?: string;
  tipo_uso?: string;
  estado_articulo?: string;
  maneja_iva?: boolean | string;
  porcentaje_iva?: number | string;
  proveedor_principal?: string;
  nit_proveedor_principal?: string;
  proveedor_secundario?: string;
  nit_proveedor_secundario?: string;
  codigo_barras?: string;
  lote_codigo?: string;
  serie_codigo?: string;
  fecha_caducidad?: string;
  costo_unitario?: number | string;
  precio_venta?: number | string;
  stock_minimo?: number | string;
}

export interface FilaImportacionPreview extends FilaImportacionArticulo {
  fila_numero: number;
  codigo_preview: string;
  parametro_id: number | null;
  clase_codigo: string;
  codigo_tipo: string;
  nombre_normalizado: string;
  foto_url_limpia: string | null;
  fecha_caducidad_iso: string | null;
  porcentaje_iva_entero: number;
  maneja_iva_bool: boolean;
  prov_principal_id: number | null;
  prov_principal_nombre_resuelto: string;
  prov_principal_valido: boolean;
  prov_secundario_id: number | null;
  prov_secundario_nombre_resuelto: string;
  prov_secundario_valido: boolean;
  valida: boolean;
  observacion: string;
}

function esEstadoActivo(estado: unknown): boolean {
  if (estado === undefined || estado === null || String(estado).trim() === "") {
    return true;
  }
  const val = String(estado).trim().toLowerCase();
  return val === "activa" || val === "activo" || val === "true" || val === "1";
}

function esProveedorTrue(t: any): boolean {
  const val = t?.es_proveedor;
  return val === true || val === "true" || val === "1" || val === 1;
}

function construirNombreTercero(t: any): string {
  const juridico = String(t?.razon_social || t?.nombre_comercial || "").trim();
  if (juridico) return juridico;

  const natural = [
    t?.primer_nombre,
    t?.segundo_nombre,
    t?.primer_apellido,
    t?.segundo_apellido,
  ]
    .map((v) => String(v || "").trim())
    .filter(Boolean)
    .join(" ");

  return natural || `Proveedor #${t?.id ?? ""}`;
}

function construirNitConDv(t: any): string {
  const num = String(t?.numero_identificacion || "").trim();
  const dv = String(t?.dv || "").trim();
  if (!num) return "";
  return dv ? `${num}-${dv}` : num;
}

function aMayusculaInicial(texto: string): string {
  return texto
    .trim()
    .toLowerCase()
    .replace(/\S+/g, (palabra) => palabra.charAt(0).toUpperCase() + palabra.slice(1));
}

function normalizarTarifaIva(
  manejaIva: boolean,
  rawPct: unknown
): {
  pctEntero: number;
  factorDecimal: number;
} {
  if (!manejaIva) {
    return { pctEntero: 0, factorDecimal: 0 };
  }
  const num = Math.round(Number(rawPct ?? 19));
  const valido = TARIFAS_IVA_PERMITIDAS.has(num) ? num : 19;
  return { pctEntero: valido, factorDecimal: valido / 100 };
}

function normalizarFechaIso(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim();
  if (!s) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return s;
  }

  const matchDmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (matchDmy) {
    const dia = matchDmy[1].padStart(2, "0");
    const mes = matchDmy[2].padStart(2, "0");
    const anio = matchDmy[3];
    return `${anio}-${mes}-${dia}`;
  }

  return null;
}

export async function cargarCatalogosArticulos(usuarioId: string | null) {
  const supabase = getDb();

  const [perfilRes, permitidasRes, empActivaRes] = await Promise.all([
    usuarioId
      ? supabase
          .from("usuarios_perfiles")
          .select("id, nombres, apellidos, email, tipo_usuario, empresa_activa, sucursal_activa")
          .eq("id", usuarioId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    getEmpresasPermitidas(usuarioId).catch(() => []),
    getEmpresaActivaUsuario(usuarioId).catch(() => null),
  ]);

  const perfil: any = perfilRes?.data || null;

  let permitidasRaw: any[] = Array.isArray(permitidasRes) ? permitidasRes : [];
  if (permitidasRaw.length === 0) {
    const { data: empFallback } = await supabase
      .from("empresas")
      .select("id, razon_social, nombre_comercial, nombre, estado")
      .order("razon_social", { ascending: true });
    permitidasRaw = empFallback || [];
  }

  const empresas: OpcionSelect[] = permitidasRaw
    .filter((e: any) => esEstadoActivo(e.estado))
    .map((e: any) => ({
      id: Number(e.id),
      nombre:
        e.razon_social || e.nombre_comercial || e.nombre || `Empresa #${e.id}`,
    }));

  const empIdsActivos = empresas.map((e) => e.id);
  let sucursales: OpcionSelect[] = [];

  if (empIdsActivos.length > 0) {
    const { data: sucRows } = await supabase
      .from("sucursales")
      .select("id, nombre, codigo_sucursal, ciudad, empresa_id, estado")
      .in("empresa_id", empIdsActivos)
      .order("nombre", { ascending: true });

    sucursales = (sucRows || [])
      .filter((s: any) => esEstadoActivo(s.estado))
      .map((s: any) => ({
        id: Number(s.id),
        nombre:
          (s.codigo_sucursal ? `${s.codigo_sucursal} - ` : "") +
          (s.nombre || s.ciudad || `Sucursal #${s.id}`),
        empresa_id: Number(s.empresa_id),
      }));
  }

  const empresaActivaBD =
    empActivaRes !== null && empActivaRes !== undefined && String(empActivaRes).trim() !== ""
      ? String(empActivaRes).trim()
      : perfil?.empresa_activa
        ? String(perfil.empresa_activa)
        : null;

  return {
    perfil,
    empresas,
    sucursales,
    empresaActivaBD,
  };
}

export async function listarDatosArticulosEmpresa(empresaId: number) {
  const supabase = getDb();

  const [clasesRes, paramsRes, tercerosRes] = await Promise.all([
    supabase
      .from("clases_articulos")
      .select("id, codigo, nombre, tipo_uso, activo")
      .eq("empresa_id", empresaId)
      .order("codigo", { ascending: true }),
    supabase
      .from("parametros_codigos_articulos")
      .select("*")
      .eq("empresa_id", empresaId)
      .order("clase_codigo", { ascending: true })
      .order("codigo_tipo", { ascending: true }),
    supabase
      .from("terceros")
      .select(
        "id, empresa_id, numero_identificacion, dv, razon_social, nombre_comercial, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, es_proveedor, estado"
      )
      .eq("empresa_id", empresaId)
      .eq("es_proveedor", true)
      .limit(1000),
  ]);

  const clases: ClaseItem[] = (clasesRes.data || [])
    .filter((c: any) => esEstadoActivo(c.activo))
    .map((c: any) => ({
      id: Number(c.id),
      codigo: String(c.codigo || "").toUpperCase(),
      nombre: String(c.nombre || ""),
      tipo_uso: String(c.tipo_uso || "AMBOS"),
    }));

  const codigosParametro: CodigoParametroItem[] = (paramsRes.data || [])
    .filter((p: any) => esEstadoActivo(p.activo))
    .map((p: any) => {
      const claseCod = String(p.clase_codigo || "").toUpperCase();
      const codTipo = String(p.codigo_tipo || p.prefijo || "").toUpperCase();
      const sep = p.separador ?? "-";
      const len = Number(p.longitud_consecutivo || 6);
      const sig = Math.max(1, Number(p.siguiente_consecutivo || 1));
      const incl = Boolean(p.incluir_clase_en_codigo);

      return {
        id: Number(p.id),
        empresa_id: Number(p.empresa_id),
        clase_id: p.clase_id ? Number(p.clase_id) : null,
        clase_codigo: claseCod,
        nombre_clase: String(p.nombre_clase || ""),
        codigo_tipo: codTipo,
        nombre_codigo: String(p.nombre_codigo || p.nombre_clase || codTipo),
        tipo_uso_sugerido: String(p.tipo_uso_sugerido || "AMBOS"),
        prefijo: String(p.prefijo || `${claseCod}${sep}${codTipo}`),
        separador: sep,
        longitud_consecutivo: len,
        siguiente_consecutivo: sig,
        incluir_clase_en_codigo: incl,
        proximo_codigo_generado: construirCodigoArticulo({
          prefijo: codTipo,
          separador: sep,
          claseCodigo: claseCod,
          codigoTipo: codTipo,
          incluirClase: incl,
          consecutivo: sig,
          longitud: len,
        }),
      };
    });

  const proveedores: ProveedorOption[] = (tercerosRes.data || [])
    .filter((t: any) => {
      if (Number(t.empresa_id) !== Number(empresaId)) return false;
      if (!esProveedorTrue(t)) return false;
      const est = String(t.estado || "ACTIVO").trim().toUpperCase();
      return est === "ACTIVO";
    })
    .map((t: any) => {
      const nombre = construirNombreTercero(t);
      const nit = construirNitConDv(t);
      return {
        id: Number(t.id),
        nombre,
        nit,
        etiqueta: nit ? `${nit} — ${nombre}` : nombre,
      };
    });

  return {
    clases,
    codigosParametro,
    proveedores,
    error: clasesRes.error?.message || paramsRes.error?.message || null,
  };
}

export async function buscarArticuloPorCodigoBarras(
  empresaId: number,
  codigoEscaneado: string
) {
  const supabase = getDb();
  const limpio = codigoEscaneado.trim();
  if (!empresaId || !limpio) return null;

  const { data } = await supabase
    .from("articulos_inventario")
    .select("*")
    .eq("empresa_id", empresaId)
    .or(`codigo_barras.eq.${limpio},codigo.eq.${limpio}`)
    .limit(1)
    .maybeSingle();

  return data || null;
}

export async function guardarArticuloInventario(payload: {
  id?: number | null;
  empresa_id: number;
  sucursal_id: number | null;
  parametro_codigo_id: number;
  nombre: string;
  foto_url: string;
  presentacion: string;
  tipo_uso: string;
  estado_articulo: string;
  maneja_iva: boolean;
  porcentaje_iva: number;
  proveedor_principal_id: number | null;
  proveedor_principal_nombre: string;
  proveedor_secundario_id: number | null;
  proveedor_secundario_nombre: string;
  codigo_barras: string;
  maneja_lotes: boolean;
  lote_codigo: string;
  maneja_series: boolean;
  serie_codigo: string;
  fecha_caducidad: string;
  costo_unitario: number;
  precio_venta: number;
  stock_minimo: number;
  activo: boolean;
  usuario_id: string;
}) {
  const supabase = getDb();

  const nombreFormateado = aMayusculaInicial(payload.nombre || "");
  if (!payload.empresa_id) return { ok: false, error: "Seleccione una empresa." };
  if (!payload.parametro_codigo_id) {
    return { ok: false, error: "Seleccione el código configurado en 1.2." };
  }
  if (!nombreFormateado) {
    return { ok: false, error: "Ingrese el nombre del artículo." };
  }

  const { data: paramRow, error: paramErr } = await supabase
    .from("parametros_codigos_articulos")
    .select("*")
    .eq("id", payload.parametro_codigo_id)
    .maybeSingle();

  if (paramErr || !paramRow) {
    return { ok: false, error: "No se encontró el parámetro de código seleccionado." };
  }

  const { pctEntero, factorDecimal } = normalizarTarifaIva(
    payload.maneja_iva,
    payload.porcentaje_iva
  );
  const fechaCadIso = normalizarFechaIso(payload.fecha_caducidad);
  const presentacionLimpia = (payload.presentacion || "UNIDAD").trim().toUpperCase();
  const alcanceSucursal = Boolean(payload.sucursal_id);
  const fotoLimpia = (payload.foto_url || "").trim() || null;

  if (payload.id) {
    const { data, error } = await supabase
      .from("articulos_inventario")
      .update({
        sucursal_id: payload.sucursal_id,
        alcance_sucursal: alcanceSucursal,
        nombre: nombreFormateado,
        foto_url: fotoLimpia,
        unidad_medida: presentacionLimpia,
        presentacion: presentacionLimpia,
        tipo_uso: payload.tipo_uso || "AMBOS",
        estado_articulo: payload.estado_articulo || "DISPONIBLE",
        maneja_iva: payload.maneja_iva,
        porcentaje_iva: pctEntero,
        proveedor_principal_id: payload.proveedor_principal_id,
        proveedor_principal_nombre: payload.proveedor_principal_nombre.trim() || null,
        proveedor_secundario_id: payload.proveedor_secundario_id,
        proveedor_secundario_nombre: payload.proveedor_secundario_nombre.trim() || null,
        codigo_barras: payload.codigo_barras.trim() || null,
        maneja_lotes: payload.maneja_lotes,
        lote_codigo: payload.maneja_lotes ? payload.lote_codigo.trim() || null : null,
        maneja_series: payload.maneja_series,
        serie_codigo: payload.maneja_series ? payload.serie_codigo.trim() || null : null,
        fecha_caducidad: fechaCadIso,
        costo_unitario: Number(payload.costo_unitario || 0),
        precio_venta: Number(payload.precio_venta || 0),
        stock_minimo: Number(payload.stock_minimo || 0),
        activo: payload.activo,
        updated_at: new Date().toISOString(),
      })
      .eq("id", payload.id)
      .select()
      .single();

    if (error) return { ok: false, error: error.message };
    return {
      ok: true,
      articulo: data,
      codigoGenerado: data?.codigo,
      factorDecimal,
    };
  }

  const claseCod = String(paramRow.clase_codigo || "").toUpperCase();
  const codTipo = String(paramRow.codigo_tipo || paramRow.prefijo || "").toUpperCase();
  const sep = paramRow.separador ?? "-";
  const len = Number(paramRow.longitud_consecutivo || 6);
  const consecutivoActual = Math.max(1, Number(paramRow.siguiente_consecutivo || 1));
  const incl = Boolean(paramRow.incluir_clase_en_codigo);

  const codigoGenerado = construirCodigoArticulo({
    prefijo: codTipo,
    separador: sep,
    claseCodigo: claseCod,
    codigoTipo: codTipo,
    incluirClase: incl,
    consecutivo: consecutivoActual,
    longitud: len,
  });

  const barrasFinal = payload.codigo_barras.trim() || codigoGenerado;

  const { data, error } = await supabase
    .from("articulos_inventario")
    .insert({
      empresa_id: payload.empresa_id,
      sucursal_id: payload.sucursal_id,
      alcance_sucursal: alcanceSucursal,
      clase_id: paramRow.clase_id ? Number(paramRow.clase_id) : null,
      clase_codigo: claseCod,
      parametro_codigo_id: Number(paramRow.id),
      codigo_tipo: codTipo,
      codigo: codigoGenerado,
      nombre: nombreFormateado,
      foto_url: fotoLimpia,
      unidad_medida: presentacionLimpia,
      presentacion: presentacionLimpia,
      tipo_uso: payload.tipo_uso || paramRow.tipo_uso_sugerido || "AMBOS",
      estado_articulo: payload.estado_articulo || "DISPONIBLE",
      maneja_iva: payload.maneja_iva,
      porcentaje_iva: pctEntero,
      proveedor_principal_id: payload.proveedor_principal_id,
      proveedor_principal_nombre: payload.proveedor_principal_nombre.trim() || null,
      proveedor_secundario_id: payload.proveedor_secundario_id,
      proveedor_secundario_nombre: payload.proveedor_secundario_nombre.trim() || null,
      codigo_barras: barrasFinal,
      maneja_lotes: payload.maneja_lotes,
      lote_codigo: payload.maneja_lotes ? payload.lote_codigo.trim() || null : null,
      maneja_series: payload.maneja_series,
      serie_codigo: payload.maneja_series ? payload.serie_codigo.trim() || null : null,
      fecha_caducidad: fechaCadIso,
      costo_unitario: Number(payload.costo_unitario || 0),
      precio_venta: Number(payload.precio_venta || 0),
      stock_minimo: Number(payload.stock_minimo || 0),
      activo: payload.activo,
      creado_por_user_id: payload.usuario_id || null,
    })
    .select()
    .single();

  if (error) return { ok: false, error: error.message };

  await supabase
    .from("parametros_codigos_articulos")
    .update({
      siguiente_consecutivo: consecutivoActual + 1,
      updated_at: new Date().toISOString(),
    })
    .eq("id", paramRow.id);

  return {
    ok: true,
    articulo: data,
    codigoGenerado,
    factorDecimal,
  };
}

export async function validarYPrepararImportacionArticulos(params: {
  empresa_id: number;
  filas: FilaImportacionArticulo[];
}): Promise<{
  ok: boolean;
  error?: string;
  filasPreview: FilaImportacionPreview[];
}> {
  const supabase = getDb();
  if (!params.empresa_id) {
    return { ok: false, error: "Seleccione una empresa.", filasPreview: [] };
  }
  if (!params.filas || params.filas.length === 0) {
    return {
      ok: false,
      error: "El archivo no contiene filas para importar.",
      filasPreview: [],
    };
  }

  const [paramsRes, tercerosRes] = await Promise.all([
    supabase
      .from("parametros_codigos_articulos")
      .select("*")
      .eq("empresa_id", params.empresa_id),
    supabase
      .from("terceros")
      .select(
        "id, empresa_id, numero_identificacion, dv, razon_social, nombre_comercial, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, es_proveedor, estado"
      )
      .eq("empresa_id", params.empresa_id)
      .eq("es_proveedor", true)
      .limit(1000),
  ]);

  const listaParams = paramsRes.data || [];
  const listaProveedoresEmpresa = (tercerosRes.data || []).filter((t: any) => {
    if (Number(t.empresa_id) !== Number(params.empresa_id)) return false;
    if (!esProveedorTrue(t)) return false;
    const est = String(t.estado || "ACTIVO").trim().toUpperCase();
    return est === "ACTIVO";
  });

  const consecutivoSimulado = new Map<number, number>();
  for (const p of listaParams) {
    consecutivoSimulado.set(
      Number(p.id),
      Math.max(1, Number(p.siguiente_consecutivo || 1))
    );
  }

  const buscarPorNitEnEmpresa = (nitRaw?: string, nombreRaw?: string) => {
    const nitLimpio = String(nitRaw || "").replace(/\D/g, "").trim();
    const nomLimpio = String(nombreRaw || "").trim();

    if (!nitLimpio && !nomLimpio) {
      return {
        id: null,
        nombreResuelto: "",
        valido: true,
        motivo: "",
      };
    }

    if (!nitLimpio) {
      return {
        id: null,
        nombreResuelto: nomLimpio,
        valido: false,
        motivo: "Falta NIT del proveedor en terceros (es_proveedor = TRUE)",
      };
    }

    const encontrado = listaProveedoresEmpresa.find((t: any) => {
      const docBase = String(t.numero_identificacion || "")
        .replace(/\D/g, "")
        .trim();
      const docConDv = `${docBase}${String(t.dv || "").replace(/\D/g, "").trim()}`;
      return docBase === nitLimpio || docConDv === nitLimpio;
    });

    if (!encontrado) {
      return {
        id: null,
        nombreResuelto: nomLimpio || `NIT ${nitLimpio}`,
        valido: false,
        motivo: `NIT ${nitLimpio} no existe como proveedor activo en terceros`,
      };
    }

    const nomBd = construirNombreTercero(encontrado);
    const nitBd = construirNitConDv(encontrado);

    return {
      id: Number(encontrado.id),
      nombreResuelto: nitBd ? `${nitBd} — ${nomBd}` : nomBd,
      valido: true,
      motivo: "",
    };
  };

  const filasPreview: FilaImportacionPreview[] = [];

  for (let i = 0; i < params.filas.length; i++) {
    const fila = params.filas[i];
    const filaNum = i + 2;
    const nombreNorm = aMayusculaInicial(String(fila.nombre || ""));
    const fotoLimpia = String(fila.foto_url || "").trim() || null;
    const claveRef = String(fila.codigo_parametro || "").trim().toUpperCase();

    const paramMatch = listaParams.find((p: any) => {
      const claseCod = String(p.clase_codigo || "").toUpperCase();
      const codTipo = String(p.codigo_tipo || "").toUpperCase();
      const pref = String(p.prefijo || "").toUpperCase();
      const combinado = `${claseCod}-${codTipo}`;
      return (
        (claveRef &&
          (claveRef === combinado ||
            claveRef === codTipo ||
            claveRef === pref ||
            claveRef === claseCod)) ||
        (!claveRef && listaParams.length === 1)
      );
    });

    let codigoPreview = "SIN REGLA";
    let paramId: number | null = null;
    let claseCod = "";
    let codTipo = "";

    if (paramMatch) {
      paramId = Number(paramMatch.id);
      claseCod = String(paramMatch.clase_codigo || "").toUpperCase();
      codTipo = String(paramMatch.codigo_tipo || "").toUpperCase();
      const sigActual = consecutivoSimulado.get(paramId) || 1;
      codigoPreview = construirCodigoArticulo({
        prefijo: String(paramMatch.codigo_tipo || paramMatch.prefijo || ""),
        separador: paramMatch.separador ?? "-",
        claseCodigo: claseCod,
        codigoTipo: codTipo,
        incluirClase: Boolean(paramMatch.incluir_clase_en_codigo),
        consecutivo: sigActual,
        longitud: Number(paramMatch.longitud_consecutivo || 6),
      });
      consecutivoSimulado.set(paramId, sigActual + 1);
    }

    const manejaIvaBool =
      fila.maneja_iva === true ||
      String(fila.maneja_iva || "").toLowerCase() === "si" ||
      String(fila.maneja_iva || "").toLowerCase() === "true" ||
      String(fila.maneja_iva || "") === "1" ||
      Number(fila.porcentaje_iva || 0) > 0;

    const { pctEntero } = normalizarTarifaIva(manejaIvaBool, fila.porcentaje_iva);
    const fechaIso = normalizarFechaIso(fila.fecha_caducidad);
    const fechaInvalida =
      Boolean(String(fila.fecha_caducidad || "").trim()) && !fechaIso;

    const prov1 = buscarPorNitEnEmpresa(
      fila.nit_proveedor_principal,
      fila.proveedor_principal
    );
    const prov2 = buscarPorNitEnEmpresa(
      fila.nit_proveedor_secundario,
      fila.proveedor_secundario
    );

    const motivos: string[] = [];
    if (!nombreNorm) motivos.push("Falta nombre del artículo");
    if (!paramMatch) motivos.push(`Código "${claveRef}" no existe en 1.2`);
    if (fechaInvalida) motivos.push(`Fecha inválida "${fila.fecha_caducidad}"`);
    if (!prov1.valido) motivos.push(`Prov. Principal: ${prov1.motivo}`);
    if (!prov2.valido) motivos.push(`Prov. Secundario: ${prov2.motivo}`);

    filasPreview.push({
      ...fila,
      fila_numero: filaNum,
      codigo_preview: codigoPreview,
      parametro_id: paramId,
      clase_codigo: claseCod,
      codigo_tipo: codTipo,
      nombre_normalizado: nombreNorm,
      foto_url_limpia: fotoLimpia,
      fecha_caducidad_iso: fechaIso,
      porcentaje_iva_entero: pctEntero,
      maneja_iva_bool: manejaIvaBool,
      prov_principal_id: prov1.id,
      prov_principal_nombre_resuelto: prov1.nombreResuelto,
      prov_principal_valido: prov1.valido,
      prov_secundario_id: prov2.id,
      prov_secundario_nombre_resuelto: prov2.nombreResuelto,
      prov_secundario_valido: prov2.valido,
      valida: motivos.length === 0,
      observacion:
        motivos.length === 0 ? "Listo para registrar" : motivos.join(" • "),
    });
  }

  return { ok: true, filasPreview };
}

export async function registrarArticulosImportados(params: {
  empresa_id: number;
  sucursal_id: number | null;
  usuario_id: string;
  filas: FilaImportacionPreview[];
}) {
  const supabase = getDb();
  if (!params.empresa_id) return { ok: false, error: "Seleccione una empresa." };

  const validas = (params.filas || []).filter((f) => f.valida && f.parametro_id);
  if (validas.length === 0) {
    return {
      ok: false,
      error:
        "No hay filas válidas para registrar (verifique códigos y NITs en terceros).",
    };
  }

  const { data: paramsRows } = await supabase
    .from("parametros_codigos_articulos")
    .select("*")
    .eq("empresa_id", params.empresa_id);

  const mapaParams = new Map<number, any>();
  for (const p of paramsRows || []) {
    mapaParams.set(Number(p.id), p);
  }

  let registrados = 0;
  const errores: string[] = [];

  for (const fila of validas) {
    const paramRow = mapaParams.get(Number(fila.parametro_id));
    if (!paramRow) {
      errores.push(`Fila ${fila.fila_numero}: parámetro no encontrado.`);
      continue;
    }

    const consecutivoActual = Math.max(
      1,
      Number(paramRow.siguiente_consecutivo || 1)
    );
    const codigoFinal = construirCodigoArticulo({
      prefijo: String(paramRow.codigo_tipo || paramRow.prefijo || ""),
      separador: paramRow.separador ?? "-",
      claseCodigo: String(paramRow.clase_codigo || ""),
      codigoTipo: String(paramRow.codigo_tipo || ""),
      incluirClase: Boolean(paramRow.incluir_clase_en_codigo),
      consecutivo: consecutivoActual,
      longitud: Number(paramRow.longitud_consecutivo || 6),
    });

    const loteCod = String(fila.lote_codigo || "").trim();
    const serieCod = String(fila.serie_codigo || "").trim();
    const presentacionLimpia = String(fila.presentacion || "UNIDAD")
      .trim()
      .toUpperCase();

    const { error: insErr } = await supabase.from("articulos_inventario").insert({
      empresa_id: params.empresa_id,
      sucursal_id: params.sucursal_id,
      alcance_sucursal: Boolean(params.sucursal_id),
      clase_id: paramRow.clase_id ? Number(paramRow.clase_id) : null,
      clase_codigo: String(paramRow.clase_codigo || "").toUpperCase(),
      parametro_codigo_id: Number(paramRow.id),
      codigo_tipo: String(paramRow.codigo_tipo || "").toUpperCase(),
      codigo: codigoFinal,
      nombre: fila.nombre_normalizado,
      foto_url: fila.foto_url_limpia,
      unidad_medida: presentacionLimpia,
      presentacion: presentacionLimpia,
      tipo_uso: String(
        fila.tipo_uso || paramRow.tipo_uso_sugerido || "AMBOS"
      ).toUpperCase(),
      estado_articulo: String(fila.estado_articulo || "DISPONIBLE")
        .trim()
        .toUpperCase(),
      maneja_iva: fila.maneja_iva_bool,
      porcentaje_iva: fila.porcentaje_iva_entero,
      proveedor_principal_id: fila.prov_principal_id,
      proveedor_principal_nombre: fila.prov_principal_nombre_resuelto || null,
      proveedor_secundario_id: fila.prov_secundario_id,
      proveedor_secundario_nombre: fila.prov_secundario_nombre_resuelto || null,
      codigo_barras: String(fila.codigo_barras || "").trim() || codigoFinal,
      maneja_lotes: Boolean(loteCod),
      lote_codigo: loteCod || null,
      maneja_series: Boolean(serieCod),
      serie_codigo: serieCod || null,
      fecha_caducidad: fila.fecha_caducidad_iso,
      costo_unitario: Number(fila.costo_unitario || 0),
      precio_venta: Number(fila.precio_venta || 0),
      stock_minimo: Number(fila.stock_minimo || 0),
      activo: true,
      creado_por_user_id: params.usuario_id || null,
    });

    if (insErr) {
      errores.push(
        `Fila ${fila.fila_numero} (${fila.nombre_normalizado}): ${insErr.message}`
      );
      continue;
    }

    paramRow.siguiente_consecutivo = consecutivoActual + 1;
    await supabase
      .from("parametros_codigos_articulos")
      .update({
        siguiente_consecutivo: paramRow.siguiente_consecutivo,
        updated_at: new Date().toISOString(),
      })
      .eq("id", paramRow.id);

    registrados++;
  }

  return { ok: true, registrados, errores };
}

export async function sincronizarContextoArticulos(params: {
  usuarioId: string;
  empresaId: number;
  sucursalId: number | null;
}) {
  const supabase = getDb();
  try {
    await setEmpresaActivaUsuario(String(params.empresaId), params.usuarioId, null);
  } catch {
    // Continuar
  }

  const updatePayload: Record<string, unknown> = {
    empresa_activa: params.empresaId,
  };
  if (params.sucursalId !== null) {
    updatePayload.sucursal_activa = params.sucursalId;
  }

  const { error } = await supabase
    .from("usuarios_perfiles")
    .update(updatePayload)
    .eq("id", params.usuarioId);

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}