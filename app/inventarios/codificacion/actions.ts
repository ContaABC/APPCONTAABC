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

export interface ClaseOption {
  id: number;
  codigo: string;
  nombre: string;
  grupo_nombre: string | null;
  tipo_uso: string;
}

export interface ParametroCodigoRegistro {
  id: number;
  empresa_id: number;
  clase_id: number | null;
  clase_codigo: string;
  nombre_clase: string;
  codigo_tipo: string;
  nombre_codigo: string;
  grupo_nombre: string | null;
  tipo_uso_sugerido: string;
  prefijo: string;
  separador: string;
  longitud_consecutivo: number;
  siguiente_consecutivo: number;
  incluir_clase_en_codigo: boolean;
  activo: boolean;
  creado_por_user_id: string | null;
}

export interface OpcionSelect {
  id: number;
  nombre: string;
  empresa_id?: number;
}

function esEstadoActivo(estado: unknown): boolean {
  if (estado === undefined || estado === null || String(estado).trim() === "") {
    return true;
  }
  const val = String(estado).trim().toLowerCase();
  return val === "activa" || val === "activo" || val === "true" || val === "1";
}

export async function cargarCatalogosCodificacion(usuarioId: string | null) {
  const supabase = getDb();

  const [perfilRes, permisosRes, permitidasRes, empActivaRes] = await Promise.all([
    usuarioId
      ? supabase
          .from("usuarios_perfiles")
          .select("id, nombres, apellidos, email, tipo_usuario, empresa_activa, sucursal_activa")
          .eq("id", usuarioId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    usuarioId
      ? supabase
          .from("usuario_permisos_tx")
          .select("empresa_id, sucursal_id")
          .eq("usuario_id", usuarioId)
      : Promise.resolve({ data: [] }),
    getEmpresasPermitidas(usuarioId).catch(() => []),
    getEmpresaActivaUsuario(usuarioId).catch(() => null),
  ]);

  const perfil: any = perfilRes?.data || null;
  const permisos: any[] = permisosRes?.data || [];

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

    const sucActivas = (sucRows || []).filter((s: any) => esEstadoActivo(s.estado));

    const mapaPermisosPorEmpresa = new Map<
      number,
      { accesoTotal: boolean; sucIds: Set<number> }
    >();

    for (const p of permisos) {
      const empId = Number(p.empresa_id);
      if (Number.isNaN(empId) || !empId) continue;

      if (!mapaPermisosPorEmpresa.has(empId)) {
        mapaPermisosPorEmpresa.set(empId, {
          accesoTotal: false,
          sucIds: new Set<number>(),
        });
      }

      const entry = mapaPermisosPorEmpresa.get(empId)!;
      if (p.sucursal_id === null || p.sucursal_id === undefined || p.sucursal_id === "") {
        entry.accesoTotal = true;
      } else {
        const sucNum = Number(p.sucursal_id);
        if (!Number.isNaN(sucNum) && sucNum > 0) {
          entry.sucIds.add(sucNum);
        }
      }
    }

    sucursales = sucActivas
      .filter((s: any) => {
        const empId = Number(s.empresa_id);
        const regla = mapaPermisosPorEmpresa.get(empId);
        if (!regla) {
          if (perfil?.sucursal_activa && Number(perfil.empresa_activa) === empId) {
            return Number(s.id) === Number(perfil.sucursal_activa);
          }
          return true;
        }
        if (regla.accesoTotal) return true;
        return regla.sucIds.has(Number(s.id));
      })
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

export async function listarClasesParaCodificacion(empresaId: number) {
  const supabase = getDb();

  const { data, error } = await supabase
    .from("clases_articulos")
    .select("id, codigo, nombre, grupo_nombre, tipo_uso, activo")
    .eq("empresa_id", empresaId)
    .order("codigo", { ascending: true });

  if (error) {
    return { ok: false, error: error.message, clases: [] as ClaseOption[] };
  }

  const clases: ClaseOption[] = (data || [])
    .filter((c: any) => esEstadoActivo(c.activo))
    .map((c: any) => ({
      id: Number(c.id),
      codigo: String(c.codigo || "").toUpperCase(),
      nombre: String(c.nombre || ""),
      grupo_nombre: c.grupo_nombre || null,
      tipo_uso: c.tipo_uso || "AMBOS",
    }));

  return { ok: true, clases };
}

export async function listarParametrosCodigos(empresaId: number) {
  const supabase = getDb();

  const { data, error } = await supabase
    .from("parametros_codigos_articulos")
    .select("*")
    .eq("empresa_id", empresaId)
    .order("clase_codigo", { ascending: true })
    .order("codigo_tipo", { ascending: true });

  if (error) {
    return {
      ok: false,
      error: error.message,
      parametros: [] as ParametroCodigoRegistro[],
    };
  }

  const parametros: ParametroCodigoRegistro[] = (data || []).map((row: any) => ({
    ...row,
    id: Number(row.id),
    empresa_id: Number(row.empresa_id),
    clase_id: row.clase_id ? Number(row.clase_id) : null,
    clase_codigo: String(row.clase_codigo || "").toUpperCase(),
    nombre_clase: String(row.nombre_clase || ""),
    codigo_tipo: String(row.codigo_tipo || row.prefijo || "").toUpperCase(),
    nombre_codigo: String(row.nombre_codigo || row.nombre_clase || ""),
    longitud_consecutivo: Number(row.longitud_consecutivo || 6),
    siguiente_consecutivo: Number(row.siguiente_consecutivo || 1),
    tipo_uso_sugerido: row.tipo_uso_sugerido || "AMBOS",
    incluir_clase_en_codigo: Boolean(row.incluir_clase_en_codigo),
    activo: row.activo !== false,
  }));

  return { ok: true, parametros };
}

export async function guardarParametroCodigo(payload: {
  id?: number | null;
  empresa_id: number;
  clase_id: number | null;
  clase_codigo: string;
  nombre_clase: string;
  codigo_tipo: string;
  nombre_codigo: string;
  grupo_nombre: string;
  tipo_uso_sugerido: string;
  prefijo: string;
  separador: string;
  longitud_consecutivo: number;
  incluir_clase_en_codigo: boolean;
  usuario_id: string;
}) {
  const supabase = getDb();

  const claseLimpia = payload.clase_codigo.trim().toUpperCase();
  const nombreClaseLimpio = payload.nombre_clase.trim();
  const codigoTipoLimpio = payload.codigo_tipo.trim().toUpperCase();
  const nombreCodigoLimpio = payload.nombre_codigo.trim();
  const grupoLimpio = payload.grupo_nombre.trim() || nombreClaseLimpio;
  const prefijoLimpio = `${claseLimpia}${payload.separador ?? "-"}${codigoTipoLimpio}`;
  const longitudNum = Math.max(1, Math.min(12, Number(payload.longitud_consecutivo || 6)));

  if (!payload.empresa_id) {
    return { ok: false, error: "Seleccione una empresa." };
  }
  if (!claseLimpia || !nombreClaseLimpio) {
    return { ok: false, error: "Seleccione un Cód. Clase válido." };
  }
  if (!codigoTipoLimpio || !nombreCodigoLimpio) {
    return {
      ok: false,
      error: "El código y el nombre del tipo de código (ej. RES - Resma de Hojas) son obligatorios.",
    };
  }
  if (!payload.usuario_id) {
    return { ok: false, error: "No se identificó el usuario activo." };
  }

  if (payload.id) {
    const { data, error } = await supabase
      .from("parametros_codigos_articulos")
      .update({
        empresa_id: payload.empresa_id,
        clase_id: payload.clase_id,
        clase_codigo: claseLimpia,
        nombre_clase: nombreClaseLimpio,
        codigo_tipo: codigoTipoLimpio,
        nombre_codigo: nombreCodigoLimpio,
        grupo_nombre: grupoLimpio,
        tipo_uso_sugerido: payload.tipo_uso_sugerido,
        prefijo: prefijoLimpio,
        separador: payload.separador ?? "-",
        longitud_consecutivo: longitudNum,
        incluir_clase_en_codigo: payload.incluir_clase_en_codigo,
        updated_at: new Date().toISOString(),
      })
      .eq("id", payload.id)
      .select()
      .single();

    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true, parametro: data };
  }

  const { data: existentes } = await supabase
    .from("parametros_codigos_articulos")
    .select("siguiente_consecutivo")
    .eq("empresa_id", payload.empresa_id)
    .eq("clase_codigo", claseLimpia)
    .eq("codigo_tipo", codigoTipoLimpio)
    .order("siguiente_consecutivo", { ascending: false })
    .limit(1);

  const siguienteCalculado =
    existentes && existentes.length > 0
      ? Math.max(1, Number(existentes[0].siguiente_consecutivo || 1))
      : 1;

  const { data, error } = await supabase
    .from("parametros_codigos_articulos")
    .insert({
      empresa_id: payload.empresa_id,
      clase_id: payload.clase_id,
      clase_codigo: claseLimpia,
      nombre_clase: nombreClaseLimpio,
      codigo_tipo: codigoTipoLimpio,
      nombre_codigo: nombreCodigoLimpio,
      grupo_nombre: grupoLimpio,
      tipo_uso_sugerido: payload.tipo_uso_sugerido,
      prefijo: prefijoLimpio,
      separador: payload.separador ?? "-",
      longitud_consecutivo: longitudNum,
      siguiente_consecutivo: siguienteCalculado,
      incluir_clase_en_codigo: payload.incluir_clase_en_codigo,
      activo: true,
      creado_por_user_id: payload.usuario_id,
    })
    .select()
    .single();

  if (error) {
    return { ok: false, error: error.message };
  }

  return { ok: true, parametro: data };
}

export async function eliminarParametroCodigo(id: number) {
  const supabase = getDb();

  if (!id) {
    return { ok: false, error: "ID de parámetro no válido." };
  }

  const { error } = await supabase
    .from("parametros_codigos_articulos")
    .delete()
    .eq("id", id);

  if (error) {
    return { ok: false, error: error.message };
  }

  return { ok: true };
}

export async function sincronizarContextoCodificacion(params: {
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

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}