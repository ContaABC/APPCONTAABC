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

export interface BodegaRegistro {
  id: number;
  empresa_id: number;
  sucursal_id: number | null;
  sucursal_nombre?: string;
  codigo: string;
  nombre: string;
  tipo_bodega: string;
  estado: string;
  creado_por_user_id: string | null;
  created_at?: string;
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

export async function cargarCatalogosBodegas(usuarioId: string | null) {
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

    // Agrupar permisos de sucursales por empresa_id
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
          // Si no hay filas en usuario_permisos_tx para esa empresa, revisar si tiene sucursal_activa fija en perfil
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

export async function listarBodegas(empresaId: number, sucursalId?: number | null) {
  const supabase = getDb();

  let query = supabase
    .from("bodegas")
    .select("*")
    .eq("empresa_id", empresaId)
    .order("codigo", { ascending: true });

  if (sucursalId) {
    query = query.or(`sucursal_id.eq.${sucursalId},sucursal_id.is.null`);
  }

  const [{ data: bodegasRows, error }, { data: sucursalesRows }] = await Promise.all([
    query,
    supabase.from("sucursales").select("id, nombre, codigo_sucursal, ciudad").eq("empresa_id", empresaId),
  ]);

  if (error) {
    return { ok: false, error: error.message, bodegas: [] as BodegaRegistro[] };
  }

  const mapaSuc = new Map<number, string>();
  (sucursalesRows || []).forEach((s: any) => {
    const etiqueta =
      (s.codigo_sucursal ? `${s.codigo_sucursal} - ` : "") +
      (s.nombre || s.ciudad || `Sucursal #${s.id}`);
    mapaSuc.set(Number(s.id), etiqueta);
  });

  const bodegas: BodegaRegistro[] = (bodegasRows || []).map((b: any) => ({
    ...b,
    id: Number(b.id),
    empresa_id: Number(b.empresa_id),
    sucursal_id: b.sucursal_id ? Number(b.sucursal_id) : null,
    sucursal_nombre: b.sucursal_id
      ? mapaSuc.get(Number(b.sucursal_id)) || `Sucursal #${b.sucursal_id}`
      : "General",
  }));

  return { ok: true, bodegas };
}

export async function guardarBodega(payload: {
  id?: number | null;
  empresa_id: number;
  sucursal_id: number | null;
  codigo: string;
  nombre: string;
  tipo_bodega: string;
  estado: string;
  usuario_id: string;
}) {
  const supabase = getDb();

  const codigoLimpio = payload.codigo.trim().toUpperCase();
  const nombreLimpio = payload.nombre.trim();

  if (!payload.empresa_id) {
    return { ok: false, error: "Debe seleccionar una empresa." };
  }
  if (!codigoLimpio || !nombreLimpio) {
    return { ok: false, error: "El código y el nombre de la bodega son obligatorios." };
  }
  if (!payload.usuario_id) {
    return { ok: false, error: "No se identificó el usuario activo para registrar la bodega." };
  }

  if (payload.id) {
    const { data, error } = await supabase
      .from("bodegas")
      .update({
        empresa_id: payload.empresa_id,
        sucursal_id: payload.sucursal_id,
        codigo: codigoLimpio,
        nombre: nombreLimpio,
        tipo_bodega: payload.tipo_bodega,
        estado: payload.estado,
        updated_at: new Date().toISOString(),
      })
      .eq("id", payload.id)
      .select()
      .single();

    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true, bodega: data };
  }

  const { data, error } = await supabase
    .from("bodegas")
    .insert({
      empresa_id: payload.empresa_id,
      sucursal_id: payload.sucursal_id,
      codigo: codigoLimpio,
      nombre: nombreLimpio,
      tipo_bodega: payload.tipo_bodega,
      estado: "Activa",
      creado_por_user_id: payload.usuario_id,
    })
    .select()
    .single();

  if (error) {
    return { ok: false, error: error.message };
  }

  return { ok: true, bodega: data };
}

export async function eliminarBodega(id: number) {
  const supabase = getDb();

  if (!id) {
    return { ok: false, error: "ID de bodega no válido." };
  }

  const { error } = await supabase.from("bodegas").delete().eq("id", id);

  if (error) {
    return { ok: false, error: error.message };
  }

  return { ok: true };
}

export async function sincronizarContextoUsuario(params: {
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