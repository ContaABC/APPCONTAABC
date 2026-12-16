"use server";

import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "";

const supabase = createClient(supabaseUrl, supabaseKey);

async function obtenerEmpresaIdActiva(
  empresaIdParam?: string | null
): Promise<string | null> {
  if (empresaIdParam) return String(empresaIdParam);
  const cookieStore = await cookies();
  return (
    cookieStore.get("empresa_activa")?.value ||
    cookieStore.get("empresa_id")?.value ||
    null
  );
}

function normalizarLimiteDeuda(val: any, esCliente: boolean): number | null {
  if (!esCliente) return null;
  if (val === undefined || val === null || String(val).trim() === "") {
    return null;
  }
  const limpio = String(val).replace(/[^\d.-]/g, "");
  const num = Number(limpio);
  if (!Number.isFinite(num) || num < 0) return null;
  return Number(num.toFixed(2));
}

export async function obtenerBancosNacionalesAction() {
  try {
    const { data, error } = await supabase
      .from("bancos_nacionales")
      .select("id, codigo, nombre")
      .order("nombre", { ascending: true });

    if (error) {
      return { exito: false, bancos: [], mensaje: error.message };
    }

    return { exito: true, bancos: data || [] };
  } catch (error: any) {
    return {
      exito: false,
      bancos: [],
      mensaje: error?.message || "Error al consultar bancos nacionales.",
    };
  }
}

