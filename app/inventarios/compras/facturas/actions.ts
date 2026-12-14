"use server";

import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";

function getSupabaseAdmin() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "Faltan las variables de entorno NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el servidor."
    );
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function parseNumericId(id: string | number | undefined | null): number {
  if (id === null || id === undefined) return 0;
  const strId = String(id).trim();
  if (!/^\d+$/.test(strId)) return 0;
  const parsed = parseInt(strId, 10);
  return isNaN(parsed) ? 0 : parsed;
}

function parseUuidOrNull(val: unknown): string | null {
  if (!val) return null;
  const s = String(val).trim();
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      s
    )
  ) {
    return s;
  }
  return null;
}

async function resolverEmpresaId(
  empresaId?: number | string | null
): Promise<number> {
  if (
    empresaId !== null &&
    empresaId !== undefined &&
    String(empresaId).trim() !== ""
  ) {
    const parsed = parseNumericId(empresaId);
    if (parsed > 0) return parsed;
  }
  const cookieStore = await cookies();
  const idCookie = cookieStore.get("empresa_activa")?.value;
  return parseNumericId(idCookie);
}

async function validarEmpresaAsignadaUsuario(
  empresaId: number
): Promise<boolean> {
  try {
    const supabaseAdmin = getSupabaseAdmin();
    const cookieStore = await cookies();
    const token =
      cookieStore.get("sb-access-token")?.value ||
      cookieStore.get("supabase-auth-token")?.value;

    if (!token) return true;

    const {
      data: { user },
    } = await supabaseAdmin.auth.getUser(token);

    if (!user) return true;

    const { data: permisos, error } = await supabaseAdmin
      .from("usuario_permisos_tx")
      .select("empresa_id")
      .eq("usuario_id", user.id)
      .eq("empresa_id", empresaId);

    if (error) return true;
    return Array.isArray(permisos) && permisos.length > 0;
  } catch {
    return true;
  }
}

function normalizarNit(nit?: string): string {
  if (!nit) return "";
  return nit.replace(/[.\-\s]/g, "").trim();
}

function nitBaseSinDv(nitLimpio: string): string {
  if (nitLimpio.length > 8) {
    return nitLimpio.slice(0, -1);
  }
  return nitLimpio;
}

function nitsCoinciden(nitA?: string, nitB?: string): boolean {
  const a = normalizarNit(nitA);
  const b = normalizarNit(nitB);
  if (!a || !b) return false;
  if (a === b) return true;
  return nitBaseSinDv(a) === nitBaseSinDv(b);
}

function parseSafeNumber(val: unknown): number {
  if (val === null || val === undefined) return 0;
  if (typeof val === "number") return isNaN(val) ? 0 : val;

  const str = String(val).trim();
  if (!str) return 0;

  const cleanStr = str.replace(/[^\d.,-]/g, "");
  const normalized =
    cleanStr.includes(",") && !cleanStr.includes(".")
      ? cleanStr.replace(",", ".")
      : cleanStr.replace(/,/g, "");
  const parsed = parseFloat(normalized);
  return isNaN(parsed) ? 0 : parsed;
}

function parseSafeDate(fechaStr?: string): string {
  const hoy = new Date().toISOString().split("T")[0];
  if (!fechaStr) return hoy;

  const rawClean = fechaStr.split("T")[0].trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawClean)) {
    const check = new Date(`${rawClean}T00:00:00Z`);
    if (!isNaN(check.getTime())) return rawClean;
  }

  const dateObj = new Date(rawClean);
  if (isNaN(dateObj.getTime())) {
    return hoy;
  }

  return dateObj.toISOString().split("T")[0];
}

// ==========================================
// INTERFACES FACTURA COMPRA INVENTARIOS
// ==========================================

export interface ItemFacturaInventario {
  articulo_id?: number | null;
  codigo_articulo?: string;
  nombre_articulo: string;
  lote_codigo?: string | null;
  serie_codigo?: string | null;
  fecha_caducidad?: string | null;
  bodega_id?: number | null;
  cantidad: number;
  costo_unitario: number;
  porcentaje_iva?: number;
  valor_iva?: number;
  total_linea?: number;
}

