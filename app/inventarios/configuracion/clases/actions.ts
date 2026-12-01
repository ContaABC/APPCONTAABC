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

export interface ClaseArticuloRegistro {
  id: number;
  empresa_id: number;
  codigo: string;
  nombre: string;
  grupo_nombre: string | null;
  tipo_uso: string;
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

export async function cargarCatalogosClases(usuarioId: string | null) {
  const supabase = getDb();

  let perfil: any = null;
  let permisos: any[] = [];

  if (usuarioId) {
    const [{ data: perfilData }, { data: permisosData }] = await Promise.all([
      supabase
        .from("usuarios_perfiles")
        .select("id, nombres, apellidos, email, tipo_usuario, empresa_activa, sucursal_activa")
        .eq("id", usuarioId)
        .single(),
      supabase
        .from("usuario_permisos_tx")
        .select("empresa_id, sucursal_id")
        .eq("usuario_id", usuarioId),
    ]);
    perfil = perfilData;
    permisos = permisosData || [];
  }

  let permitidasRaw: any[] = [];
  try {
    const resEmp = await getEmpresasPermitidas(usuarioId);
    permitidasRaw = Array.isArray(resEmp) ? resEmp : [];
  } catch {
    permitidasRaw = [];
  }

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

  let empresaActivaBD: string | null = null;
  try {
    const valBD = await getEmpresaActivaUsuario(usuarioId);
    if (valBD !== null && valBD !== undefined && String(valBD).trim() !== "") {
      empresaActivaBD = String(valBD).trim();
    }
  } catch {
    empresaActivaBD = perfil?.empresa_activa ? String(perfil.empresa_activa) : null;
  }

  return {
    perfil,
    empresas,
    sucursales,
    empresaActivaBD,
  };
}

export async function listarClasesArticulos(empresaId: number) {
  const supabase = getDb();

  const { data, error } = await supabase
    .from("clases_articulos")
    .select("*")
    .eq("empresa_id", empresaId)
    .order("codigo", { ascending: true });

  if (error) {
    return {
      ok: false,
      error: error.message,
      clases: [] as ClaseArticuloRegistro[],
    };
  }

  const clases: ClaseArticuloRegistro[] = (data || []).map((row: any) => ({
    ...row,
    id: Number(row.id),
    empresa_id: Number(row.empresa_id),
    tipo_uso: row.tipo_uso || "AMBOS",
    activo: row.activo !== false,
  }));

  return { ok: true, clases };
}

export async function guardarClaseArticulo(payload: {
  id?: number | null;
  empresa_id: number;
  codigo: string;
  nombre: string;
  grupo_nombre: string;
  tipo_uso: string;
  usuario_id: string;
}) {
  const supabase = getDb();

  const codigoLimpio = payload.codigo.trim().toUpperCase();
  const nombreLimpio = payload.nombre.trim();
  const grupoLimpio = payload.grupo_nombre.trim() || nombreLimpio;

  if (!payload.empresa_id) {
    return { ok: false, error: "Seleccione una empresa." };
  }
  if (!codigoLimpio || !nombreLimpio) {
    return { ok: false, error: "El código y el nombre de la clase son obligatorios." };
  }
  if (!payload.usuario_id) {
    return { ok: false, error: "No se identificó el usuario activo." };
  }

  if (payload.id) {
    const { data, error } = await supabase
      .from("clases_articulos")
      .update({
        empresa_id: payload.empresa_id,
        codigo: codigoLimpio,
        nombre: nombreLimpio,
        grupo_nombre: grupoLimpio,
        tipo_uso: payload.tipo_uso,
        updated_at: new Date().toISOString(),
      })
      .eq("id", payload.id)
      .select()
      .single();

    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true, clase: data };
  }

  const { data, error } = await supabase
    .from("clases_articulos")
    .insert({
      empresa_id: payload.empresa_id,
      codigo: codigoLimpio,
      nombre: nombreLimpio,
      grupo_nombre: grupoLimpio,
      tipo_uso: payload.tipo_uso,
      activo: true,
      creado_por_user_id: payload.usuario_id,
    })
    .select()
    .single();

  if (error) {
    return { ok: false, error: error.message };
  }

  return { ok: true, clase: data };
}

export async function eliminarClaseArticulo(id: number) {
  const supabase = getDb();

  if (!id) {
    return { ok: false, error: "ID de clase no válido." };
  }

  const { error } = await supabase.from("clases_articulos").delete().eq("id", id);

  if (error) {
    return { ok: false, error: error.message };
  }

  return { ok: true };
}

export async function sincronizarContextoClases(params: {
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