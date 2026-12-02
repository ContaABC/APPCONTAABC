"use server";

import { createClient } from "@supabase/supabase-js";

function getDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "";
  return createClient(url, key, { auth: { persistSession: false } });
}

export interface EmpresaOption {
  id: number;
  nombre: string;
  nit: string;
}

export interface SucursalOption {
  id: number;
  empresa_id: number;
  nombre: string;
}

export interface ProveedorOption {
  id: number;
  nit: string;
  nombre: string;
  email: string;
  telefono: string;
}

export interface ArticuloCompraOption {
  id: number;
  codigo: string;
  nombre: string;
  presentacion: string;
  costo_unitario: number;
  porcentaje_iva: number;
}

export interface OrdenCompraResumen {
  id: number;
  empresa_id: number;
  sucursal_id: number | null;
  consecutivo: string;
  fecha_orden: string;
  fecha_entrega_estimada: string | null;
  proveedor_id: number | null;
  proveedor_nit: string;
  proveedor_nombre: string;
  proveedor_email: string;
  estado: string;
  subtotal: number;
  total_iva: number;
  total_orden: number;
  observaciones: string;
}

function resolverNombreEmpresa(e: any): string {
  return (
    String(e?.razon_social || "").trim() ||
    String(e?.nombre_comercial || "").trim() ||
    String(e?.nombre || "").trim() ||
    `Empresa #${e?.id ?? ""}`
  );
}

function resolverNitTercero(t: any): string {
  const base = String(
    t?.nit ||
      t?.numero_documento ||
      t?.numero_identificacion ||
      t?.identificacion ||
      t?.documento ||
      ""
  ).trim();
  const dv = String(t?.dv || t?.digito_verificacion || "").trim();
  if (base && dv && !base.includes("-")) {
    return `${base}-${dv}`;
  }
  return base;
}

function resolverNombreProveedor(t: any): string {
  return (
    String(t?.razon_social || "").trim() ||
    String(t?.nombre || "").trim() ||
    [t?.primer_nombre, t?.segundo_nombre, t?.primer_apellido, t?.segundo_apellido]
      .filter(Boolean)
      .join(" ")
      .trim() ||
    "PROVEEDOR"
  );
}

function unirNitYRazon(nit: string, razon: string): string {
  const n = String(nit || "").trim();
  const r = String(razon || "").trim();
  if (!n) return r || "PROVEEDOR";
  if (!r) return n;
  if (r.startsWith(n) || r.includes(n)) return r;
  return `${n} — ${r}`;
}

async function consultarArticulosEmpresa(
  supabase: ReturnType<typeof getDb>,
  empresaId: number,
  sucursalId?: number | null
) {
  const { data, error } = await supabase
    .from("articulos_inventario")
    .select("*")
    .eq("empresa_id", empresaId)
    .eq("activo", true)
    .order("nombre", { ascending: true });

  if (error || !data) {
    return [];
  }

  return data.filter((a: any) => {
    if (a.alcance_sucursal === true && sucursalId && a.sucursal_id) {
      return Number(a.sucursal_id) === Number(sucursalId);
    }
    return true;
  });
}

