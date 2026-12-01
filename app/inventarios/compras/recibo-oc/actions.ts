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
  razon_social: string;
  nombre_comercial: string;
  nit_identificacion: string;
}

export interface SucursalOption {
  id: number;
  empresa_id: number;
  nombre: string;
}

export interface ClaseDocumentoOption {
  id: number;
  codigo_clase: string;
  nombre_clase: string;
  descripcion: string | null;
  afecta_caja_bancos: boolean;
  estado: string | null;
}

export interface OcPendienteRecibo {
  id: number;
  empresa_id: number;
  sucursal_id: number | null;
  consecutivo: string;
  fecha_orden: string;
  fecha_entrega_estimada: string | null;
  proveedor_id: number | null;
  proveedor_nombre: string;
  tercero_nit: string;
  tercero_nombre: string;
  estado: string;
  subtotal: number;
  total_iva: number;
  total_orden: number;
  observaciones: string | null;
}

export interface DetalleOcRecibo {
  id: number;
  orden_compra_id: number;
  orden_pedido_id: number | null;
  articulo_id: number;
  codigo_articulo: string;
  nombre_articulo: string;
  foto_url: string | null;
  presentacion: string;
  cantidad: number;
  cantidad_recibida: number;
  cantidad_pendiente: number;
  costo_unitario: number;
  porcentaje_iva: number;
}

export interface ConceptoAuxiliarOption {
  id: string;
  codigo: string;
  nombre: string;
}

function resolverNombreEmpresa(e: any): string {
  return (
    String(e?.razon_social || "").trim() ||
    String(e?.nombre_comercial || "").trim() ||
    `Empresa #${e?.id ?? ""}`
  );
}

async function obtenerEmpresasAsignadasUsuario(
  supabase: ReturnType<typeof getDb>,
  usuarioId?: string | null
): Promise<EmpresaOption[]> {
  let idsPermitidos: number[] | null = null;

  if (usuarioId) {
    const { data: permData, error: permErr } = await supabase
      .from("usuario_permisos_tx")
      .select("empresa_id")
      .eq("usuario_id", usuarioId);

    if (!permErr && permData && permData.length > 0) {
      idsPermitidos = Array.from(
        new Set(
          permData
            .map((r: any) => Number(r.empresa_id))
            .filter((n: number) => Number.isFinite(n) && n > 0)
        )
      );
    }
  }

  let query = supabase
    .from("empresas")
    .select("id, nit_identificacion, dv, razon_social, nombre_comercial, estado")
    .order("id", { ascending: true });

  if (idsPermitidos && idsPermitidos.length > 0) {
    query = query.in("id", idsPermitidos);
  }

  const { data } = await query;
  return (data || []).map((e: any) => ({
    id: Number(e.id),
    nombre: resolverNombreEmpresa(e),
    razon_social: String(e.razon_social || "").trim(),
    nombre_comercial: String(e.nombre_comercial || "").trim(),
    nit_identificacion: String(e.nit_identificacion || "").trim(),
  }));
}