export async function obtenerConceptosRetencionTerceroAction(params?: {
  empresaId?: string | number | null;
  anio?: number | string | null;
  codigoMunicipio?: string | null;
}) {
  try {
    const empId = await obtenerEmpresaIdActiva(
      params?.empresaId !== undefined && params?.empresaId !== null
        ? String(params.empresaId)
        : null
    );

    const anioSolicitado =
      params?.anio !== undefined &&
      params?.anio !== null &&
      String(params.anio).trim() !== ""
        ? Number(params.anio)
        : new Date().getFullYear();

    let query = supabase.from("conceptos_retencion").select("*");
    if (empId) {
      query = query.eq("empresa_id", Number(empId));
    }

    const { data, error } = await query.order("concepto", { ascending: true });
    if (error) {
      return {
        exito: false,
        retenciones: [],
        aniosDisponibles: [],
        mensaje: error.message,
      };
    }

    const todos = (data || []).filter((r: any) => r.activo !== false);
    const aniosDisponibles = Array.from(
      new Set(
        todos
          .map((r: any) => Number(r.anio))
          .filter((a: number) => Number.isFinite(a) && a > 0)
      )
    ).sort((a, b) => b - a);

    let filtrados = todos.filter((r: any) => Number(r.anio) === anioSolicitado);

    let anioAplicado = anioSolicitado;
    if (filtrados.length === 0 && aniosDisponibles.length > 0) {
      anioAplicado = aniosDisponibles[0];
      filtrados = todos.filter((r: any) => Number(r.anio) === anioAplicado);
    }

    const normalizadas = filtrados.map((r: any) => {
      const tipoRaw = String(r.tipo_retencion || "").toUpperCase().trim();
      let tipoNormalizado = tipoRaw;
      if (tipoRaw.includes("RENTA") || tipoRaw.includes("FUENTE")) {
        tipoNormalizado = "RENTA";
      } else if (tipoRaw.includes("IVA") || tipoRaw.includes("RETEIVA")) {
        tipoNormalizado = "IVA";
      } else if (tipoRaw.includes("ICA") || tipoRaw.includes("RETEICA")) {
        tipoNormalizado = "ICA";
      }

      const tarifaStr =
        r.tarifa !== null && r.tarifa !== undefined ? `${r.tarifa}%` : "";
      const muniStr = r.codigo_municipio ? ` [${r.codigo_municipio}]` : "";
      const etiqueta = `${r.concepto || `Concepto #${r.id}`}${
        tarifaStr ? ` (${tarifaStr})` : ""
      }${muniStr}`;

      return {
        ...r,
        tipo_normalizado: tipoNormalizado,
        etiqueta,
      };
    });

    return {
      exito: true,
      retenciones: normalizadas,
      anioAplicado,
      aniosDisponibles,
    };
  } catch (error: any) {
    return {
      exito: false,
      retenciones: [],
      aniosDisponibles: [],
      mensaje: error?.message || "Error al consultar conceptos de retención.",
    };
  }
}

export async function obtenerTercerosAction({
  empresaId,
  id,
  numeroIdentificacion,
}: {
  empresaId?: string;
  id?: string | number;
  numeroIdentificacion?: string;
} = {}) {
  try {
    const activeEmpresaId = await obtenerEmpresaIdActiva(empresaId);

    if (!activeEmpresaId) {
      return {
        exito: false,
        mensaje:
          "El parámetro empresa_id es requerido o no hay sesión activa.",
      };
    }

    if (id) {
      const { data, error } = await supabase
        .from("terceros")
        .select("*")
        .eq("id", id)
        .eq("empresa_id", activeEmpresaId)
        .single();

      if (error || !data) {
        return { existe: false, tercero: null };
      }
      return { existe: true, tercero: data };
    }

    if (numeroIdentificacion) {
      const { data, error } = await supabase
        .from("terceros")
        .select("*")
        .eq("empresa_id", activeEmpresaId)
        .eq("numero_identificacion", numeroIdentificacion)
        .maybeSingle();

      if (error) {
        return {
          exito: false,
          mensaje: "Error al consultar la base de datos.",
          error: error.message,
        };
      }

      if (data) {
        return { existe: true, tercero: data, data };
      } else {
        return { existe: false, tercero: null };
      }
    }

    const { data, error } = await supabase
      .from("terceros")
      .select("*")
      .eq("empresa_id", activeEmpresaId)
      .order("razon_social", { ascending: true });

    if (error) {
      return {
        exito: false,
        mensaje: "Error al obtener terceros.",
        error: error.message,
      };
    }

    return { exito: true, terceros: data };
  } catch (error: any) {
    return {
      exito: false,
      mensaje: "Error interno del servidor.",
      error: error.message,
    };
  }
}

export async function crearTerceroAction(formDataOLista: any) {
  try {
    const cookieStore = await cookies();
    const cookieEmpresaActiva = cookieStore.get("empresa_activa")?.value;

    if (Array.isArray(formDataOLista)) {
      if (formDataOLista.length === 0) {
        return {
          exito: false,
          mensaje: "El listado masivo no contiene registros válidos.",
        };
      }

      const payloadMasivo = formDataOLista.map((item) => {
        const { es_contratista, ...resto } = item;
        const esCli = !!resto.es_cliente;
        return {
          ...resto,
          empresa_id: resto.empresa_id || cookieEmpresaActiva,
          es_arrendador:
            item.es_arrendador !== undefined
              ? !!item.es_arrendador
              : !!es_contratista,
          limite_deuda: normalizarLimiteDeuda(
            resto.limite_deuda ?? resto.monto_deuda,
            esCli
          ),
          banco_id: resto.banco_id ? Number(resto.banco_id) : null,
          numero_cuenta_pago: resto.numero_cuenta_pago
            ? String(resto.numero_cuenta_pago).trim()
            : null,
        };
      });

      const { data, error } = await supabase
        .from("terceros")
        .upsert(payloadMasivo, {
          onConflict: "empresa_id, numero_identificacion",
        })
        .select();

      if (error) {
        console.error("Error Supabase POST Masivo:", error);
        return {
          exito: false,
          mensaje: "Error al procesar la carga masiva.",
          error: error.message,
        };
      }

      return {
        exito: true,
        mensaje: `Se procesaron correctamente ${
          data ? data.length : formDataOLista.length
        } registros.`,
        creados: data ? data.length : formDataOLista.length,
        terceros: data,
      };
    }

    let {
      empresa_id,
      tipo_documento,
      numero_identificacion,
      dv,
      razon_social,
      nombre_comercial,
      primer_nombre,
      segundo_nombre,
      primer_apellido,
      segundo_apellido,
      email,
      telefono,
      direccion,
      codigo_dane,
      ciudad,
      departamento_estado,
      regimen_fiscal,
      responsabilidad_tributaria,
      codigo_ciiu,
      codigo_ciiu_2,
      codigo_ciiu_3,
      codigo_ciiu_4,
      retencion_renta_id,
      retencion_iva_id,
      retencion_ica_id,
      es_cliente,
      es_proveedor,
      es_empleado,
      es_contratista,
      es_arrendador,
      limite_deuda,
      monto_deuda,
      banco_id,
      numero_cuenta_pago,
      estado,
    } = formDataOLista;

    empresa_id = empresa_id || cookieEmpresaActiva;

    if (!empresa_id || !numero_identificacion || !razon_social) {
      return {
        exito: false,
        mensaje:
          "Empresa (o sesión activa), número de identificación y razón social son obligatorios.",
      };
    }

    const { data: existente } = await supabase
      .from("terceros")
      .select("id")
      .eq("empresa_id", empresa_id)
      .eq("numero_identificacion", numero_identificacion)
      .maybeSingle();

    if (existente) {
      return {
        exito: false,
        mensaje:
          "Ya existe un tercero registrado con esta identificación en la empresa.",
      };
    }

    const esCliBool = !!es_cliente;
    const limiteNormalizado = normalizarLimiteDeuda(
      limite_deuda !== undefined ? limite_deuda : monto_deuda,
      esCliBool
    );

    const payloadInsercion: Record<string, any> = {
      empresa_id,
      tipo_documento,
      numero_identificacion,
      dv: dv || null,
      razon_social,
      nombre_comercial: nombre_comercial || null,
      primer_nombre: primer_nombre || null,
      segundo_nombre: segundo_nombre || null,
      primer_apellido: primer_apellido || null,
      segundo_apellido: segundo_apellido || null,
      email: email || null,
      telefono: telefono || null,
      direccion: direccion || null,
      codigo_dane: codigo_dane || "68001",
      ciudad: ciudad || "Bucaramanga",
      departamento_estado: departamento_estado || "Santander",
      regimen_fiscal: regimen_fiscal || "48",
      responsabilidad_tributaria: responsabilidad_tributaria || "R-99-PN",
      codigo_ciiu: codigo_ciiu || null,
      codigo_ciiu_2: codigo_ciiu_2 || null,
      codigo_ciiu_3: codigo_ciiu_3 || null,
      codigo_ciiu_4: codigo_ciiu_4 || null,
      retencion_renta_id: retencion_renta_id
        ? Number(retencion_renta_id)
        : null,
      retencion_iva_id: retencion_iva_id ? Number(retencion_iva_id) : null,
      retencion_ica_id: retencion_ica_id ? Number(retencion_ica_id) : null,
      es_cliente: esCliBool,
      es_proveedor: !!es_proveedor,
      es_empleado: !!es_empleado,
      es_arrendador:
        es_arrendador !== undefined ? !!es_arrendador : !!es_contratista,
      limite_deuda: limiteNormalizado,
      banco_id: banco_id ? Number(banco_id) : null,
      numero_cuenta_pago: numero_cuenta_pago
        ? String(numero_cuenta_pago).trim()
        : null,
      estado: estado || "ACTIVO",
    };

    const { data, error } = await supabase
      .from("terceros")
      .insert([payloadInsercion])
      .select()
      .single();

    if (error) {
      console.error("Error Supabase POST Terceros:", error);
      return {
        exito: false,
        mensaje: "Error al insertar el tercero.",
        error: error.message,
      };
    }

    return {
      exito: true,
      mensaje: "Tercero creado exitosamente.",
      tercero: data,
    };
  } catch (error: any) {
    console.error("Error Servidor POST Terceros:", error);
    return {
      exito: false,
      mensaje: "Error interno del servidor al crear.",
      error: error.message,
    };
  }
}

export async function actualizarTerceroAction(formData: any) {
  try {
    const cookieStore = await cookies();
    const cookieEmpresaActiva = cookieStore.get("empresa_activa")?.value;
    const { id, created_at, updated_at, es_contratista, ...datosRecibidos } =
      formData;

    if (!id) {
      return {
        exito: false,
        mensaje: "El ID del tercero es obligatorio para actualizar.",
      };
    }

    const payloadActualizacion: Record<string, any> = {};

    const camposPermitidos = [
      "empresa_id",
      "tipo_documento",
      "numero_identificacion",
      "dv",
      "razon_social",
      "nombre_comercial",
      "primer_nombre",
      "segundo_nombre",
      "primer_apellido",
      "segundo_apellido",
      "email",
      "telefono",
      "direccion",
      "codigo_dane",
      "ciudad",
      "departamento_estado",
      "regimen_fiscal",
      "responsabilidad_tributaria",
      "codigo_ciiu",
      "codigo_ciiu_2",
      "codigo_ciiu_3",
      "codigo_ciiu_4",
      "retencion_renta_id",
      "retencion_iva_id",
      "retencion_ica_id",
      "es_cliente",
      "es_proveedor",
      "es_empleado",
      "es_arrendador",
      "limite_deuda",
      "banco_id",
      "numero_cuenta_pago",
      "estado",
    ];

    camposPermitidos.forEach((campo) => {
      if (datosRecibidos[campo] !== undefined) {
        if (
          [
            "retencion_renta_id",
            "retencion_iva_id",
            "retencion_ica_id",
            "banco_id",
          ].includes(campo)
        ) {
          payloadActualizacion[campo] = datosRecibidos[campo]
            ? Number(datosRecibidos[campo])
            : null;
        } else if (campo === "numero_cuenta_pago") {
          payloadActualizacion[campo] = datosRecibidos[campo]
            ? String(datosRecibidos[campo]).trim()
            : null;
        } else {
          payloadActualizacion[campo] = datosRecibidos[campo];
        }
      }
    });

    if (!payloadActualizacion.empresa_id && cookieEmpresaActiva) {
      payloadActualizacion.empresa_id = cookieEmpresaActiva;
    }

    if (
      es_contratista !== undefined &&
      payloadActualizacion.es_arrendador === undefined
    ) {
      payloadActualizacion.es_arrendador = !!es_contratista;
    }

    if (
      payloadActualizacion.es_cliente !== undefined ||
      payloadActualizacion.limite_deuda !== undefined ||
      datosRecibidos.monto_deuda !== undefined
    ) {
      const esCli =
        payloadActualizacion.es_cliente !== undefined
          ? !!payloadActualizacion.es_cliente
          : true;
      const valorBruto =
        payloadActualizacion.limite_deuda !== undefined
          ? payloadActualizacion.limite_deuda
          : datosRecibidos.monto_deuda;
      payloadActualizacion.limite_deuda = normalizarLimiteDeuda(
        valorBruto,
        esCli
      );
    }

    const { data, error } = await supabase
      .from("terceros")
      .update(payloadActualizacion)
      .eq("id", id)
      .select()
      .single();

    if (error) {
      console.error("Error Supabase PUT Terceros:", error);
      return {
        exito: false,
        mensaje: `Error al actualizar el tercero: ${error.message}`,
        error: error.message,
      };
    }

    return {
      exito: true,
      mensaje: "Tercero actualizado correctamente.",
      data,
      tercero: data,
    };
  } catch (error: any) {
    console.error("Error Servidor PUT Terceros:", error);
    return {
      exito: false,
      mensaje: "Error interno del servidor al actualizar.",
      error: error.message,
    };
  }
}

export async function eliminarTerceroAction(id: string | number) {
  try {
    if (!id) {
      return {
        exito: false,
        mensaje: "El ID del tercero es requerido para la eliminación.",
      };
    }

    const { count: movimientosCount, error: errorMovs } = await supabase
      .from("movimientos_contables")
      .select("id", { count: "exact", head: true })
      .eq("tercero_id", id);

    if (!errorMovs && movimientosCount && movimientosCount > 0) {
      const { data: terceroInactivado, error: errorInactivar } = await supabase
        .from("terceros")
        .update({ estado: "INACTIVO" })
        .eq("id", id)
        .select()
        .single();

      if (errorInactivar) {
        console.error("Error al inactivar tercero:", errorInactivar);
      }

      return {
        exito: false,
        tieneMovimientos: true,
        mensaje:
          "No se puede eliminar el tercero porque posee registros o movimientos asociados. Su estado ha sido cambiado automáticamente a INACTIVO.",
        terceroActualizado: terceroInactivado,
      };
    }

    const { error: errorDelete } = await supabase
      .from("terceros")
      .delete()
      .eq("id", id);

    if (errorDelete) {
      console.error("Error Supabase DELETE Terceros:", errorDelete);
      return {
        exito: false,
        mensaje: "Error al eliminar el tercero de la base de datos.",
        error: errorDelete.message,
      };
    }

    return {
      exito: true,
      tieneMovimientos: false,
      mensaje: "Tercero eliminado correctamente.",
    };
  } catch (error: any) {
    console.error("Error Servidor DELETE Terceros:", error);
    return {
      exito: false,
      mensaje: "Error interno del servidor al eliminar.",
      error: error.message,
    };
  }
}