export async function cargarDatosOrdenCompraDirecta(
  empresaId: number,
  usuarioId?: string | null,
  sucursalId?: number | null
) {
  const supabase = getDb();

  let idsPermitidos: number[] | null = null;
  if (usuarioId) {
    const { data: perms } = await supabase
      .from("usuario_permisos_tx")
      .select("empresa_id")
      .eq("usuario_id", usuarioId);

    if (perms && perms.length > 0) {
      idsPermitidos = Array.from(
        new Set(
          perms
            .map((p: any) => Number(p.empresa_id))
            .filter((n: number) => Number.isFinite(n) && n > 0)
        )
      );
    }
  }

  let empQuery = supabase
    .from("empresas")
    .select("*")
    .order("id", { ascending: true });

  if (idsPermitidos && idsPermitidos.length > 0) {
    empQuery = empQuery.in("id", idsPermitidos);
  }

  const [empRes, sucRes, tercRes, artRows, ocsRes] = await Promise.all([
    empQuery,
    supabase.from("sucursales").select("*").order("id", { ascending: true }),
    supabase.from("terceros").select("*").eq("empresa_id", empresaId),
    consultarArticulosEmpresa(supabase, empresaId, sucursalId ?? null),
    supabase
      .from("ordenes_compra")
      .select("*")
      .eq("empresa_id", empresaId)
      .order("id", { ascending: false }),
  ]);

  const empresas: EmpresaOption[] = (empRes.data || []).map((e: any) => ({
    id: Number(e.id),
    nombre: resolverNombreEmpresa(e),
    nit: String(e.nit_identificacion || e.nit || "").trim(),
  }));

  const sucursales: SucursalOption[] = (sucRes.data || []).map((s: any) => ({
    id: Number(s.id),
    empresa_id: Number(s.empresa_id),
    nombre: String(
      s.nombre || s.nombre_sucursal || s.descripcion || `Sucursal #${s.id}`
    ).trim(),
  }));

  const todosTerceros: ProveedorOption[] = (tercRes.data || []).map((t: any) => ({
    id: Number(t.id),
    nit: resolverNitTercero(t),
    nombre: resolverNombreProveedor(t),
    email: String(t.email || t.correo || "").trim(),
    telefono: String(t.telefono || t.celular || "").trim(),
  }));

  const proveedores: ProveedorOption[] = (tercRes.data || [])
    .filter((t: any) => {
      const estado = String(t.estado || "ACTIVO").toUpperCase();
      if (estado === "INACTIVO" || estado === "ANULADO") return false;
      const esProv =
        t.es_proveedor === true ||
        String(t.tipo_tercero || "").toUpperCase().includes("PROV") ||
        String(t.rol || "").toUpperCase().includes("PROV");
      return esProv || !t.es_cliente;
    })
    .map((t: any) => ({
      id: Number(t.id),
      nit: resolverNitTercero(t),
      nombre: resolverNombreProveedor(t),
      email: String(t.email || t.correo || "").trim(),
      telefono: String(t.telefono || t.celular || "").trim(),
    }));

  const listaParaLookup = proveedores.length > 0 ? proveedores : todosTerceros;

  const articulos: ArticuloCompraOption[] = artRows.map((a: any) => ({
    id: Number(a.id),
    codigo: String(a.codigo || a.codigo_barras || `ART-${a.id}`).trim(),
    nombre: String(a.nombre || `Artículo #${a.id}`).trim(),
    presentacion: String(a.presentacion || a.unidad_medida || "UNIDAD").trim(),
    costo_unitario: Number(a.costo_unitario ?? 0),
    porcentaje_iva: a.maneja_iva ? Number(a.porcentaje_iva ?? 0) : 0,
  }));

  const mapaProvPorId = new Map<number, ProveedorOption>();
  const mapaProvPorNombre = new Map<string, ProveedorOption>();
  for (const p of todosTerceros) {
    mapaProvPorId.set(p.id, p);
    if (p.nombre) {
      mapaProvPorNombre.set(p.nombre.toUpperCase(), p);
    }
  }

  const ordenes: OrdenCompraResumen[] = (ocsRes.data || [])
    .filter((o: any) => String(o.estado || "").toUpperCase() !== "ENVIADA")
    .map((o: any) => {
      const rawNombre = String(o.proveedor_nombre || "").trim();
      const partes = rawNombre.split(/\s+[—-]\s+/);
      const nitEnTexto = partes.length > 1 ? partes[0].trim() : "";
      const razonEnTexto =
        partes.length > 1 ? partes.slice(1).join(" — ").trim() : rawNombre;

      const prov =
        (o.proveedor_id ? mapaProvPorId.get(Number(o.proveedor_id)) : null) ||
        mapaProvPorNombre.get(razonEnTexto.toUpperCase()) ||
        null;

      const nitFinal = nitEnTexto || prov?.nit || "";
      const razonFinal = razonEnTexto || prov?.nombre || "PROVEEDOR";

      return {
        id: Number(o.id),
        empresa_id: Number(o.empresa_id),
        sucursal_id: o.sucursal_id ? Number(o.sucursal_id) : null,
        consecutivo: String(o.consecutivo || `OC-${o.id}`).trim(),
        fecha_orden: String(o.fecha_orden || o.created_at || "").slice(0, 10),
        fecha_entrega_estimada: o.fecha_entrega_estimada
          ? String(o.fecha_entrega_estimada).slice(0, 10)
          : null,
        proveedor_id: o.proveedor_id ? Number(o.proveedor_id) : null,
        proveedor_nit: nitFinal,
        proveedor_nombre: unirNitYRazon(nitFinal, razonFinal),
        proveedor_email: String(o.proveedor_email || prov?.email || "").trim(),
        estado: String(o.estado || "BORRADOR").trim(),
        subtotal: Number(o.subtotal || 0),
        total_iva: Number(o.total_iva || 0),
        total_orden: Number(o.total_orden || 0),
        observaciones: String(o.observaciones || "").trim(),
      };
    });

  return {
    ok: true,
    empresas,
    sucursales,
    proveedores: listaParaLookup,
    articulos,
    ordenes,
  };
}