export interface DatosXmlFacturaInventario {
  cufe?: string;
  numero_factura?: string;
  prefijo?: string;
  fecha_emision?: string;
  fecha_vencimiento?: string;
  fecha_recepcion?: string;
  total?: number;
  subtotal?: number;
  descuentos?: number;
  iva?: number;
  retenciones?: number;
  moneda?: string;
  emisor_nit?: string;
  emisor_nombre?: string;
  receptor_nit?: string;
  receptor_nombre?: string;
  observaciones?: string;
  contenidoXml?: string;
  pdfUrl?: string;

  // Si viene vinculada a una OC ya recibida, NO vuelve a afectar inventario
  orden_compra_id?: number | string | null;
  consecutivo_oc?: string | null;
  bodega_id?: number | null;
  items?: ItemFacturaInventario[];

  retencion_renta_id?: string | number | null;
  retencion_iva_id?: string | number | null;
  retencion_ica_id?: string | number | null;
}

export interface ResultadoFacturaInventarioItem {
  numeroFactura: string;
  exito: boolean;
  facturaId?: number | string | null;
  actualizoInventario?: boolean;
  error?: string | null;
}

// ==========================================
// 1. CARGA INDIVIDUAL
// ==========================================

export async function procesarFacturaInventarioXmlAdmin(
  datosXml: DatosXmlFacturaInventario,
  empresaId?: string | number | null,
  sucursalId?: string | number | null,
  claseDocumentoId?: string | number | null,
  contenidoXml?: string,
  pdfUrl?: string,
  fechaContabilidad?: string,
  retencionesManuales?: {
    retencion_renta_id?: string | number | null;
    retencion_iva_id?: string | number | null;
    retencion_ica_id?: string | number | null;
  },
  itemsManuales?: ItemFacturaInventario[],
  bodegaId?: number | string | null,
  ordenCompraId?: number | string | null
) {
  let uploadedStoragePath: string | null = null;

  try {
    const supabaseAdmin = getSupabaseAdmin();

    const parsedEmpresaId = await resolverEmpresaId(empresaId);
    const parsedSucursalId = parseNumericId(sucursalId);
    const parsedClaseDocId = parseNumericId(claseDocumentoId);
    const parsedBodegaId =
      parseNumericId(bodegaId ?? datosXml.bodega_id) || null;
    const parsedOcId =
      parseNumericId(ordenCompraId ?? datosXml.orden_compra_id) || null;

    // Regla de negocio: si hay OC previa, la mercancía ya se recibió con la OC;
    // esta factura solo registra movimiento contable/financiero. Si NO hay OC, actualiza inventario.
    const debeActualizarInventario = !parsedOcId;

    if (!parsedEmpresaId) {
      throw new Error(
        "Debe seleccionar una empresa válida (ID numérico inválido)."
      );
    }
    if (!parsedSucursalId) {
      throw new Error(
        "Debe seleccionar una sucursal válida (ID numérico inválido)."
      );
    }
    if (!parsedClaseDocId) {
      throw new Error(
        "Debe seleccionar una clase de documento válida (ID numérico inválido)."
      );
    }

    const nitEmisorRaw = datosXml.emisor_nit?.trim();
    const nombreEmisor =
      datosXml.emisor_nombre?.trim() || "PROVEEDOR DESCONOCIDO";
    const nitReceptorXml = datosXml.receptor_nit?.trim();

    if (!nitEmisorRaw) {
      throw new Error("El NIT del emisor es obligatorio en el XML.");
    }
    if (!nitReceptorXml) {
      throw new Error("El NIT del receptor no se encontró en el XML.");
    }

    // 1. Validar Empresa
    const { data: empresaData, error: errorEmpresa } = await supabaseAdmin
      .from("empresas")
      .select("*")
      .eq("id", parsedEmpresaId)
      .single();

    if (errorEmpresa || !empresaData) {
      throw new Error(
        "No se pudo obtener la información de la empresa seleccionada."
      );
    }

    // 1.1 Validar permisos de empresa asignada al usuario
    const tienePermisoEmpresa = await validarEmpresaAsignadaUsuario(
      parsedEmpresaId
    );
    if (!tienePermisoEmpresa) {
      throw new Error(
        "No tiene permisos asignados para operar en la empresa seleccionada."
      );
    }

    // 2. Validar Sucursal perteneciente a la Empresa
    const { data: sucursalData, error: errorSucursal } = await supabaseAdmin
      .from("sucursales")
      .select("id, empresa_id")
      .eq("id", parsedSucursalId)
      .eq("empresa_id", parsedEmpresaId)
      .maybeSingle();

    if (errorSucursal || !sucursalData) {
      throw new Error(
        "La sucursal seleccionada no pertenece a la empresa activa."
      );
    }

    const nitEmpresaDB =
      empresaData.nit ||
      empresaData.nit_identificacion ||
      empresaData.numero_identificacion ||
      "";
    const nitEmpresaLimpio = normalizarNit(nitEmpresaDB);

    if (nitEmpresaLimpio && !nitsCoinciden(nitEmpresaDB, nitReceptorXml)) {
      const nombreEmpresa =
        empresaData.razon_social ||
        empresaData.nombre_comercial ||
        "la empresa activa";
      throw new Error(
        `La factura fue emitida para el NIT ${nitReceptorXml}, pero la empresa seleccionada es ${nombreEmpresa} (NIT ${nitEmpresaDB}).`
      );
    }

    // 3. Buscar Tercero por Empresa
    const { data: tercerosEmpresa, error: errorTercero } = await supabaseAdmin
      .from("terceros")
      .select(
        "id, numero_identificacion, retencion_renta_id, retencion_iva_id, retencion_ica_id"
      )
      .eq("empresa_id", parsedEmpresaId);

    if (errorTercero) {
      throw new Error(`Error al consultar tercero: ${errorTercero.message}`);
    }

    const terceroEncontrado = tercerosEmpresa?.find((t) =>
      nitsCoinciden(String(t.numero_identificacion || ""), nitEmisorRaw)
    );

    if (!terceroEncontrado) {
      throw new Error(
        `El proveedor con NIT ${nitEmisorRaw} (${nombreEmisor}) no se encuentra registrado en la empresa seleccionada.`
      );
    }

    const terceroIdNum = parseNumericId(terceroEncontrado.id);
    if (!terceroIdNum) {
      throw new Error(
        `El tercero encontrado con NIT ${nitEmisorRaw} tiene un ID no válido: "${terceroEncontrado.id}".`
      );
    }

    // Resolver Retenciones
    const rentaIdFinal = parseNumericId(
      retencionesManuales?.retencion_renta_id ??
        datosXml.retencion_renta_id ??
        terceroEncontrado.retencion_renta_id
    );
    const ivaIdFinal = parseNumericId(
      retencionesManuales?.retencion_iva_id ??
        datosXml.retencion_iva_id ??
        terceroEncontrado.retencion_iva_id
    );
    const icaIdFinal = parseNumericId(
      retencionesManuales?.retencion_ica_id ??
        datosXml.retencion_ica_id ??
        terceroEncontrado.retencion_ica_id
    );

    // 4. Clase de Documento y Conceptos Auxiliares (UUID en facturas_recibidas.concepto_auxiliar_id)
    const { data: claseDocData } = await supabaseAdmin
      .from("clases_documento")
      .select("codigo_clase, sigla")
      .eq("id", parsedClaseDocId)
      .maybeSingle();

    const prefijoClase =
      String(datosXml.prefijo || "").trim() ||
      claseDocData?.sigla ||
      claseDocData?.codigo_clase ||
      "FC";

    const { data: mapaConceptos } = await supabaseAdmin
      .from("clase_documento_conceptos")
      .select("concepto_auxiliar_debito, concepto_auxiliar_credito")
      .eq("clase_documento_id", parsedClaseDocId)
      .eq("empresa_id", parsedEmpresaId)
      .maybeSingle();

    const conceptoDebitoUuid = parseUuidOrNull(
      mapaConceptos?.concepto_auxiliar_debito
    );
    const conceptoCreditoUuid = parseUuidOrNull(
      mapaConceptos?.concepto_auxiliar_credito
    );

    if (!conceptoDebitoUuid || !conceptoCreditoUuid) {
      throw new Error(
        "La Clase de Documento seleccionada no tiene parametrizados los Conceptos Débito y Crédito (UUID) en la parametrización."
      );
    }

    // 5. Resolver ítems contra articulos_inventario
    const rawItems =
      itemsManuales && itemsManuales.length > 0
        ? itemsManuales
        : datosXml.items || [];

    const { data: articulosEmpresa } = await supabaseAdmin
      .from("articulos_inventario")
      .select(
        "id, codigo, nombre, porcentaje_iva, maneja_iva, maneja_lotes, lote_codigo, maneja_series, serie_codigo, fecha_caducidad, clase_id, clase_codigo, parametro_codigo_id, codigo_tipo"
      )
      .eq("empresa_id", parsedEmpresaId);

    const mapaArtPorId = new Map<number, any>();
    const mapaArtPorCodigo = new Map<string, any>();
    for (const art of articulosEmpresa || []) {
      mapaArtPorId.set(Number(art.id), art);
      if (art.codigo) {
        mapaArtPorCodigo.set(String(art.codigo).trim().toUpperCase(), art);
      }
    }

    const itemsNormalizados = rawItems
      .map((it) => {
        const cant = parseSafeNumber(it.cantidad);
        const costo = parseSafeNumber(it.costo_unitario);
        const codTrim = String(it.codigo_articulo || "").trim();
        const artMatch =
          (it.articulo_id ? mapaArtPorId.get(Number(it.articulo_id)) : null) ||
          (codTrim ? mapaArtPorCodigo.get(codTrim.toUpperCase()) : null) ||
          null;

        const ivaPct =
          it.porcentaje_iva !== undefined && it.porcentaje_iva !== null
            ? parseSafeNumber(it.porcentaje_iva)
            : artMatch?.maneja_iva
              ? parseSafeNumber(artMatch?.porcentaje_iva ?? 0)
              : 0;

        const base = Number((cant * costo).toFixed(2));
        const valIva =
          it.valor_iva !== undefined && it.valor_iva !== null
            ? Number(parseSafeNumber(it.valor_iva).toFixed(2))
            : Number((base * (ivaPct / 100)).toFixed(2));
        const totalLinea =
          it.total_linea !== undefined && it.total_linea !== null
            ? Number(parseSafeNumber(it.total_linea).toFixed(2))
            : Number((base + valIva).toFixed(2));

        return {
          articulo_id: artMatch
            ? Number(artMatch.id)
            : parseNumericId(it.articulo_id) || null,
          codigo_articulo:
            codTrim || String(artMatch?.codigo || "").trim() || null,
          nombre_articulo:
            String(it.nombre_articulo || "").trim() ||
            String(artMatch?.nombre || "").trim() ||
            "MERCANCÍA",
          lote_codigo:
            String(it.lote_codigo || "").trim() ||
            (artMatch?.maneja_lotes
              ? String(artMatch?.lote_codigo || "").trim()
              : "") ||
            null,
          serie_codigo:
            String(it.serie_codigo || "").trim() ||
            (artMatch?.maneja_series
              ? String(artMatch?.serie_codigo || "").trim()
              : "") ||
            null,
          fecha_caducidad: it.fecha_caducidad
            ? parseSafeDate(it.fecha_caducidad)
            : artMatch?.fecha_caducidad || null,
          bodega_id: parseNumericId(it.bodega_id) || parsedBodegaId,
          clase_id: artMatch?.clase_id ? Number(artMatch.clase_id) : null,
          clase_codigo: artMatch?.clase_codigo
            ? String(artMatch.clase_codigo)
            : null,
          parametro_codigo_id: artMatch?.parametro_codigo_id
            ? Number(artMatch.parametro_codigo_id)
            : null,
          codigo_tipo: artMatch?.codigo_tipo
            ? String(artMatch.codigo_tipo)
            : null,
          cantidad: cant,
          costo_unitario: costo,
          porcentaje_iva: ivaPct,
          valor_iva: valIva,
          total_linea: totalLinea,
        };
      })
      .filter((it) => it.cantidad > 0);

    // 6. Carga del XML al Bucket Storage 'facturas-xml'
    const xmlFinalContent = contenidoXml || datosXml.contenidoXml;
    let xmlUrlStored: string | null = null;

    if (xmlFinalContent) {
      const numFacturaClean = (datosXml.numero_factura || "FAC").replace(
        /[^a-zA-Z0-9_.-]/g,
        "_"
      );
      const storagePath = `${parsedEmpresaId}/${Date.now()}_${numFacturaClean}.xml`;

      const { data: uploadData, error: uploadError } = await supabaseAdmin.storage
        .from("facturas-xml")
        .upload(storagePath, xmlFinalContent, {
          contentType: "application/xml",
          upsert: true,
        });

      if (uploadError) {
        console.warn(
          "Error al subir archivo a Storage 'facturas-xml':",
          uploadError.message
        );
      } else if (uploadData) {
        uploadedStoragePath = storagePath;
        const { data: publicUrlData } = supabaseAdmin.storage
          .from("facturas-xml")
          .getPublicUrl(storagePath);

        xmlUrlStored = publicUrlData.publicUrl;
      }
    }

    const fechaEmisionFormatted = parseSafeDate(datosXml.fecha_emision);
    const fechaVencFormatted = datosXml.fecha_vencimiento
      ? parseSafeDate(datosXml.fecha_vencimiento)
      : fechaEmisionFormatted;
    const fechaRecepcionFormatted = parseSafeDate(
      datosXml.fecha_recepcion || fechaContabilidad
    );

    const subtotalItems = itemsNormalizados.reduce(
      (acc, it) => acc + it.cantidad * it.costo_unitario,
      0
    );
    const ivaItems = itemsNormalizados.reduce((acc, it) => acc + it.valor_iva, 0);

    const descuentosNum = parseSafeNumber(datosXml.descuentos);
    const retencionesNum = parseSafeNumber(datosXml.retenciones);
    const impuestosNum =
      datosXml.iva !== undefined && datosXml.iva !== null
        ? parseSafeNumber(datosXml.iva)
        : Number(ivaItems.toFixed(2));
    const subtotalNum =
      datosXml.subtotal !== undefined && datosXml.subtotal !== null
        ? parseSafeNumber(datosXml.subtotal)
        : itemsNormalizados.length > 0
          ? Number(subtotalItems.toFixed(2))
          : 0;
    const totalNum =
      datosXml.total !== undefined && datosXml.total !== null
        ? parseSafeNumber(datosXml.total)
        : Number(
            Math.max(
              0,
              subtotalNum - descuentosNum + impuestosNum - retencionesNum
            ).toFixed(2)
          );

    const pdfFinalRaw = pdfUrl || datosXml.pdfUrl;
    const pdfUrlFinal =
      pdfFinalRaw && String(pdfFinalRaw).trim() !== ""
        ? String(pdfFinalRaw).trim()
        : null;

    const notaOrigen = parsedOcId
      ? `Asociada a OC #${parsedOcId}${
          datosXml.consecutivo_oc ? ` (${datosXml.consecutivo_oc})` : ""
        } — Solo registro contable`
      : "Factura directa sin OC — Actualiza inventario";

    const obsFinal = [datosXml.observaciones?.trim(), notaOrigen]
      .filter(Boolean)
      .join(" | ");

    // 7. Insertar cabecera en facturas_recibidas (siempre se registra la factura/movimiento contable)
    const { data: facturaInsertada, error: errorFactura } = await supabaseAdmin
      .from("facturas_recibidas")
      .insert({
        empresa_id: parsedEmpresaId,
        sucursal_id: parsedSucursalId,
        prefijo: String(prefijoClase),
        numero_factura: String(datosXml.numero_factura || "SF"),
        cufe_cude: datosXml.cufe ? String(datosXml.cufe).trim() : null,
        tipo_documento: parsedOcId
          ? "FACTURA_COMPRA_OC"
          : "FACTURA_COMPRA_INVENTARIO",
        fecha_emision: fechaEmisionFormatted,
        fecha_vencimiento: fechaVencFormatted,
        fecha_recepcion: fechaRecepcionFormatted,
        tercero_id: terceroIdNum,
        tercero_nit: String(nitEmisorRaw),
        tercero_nombre: String(nombreEmisor),
        concepto_auxiliar_id: conceptoDebitoUuid,
        moneda: String(datosXml.moneda || "COP").trim(),
        subtotal: subtotalNum,
        descuentos: descuentosNum,
        impuestos: impuestosNum,
        retenciones: retencionesNum,
        total_factura: totalNum,
        total_abonos: 0,
        saldo_pendiente: totalNum,
        xml_url: xmlUrlStored,
        pdf_url: pdfUrlFinal,
        estado_dian: datosXml.cufe ? "VALIDADA" : "SIN_CUFE",
        estado_pago: "PENDIENTE",
        observaciones: obsFinal || null,
      })
      .select("id")
      .single();

    if (errorFactura || !facturaInsertada) {
      if (uploadedStoragePath) {
        await supabaseAdmin.storage
          .from("facturas-xml")
          .remove([uploadedStoragePath]);
      }
      throw new Error(
        errorFactura?.message || "No se pudo registrar la factura recibida."
      );
    }

    // 8. Solo si NO hay OC previa: actualizar costo_unitario, existencias_bodega y consolidado
    if (debeActualizarInventario) {
      const periodoYyyymm = fechaRecepcionFormatted.slice(0, 7).replace("-", "");

      for (const item of itemsNormalizados) {
        if (item.articulo_id) {
          await supabaseAdmin
            .from("articulos_inventario")
            .update({
              costo_unitario: item.costo_unitario,
              updated_at: new Date().toISOString(),
            })
            .eq("id", item.articulo_id)
            .eq("empresa_id", parsedEmpresaId);
        }

        if (item.articulo_id && item.bodega_id) {
          const { data: exRow } = await supabaseAdmin
            .from("existencias_bodega")
            .select("id, cantidad, costo_promedio")
            .eq("empresa_id", parsedEmpresaId)
            .eq("sucursal_id", parsedSucursalId)
            .eq("bodega_id", item.bodega_id)
            .eq("articulo_id", item.articulo_id)
            .maybeSingle();

          if (exRow) {
            const cantActual = parseSafeNumber(exRow.cantidad);
            const costoActual = parseSafeNumber(exRow.costo_promedio);
            const nuevaCant = Number((cantActual + item.cantidad).toFixed(4));
            const nuevoCostoProm =
              nuevaCant > 0
                ? Number(
                    (
                      (cantActual * costoActual +
                        item.cantidad * item.costo_unitario) /
                      nuevaCant
                    ).toFixed(4)
                  )
                : item.costo_unitario;

            await supabaseAdmin
              .from("existencias_bodega")
              .update({
                cantidad: nuevaCant,
                costo_promedio: nuevoCostoProm,
                lote_codigo: item.lote_codigo,
                serie_codigo: item.serie_codigo,
                fecha_caducidad: item.fecha_caducidad,
                updated_at: new Date().toISOString(),
              })
              .eq("id", exRow.id);
          } else {
            await supabaseAdmin.from("existencias_bodega").insert({
              empresa_id: parsedEmpresaId,
              sucursal_id: parsedSucursalId,
              bodega_id: item.bodega_id,
              articulo_id: item.articulo_id,
              lote_codigo: item.lote_codigo,
              serie_codigo: item.serie_codigo,
              fecha_caducidad: item.fecha_caducidad,
              cantidad: item.cantidad,
              costo_promedio: item.costo_unitario,
              updated_at: new Date().toISOString(),
            });
          }
        }

        if (item.clase_id && item.codigo_tipo) {
          const valorEntrada = Number(
            (item.cantidad * item.costo_unitario).toFixed(2)
          );
          const { data: consRow } = await supabaseAdmin
            .from("consolidado_inventario_clases_codigos")
            .select("id, entradas_cantidad, saldo_cantidad, valor_saldo")
            .eq("empresa_id", parsedEmpresaId)
            .eq("sucursal_id", parsedSucursalId)
            .eq("clase_id", item.clase_id)
            .eq("codigo_tipo", item.codigo_tipo)
            .eq("periodo_yyyymm", periodoYyyymm)
            .maybeSingle();

          if (consRow) {
            await supabaseAdmin
              .from("consolidado_inventario_clases_codigos")
              .update({
                entradas_cantidad: Number(
                  (
                    parseSafeNumber(consRow.entradas_cantidad) + item.cantidad
                  ).toFixed(4)
                ),
                saldo_cantidad: Number(
                  (
                    parseSafeNumber(consRow.saldo_cantidad) + item.cantidad
                  ).toFixed(4)
                ),
                valor_saldo: Number(
                  (
                    parseSafeNumber(consRow.valor_saldo) + valorEntrada
                  ).toFixed(2)
                ),
                updated_at: new Date().toISOString(),
              })
              .eq("id", consRow.id);
          } else {
            await supabaseAdmin
              .from("consolidado_inventario_clases_codigos")
              .insert({
                empresa_id: parsedEmpresaId,
                sucursal_id: parsedSucursalId,
                bodega_id: item.bodega_id,
                clase_id: item.clase_id,
                clase_codigo: item.clase_codigo,
                parametro_codigo_id: item.parametro_codigo_id,
                codigo_tipo: item.codigo_tipo,
                periodo_yyyymm: periodoYyyymm,
                entradas_cantidad: item.cantidad,
                salidas_cantidad: 0,
                traslados_cantidad: 0,
                saldo_cantidad: item.cantidad,
                valor_saldo: valorEntrada,
                updated_at: new Date().toISOString(),
              });
          }
        }
      }
    }

    return {
      success: true,
      data: {
        facturaId: facturaInsertada.id,
        xmlUrl: xmlUrlStored,
        actualizoInventario: debeActualizarInventario,
        itemsProcesados: itemsNormalizados.length,
        retencionesAplicadas: {
          rentaId: rentaIdFinal,
          ivaId: ivaIdFinal,
          icaId: icaIdFinal,
        },
      },
      error: null,
    };
  } catch (err: unknown) {
    const mensaje =
      err instanceof Error
        ? err.message
        : "Error al procesar la factura de inventario.";
    console.error("Error en procesarFacturaInventarioXmlAdmin:", mensaje);
    return {
      success: false,
      data: null,
      error: mensaje,
    };
  }
}

