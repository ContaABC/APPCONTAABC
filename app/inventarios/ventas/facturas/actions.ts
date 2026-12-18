"use server";

import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let supabaseAdminInstance: ReturnType<typeof createClient<any>> | null = null;

function getSupabaseAdmin() {
  if (supabaseAdminInstance) return supabaseAdminInstance;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "Faltan variables de entorno NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY."
    );
  }

  supabaseAdminInstance = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return supabaseAdminInstance;
}

async function resolverEmpresaId(
  empresaId?: number | string | null
): Promise<number> {
  if (
    empresaId !== null &&
    empresaId !== undefined &&
    String(empresaId).trim() !== ""
  ) {
    const num = Number(empresaId);
    return Number.isNaN(num) ? 0 : num;
  }
  const cookieStore = await cookies();
  const idCookie = cookieStore.get("empresa_activa")?.value;
  const numCookie = Number(idCookie || 0);
  return Number.isNaN(numCookie) ? 0 : numCookie;
}

function formatearNumeroFactura(
  prefijo: string,
  consecutivoRaw: unknown,
  longitudMinima = 6
): string {
  const pref = String(prefijo || "")
    .trim()
    .replace(/-+$/, "");
  const rawStr = String(consecutivoRaw ?? "").trim();
  const num = Number(rawStr);
  const digitos =
    Number.isFinite(num) && num >= 0
      ? String(Math.trunc(num)).padStart(
          Math.max(longitudMinima, rawStr.length),
          "0"
        )
      : rawStr || "000001";
  return pref ? `${pref}-${digitos}` : digitos;
}

export interface ItemFacturaVentaInventario {
  articulo_id: number;
  bodega_id?: number | null;
  codigo_ref: string;
  nombre_item: string;
  cantidad: number;
  valor_unitario: number;
  costo_unitario: number;
  porcentaje_iva: number;
}

export interface LineaAsientoPreview {
  concepto_auxiliar_id: number;
  codigo_auxiliar: string;
  nombre_concepto: string;
  debito: number;
  credito: number;
  iva: number;
}

export interface RegistrarFacturaVentaInventarioPayload {
  empresaId: number;
  sucursalId?: number | null;
  bodegaId?: number | null;
  claseDocumentoId?: number | null;
  usuarioId?: string | null;
  clienteId?: number | null;
  clienteNit: string;
  clienteNombre: string;
  fechaEmision: string;
  fechaVencimiento?: string;
  observaciones?: string;
  items: ItemFacturaVentaInventario[];
}