export async function crearOrdenCompraDirecta(params: {
  empresa_id: number;
  sucursal_id: number | null;
  proveedor_id: number;
  proveedor_nit?: string;
  proveedor_nombre: string;
  fecha_orden: string;
  fecha_entrega_estimada: string | null;
  observaciones: string;
  enviarAlProveedor: boolean;
  items: {
    articulo_id: number;
    codigo_articulo: string;
    nombre_articulo: string;
    presentacion: string;
    cantidad: number;
    costo_unitario: number;
    porcentaje_iva: number;
  }[];
}) {
  const supabase = getDb();

  if (!params.empresa_id) {
    return { ok: false, error: "Seleccione una empresa." };
  }
  if (!params.proveedor_id) {
    return { ok: false, error: "Seleccione un proveedor." };
  }
  const itemsValidos = (params.items || []).filter(
    (it) => it.articulo_id > 0 && Number(it.cantidad || 0) > 0
  );
  if (itemsValidos.length === 0) {
    return {
      ok: false,
      error: "Agregue al menos un artículo con cantidad mayor a cero.",
    };
  }

  // Asegurar NIT desde terceros si no vino explícito
  let nitResuelto = String(params.proveedor_nit || "").trim();
  let razonResuelta = String(params.proveedor_nombre || "").trim();

  if (!nitResuelto) {
    const { data: tercRow } = await supabase
      .from("terceros")
      .select("*")
      .eq("id", params.proveedor_id)
      .maybeSingle();

    if (tercRow) {
      nitResuelto = resolverNitTercero(tercRow);
      if (!razonResuelta) {
        razonResuelta = resolverNombreProveedor(tercRow);
      }
    }
  }

  const proveedorConNit = unirNitYRazon(nitResuelto, razonResuelta);

  let subtotal = 0;
  let totalIva = 0;

  for (const it of itemsValidos) {
    const cant = Number(it.cantidad || 0);
    const costo = Math.max(0, Number(it.costo_unitario || 0));
    const ivaPct = Math.max(0, Number(it.porcentaje_iva || 0));
    const base = cant * costo;
    subtotal += base;
    totalIva += base * (ivaPct / 100);
  }

  const subtotalRed = Number(subtotal.toFixed(2));
  const totalIvaRed = Number(totalIva.toFixed(2));
  const totalOrdenRed = Number((subtotalRed + totalIvaRed).toFixed(2));

  const ahora = new Date();
  const ymd = ahora.toISOString().slice(0, 10).replace(/-/g, "");
  const sufijo = String(ahora.getTime()).slice(-5);
  const consecutivo = `OC-${ymd}-${sufijo}`;
  const estadoInicial = params.enviarAlProveedor ? "ENVIADA" : "EMITIDA";

  const { data: ocInsertada, error: ocErr } = await supabase
    .from("ordenes_compra")
    .insert({
      empresa_id: params.empresa_id,
      sucursal_id: params.sucursal_id,
      consecutivo,
      fecha_orden: params.fecha_orden || ahora.toISOString().slice(0, 10),
      fecha_entrega_estimada: params.fecha_entrega_estimada || null,
      proveedor_id: params.proveedor_id,
      proveedor_nombre: proveedorConNit,
      estado: estadoInicial,
      subtotal: subtotalRed,
      total_iva: totalIvaRed,
      total_orden: totalOrdenRed,
      observaciones: params.observaciones?.trim() || null,
    })
    .select("*")
    .single();

  if (ocErr || !ocInsertada) {
    return {
      ok: false,
      error: ocErr?.message || "No se pudo guardar la orden de compra.",
    };
  }

  const filasDetalle = itemsValidos.map((it) => {
    const cant = Number(it.cantidad || 0);
    const costo = Math.max(0, Number(it.costo_unitario || 0));
    const ivaPct = Math.max(0, Number(it.porcentaje_iva || 0));
    const base = Number((cant * costo).toFixed(2));
    const valorIva = Number((base * (ivaPct / 100)).toFixed(2));
    const totalLinea = Number((base + valorIva).toFixed(2));
    return {
      orden_compra_id: ocInsertada.id,
      empresa_id: params.empresa_id,
      articulo_id: it.articulo_id,
      codigo_articulo: it.codigo_articulo,
      nombre_articulo: it.nombre_articulo,
      presentacion: it.presentacion || "UNIDAD",
      cantidad: cant,
      costo_unitario: costo,
      porcentaje_iva: ivaPct,
      valor_iva: valorIva,
      total_linea: totalLinea,
    };
  });

  const { error: detErr } = await supabase
    .from("ordenes_compra_detalle")
    .insert(filasDetalle);

  if (detErr) {
    return {
      ok: false,
      error: `Orden creada (${consecutivo}), pero falló el detalle: ${detErr.message}`,
    };
  }

  return {
    ok: true,
    id: Number(ocInsertada.id),
    consecutivo,
    estado: estadoInicial,
    totalOrden: totalOrdenRed,
  };
}

export async function marcarOrdenCompraEnviada(ordenCompraId: number) {
  const supabase = getDb();

  const { error } = await supabase
    .from("ordenes_compra")
    .update({
      estado: "ENVIADA",
      updated_at: new Date().toISOString(),
    })
    .eq("id", ordenCompraId);

  if (error) {
    return { ok: false, error: error.message };
  }

  return { ok: true };
}