// ==========================================
// 2. CARGA MASIVA EN LOTE
// ==========================================

export async function procesarFacturasInventarioXmlMasivoAdmin(
  listaXml: DatosXmlFacturaInventario[],
  empresaId?: string | number | null,
  sucursalId?: string | number | null,
  claseDocumentoId?: string | number | null,
  fechaContabilidad?: string,
  bodegaId?: number | string | null,
  ordenCompraId?: number | string | null
) {
  if (!listaXml || listaXml.length === 0) {
    return {
      success: false,
      error: "No se recibieron facturas de inventario para procesar.",
      resumen: { total: 0, exitosos: 0, fallidos: 0 },
      detalle: [],
    };
  }

  const empresaLoteId = await resolverEmpresaId(empresaId);
  if (!empresaLoteId) {
    return {
      success: false,
      error:
        "No se pudo determinar una empresa activa válida para el cargue masivo.",
      resumen: { total: listaXml.length, exitosos: 0, fallidos: listaXml.length },
      detalle: listaXml.map((item) => ({
        numeroFactura: item.numero_factura || "SIN_NUMERO",
        exito: false,
        error: "Empresa activa no válida.",
      })),
    };
  }

  const detalleResultados: ResultadoFacturaInventarioItem[] = [];
  let exitososCount = 0;
  let fallidosCount = 0;

  for (const itemXml of listaXml) {
    const numFactura = itemXml.numero_factura || "SIN_NUMERO";

    try {
      const res = await procesarFacturaInventarioXmlAdmin(
        itemXml,
        empresaLoteId,
        sucursalId,
        claseDocumentoId,
        itemXml.contenidoXml,
        itemXml.pdfUrl,
        fechaContabilidad,
        {
          retencion_renta_id: itemXml.retencion_renta_id,
          retencion_iva_id: itemXml.retencion_iva_id,
          retencion_ica_id: itemXml.retencion_ica_id,
        },
        itemXml.items,
        bodegaId ?? itemXml.bodega_id,
        ordenCompraId ?? itemXml.orden_compra_id
      );

      if (res.success) {
        exitososCount++;
        detalleResultados.push({
          numeroFactura: numFactura,
          exito: true,
          facturaId: res.data?.facturaId,
          actualizoInventario: res.data?.actualizoInventario,
          error: null,
        });
      } else {
        fallidosCount++;
        detalleResultados.push({
          numeroFactura: numFactura,
          exito: false,
          error: res.error,
        });
      }
    } catch (err: unknown) {
      fallidosCount++;
      const mensaje =
        err instanceof Error
          ? err.message
          : "Error desconocido durante la ejecución.";
      detalleResultados.push({
        numeroFactura: numFactura,
        exito: false,
        error: mensaje,
      });
    }
  }

  return {
    success: exitososCount > 0,
    resumen: {
      total: listaXml.length,
      exitosos: exitososCount,
      fallidos: fallidosCount,
    },
    detalle: detalleResultados,
  };
}