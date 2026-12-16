"use server";

import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";

function getSupabaseAdmin() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Faltan las variables de entorno de Supabase.");
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function resolverEmpresaId(
  empresaId?: number | string | null
): Promise<number> {
  if (
    empresaId !== undefined &&
    empresaId !== null &&
    String(empresaId).trim() !== ""
  ) {
    const n = Number(empresaId);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const cookieStore = await cookies();
  const idCookie =
    cookieStore.get("empresa_activa")?.value ||
    cookieStore.get("empresa_id")?.value;
  const nCookie = Number(idCookie || 0);
  return Number.isFinite(nCookie) && nCookie > 0 ? nCookie : 0;
}

function normalizarId(id: string | number): number | string {
  const str = String(id).trim();
  return /^\d+$/.test(str) ? Number(str) : str;
}

function normalizarEstado(
  activo?: boolean,
  estado?: string
): "Activa" | "Inactiva" {
  if (estado) {
    const e = estado.trim().toLowerCase();
    if (e === "inactiva" || e === "inactivo" || e === "false" || e === "0") {
      return "Inactiva";
    }
    return "Activa";
  }
  if (activo === false) return "Inactiva";
  return "Activa";
}

async function sincronizarConsecutivo(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  params: {
    empresaId: number;
    claseDocumentoId: number | string;
    prefijo: string;
  }
) {
  const { empresaId, claseDocumentoId, prefijo } = params;
  const idDoc = normalizarId(claseDocumentoId);

  const { data: existente, error: errBusca } = await supabase
    .from("consecutivos")
    .select("id")
    .eq("empresa_id", empresaId)
    .eq("clase_documento_id", idDoc)
    .maybeSingle();

  if (errBusca) {
    throw new Error(`Error consultando consecutivos: ${errBusca.message}`);
  }

  if (existente?.id) {
    const { error: errUpd } = await supabase
      .from("consecutivos")
      .update({
        prefijo,
        actualizado_en: new Date().toISOString(),
      })
      .eq("id", existente.id)
      .eq("empresa_id", empresaId);

    if (errUpd) {
      throw new Error(
        `Clase guardada, pero falló al actualizar consecutivos: ${errUpd.message}`
      );
    }
    return;
  }

  const { error: errIns } = await supabase.from("consecutivos").insert([
    {
      empresa_id: empresaId,
      clase_documento_id: idDoc,
      prefijo,
      ultimo_numero: 0,
      longitud_numero: 6,
    },
  ]);

  if (errIns && errIns.code !== "23505") {
    throw new Error(
      `Clase guardada, pero falló al insertar en consecutivos: ${errIns.message}`
    );
  }
}

export async function obtenerClasesDocumentoServer(empresaId?: string | number) {
  try {
    const supabase = getSupabaseAdmin();
    const empIdNum = await resolverEmpresaId(empresaId);

    if (!empIdNum) {
      return { success: false, data: [], error: "Empresa no especificada." };
    }

    const { data, error } = await supabase
      .from("clases_documento")
      .select("*")
      .eq("empresa_id", empIdNum)
      .order("codigo_clase", { ascending: true });

    if (error) throw error;

    return { success: true, data: data || [], error: null };
  } catch (err: any) {
    return {
      success: false,
      data: [],
      error: err.message || "Error al obtener clases de documento.",
    };
  }
}

export async function guardarClaseDocumentoServer(payload: {
  id?: string | number | null;
  empresaId?: string | number;
  codigo_clase: string;
  nombre_clase: string;
  descripcion?: string;
  afecta_caja_bancos?: boolean;
  activo?: boolean;
  estado?: string;
}) {
  try {
    const supabase = getSupabaseAdmin();
    const empIdNum = await resolverEmpresaId(payload.empresaId);

    if (!empIdNum) {
      return { success: false, error: "Empresa no especificada." };
    }

    const codigoLimpio = payload.codigo_clase?.trim().toUpperCase();
    const nombreLimpio = payload.nombre_clase?.trim();

    if (!codigoLimpio || !nombreLimpio) {
      return {
        success: false,
        error: "El código y el nombre de la clase son obligatorios.",
      };
    }

    const estadoNormalizado = normalizarEstado(payload.activo, payload.estado);
    const afectaCaja = Boolean(payload.afecta_caja_bancos);

    const registro: Record<string, any> = {
      empresa_id: empIdNum,
      codigo_clase: codigoLimpio,
      nombre_clase: nombreLimpio,
      descripcion: payload.descripcion?.trim() || null,
      afecta_caja_bancos: afectaCaja,
      estado: estadoNormalizado,
    };

    const tieneId =
      payload.id !== undefined &&
      payload.id !== null &&
      String(payload.id).trim() !== "";

    if (tieneId) {
      const idFiltro = normalizarId(payload.id!);

      let { data, error } = await supabase
        .from("clases_documento")
        .update(registro)
        .eq("id", idFiltro)
        .eq("empresa_id", empIdNum)
        .select()
        .maybeSingle();

      // Respaldo si falta alguna columna opcional en `clases_documento`
      if (error && error.code === "42703") {
        const candidato: Record<string, any> = { ...registro };
        if (/afecta_caja_bancos/i.test(error.message || "")) {
          delete candidato.afecta_caja_bancos;
        }
        if (/estado/i.test(error.message || "")) {
          delete candidato.estado;
          candidato.activo = estadoNormalizado === "Activa";
        }
        const retry = await supabase
          .from("clases_documento")
          .update(candidato)
          .eq("id", idFiltro)
          .eq("empresa_id", empIdNum)
          .select()
          .maybeSingle();
        data = retry.data;
        error = retry.error;
      }

      if (error) throw error;
      if (!data) {
        return {
          success: false,
          error:
            "No se encontró la clase de documento a actualizar para la empresa seleccionada.",
        };
      }

      await sincronizarConsecutivo(supabase, {
        empresaId: empIdNum,
        claseDocumentoId: data.id,
        prefijo: codigoLimpio,
      });

      return {
        success: true,
        data,
        mensaje: "Clase de documento actualizada y consecutivo sincronizado.",
      };
    } else {
      let { data, error } = await supabase
        .from("clases_documento")
        .insert([registro])
        .select()
        .single();

      // Respaldo si falta alguna columna opcional en `clases_documento`
      if (error && error.code === "42703") {
        const candidato: Record<string, any> = { ...registro };
        if (/afecta_caja_bancos/i.test(error.message || "")) {
          delete candidato.afecta_caja_bancos;
        }
        if (/estado/i.test(error.message || "")) {
          delete candidato.estado;
          candidato.activo = estadoNormalizado === "Activa";
        }
        const retry = await supabase
          .from("clases_documento")
          .insert([candidato])
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (error) throw error;

      await sincronizarConsecutivo(supabase, {
        empresaId: empIdNum,
        claseDocumentoId: data.id,
        prefijo: codigoLimpio,
      });

      return {
        success: true,
        data,
        mensaje:
          "Clase de documento creada y registrada en consecutivos correctamente.",
      };
    }
  } catch (err: any) {
    return {
      success: false,
      error: err.message || "Error al guardar la clase de documento.",
    };
  }
}

export async function eliminarClaseDocumentoServer(
  id: string | number,
  empresaId?: string | number
) {
  try {
    const supabase = getSupabaseAdmin();
    const empIdNum = await resolverEmpresaId(empresaId);

    if (id === undefined || id === null || String(id).trim() === "") {
      return { success: false, error: "ID de clase no especificado." };
    }

    const idFiltro = normalizarId(id);

    // 1. Verificar si la clase existe antes de intentar eliminar
    let checkQuery = supabase
      .from("clases_documento")
      .select("id, codigo_clase, nombre_clase, empresa_id")
      .eq("id", idFiltro);
    if (empIdNum) {
      checkQuery = checkQuery.eq("empresa_id", empIdNum);
    }

    const { data: existente, error: checkError } = await checkQuery.maybeSingle();
    if (checkError) throw checkError;

    if (!existente) {
      return {
        success: false,
        error: `No se encontró la clase de documento con ID ${idFiltro} para la empresa activa (${empIdNum || "sin filtro"}).`,
      };
    }

    // 2. Eliminar consecutivo asociado si no tiene números emitidos (0 o null)
    let delCons = supabase
      .from("consecutivos")
      .delete()
      .eq("clase_documento_id", idFiltro)
      .or("ultimo_numero.is.null,ultimo_numero.lte.0");
    if (empIdNum) {
      delCons = delCons.eq("empresa_id", empIdNum);
    }
    const { error: consError } = await delCons;
    if (consError && consError.code !== "23503") {
      throw consError;
    }

    // 3. Intentar eliminar la clase de documento
    let query = supabase
      .from("clases_documento")
      .delete()
      .eq("id", idFiltro);
    if (empIdNum) {
      query = query.eq("empresa_id", empIdNum);
    }

    const { data: eliminados, error } = await query.select("id");
    if (error) {
      if (error.code === "23503") {
        return {
          success: false,
          error: `No se puede eliminar la clase (${existente.codigo_clase}) porque tiene registros o consecutivos relacionados en uso.`,
        };
      }
      throw error;
    }

    if (!eliminados || eliminados.length === 0) {
      return {
        success: false,
        error: `La clase ${existente.codigo_clase} (ID ${existente.id}) existe en la tabla, pero el borrado fue omitido en base de datos (revisa si existe un trigger BEFORE DELETE en clases_documento que retorne NULL o bloquee la eliminación).`,
      };
    }

    return {
      success: true,
      mensaje: "Clase de documento eliminada correctamente.",
    };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || "Error al eliminar la clase de documento.",
    };
  }
}