export async function obtenerContextoVentaInventario(
  empresaId?: number | string | null,
  sucursalId?: number | string | null
) {
  try {
    const empNum = await resolverEmpresaId(empresaId);
    if (!empNum) {
      return {
        success: false,
        error: "Debe seleccionar una empresa válida.",
        clientes: [],
        bodegas: [],
        articulos: [],
        clasesDocumento: [],
        conceptosClaseDoc: [],
        conceptosAuxiliares: [],
        siguienteNumeroFactura: null,
      };
    }

    const supabaseAdmin = getSupabaseAdmin();
    const sucNum =
      sucursalId && Number(sucursalId) > 0 ? Number(sucursalId) : null;

    let bodegasQuery = supabaseAdmin
      .from("bodegas")
      .select("id, empresa_id, sucursal_id, codigo, nombre, tipo_bodega, estado")
      .eq("empresa_id", empNum)
      .order("nombre", { ascending: true });

    if (sucNum) {
      bodegasQuery = bodegasQuery.eq("sucursal_id", sucNum);
    }

    let existenciasQuery = supabaseAdmin
      .from("existencias_bodega")
      .select(
        "id, empresa_id, sucursal_id, bodega_id, articulo_id, cantidad, costo_promedio"
      )
      .eq("empresa_id", empNum);

    if (sucNum) {
      existenciasQuery = existenciasQuery.eq("sucursal_id", sucNum);
    }

    let resolucionesQuery = supabaseAdmin
      .from("resoluciones_facturacion")
      .select("*")
      .eq("empresa_id", empNum)
      .eq("activo", true)
      .order("id", { ascending: true });

    if (sucNum) {
      resolucionesQuery = resolucionesQuery.eq("sucursal_id", sucNum);
    }

    const [
      tercerosRes,
      bodegasRes,
      articulosRes,
      clasesRes,
      existenciasRes,
      resolucionesRes,
      cdcRes,
      auxRes,
    ] = await Promise.all([
      supabaseAdmin
        .from("terceros")
        .select("*")
        .eq("empresa_id", empNum)
        .eq("es_cliente", true)
        .order("id", { ascending: true }),
      bodegasQuery,
      supabaseAdmin
        .from("articulos_inventario")
        .select(
          "id, empresa_id, sucursal_id, clase_id, clase_codigo, codigo, codigo_barras, nombre, unidad_medida, presentacion, costo_unitario, precio_venta, maneja_iva, porcentaje_iva, activo, estado_articulo"
        )
        .eq("empresa_id", empNum)
        .order("nombre", { ascending: true }),
      supabaseAdmin
        .from("clases_documento")
        .select("id, empresa_id, codigo_clase, nombre_clase")
        .eq("empresa_id", empNum)
        .order("id", { ascending: true }),
      existenciasQuery,
      resolucionesQuery,
      supabaseAdmin.from("clase_documento_conceptos").select("*").order("id", {
        ascending: true,
      }),
      supabaseAdmin
        .from("conceptos_auxiliares")
        .select("*")
        .eq("empresa_id", empNum)
        .order("id", { ascending: true }),
    ]);

    if (tercerosRes.error) throw new Error(tercerosRes.error.message);
    if (bodegasRes.error) throw new Error(bodegasRes.error.message);
    if (articulosRes.error) throw new Error(articulosRes.error.message);
    if (clasesRes.error) throw new Error(clasesRes.error.message);
    if (existenciasRes.error) throw new Error(existenciasRes.error.message);
    if (resolucionesRes.error) throw new Error(resolucionesRes.error.message);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const clientes = (tercerosRes.data || [])
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .filter((t: any) => String(t.estado || "ACTIVO").toUpperCase() !== "INACTIVO")
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((t: any) => {
        const nitBase = String(
          t.nit ||
            t.nit_identificacion ||
            t.numero_documento ||
            t.numero_identificacion ||
            t.identificacion ||
            ""
        ).trim();
        const dv = String(t.dv || t.digito_verificacion || "").trim();
        const nit =
          nitBase && dv && !nitBase.includes("-") ? `${nitBase}-${dv}` : nitBase;
        const nombre =
          String(t.razon_social || "").trim() ||
          String(t.nombre || "").trim() ||
          String(t.nombre_comercial || "").trim() ||
          [
            t.primer_nombre,
            t.segundo_nombre,
            t.primer_apellido,
            t.segundo_apellido,
          ]
            .filter(Boolean)
            .join(" ")
            .trim() ||
          `Cliente #${t.id}`;
        return {
          id: Number(t.id),
          nit,
          nombre,
        };
      });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bodegas = (bodegasRes.data || []).filter(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (b: any) => String(b.estado || "ACTIVA").toUpperCase() !== "INACTIVA"
    );

    const stockPorArticulo = new Map<number, number>();
    const stockPorArticuloBodega = new Map<string, number>();
    const costoPromedioPorArticulo = new Map<number, number>();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const ex of existenciasRes.data || []) {
      const artId = Number(ex.articulo_id);
      const bodId = Number(ex.bodega_id);
      const cant = Number(ex.cantidad || 0);
      const costoProm = Number(ex.costo_promedio || 0);

      stockPorArticulo.set(artId, (stockPorArticulo.get(artId) || 0) + cant);
      stockPorArticuloBodega.set(
        `${artId}:${bodId}`,
        (stockPorArticuloBodega.get(`${artId}:${bodId}`) || 0) + cant
      );
      if (costoProm > 0) {
        costoPromedioPorArticulo.set(artId, costoProm);
      }
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const articulos = (articulosRes.data || [])
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .filter(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (a: any) =>
          a.activo !== false &&
          String(a.estado_articulo || "ACTIVO").toUpperCase() !== "INACTIVO"
      )
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((a: any) => {
        const artId = Number(a.id);
        const costoProm = costoPromedioPorArticulo.get(artId);
        return {
          id: artId,
          clase_id: a.clase_id ? Number(a.clase_id) : null,
          clase_codigo: String(a.clase_codigo || "").trim(),
          codigo: String(a.codigo || `ART-${artId}`).trim(),
          codigo_barras: String(a.codigo_barras || "").trim(),
          nombre: String(a.nombre || `Artículo #${artId}`).trim(),
          unidad_medida: String(
            a.presentacion || a.unidad_medida || "UND"
          ).trim(),
          precio_venta: Number(a.precio_venta ?? 0),
          costo_unitario: Number(costoProm ?? a.costo_unitario ?? 0),
          porcentaje_iva: a.maneja_iva ? Number(a.porcentaje_iva ?? 0) : 0,
          stock_total: Number(stockPorArticulo.get(artId) || 0),
          stock_por_bodega: Object.fromEntries(
            Array.from(stockPorArticuloBodega.entries())
              .filter(([k]) => k.startsWith(`${artId}:`))
              .map(([k, v]) => [k.split(":")[1], v])
          ),
        };
      });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const resActiva = (resolucionesRes.data || [])[0] as any;
    const siguienteNumeroFactura = resActiva
      ? formatearNumeroFactura(
          String(resActiva.prefijo || "").trim(),
          Number(resActiva.consecutivo_actual ?? 0) + 1
        )
      : null;

    return {
      success: true,
      error: null,
      clientes,
      bodegas,
      articulos,
      clasesDocumento: clasesRes.data || [],
      conceptosClaseDoc: cdcRes.data || [],
      conceptosAuxiliares: auxRes.data || [],
      siguienteNumeroFactura,
    };
  } catch (err: unknown) {
    const errorMsg =
      err instanceof Error
        ? err.message
        : "Error al cargar el contexto de venta de inventario.";
    return {
      success: false,
      error: errorMsg,
      clientes: [],
      bodegas: [],
      articulos: [],
      clasesDocumento: [],
      conceptosClaseDoc: [],
      conceptosAuxiliares: [],
      siguienteNumeroFactura: null,
    };
  }
}

