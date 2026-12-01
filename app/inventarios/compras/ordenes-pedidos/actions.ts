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

export type TipoPedidoOrden = "INTERNO" | "EXTERNO";

export interface OpcionSelect {
  id: number;
  nombre: string;
  empresa_id?: number;
}

export interface AreaEmpresaOption {
  id: number;
  empresa_id: number;
  sucursal_id: number | null;
  codigo: string;
  nombre: string;
}

export interface ProveedorOption {
  id: number;
  nombre: string;
  nit: string;
  etiqueta: string;
}

export interface ArticuloPedidoOption {
  id: number;
  empresa_id: number;
  codigo: string;
  nombre: string;
  foto_url: string;
  presentacion: string;
  codigo_barras: string;
  costo_unitario: number;
  maneja_iva: boolean;
  porcentaje_iva: number;
  lote_codigo: string;
}

export interface LineaPedidoInput {
  articulo_id: number;
  cantidad: number;
  costo_estimado: number;
  porcentaje_iva: number;
  lote_codigo?: string;
  observacion_linea?: string;
}

export interface OrdenPedidoResumen {
  id: number;
  tipo_pedido: TipoPedidoOrden;
  consecutivo: string;
  fecha_pedido: string;
  fecha_requerida: string | null;
  proveedor_id: number | null;
  proveedor_nombre: string | null;
  area_id: number | null;
  area_solicitante: string | null;
  prioridad: string;
  estado: string;
  observaciones: string | null;
  total_pedido: number;
  orden_compra_id: number | null;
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

function generarConsecutivoPedido(
  tipo: TipoPedidoOrden,
  esBorrador: boolean
): string {
  const base = tipo === "INTERNO" ? "OPI" : "OPE";
  const prefijo = esBorrador ? `PRE-${base}` : base;
  const ahora = new Date();
  const yyyymm = `${ahora.getFullYear()}${String(ahora.getMonth() + 1).padStart(2, "0")}`;
  const sufijo = String(Date.now()).slice(-6);
  return `${prefijo}-${yyyymm}-${sufijo}`;
}

function generarConsecutivoOrdenCompra(): string {
  const ahora = new Date();
  const yyyymm = `${ahora.getFullYear()}${String(ahora.getMonth() + 1).padStart(2, "0")}`;
  const sufijo = String(Date.now()).slice(-6);
  return `OC-${yyyymm}-${sufijo}`;
}

export async function cargarCatalogosOrdenesPedido(usuarioId: string | null) {
  const supabase = getDb();

  const [perfilRes, permitidasRes, empActivaRes] = await Promise.all([
    usuarioId
      ? supabase
          .from("usuarios_perfiles")
          .select(
            "id, nombres, apellidos, email, tipo_usuario, empresa_activa, sucursal_activa, area_id"
          )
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
    empActivaRes !== null &&
    empActivaRes !== undefined &&
    String(empActivaRes).trim() !== ""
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

export async function listarDatosOrdenesPedidoEmpresa(empresaId: number) {
  const supabase = getDb();

  const [areasRes, tercerosRes, articulosRes, ordenesRes] = await Promise.all([
    supabase
      .from("areas_empresa")
      .select("id, empresa_id, sucursal_id, codigo, nombre, activo")
      .eq("empresa_id", empresaId)
      .eq("activo", true)
      .order("nombre", { ascending: true }),
    supabase
      .from("terceros")
      .select(
        "id, empresa_id, numero_identificacion, dv, razon_social, nombre_comercial, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, es_proveedor, estado"
      )
      .eq("empresa_id", empresaId)
      .eq("es_proveedor", true)
      .limit(1000),
    supabase
      .from("articulos_inventario")
      .select("*")
      .eq("empresa_id", empresaId)
      .eq("activo", true)
      .order("codigo", { ascending: true })
      .limit(1000),
    supabase
      .from("ordenes_pedido")
      .select(
        "id, tipo_pedido, consecutivo, fecha_pedido, fecha_requerida, proveedor_id, proveedor_nombre, area_id, area_solicitante, prioridad, estado, observaciones, total_pedido, orden_compra_id"
      )
      .eq("empresa_id", empresaId)
      .order("id", { ascending: false })
      .limit(80),
  ]);

  const areas: AreaEmpresaOption[] = (areasRes.data || []).map((a: any) => ({
    id: Number(a.id),
    empresa_id: Number(a.empresa_id),
    sucursal_id: a.sucursal_id ? Number(a.sucursal_id) : null,
    codigo: String(a.codigo || ""),
    nombre: String(a.nombre || ""),
  }));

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

  const articulos: ArticuloPedidoOption[] = (articulosRes.data || []).map(
    (a: any) => ({
      id: Number(a.id),
      empresa_id: Number(a.empresa_id),
      codigo: String(a.codigo || ""),
      nombre: String(a.nombre || ""),
      foto_url: String(a.foto_url || ""),
      presentacion: String(a.presentacion || a.unidad_medida || "UNIDAD"),
      codigo_barras: String(a.codigo_barras || a.codigo || ""),
      costo_unitario: Number(a.costo_unitario || 0),
      maneja_iva: Boolean(a.maneja_iva),
      porcentaje_iva: a.maneja_iva ? Number(a.porcentaje_iva || 19) : 0,
      lote_codigo: String(a.lote_codigo || ""),
    })
  );

  const ordenes: OrdenPedidoResumen[] = (ordenesRes.data || []).map((o: any) => ({
    id: Number(o.id),
    tipo_pedido: (o.tipo_pedido === "EXTERNO"
      ? "EXTERNO"
      : "INTERNO") as TipoPedidoOrden,
    consecutivo: String(o.consecutivo || ""),
    fecha_pedido: String(o.fecha_pedido || ""),
    fecha_requerida: o.fecha_requerida ? String(o.fecha_requerida) : null,
    proveedor_id: o.proveedor_id ? Number(o.proveedor_id) : null,
    proveedor_nombre: o.proveedor_nombre ? String(o.proveedor_nombre) : null,
    area_id: o.area_id ? Number(o.area_id) : null,
    area_solicitante: o.area_solicitante ? String(o.area_solicitante) : null,
    prioridad: String(o.prioridad || "NORMAL"),
    estado: String(o.estado || "BORRADOR"),
    observaciones: o.observaciones ? String(o.observaciones) : null,
    total_pedido: Number(o.total_pedido || 0),
    orden_compra_id: o.orden_compra_id ? Number(o.orden_compra_id) : null,
  }));

  return {
    areas,
    proveedores,
    articulos,
    ordenes,
    error: articulosRes.error?.message || ordenesRes.error?.message || null,
  };
}

export async function crearAreaEmpresaRapida(params: {
  empresa_id: number;
  sucursal_id: number | null;
  codigo: string;
  nombre: string;
  usuario_id?: string;
}) {
  const supabase = getDb();
  const nombreLimpio = params.nombre.trim();
  const codigoLimpio =
    params.codigo.trim().toUpperCase() ||
    nombreLimpio
      .slice(0, 4)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "A");

  if (!params.empresa_id || !nombreLimpio) {
    return { ok: false, error: "Ingrese el nombre del área o dependencia." };
  }

  const { data, error } = await supabase
    .from("areas_empresa")
    .insert({
      empresa_id: params.empresa_id,
      sucursal_id: params.sucursal_id,
      codigo: codigoLimpio,
      nombre: nombreLimpio,
      activo: true,
    })
    .select()
    .single();

  if (error || !data) {
    return { ok: false, error: error?.message || "No se pudo crear el área." };
  }

  if (params.usuario_id) {
    await supabase
      .from("usuarios_perfiles")
      .update({ area_id: Number(data.id) })
      .eq("id", params.usuario_id);
  }

  return {
    ok: true,
    area: {
      id: Number(data.id),
      empresa_id: Number(data.empresa_id),
      sucursal_id: data.sucursal_id ? Number(data.sucursal_id) : null,
      codigo: String(data.codigo),
      nombre: String(data.nombre),
    } as AreaEmpresaOption,
  };
}

export async function cargarDetalleOrdenPedido(ordenPedidoId: number) {
  const supabase = getDb();
  const { data, error } = await supabase
    .from("ordenes_pedido_detalle")
    .select("*")
    .eq("orden_pedido_id", ordenPedidoId)
    .order("id", { ascending: true });

  if (error) {
    return { ok: false, error: error.message, lineas: [] };
  }

  return {
    ok: true,
    lineas: (data || []).map((d: any) => ({
      id: Number(d.id),
      articulo_id: Number(d.articulo_id),
      codigo: String(d.codigo_articulo || ""),
      nombre: String(d.nombre_articulo || ""),
      foto_url: String(d.foto_url || ""),
      presentacion: String(d.presentacion || "UNIDAD"),
      cantidad: Number(d.cantidad || 1),
      costo_estimado: Number(d.costo_estimado || 0),
      porcentaje_iva: Number(d.porcentaje_iva || 0),
      valor_iva: Number(d.valor_iva || 0),
      total_linea: Number(d.total_linea || 0),
      lote_codigo: String(d.lote_codigo || ""),
      observacion_linea: String(d.observacion_linea || ""),
    })),
  };
}

export async function aprobarOrdenPedido(ordenPedidoId: number) {
  const supabase = getDb();
  const { data, error } = await supabase
    .from("ordenes_pedido")
    .update({
      estado: "APROBADO",
      updated_at: new Date().toISOString(),
    })
    .eq("id", ordenPedidoId)
    .select()
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error?.message || "No se pudo aprobar el pedido.",
    };
  }

  return {
    ok: true,
    consecutivo: String(data.consecutivo || ""),
    proveedorId: data.proveedor_id ? Number(data.proveedor_id) : null,
    proveedorNombre: data.proveedor_nombre ? String(data.proveedor_nombre) : "",
  };
}

export async function consolidarOrdenCompraDesdeProveedor(params: {
  empresa_id: number;
  sucursal_id: number | null;
  pedido_id?: number | null;
  proveedor_id: number | null;
  proveedor_nombre: string;
  usuario_id: string;
}) {
  const supabase = getDb();
  const provNombre = params.proveedor_nombre.trim();

  if (!params.empresa_id) {
    return { ok: false, error: "Seleccione una empresa." };
  }

  let listaPedidos: any[] = [];

  if (params.pedido_id) {
    const { data: pedUnico, error: pedUnicoErr } = await supabase
      .from("ordenes_pedido")
      .select("*")
      .eq("id", params.pedido_id)
      .eq("empresa_id", params.empresa_id)
      .eq("estado", "APROBADO")
      .is("orden_compra_id", null)
      .maybeSingle();

    if (pedUnicoErr) {
      return { ok: false, error: pedUnicoErr.message };
    }
    if (pedUnico) {
      listaPedidos = [pedUnico];
    }
  }

  if (listaPedidos.length === 0 && (params.proveedor_id || provNombre)) {
    let queryPedidos = supabase
      .from("ordenes_pedido")
      .select("*")
      .eq("empresa_id", params.empresa_id)
      .eq("tipo_pedido", "EXTERNO")
      .eq("estado", "APROBADO")
      .is("orden_compra_id", null);

    if (params.proveedor_id) {
      queryPedidos = queryPedidos.eq("proveedor_id", params.proveedor_id);
    } else {
      queryPedidos = queryPedidos.eq("proveedor_nombre", provNombre);
    }

    const { data: pedidosAprobados, error: pedErr } = await queryPedidos;
    if (pedErr) {
      return { ok: false, error: pedErr.message };
    }
    listaPedidos = pedidosAprobados || [];
  }

  if (listaPedidos.length === 0) {
    return {
      ok: false,
      error: "No hay pedidos aprobados pendientes de Orden de Compra.",
    };
  }

  const pedidoIds = listaPedidos.map((p: any) => Number(p.id));
  const { data: detallesPedidos, error: detErr } = await supabase
    .from("ordenes_pedido_detalle")
    .select("*")
    .in("orden_pedido_id", pedidoIds);

  if (detErr) {
    return { ok: false, error: detErr.message };
  }

  const mapaAgrupado = new Map<
    string,
    {
      orden_pedido_id: number | null;
      empresa_id: number;
      articulo_id: number;
      codigo_articulo: string;
      nombre_articulo: string;
      foto_url: string | null;
      presentacion: string;
      cantidad: number;
      costo_unitario: number;
      porcentaje_iva: number;
    }
  >();

  for (const d of detallesPedidos || []) {
    const key = `${d.articulo_id}__${Number(d.costo_estimado || 0)}__${Number(
      d.porcentaje_iva || 0
    )}`;
    const cant = Number(d.cantidad || 0);
    const actual = mapaAgrupado.get(key);
    if (actual) {
      actual.cantidad = Number((actual.cantidad + cant).toFixed(4));
    } else {
      mapaAgrupado.set(key, {
        orden_pedido_id: d.orden_pedido_id ? Number(d.orden_pedido_id) : null,
        empresa_id: params.empresa_id,
        articulo_id: Number(d.articulo_id),
        codigo_articulo: String(d.codigo_articulo || ""),
        nombre_articulo: String(d.nombre_articulo || ""),
        foto_url: d.foto_url ? String(d.foto_url) : null,
        presentacion: String(d.presentacion || "UNIDAD"),
        cantidad: cant,
        costo_unitario: Number(d.costo_estimado || 0),
        porcentaje_iva: Number(d.porcentaje_iva || 0),
      });
    }
  }

  let subtotalOc = 0;
  let ivaOc = 0;

  const filasOc = Array.from(mapaAgrupado.values()).map((item) => {
    const base = item.cantidad * item.costo_unitario;
    const valIva = base * (item.porcentaje_iva / 100);
    const totalLinea = base + valIva;
    subtotalOc += base;
    ivaOc += valIva;

    return {
      ...item,
      valor_iva: Number(valIva.toFixed(2)),
      total_linea: Number(totalLinea.toFixed(2)),
    };
  });

  const totalOc = Number((subtotalOc + ivaOc).toFixed(2));
  const consecutivoOc = generarConsecutivoOrdenCompra();
  const nombreProveedorFinal =
    provNombre ||
    String(listaPedidos[0]?.proveedor_nombre || "") ||
    `PEDIDO INTERNO (${listaPedidos[0]?.area_solicitante || "GENERAL"})`;

  const { data: ocCab, error: ocErr } = await supabase
    .from("ordenes_compra")
    .insert({
      empresa_id: params.empresa_id,
      sucursal_id: params.sucursal_id,
      consecutivo: consecutivoOc,
      fecha_orden: new Date().toISOString().slice(0, 10),
      proveedor_id: params.proveedor_id || listaPedidos[0]?.proveedor_id || null,
      proveedor_nombre: nombreProveedorFinal,
      estado: "EMITIDA",
      observaciones: `Consolidada de pedidos: ${listaPedidos
        .map((p: any) => p.consecutivo)
        .join(", ")}`,
      subtotal: Number(subtotalOc.toFixed(2)),
      total_iva: Number(ivaOc.toFixed(2)),
      total_orden: totalOc,
      creado_por_user_id: params.usuario_id || null,
    })
    .select()
    .single();

  if (ocErr || !ocCab) {
    return {
      ok: false,
      error: ocErr?.message || "No se pudo generar la Orden de Compra.",
    };
  }

  const detallesInsert = filasOc.map((f) => ({
    ...f,
    orden_compra_id: Number(ocCab.id),
  }));

  const { error: ocDetErr } = await supabase
    .from("ordenes_compra_detalle")
    .insert(detallesInsert);

  if (ocDetErr) {
    return { ok: false, error: ocDetErr.message };
  }

  // Marcar pedidos consolidados como OC_ELABORADA
  await supabase
    .from("ordenes_pedido")
    .update({
      estado: "OC_ELABORADA",
      orden_compra_id: Number(ocCab.id),
      updated_at: new Date().toISOString(),
    })
    .in("id", pedidoIds);

  // Marcar pedidos internos base referenciados en observaciones como OC_ELABORADA
  const consecutivosInternosBase: string[] = [];
  for (const ped of listaPedidos) {
    const obs = String(ped.observaciones || "");
    const match = obs.match(/Base pedido interno:\s*([A-Z0-9-]+)/i);
    if (match?.[1]) {
      consecutivosInternosBase.push(match[1].trim());
    }
  }
  if (consecutivosInternosBase.length > 0) {
    await supabase
      .from("ordenes_pedido")
      .update({
        estado: "OC_ELABORADA",
        orden_compra_id: Number(ocCab.id),
        updated_at: new Date().toISOString(),
      })
      .eq("empresa_id", params.empresa_id)
      .eq("tipo_pedido", "INTERNO")
      .in("consecutivo", consecutivosInternosBase);
  }

  return {
    ok: true,
    consecutivoOc,
    pedidosConsolidados: listaPedidos.length,
    totalOc,
  };
}

export async function guardarOrdenPedido(payload: {
  id?: number | null;
  empresa_id: number;
  sucursal_id: number | null;
  tipo_pedido: TipoPedidoOrden;
  consecutivo_actual?: string;
  modo_guardado: "BORRADOR" | "DEFINITIVO";
  fecha_pedido: string;
  fecha_requerida: string;
  proveedor_id: number | null;
  proveedor_nombre: string;
  area_id: number | null;
  area_solicitante: string;
  prioridad: string;
  observaciones: string;
  usuario_id: string;
  lineas: LineaPedidoInput[];
}) {
  const supabase = getDb();
  const esInterno = payload.tipo_pedido === "INTERNO";

  if (!payload.empresa_id) {
    return { ok: false, error: "Seleccione una empresa." };
  }
  if (esInterno && !payload.area_id && !payload.area_solicitante.trim()) {
    return {
      ok: false,
      error: "Seleccione o asigne el Área / Dependencia solicitante.",
    };
  }
  if (
    payload.modo_guardado === "DEFINITIVO" &&
    !esInterno &&
    !payload.proveedor_id &&
    !payload.proveedor_nombre.trim()
  ) {
    return {
      ok: false,
      error: "Para registrar el pedido externo debe seleccionar un proveedor.",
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

  const artIds = Array.from(
    new Set(lineasValidas.map((l) => Number(l.articulo_id)))
  );
  const { data: artRows, error: artErr } = await supabase
    .from("articulos_inventario")
    .select("*")
    .eq("empresa_id", payload.empresa_id)
    .in("id", artIds);

  if (artErr) {
    return { ok: false, error: artErr.message };
  }

  const mapaArticulos = new Map<number, any>();
  for (const a of artRows || []) {
    mapaArticulos.set(Number(a.id), a);
  }

  let subtotalGeneral = 0;
  let ivaGeneral = 0;

  const detallesPreparados = lineasValidas
    .map((l) => {
      const art = mapaArticulos.get(Number(l.articulo_id));
      if (!art) return null;

      const cant = Number(l.cantidad);
      const costo = esInterno
        ? 0
        : Number(l.costo_estimado ?? art.costo_unitario ?? 0);
      const pctIva = esInterno
        ? 0
        : Number(
            l.porcentaje_iva ?? (art.maneja_iva ? art.porcentaje_iva || 19 : 0)
          );
      const baseLinea = cant * costo;
      const ivaLinea = baseLinea * (pctIva / 100);
      const totalLinea = baseLinea + ivaLinea;

      subtotalGeneral += baseLinea;
      ivaGeneral += ivaLinea;

      return {
        empresa_id: payload.empresa_id,
        articulo_id: Number(art.id),
        codigo_articulo: String(art.codigo || ""),
        nombre_articulo: String(art.nombre || ""),
        foto_url: art.foto_url ? String(art.foto_url) : null,
        presentacion: String(art.presentacion || art.unidad_medida || "UNIDAD"),
        cantidad: cant,
        costo_estimado: costo,
        porcentaje_iva: pctIva,
        valor_iva: Number(ivaLinea.toFixed(2)),
        total_linea: Number(totalLinea.toFixed(2)),
        lote_codigo: (l.lote_codigo || art.lote_codigo || "").trim() || null,
        observacion_linea: (l.observacion_linea || "").trim() || null,
      };
    })
    .filter(Boolean);

  if (detallesPreparados.length === 0) {
    return {
      ok: false,
      error: "No se encontraron artículos válidos para guardar.",
    };
  }

  const esBorrador = payload.modo_guardado === "BORRADOR";
  const estadoFinal = esBorrador ? "BORRADOR" : "SOLICITADO";

  let consecutivoFinal = (payload.consecutivo_actual || "").trim();
  if (!consecutivoFinal) {
    consecutivoFinal = generarConsecutivoPedido(payload.tipo_pedido, esBorrador);
  } else if (!esBorrador && consecutivoFinal.startsWith("PRE-")) {
    consecutivoFinal = consecutivoFinal.replace(/^PRE-/, "");
  }

  const totalPedido = Number((subtotalGeneral + ivaGeneral).toFixed(2));

  if (payload.usuario_id && payload.area_id) {
    await supabase
      .from("usuarios_perfiles")
      .update({ area_id: payload.area_id })
      .eq("id", payload.usuario_id);
  }

  const datosCabecera = {
    empresa_id: payload.empresa_id,
    sucursal_id: payload.sucursal_id,
    tipo_pedido: payload.tipo_pedido,
    consecutivo: consecutivoFinal,
    fecha_pedido: payload.fecha_pedido || new Date().toISOString().slice(0, 10),
    fecha_requerida: payload.fecha_requerida || null,
    bodega_solicitante_id: null,
    bodega_abastecedora_id: null,
    proveedor_id: !esInterno ? payload.proveedor_id : null,
    proveedor_nombre: !esInterno ? payload.proveedor_nombre.trim() || null : null,
    area_id: esInterno ? payload.area_id : null,
    area_solicitante: esInterno ? payload.area_solicitante.trim() || null : null,
    prioridad: payload.prioridad || "NORMAL",
    estado: estadoFinal,
    observaciones: (payload.observaciones || "").trim() || null,
    subtotal: Number(subtotalGeneral.toFixed(2)),
    total_iva: Number(ivaGeneral.toFixed(2)),
    total_pedido: totalPedido,
    updated_at: new Date().toISOString(),
  };

  let ordenId = payload.id ? Number(payload.id) : null;

  if (ordenId) {
    const { error: updErr } = await supabase
      .from("ordenes_pedido")
      .update(datosCabecera)
      .eq("id", ordenId);

    if (updErr) {
      return { ok: false, error: updErr.message };
    }

    await supabase
      .from("ordenes_pedido_detalle")
      .delete()
      .eq("orden_pedido_id", ordenId);
  } else {
    const { data: cab, error: cabErr } = await supabase
      .from("ordenes_pedido")
      .insert({
        ...datosCabecera,
        creado_por_user_id: payload.usuario_id || null,
      })
      .select()
      .single();

    if (cabErr || !cab) {
      return {
        ok: false,
        error: cabErr?.message || "No se pudo guardar la orden de pedido.",
      };
    }
    ordenId = Number(cab.id);
  }

  const filasDetalle = detallesPreparados.map((d: any) => ({
    ...d,
    orden_pedido_id: ordenId,
  }));

  const { error: detErr } = await supabase
    .from("ordenes_pedido_detalle")
    .insert(filasDetalle);

  if (detErr) {
    return { ok: false, error: detErr.message };
  }

  return {
    ok: true,
    ordenId,
    consecutivo: consecutivoFinal,
    estado: estadoFinal,
    totalLineas: filasDetalle.length,
    totalPedido,
  };
}

export async function sincronizarContextoOrdenesPedido(params: {
  usuarioId: string;
  empresaId: number;
  sucursalId: number | null;
}) {
  const supabase = getDb();
  try {
    await setEmpresaActivaUsuario(
      String(params.empresaId),
      params.usuarioId,
      null
    );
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
export async function convertirPedidoInternoAExterno(
  pedidoInternoId: number,
  empresaId: number
) {
  const supabase = getDb();

  const [pedRes, detRes, artRes] = await Promise.all([
    supabase
      .from("ordenes_pedido")
      .select("*")
      .eq("id", pedidoInternoId)
      .eq("empresa_id", empresaId)
      .maybeSingle(),
    supabase
      .from("ordenes_pedido_detalle")
      .select("*")
      .eq("orden_pedido_id", pedidoInternoId)
      .order("id", { ascending: true }),
    supabase
      .from("articulos_inventario")
      .select("id, codigo, nombre, foto_url, presentacion, unidad_medida, costo_unitario, maneja_iva, porcentaje_iva, lote_codigo")
      .eq("empresa_id", empresaId),
  ]);

  if (pedRes.error || !pedRes.data) {
    return {
      ok: false,
      error: pedRes.error?.message || "No se encontró el pedido interno.",
    };
  }

  if (detRes.error) {
    return { ok: false, error: detRes.error.message };
  }

  const mapaArt = new Map<number, any>();
  for (const a of artRes.data || []) {
    mapaArt.set(Number(a.id), a);
  }

  const lineasValorizadas = (detRes.data || []).map((d: any) => {
    const art = mapaArt.get(Number(d.articulo_id));
    const cant = Number(d.cantidad || 1);
    const costo = Number(
      d.costo_estimado && Number(d.costo_estimado) > 0
        ? d.costo_estimado
        : art?.costo_unitario || 0
    );
    const pctIva = Number(
      d.porcentaje_iva && Number(d.porcentaje_iva) > 0
        ? d.porcentaje_iva
        : art?.maneja_iva
          ? art?.porcentaje_iva || 19
          : 0
    );
    const base = cant * costo;
    const valIva = base * (pctIva / 100);

    return {
      articulo_id: Number(d.articulo_id),
      codigo: String(d.codigo_articulo || art?.codigo || ""),
      nombre: String(d.nombre_articulo || art?.nombre || ""),
      foto_url: String(d.foto_url || art?.foto_url || ""),
      presentacion: String(
        d.presentacion || art?.presentacion || art?.unidad_medida || "UNIDAD"
      ),
      cantidad: cant,
      costo_estimado: costo,
      porcentaje_iva: pctIva,
      valor_iva: Number(valIva.toFixed(2)),
      total_linea: Number((base + valIva).toFixed(2)),
      lote_codigo: String(d.lote_codigo || art?.lote_codigo || ""),
      observacion_linea: String(d.observacion_linea || ""),
    };
  });

  return {
    ok: true,
    pedidoBase: {
      consecutivo: String(pedRes.data.consecutivo || ""),
      fecha_requerida: pedRes.data.fecha_requerida
        ? String(pedRes.data.fecha_requerida)
        : "",
      prioridad: String(pedRes.data.prioridad || "NORMAL"),
      observaciones: String(pedRes.data.observaciones || ""),
    },
    lineas: lineasValorizadas,
  };
}