export async function listarOcsParaRecibo(
  empresaId: number,
  usuarioId?: string | null
) {
  const supabase = getDb();

  const [ocsRes, tercRes, concRes, empAsignadas, sucRes, clasesRes] =
    await Promise.all([
      supabase
        .from("ordenes_compra")
        .select("*")
        .eq("empresa_id", empresaId)
        .order("id", { ascending: false }),
      supabase
        .from("terceros")
        .select("id, nit, razon_social, nombre, primer_nombre, primer_apellido")
        .eq("empresa_id", empresaId),
      supabase
        .from("conceptos_auxiliares")
        .select("id, codigo, nombre")
        .eq("empresa_id", empresaId)
        .limit(100),
      obtenerEmpresasAsignadasUsuario(supabase, usuarioId),
      supabase
        .from("sucursales")
        .select("id, empresa_id, nombre")
        .order("id", { ascending: true }),
      supabase
        .from("clases_documento")
        .select(
          "id, empresa_id, codigo_clase, nombre_clase, descripcion, afecta_caja_bancos, estado"
        )
        .eq("empresa_id", empresaId)
        .order("id", { ascending: true }),
    ]);

  if (ocsRes.error) {
    return {
      ok: false,
      error: ocsRes.error.message,
      ocs: [] as OcPendienteRecibo[],
      conceptosAuxiliares: [] as ConceptoAuxiliarOption[],
      empresas: empAsignadas,
      sucursales: [] as SucursalOption[],
      clasesDocumento: [] as ClaseDocumentoOption[],
    };
  }

  const mapaTerceros = new Map<
    number,
    { id: number; nit: string; nombre: string }
  >();
  for (const t of tercRes.data || []) {
    const nom =
      String(t.razon_social || "").trim() ||
      String(t.nombre || "").trim() ||
      [t.primer_nombre, t.primer_apellido].filter(Boolean).join(" ").trim() ||
      "PROVEEDOR";
    mapaTerceros.set(Number(t.id), {
      id: Number(t.id),
      nit: String(t.nit || "").trim(),
      nombre: nom,
    });
  }

  const ocs: OcPendienteRecibo[] = (ocsRes.data || [])
    .filter((o: any) => String(o.estado || "").toUpperCase() !== "ANULADA")
    .map((o: any) => {
      const terc = o.proveedor_id
        ? mapaTerceros.get(Number(o.proveedor_id))
        : null;
      const provNombre = String(
        o.proveedor_nombre || terc?.nombre || "PROVEEDOR"
      );
      const nitResuelto = terc?.nit || "900000000";
      return {
        id: Number(o.id),
        empresa_id: Number(o.empresa_id),
        sucursal_id: o.sucursal_id ? Number(o.sucursal_id) : null,
        consecutivo: String(o.consecutivo || ""),
        fecha_orden: String(o.fecha_orden || "").slice(0, 10),
        fecha_entrega_estimada: o.fecha_entrega_estimada
          ? String(o.fecha_entrega_estimada).slice(0, 10)
          : null,
        proveedor_id: o.proveedor_id ? Number(o.proveedor_id) : null,
        proveedor_nombre: provNombre,
        tercero_nit: nitResuelto,
        tercero_nombre: terc?.nombre || provNombre,
        estado: String(o.estado || "EMITIDA"),
        subtotal: Number(o.subtotal || 0),
        total_iva: Number(o.total_iva || 0),
        total_orden: Number(o.total_orden || 0),
        observaciones: o.observaciones ? String(o.observaciones) : null,
      };
    });

  const conceptosAuxiliares: ConceptoAuxiliarOption[] = (concRes.data || []).map(
    (c: any) => ({
      id: String(c.id),
      codigo: String(c.codigo || ""),
      nombre: String(c.nombre || ""),
    })
  );

  const sucursales: SucursalOption[] = (sucRes.data || []).map((s: any) => ({
    id: Number(s.id),
    empresa_id: Number(s.empresa_id),
    nombre: String(s.nombre || `Sucursal #${s.id}`),
  }));

  const clasesDocumento: ClaseDocumentoOption[] = (clasesRes.data || [])
    .filter((cd: any) => {
      const est = String(cd.estado || "ACTIVO").toUpperCase();
      return est !== "INACTIVO" && est !== "ANULADO";
    })
    .map((cd: any) => ({
      id: Number(cd.id),
      codigo_clase: String(cd.codigo_clase || "").trim(),
      nombre_clase: String(cd.nombre_clase || "").trim(),
      descripcion: cd.descripcion ? String(cd.descripcion) : null,
      afecta_caja_bancos: Boolean(cd.afecta_caja_bancos),
      estado: cd.estado ? String(cd.estado) : null,
    }));

  return {
    ok: true,
    ocs,
    conceptosAuxiliares,
    empresas: empAsignadas,
    sucursales,
    clasesDocumento,
  };
}

export async function obtenerDetalleOcParaRecibo(ordenCompraId: number) {
  const supabase = getDb();

  const { data, error } = await supabase
    .from("ordenes_compra_detalle")
    .select("*")
    .eq("orden_compra_id", ordenCompraId)
    .order("id", { ascending: true });

  if (error) {
    return {
      ok: false,
      error: error.message,
      detalles: [] as DetalleOcRecibo[],
    };
  }

  const detalles: DetalleOcRecibo[] = (data || []).map((d: any) => {
    const cant = Number(d.cantidad || 0);
    const recibida = Number(d.cantidad_recibida || 0);
    const pendiente = Math.max(0, Number((cant - recibida).toFixed(4)));
    return {
      id: Number(d.id),
      orden_compra_id: Number(d.orden_compra_id),
      orden_pedido_id: d.orden_pedido_id ? Number(d.orden_pedido_id) : null,
      articulo_id: Number(d.articulo_id),
      codigo_articulo: String(d.codigo_articulo || ""),
      nombre_articulo: String(d.nombre_articulo || ""),
      foto_url: d.foto_url ? String(d.foto_url) : null,
      presentacion: String(d.presentacion || "UNIDAD"),
      cantidad: cant,
      cantidad_recibida: recibida,
      cantidad_pendiente: pendiente,
      costo_unitario: Number(d.costo_unitario || 0),
      porcentaje_iva: Number(d.porcentaje_iva || 0),
    };
  });

  return { ok: true, detalles };
}