export async function construirXmlFacturaVenta(params: {
  numeroFactura: string;
  fechaEmision: string;
  fechaVencimiento: string;
  empresaNombre: string;
  empresaNit: string;
  clienteNit: string;
  clienteNombre: string;
  subtotal: number;
  iva: number;
  total: number;
  items: ItemFacturaVentaInventario[];
}): Promise<string> {
  const esc = (v: unknown) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const lineasXml = params.items
    .map((it, idx) => {
      const sub = Number((it.cantidad * it.valor_unitario).toFixed(2));
      const valIva = Number((sub * (it.porcentaje_iva / 100)).toFixed(2));
      const tot = Number((sub + valIva).toFixed(2));
      return `    <Linea id="${idx + 1}">
      <Codigo>${esc(it.codigo_ref)}</Codigo>
      <Descripcion>${esc(it.nombre_item)}</Descripcion>
      <Cantidad>${it.cantidad}</Cantidad>
      <ValorUnitario>${it.valor_unitario}</ValorUnitario>
      <Subtotal>${sub}</Subtotal>
      <PorcentajeIVA>${it.porcentaje_iva}</PorcentajeIVA>
      <ValorIVA>${valIva}</ValorIVA>
      <TotalLinea>${tot}</TotalLinea>
    </Linea>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<FacturaVentaInventario numero="${esc(params.numeroFactura)}">
  <Encabezado>
    <NumeroFactura>${esc(params.numeroFactura)}</NumeroFactura>
    <FechaEmision>${esc(params.fechaEmision)}</FechaEmision>
    <FechaVencimiento>${esc(params.fechaVencimiento)}</FechaVencimiento>
    <Emisor>
      <NIT>${esc(params.empresaNit)}</NIT>
      <RazonSocial>${esc(params.empresaNombre)}</RazonSocial>
    </Emisor>
    <Adquiriente>
      <NIT>${esc(params.clienteNit)}</NIT>
      <RazonSocial>${esc(params.clienteNombre)}</RazonSocial>
    </Adquiriente>
  </Encabezado>
  <Detalle>
${lineasXml}
  </Detalle>
  <Totales moneda="COP">
    <Subtotal>${params.subtotal}</Subtotal>
    <IVA>${params.iva}</IVA>
    <TotalFactura>${params.total}</TotalFactura>
  </Totales>
</FacturaVentaInventario>`;
}

export async function registrarFacturaVentaInventario(
  payload: RegistrarFacturaVentaInventarioPayload
) {
  try {
    const empNum = await resolverEmpresaId(payload.empresaId);
    if (!empNum) {
      return { success: false, error: "Empresa no válida." };
    }
    if (!payload.clienteNombre?.trim()) {
      return { success: false, error: "Debe seleccionar un cliente." };
    }
    if (!Array.isArray(payload.items) || payload.items.length === 0) {
      return {
        success: false,
        error: "Debe agregar al menos un artículo o mercancía a la factura.",
      };
    }

    const supabaseAdmin = getSupabaseAdmin();

    const { data, error } = await supabaseAdmin.rpc(
      "registrar_factura_venta_inventario_rpc",
      {
        p_empresa_id: empNum,
        p_sucursal_id:
          payload.sucursalId && Number(payload.sucursalId) > 0
            ? Number(payload.sucursalId)
            : null,
        p_bodega_id:
          payload.bodegaId && Number(payload.bodegaId) > 0
            ? Number(payload.bodegaId)
            : null,
        p_clase_documento_id:
          payload.claseDocumentoId && Number(payload.claseDocumentoId) > 0
            ? Number(payload.claseDocumentoId)
            : null,
        p_usuario_id: payload.usuarioId || null,
        p_cliente_id: payload.clienteId ? Number(payload.clienteId) : null,
        p_cliente_nit: payload.clienteNit.trim(),
        p_cliente_nombre: payload.clienteNombre.trim(),
        p_fecha_emision: (payload.fechaEmision || "").slice(0, 10),
        p_fecha_vencimiento: (
          payload.fechaVencimiento ||
          payload.fechaEmision ||
          ""
        ).slice(0, 10),
        p_observaciones: payload.observaciones?.trim() || null,
        p_items: payload.items,
      }
    );

    if (error) {
      return {
        success: false,
        error: error.message || "Error en la transacción de factura.",
      };
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const resultado = (data || {}) as any;

    return {
      success: true,
      error: null,
      facturaId: resultado.factura_id,
      numeroFactura: resultado.numero_factura,
      totalFactura: Number(resultado.total_factura || 0),
      costoTotal: Number(resultado.costo_total || 0),
      numeroDocumentoContable: resultado.numero_documento_contable || null,
    };
  } catch (err: unknown) {
    const errorMsg =
      err instanceof Error
        ? err.message
        : "Error al registrar la factura de venta de inventario.";
    return {
      success: false,
      error: errorMsg,
    };
  }
}