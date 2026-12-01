"use server";

import { createClient } from "@supabase/supabase-js";
import {
  getEmpresasPermitidas,
  getEmpresaActivaUsuario,
  setEmpresaActivaUsuario,
} from "@/app/actions/accionesEmpresas";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

function getDb() {
  return createClient(supabaseUrl, supabaseAnonKey);
}

export interface OpcionSelect {
  id: number;
  nombre: string;
  empresa_id?: number;
}

export interface BodegaItem {
  id: number;
  empresa_id: number;
  sucursal_id: number | null;
  codigo: string;
  nombre: string;
  tipo_bodega: string;
  estado: string;
}

export interface ArticuloTrasladoItem {
  id: number;
  empresa_id: number;
  sucursal_id: number | null;
  clase_id: number | null;
  clase_codigo: string;
  parametro_codigo_id: number | null;
  codigo_tipo: string;
  codigo: string;
  nombre: string;
  foto_url: string;
  presentacion: string;
  codigo_barras: string;
  maneja_lotes: boolean;
  lote_codigo: string;
  maneja_series: boolean;
  serie_codigo: string;
  fecha_caducidad: string | null;
  costo_unitario: number;
}

export interface LineaTrasladoInput {
  articulo_id: number;
  cantidad: number;
  lote_codigo?: string;
  serie_codigo?: string;
}

function esEstadoActivo(estado: unknown): boolean {
  if (estado === undefined || estado === null || String(estado).trim() === "") {
    return true;
  }
  const val = String(estado).trim().toLowerCase();
  return val === "activa" || val === "activo" || val === "true" || val === "1";
}

function periodoActualYyyymm(): string {
  const ahora = new Date();
  const anio = ahora.getFullYear();
  const mes = String(ahora.getMonth() + 1).padStart(2, "0");
  return `${anio}${mes}`;
}

