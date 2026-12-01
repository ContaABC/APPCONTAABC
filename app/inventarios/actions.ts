"use server";

import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

function getSupabaseClient() {
  return createClient(supabaseUrl, supabaseAnonKey);
}

export interface ContextoInventarios {
  usuarioId: string;
  usuarioNombre: string;
  tipoUsuario: string;
  empresaActivaId: number | null;
  sucursalActivaId: number | null;
  empresasPermitidas: { id: number; nombre: string }[];
  sucursalesPermitidas: { id: number; nombre: string; empresa_id: number }[];
}

export async function obtenerContextoInventarios(
  usuarioId: string,
  empresaPreferidaId?: number | null,
  sucursalPreferidaId?: number | null
): Promise<ContextoInventarios> {
  const supabase = getSupabaseClient();

  const { data: perfil } = await supabase
    .from("usuarios_perfiles")
    .select("id, nombres, apellidos, email, tipo_usuario, empresa_activa, sucursal_id")
    .eq("id", usuarioId)
    .single();

  const tipoUsuario = perfil?.tipo_usuario || "Operador";
  const esAdmin = tipoUsuario.toLowerCase() === "administrador";

  let empresasPermitidas: { id: number; nombre: string }[] = [];
  let sucursalesPermitidas: { id: number; nombre: string; empresa_id: number }[] = [];

  if (esAdmin) {
    const { data: empAll } = await supabase
      .from("empresas")
      .select("id, razon_social, nombre_comercial")
      .eq("estado", "Activa")
      .order("razon_social", { ascending: true });

    const { data: sucAll } = await supabase
      .from("sucursales")
      .select("id, nombre, empresa_id")
      .eq("estado", "Activa")
      .order("nombre", { ascending: true });

    empresasPermitidas = (empAll || []).map((e: any) => ({
      id: Number(e.id),
      nombre: e.razon_social || e.nombre_comercial || `Empresa #${e.id}`,
    }));

    sucursalesPermitidas = (sucAll || []).map((s: any) => ({
      id: Number(s.id),
      nombre: s.nombre,
      empresa_id: Number(s.empresa_id),
    }));
  } else {
    const { data: permisos } = await supabase
      .from("usuario_permisos_tx")
      .select("empresa_id, sucursal_id")
      .eq("usuario_id", usuarioId);

    const empIds = Array.from(
      new Set((permisos || []).map((p: any) => p.empresa_id).filter(Boolean))
    );

    if (empIds.length > 0) {
      const { data: empData } = await supabase
        .from("empresas")
        .select("id, razon_social, nombre_comercial")
        .in("id", empIds)
        .eq("estado", "Activa")
        .order("razon_social", { ascending: true });

      empresasPermitidas = (empData || []).map((e: any) => ({
        id: Number(e.id),
        nombre: e.razon_social || e.nombre_comercial || `Empresa #${e.id}`,
      }));

      const { data: sucData } = await supabase
        .from("sucursales")
        .select("id, nombre, empresa_id")
        .in("empresa_id", empIds)
        .eq("estado", "Activa")
        .order("nombre", { ascending: true });

      const sucEspecificasIds = new Set(
        (permisos || [])
          .map((p: any) => p.sucursal_id)
          .filter((id: any) => id !== null && id !== undefined && id !== 0)
          .map((id: any) => Number(id))
      );

      const empresasConAccesoTotalSuc = new Set(
        (permisos || [])
          .filter((p: any) => p.sucursal_id === null)
          .map((p: any) => Number(p.empresa_id))
      );

      sucursalesPermitidas = (sucData || [])
        .filter(
          (s: any) =>
            empresasConAccesoTotalSuc.has(Number(s.empresa_id)) ||
            sucEspecificasIds.has(Number(s.id))
        )
        .map((s: any) => ({
          id: Number(s.id),
          nombre: s.nombre,
          empresa_id: Number(s.empresa_id),
        }));
    }
  }

  // Determinar empresa activa válida dentro de las asignadas/permitidas
  const candidataEmpresa =
    empresaPreferidaId ??
    (perfil?.empresa_activa ? Number(perfil.empresa_activa) : null);

  const empresaValida = empresasPermitidas.find(
    (e) => e.id === Number(candidataEmpresa)
  );

  const empresaActivaId = empresaValida
    ? empresaValida.id
    : empresasPermitidas.length > 0
      ? empresasPermitidas[0].id
      : null;

  // Determinar sucursal activa válida para esa empresa
  const sucursalesDeEmpresa = sucursalesPermitidas.filter(
    (s) => s.empresa_id === empresaActivaId
  );

  const candidataSucursal =
    sucursalPreferidaId ??
    (perfil?.sucursal_id ? Number(perfil.sucursal_id) : null);

  const sucursalValida = sucursalesDeEmpresa.find(
    (s) => s.id === Number(candidataSucursal)
  );

  const sucursalActivaId = sucursalValida
    ? sucursalValida.id
    : sucursalesDeEmpresa.length > 0
      ? sucursalesDeEmpresa[0].id
      : null;

  const nombreCompleto =
    [perfil?.nombres, perfil?.apellidos].filter(Boolean).join(" ").trim() ||
    perfil?.email ||
    "Usuario Activo";

  return {
    usuarioId,
    usuarioNombre: nombreCompleto,
    tipoUsuario,
    empresaActivaId,
    sucursalActivaId,
    empresasPermitidas,
    sucursalesPermitidas,
  };
}

export async function actualizarContextoActivoInventarios(params: {
  usuarioId: string;
  empresaId: number;
  sucursalId: number | null;
}) {
  const supabase = getSupabaseClient();

  const { error } = await supabase
    .from("usuarios_perfiles")
    .update({
      empresa_activa: String(params.empresaId),
    })
    .eq("id", params.usuarioId);

  if (error) {
    return { ok: false, error: error.message };
  }

  return { ok: true };
}