export async function registrarReciboOcYFactura(params: {
  empresa_id: number;
  sucursal_id: number | null;
  orden_compra_id: number;
  consecutivo_oc: string;
  proveedor_id: number | null;
  tercero_nit: string;
  tercero_nombre: string;
  prefijo: string;
  numero_factura: string;
  cufe_cude: string;
  fecha_emision: string;
  fecha_vencimiento: string;
  fecha_recepcion: string;
  concepto_auxiliar_id: string | null;
  moneda: string;
  descuentos: number;
  retenciones: number;
  observaciones: string;
  itemsRecibidos: {
    detalle_id: number;
    articulo_id: number;
    cantidad_a_recibir: number;
    cantidad_total_oc: number;
    cantidad_ya_recibida: number;
    costo_unitario: number;
    porcentaje_iva: number;
  }[];
}) {
  const supabase = getDb();

  const numFactura = params.numero_factura.trim();
  if (!params.empresa_id) {
    return { ok: false, error: "Seleccione una empresa." };
  }
  if (!numFactura) {
    return { ok: false, error: "Ingrese el número de factura del proveedor." };
  }

  const nitLimpio = (params.tercero_nit || "").trim() || "900000000";
  const nombreLimpio = (params.tercero_nombre || "").trim() || "PROVEEDOR";
  const prefijoLimpio = params.prefijo.trim() || null;

  const { data: existente } = await supabase
    .from("facturas_recibidas")
    .select("id, numero_factura")
    .eq("empresa_id", params.empresa_id)
    .eq("numero_factura", numFactura)
    .maybeSingle();

  if (existente) {
    return {
      ok: false,
      error: `La factura "${numFactura}" ya se encuentra registrada en esta empresa.`,
    };
  }

  let subtotal = 0;
  let impuestos = 0;

  for (const it of params.itemsRecibidos) {
    const cant = Math.max(0, Number(it.cantidad_a_recibir || 0));
    const costo = Math.max(0, Number(it.costo_unitario || 0));
    const pctIva = Math.max(0, Number(it.porcentaje_iva || 0));
    if (cant <= 0) continue;
    const baseLinea = cant * costo;
    const ivaLinea = baseLinea * (pctIva / 100);
    subtotal += baseLinea;
    impuestos += ivaLinea;
  }

  const descuentos = Math.max(0, Number(params.descuentos || 0));
  const retenciones = Math.max(0, Number(params.retenciones || 0));
  const baseNeta = Math.max(0, subtotal - descuentos);
  const totalFactura = Number((baseNeta + impuestos).toFixed(2));
  const saldoPendiente = Number(
    Math.max(0, totalFactura - retenciones).toFixed(2)
  );

  if (totalFactura <= 0) {
    return {
      ok: false,
      error:
        "Ingrese cantidades a recibir mayores a cero para calcular el valor de la factura.",
    };
  }

  const obsFinal = [
    `Recibo OC: ${params.consecutivo_oc}`,
    params.observaciones.trim(),
  ]
    .filter(Boolean)
    .join(" | ");

  const { data: facturaInsertada, error: factErr } = await supabase
    .from("facturas_recibidas")
    .insert({
      empresa_id: params.empresa_id,
      sucursal_id: params.sucursal_id,
      prefijo: prefijoLimpio,
      numero_factura: numFactura,
      cufe_cude: params.cufe_cude.trim() || null,
      tipo_documento: "Factura_Compra",
      fecha_emision: params.fecha_emision,
      fecha_vencimiento: params.fecha_vencimiento || null,
      fecha_recepcion:
        params.fecha_recepcion || new Date().toISOString().slice(0, 10),
      tercero_id: params.proveedor_id,
      tercero_nit: nitLimpio,
      tercero_nombre: nombreLimpio,
      concepto_auxiliar_id: params.concepto_auxiliar_id || null,
      moneda: (params.moneda || "COP").toUpperCase().slice(0, 3),
      subtotal: Number(subtotal.toFixed(2)),
      descuentos: Number(descuentos.toFixed(2)),
      impuestos: Number(impuestos.toFixed(2)),
      retenciones: Number(retenciones.toFixed(2)),
      total_factura: totalFactura,
      total_abonos: 0.0,
      saldo_pendiente: saldoPendiente,
      estado_dian: "Aceptado",
      estado_pago: "Pendiente",
      observaciones: obsFinal,
    })
    .select("id, numero_factura, total_factura, saldo_pendiente")
    .single();

  if (factErr || !facturaInsertada) {
    return {
      ok: false,
      error: factErr?.message || "No se pudo registrar la factura recibida.",
    };
  }

  let quedaPendienteAlgo = false;

  for (const it of params.itemsRecibidos) {
    const nuevaRecibida = Number(
      (
        Number(it.cantidad_ya_recibida || 0) +
        Number(it.cantidad_a_recibir || 0)
      ).toFixed(4)
    );
    if (nuevaRecibida < Number(it.cantidad_total_oc || 0)) {
      quedaPendienteAlgo = true;
    }

    await supabase
      .from("ordenes_compra_detalle")
      .update({
        cantidad_recibida: nuevaRecibida,
        costo_unitario: Number(it.costo_unitario || 0),
        porcentaje_iva: Number(it.porcentaje_iva || 0),
      })
      .eq("id", it.detalle_id);
  }

  const nuevoEstadoOc = quedaPendienteAlgo ? "RECIBIDA_PARCIAL" : "RECIBIDA";
  await supabase
    .from("ordenes_compra")
    .update({
      estado: nuevoEstadoOc,
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.orden_compra_id);

  return {
    ok: true,
    facturaId: String(facturaInsertada.id),
    numeroFactura: String(facturaInsertada.numero_factura),
    totalFactura,
    saldoPendiente,
    estadoOc: nuevoEstadoOc,
  };
}