export async function cargarCatalogosTraslados(usuarioId: string | null) {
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

export async function listarDatosTrasladoEmpresa(empresaId: number) {
  const supabase = getDb();

  const [bodegasRes, articulosRes] = await Promise.all([
    supabase
      .from("bodegas")
      .select("id, empresa_id, sucursal_id, codigo, nombre, tipo_bodega, estado")
      .eq("empresa_id", empresaId)
      .order("codigo", { ascending: true }),
    supabase
      .from("articulos_inventario")
      .select("*")
      .eq("empresa_id", empresaId)
      .eq("activo", true)
      .order("codigo", { ascending: true })
      .limit(1000),
  ]);

  const bodegas: BodegaItem[] = (bodegasRes.data || [])
    .filter((b: any) => esEstadoActivo(b.estado))
    .map((b: any) => ({
      id: Number(b.id),
      empresa_id: Number(b.empresa_id),
      sucursal_id: b.sucursal_id ? Number(b.sucursal_id) : null,
      codigo: String(b.codigo || ""),
      nombre: String(b.nombre || ""),
      tipo_bodega: String(b.tipo_bodega || "GENERAL"),
      estado: String(b.estado || "Activa"),
    }));

  const articulos: ArticuloTrasladoItem[] = (articulosRes.data || []).map((a: any) => ({
    id: Number(a.id),
    empresa_id: Number(a.empresa_id),
    sucursal_id: a.sucursal_id ? Number(a.sucursal_id) : null,
    clase_id: a.clase_id ? Number(a.clase_id) : null,
    clase_codigo: String(a.clase_codigo || "").toUpperCase(),
    parametro_codigo_id: a.parametro_codigo_id ? Number(a.parametro_codigo_id) : null,
    codigo_tipo: String(a.codigo_tipo || "").toUpperCase(),
    codigo: String(a.codigo || ""),
    nombre: String(a.nombre || ""),
    foto_url: String(a.foto_url || ""),
    presentacion: String(a.presentacion || a.unidad_medida || "UNIDAD"),
    codigo_barras: String(a.codigo_barras || a.codigo || ""),
    maneja_lotes: Boolean(a.maneja_lotes),
    lote_codigo: String(a.lote_codigo || ""),
    maneja_series: Boolean(a.maneja_series),
    serie_codigo: String(a.serie_codigo || ""),
    fecha_caducidad: a.fecha_caducidad ? String(a.fecha_caducidad).slice(0, 10) : null,
    costo_unitario: Number(a.costo_unitario || 0),
  }));

  return {
    bodegas,
    articulos,
    error: bodegasRes.error?.message || articulosRes.error?.message || null,
  };
}

export async function obtenerExistenciaBodegaArticulo(params: {
  empresa_id: number;
  bodega_id: number;
  articulo_id: number;
}): Promise<{ cantidad: number; costo_promedio: number; tablaDisponible: boolean }> {
  const supabase = getDb();
  if (!params.empresa_id || !params.bodega_id || !params.articulo_id) {
    return { cantidad: 0, costo_promedio: 0, tablaDisponible: true };
  }

  const { data, error } = await supabase
    .from("existencias_bodega")
    .select("cantidad, costo_promedio")
    .eq("empresa_id", params.empresa_id)
    .eq("bodega_id", params.bodega_id)
    .eq("articulo_id", params.articulo_id);

  if (error) {
    return { cantidad: 0, costo_promedio: 0, tablaDisponible: false };
  }

  const totalCant = (data || []).reduce(
    (acc, row: any) => acc + Number(row.cantidad || 0),
    0
  );
  const ultimoCosto =
    data && data.length > 0 ? Number((data[data.length - 1] as any).costo_promedio || 0) : 0;

  return { cantidad: totalCant, costo_promedio: ultimoCosto, tablaDisponible: true };
}

async function ajustarExistenciaBodega(params: {
  supabase: ReturnType<typeof getDb>;
  empresaId: number;
  sucursalId: number | null;
  bodegaId: number;
  articulo: ArticuloTrasladoItem;
  deltaCantidad: number;
  loteCodigo: string | null;
  serieCodigo: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  const {
    supabase,
    empresaId,
    sucursalId,
    bodegaId,
    articulo,
    deltaCantidad,
    loteCodigo,
    serieCodigo,
  } = params;

  let query = supabase
    .from("existencias_bodega")
    .select("id, cantidad, costo_promedio")
    .eq("empresa_id", empresaId)
    .eq("bodega_id", bodegaId)
    .eq("articulo_id", articulo.id);

  query = loteCodigo
    ? query.eq("lote_codigo", loteCodigo)
    : query.is("lote_codigo", null);

  query = serieCodigo
    ? query.eq("serie_codigo", serieCodigo)
    : query.is("serie_codigo", null);

  const { data: rows, error: selErr } = await query.limit(1);

  if (selErr) {
    return { ok: false, error: selErr.message };
  }

  if (rows && rows.length > 0) {
    const actual = rows[0] as any;
    const nuevaCant = Number(actual.cantidad || 0) + deltaCantidad;
    const costoRef = Number(actual.costo_promedio || articulo.costo_unitario || 0);

    const { error: updErr } = await supabase
      .from("existencias_bodega")
      .update({
        cantidad: nuevaCant,
        costo_promedio: costoRef,
        updated_at: new Date().toISOString(),
      })
      .eq("id", actual.id);

    if (updErr) return { ok: false, error: updErr.message };
    return { ok: true };
  }

  const { error: insErr } = await supabase.from("existencias_bodega").insert({
    empresa_id: empresaId,
    sucursal_id: sucursalId,
    bodega_id: bodegaId,
    articulo_id: articulo.id,
    lote_codigo: loteCodigo,
    serie_codigo: serieCodigo,
    fecha_caducidad: articulo.fecha_caducidad,
    cantidad: deltaCantidad,
    costo_promedio: articulo.costo_unitario || 0,
    updated_at: new Date().toISOString(),
  });

  if (insErr) return { ok: false, error: insErr.message };
  return { ok: true };
}

async function acumularConsolidadoClaseCodigo(params: {
  supabase: ReturnType<typeof getDb>;
  empresaId: number;
  sucursalId: number | null;
  bodegaId: number;
  articulo: ArticuloTrasladoItem;
  cantidadTrasladada: number;
  costoTotal: number;
  esDestino: boolean;
}) {
  const {
    supabase,
    empresaId,
    sucursalId,
    bodegaId,
    articulo,
    cantidadTrasladada,
    costoTotal,
    esDestino,
  } = params;

  const periodo = periodoActualYyyymm();
  const claseCod = articulo.clase_codigo || "SIN_CLASE";
  const codTipo = articulo.codigo_tipo || "SIN_TIPO";

  const { data: rows, error } = await supabase
    .from("consolidado_inventario_clases_codigos")
    .select("*")
    .eq("empresa_id", empresaId)
    .eq("bodega_id", bodegaId)
    .eq("clase_codigo", claseCod)
    .eq("codigo_tipo", codTipo)
    .eq("periodo_yyyymm", periodo)
    .limit(1);

  if (error) return;

  const deltaTraslado = esDestino ? cantidadTrasladada : -cantidadTrasladada;
  const deltaValor = esDestino ? costoTotal : -costoTotal;

  if (rows && rows.length > 0) {
    const actual = rows[0] as any;
    await supabase
      .from("consolidado_inventario_clases_codigos")
      .update({
        traslados_cantidad: Number(actual.traslados_cantidad || 0) + deltaTraslado,
        saldo_cantidad: Number(actual.saldo_cantidad || 0) + deltaTraslado,
        valor_saldo: Number(actual.valor_saldo || 0) + deltaValor,
        updated_at: new Date().toISOString(),
      })
      .eq("id", actual.id);
    return;
  }

  await supabase.from("consolidado_inventario_clases_codigos").insert({
    empresa_id: empresaId,
    sucursal_id: sucursalId,
    bodega_id: bodegaId,
    clase_id: articulo.clase_id,
    clase_codigo: claseCod,
    parametro_codigo_id: articulo.parametro_codigo_id,
    codigo_tipo: codTipo,
    periodo_yyyymm: periodo,
    entradas_cantidad: 0,
    salidas_cantidad: 0,
    traslados_cantidad: deltaTraslado,
    saldo_cantidad: deltaTraslado,
    valor_saldo: deltaValor,
    updated_at: new Date().toISOString(),
  });
}

export async function registrarTrasladoBodegas(payload: {
  empresa_id: number;
  sucursal_id: number | null;
  bodega_origen_id: number;
  bodega_destino_id: number;
  observaciones: string;
  usuario_id: string;
  lineas: LineaTrasladoInput[];
}) {
  const supabase = getDb();

  if (!payload.empresa_id) {
    return { ok: false, error: "Seleccione una empresa." };
  }
  if (!payload.bodega_origen_id || !payload.bodega_destino_id) {
    return { ok: false, error: "Seleccione bodega origen y bodega destino." };
  }
  if (Number(payload.bodega_origen_id) === Number(payload.bodega_destino_id)) {
    return {
      ok: false,
      error: "La bodega origen y la bodega destino deben ser diferentes.",
    };
  }

  const lineasValidas = (payload.lineas || []).filter(
    (l) => Number(l.articulo_id) > 0 && Number(l.cantidad) > 0
  );
  if (lineasValidas.length === 0) {
    return {
      ok: false,
      error: "Agregue al menos un artículo con cantidad mayor a cero.",
    };
  }

  const artIds = Array.from(new Set(lineasValidas.map((l) => Number(l.articulo_id))));
  const { data: artRows, error: artErr } = await supabase
    .from("articulos_inventario")
    .select("*")
    .eq("empresa_id", payload.empresa_id)
    .in("id", artIds);

  if (artErr) {
    return { ok: false, error: artErr.message };
  }

  const mapaArticulos = new Map<number, ArticuloTrasladoItem>();
  for (const a of artRows || []) {
    mapaArticulos.set(Number(a.id), {
      id: Number(a.id),
      empresa_id: Number(a.empresa_id),
      sucursal_id: a.sucursal_id ? Number(a.sucursal_id) : null,
      clase_id: a.clase_id ? Number(a.clase_id) : null,
      clase_codigo: String(a.clase_codigo || "").toUpperCase(),
      parametro_codigo_id: a.parametro_codigo_id ? Number(a.parametro_codigo_id) : null,
      codigo_tipo: String(a.codigo_tipo || "").toUpperCase(),
      codigo: String(a.codigo || ""),
      nombre: String(a.nombre || ""),
      foto_url: String(a.foto_url || ""),
      presentacion: String(a.presentacion || a.unidad_medida || "UNIDAD"),
      codigo_barras: String(a.codigo_barras || a.codigo || ""),
      maneja_lotes: Boolean(a.maneja_lotes),
      lote_codigo: String(a.lote_codigo || ""),
      maneja_series: Boolean(a.maneja_series),
      serie_codigo: String(a.serie_codigo || ""),
      fecha_caducidad: a.fecha_caducidad ? String(a.fecha_caducidad).slice(0, 10) : null,
      costo_unitario: Number(a.costo_unitario || 0),
    });
  }

  const consecutivo = `TR-${periodoActualYyyymm()}-${String(Date.now()).slice(-6)}`;

  const { data: movCab, error: cabErr } = await supabase
    .from("movimientos_inventario")
    .insert({
      empresa_id: payload.empresa_id,
      sucursal_id: payload.sucursal_id,
      tipo_movimiento: "TRASLADO_BODEGA",
      consecutivo,
      bodega_origen_id: payload.bodega_origen_id,
      bodega_destino_id: payload.bodega_destino_id,
      observaciones: (payload.observaciones || "").trim() || null,
      estado: "APLICADO",
      creado_por_user_id: payload.usuario_id || null,
    })
    .select()
    .single();

  if (cabErr || !movCab) {
    return {
      ok: false,
      error:
        cabErr?.message ||
        "No se pudo crear el movimiento (verifique que existan las tablas de inventario en BD).",
    };
  }

  const detallesInsert = [];

  for (const linea of lineasValidas) {
    const art = mapaArticulos.get(Number(linea.articulo_id));
    if (!art) continue;

    const cant = Number(linea.cantidad);
    const costoUnit = art.costo_unitario || 0;
    const totalCosto = cant * costoUnit;
    const loteLimpio = (linea.lote_codigo || art.lote_codigo || "").trim() || null;
    const serieLimpia = (linea.serie_codigo || art.serie_codigo || "").trim() || null;

    detallesInsert.push({
      movimiento_id: Number(movCab.id),
      empresa_id: payload.empresa_id,
      articulo_id: art.id,
      codigo_articulo: art.codigo,
      nombre_articulo: art.nombre,
      lote_codigo: loteLimpio,
      serie_codigo: serieLimpia,
      cantidad: cant,
      costo_unitario: costoUnit,
      total_costo: totalCosto,
    });

    await ajustarExistenciaBodega({
      supabase,
      empresaId: payload.empresa_id,
      sucursalId: payload.sucursal_id,
      bodegaId: payload.bodega_origen_id,
      articulo: art,
      deltaCantidad: -cant,
      loteCodigo: loteLimpio,
      serieCodigo: serieLimpia,
    });

    await ajustarExistenciaBodega({
      supabase,
      empresaId: payload.empresa_id,
      sucursalId: payload.sucursal_id,
      bodegaId: payload.bodega_destino_id,
      articulo: art,
      deltaCantidad: cant,
      loteCodigo: loteLimpio,
      serieCodigo: serieLimpia,
    });

    await acumularConsolidadoClaseCodigo({
      supabase,
      empresaId: payload.empresa_id,
      sucursalId: payload.sucursal_id,
      bodegaId: payload.bodega_origen_id,
      articulo: art,
      cantidadTrasladada: cant,
      costoTotal: totalCosto,
      esDestino: false,
    });

    await acumularConsolidadoClaseCodigo({
      supabase,
      empresaId: payload.empresa_id,
      sucursalId: payload.sucursal_id,
      bodegaId: payload.bodega_destino_id,
      articulo: art,
      cantidadTrasladada: cant,
      costoTotal: totalCosto,
      esDestino: true,
    });
  }

  if (detallesInsert.length > 0) {
    const { error: detErr } = await supabase
      .from("movimientos_inventario_detalle")
      .insert(detallesInsert);

    if (detErr) {
      return { ok: false, error: detErr.message };
    }
  }

  return {
    ok: true,
    consecutivo,
    totalLineas: detallesInsert.length,
  };
}

export async function sincronizarContextoTraslados(params: {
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