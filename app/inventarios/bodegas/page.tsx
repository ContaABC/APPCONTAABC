"use client";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

import React, { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import {
  ArrowLeft,
  Building2,
  MapPin,
  UserCheck,
  Warehouse,
  Plus,
  Pencil,
  Trash2,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import {
  cargarCatalogosBodegas,
  listarBodegas,
  guardarBodega,
  eliminarBodega,
  sincronizarContextoUsuario,
  type BodegaRegistro,
  type OpcionSelect,
} from "./actions";

function getCookieValue(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split("=")[1]) : null;
}

function obtenerUsuarioIdDesdeLocalStorage(): string | null {
  if (typeof window === "undefined") return null;
  for (const clave of ["usuario_id", "user_id", "uid"]) {
    const val = localStorage.getItem(clave);
    if (val && val.trim()) return val.trim();
  }
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k) continue;
    if (k.includes("auth-token") || k.includes("supabase")) {
      try {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        const idEncontrado =
          parsed?.user?.id ||
          parsed?.currentSession?.user?.id ||
          parsed?.session?.user?.id ||
          null;
        if (idEncontrado && typeof idEncontrado === "string") {
          return idEncontrado;
        }
      } catch {
        // Ignorar
      }
    }
  }
  return null;
}

export default function BodegasPage() {
  const router = useRouter();
  const usuarioIdRef = useRef<string | null>(null);
  const inicializadoRef = useRef<boolean>(false);

  const [isMounted, setIsMounted] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);

  const [usuarioId, setUsuarioId] = useState<string>("");
  const [usuarioNombre, setUsuarioNombre] = useState("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState("OPERADOR");

  const [empresas, setEmpresas] = useState<OpcionSelect[]>([]);
  const [sucursales, setSucursales] = useState<OpcionSelect[]>([]);

  const [empresaId, setEmpresaId] = useState<string>("");
  const [sucursalId, setSucursalId] = useState<string>("");

  const [bodegas, setBodegas] = useState<BodegaRegistro[]>([]);
  const [editId, setEditId] = useState<number | null>(null);
  const [editEstadoActual, setEditEstadoActual] = useState<string>("Activa");
  const [codigo, setCodigo] = useState("");
  const [nombre, setNombre] = useState("");
  const [tipoBodega, setTipoBodega] = useState("GENERAL");

  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "err"; texto: string } | null>(
    null
  );

  const resolverUsuarioId = useCallback(async (): Promise<string | null> => {
    if (usuarioIdRef.current) return usuarioIdRef.current;
    try {
      const { data } = await supabase.auth.getUser();
      if (data?.user?.id) {
        usuarioIdRef.current = data.user.id;
        return data.user.id;
      }
    } catch {
      // Ignorar
    }
    const localUid = obtenerUsuarioIdDesdeLocalStorage();
    if (localUid) {
      usuarioIdRef.current = localUid;
    }
    return localUid;
  }, []);

  const refrescarBodegas = useCallback(async (empNum: number, sucNum: number | null) => {
    if (!empNum) return;
    const res = await listarBodegas(empNum, sucNum);
    if (res.ok) {
      setBodegas(res.bodegas);
    }
  }, []);

  const limpiarFormulario = () => {
    setEditId(null);
    setEditEstadoActual("Activa");
    setCodigo("");
    setNombre("");
    setTipoBodega("GENERAL");
  };

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (!isMounted || inicializadoRef.current) return;
    inicializadoRef.current = true;
    let cancelado = false;

    async function init() {
      try {
        const uid = await resolverUsuarioId();
        if (!uid) {
          router.replace("/login");
          return;
        }

        if (cancelado) return;
        setUsuarioId(uid);

        const {
          perfil,
          empresas: empList,
          sucursales: sucList,
          empresaActivaBD,
        } = await cargarCatalogosBodegas(uid);

        if (cancelado) return;

        const nombreUsr =
          [perfil?.nombres, perfil?.apellidos].filter(Boolean).join(" ").trim() ||
          perfil?.email ||
          "USUARIO ACTIVO";

        setUsuarioNombre(nombreUsr.toUpperCase());
        setTipoUsuario((perfil?.tipo_usuario || "OPERADOR").toUpperCase());

        const empresasOrdenadas = [...empList].sort((a, b) =>
          a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" })
        );
        setEmpresas(empresasOrdenadas);
        setSucursales(sucList);

        const empCookie = getCookieValue("empresa_activa");
        const empLocal =
          typeof window !== "undefined"
            ? localStorage.getItem("empresa_activa") ||
              localStorage.getItem("empresa_id")
            : null;

        const candidataEmp = empresaActivaBD || empCookie || empLocal;
        let empInicial = empresasOrdenadas[0] ? String(empresasOrdenadas[0].id) : "";

        if (
          candidataEmp &&
          empresasOrdenadas.some((e) => String(e.id) === String(candidataEmp))
        ) {
          empInicial = String(candidataEmp);
        }

        const sucCookie = getCookieValue("sucursal_activa");
        const sucLocal =
          typeof window !== "undefined"
            ? localStorage.getItem("sucursal_activa")
            : null;

        const candidataSuc =
          sucCookie ||
          sucLocal ||
          (perfil?.sucursal_activa ? String(perfil.sucursal_activa) : "");

        const sucsDeEmp = sucList.filter((s) => String(s.empresa_id) === empInicial);
        const sucValida = sucsDeEmp.find((s) => String(s.id) === String(candidataSuc));
        const sucInicial = sucValida ? String(sucValida.id) : "";

        if (empInicial && typeof window !== "undefined") {
          const empElegida = empresasOrdenadas.find((e) => String(e.id) === empInicial);
          localStorage.setItem("empresa_activa", empInicial);
          localStorage.setItem("empresa_id", empInicial);
          if (empElegida) {
            localStorage.setItem("empresa_activa_nombre", empElegida.nombre);
          }
          document.cookie = `empresa_activa=${encodeURIComponent(
            empInicial
          )}; path=/; max-age=86400; SameSite=Lax`;
        }

        setEmpresaId(empInicial);
        setSucursalId(sucInicial);

        if (empInicial) {
          await refrescarBodegas(
            Number(empInicial),
            sucInicial ? Number(sucInicial) : null
          );
        }
      } catch (err) {
        console.error("Error inicializando bodegas:", err);
      } finally {
        if (!cancelado) setCargando(false);
      }
    }

    init();
    return () => {
      cancelado = true;
    };
  }, [isMounted, router, resolverUsuarioId, refrescarBodegas]);

  const aplicarContextoEnStorageYPerfil = async (
    nuevaEmpId: string,
    nuevaSucId: string
  ) => {
    const empNum = nuevaEmpId ? Number(nuevaEmpId) : null;
    const sucNum = nuevaSucId ? Number(nuevaSucId) : null;

    const empObj = empresas.find((e) => e.id === empNum);
    const sucObj = sucursales.find((s) => s.id === sucNum);

    if (typeof window !== "undefined") {
      if (empNum) {
        localStorage.setItem("empresa_activa", String(empNum));
        localStorage.setItem("empresa_id", String(empNum));
        document.cookie = `empresa_activa=${encodeURIComponent(
          String(empNum)
        )}; path=/; max-age=86400; SameSite=Lax`;
      }
      if (empObj) {
        localStorage.setItem("empresa_activa_nombre", empObj.nombre);
        document.cookie = `empresa_activa_nombre=${encodeURIComponent(
          empObj.nombre
        )}; path=/; max-age=86400; SameSite=Lax`;
      }
      if (sucNum) {
        localStorage.setItem("sucursal_activa", String(sucNum));
        document.cookie = `sucursal_activa=${encodeURIComponent(
          String(sucNum)
        )}; path=/; max-age=86400; SameSite=Lax`;
      } else {
        localStorage.removeItem("sucursal_activa");
        localStorage.removeItem("sucursal_activa_nombre");
        document.cookie = "sucursal_activa=; path=/; max-age=0; SameSite=Lax";
        document.cookie = "sucursal_activa_nombre=; path=/; max-age=0; SameSite=Lax";
      }
      if (sucObj) {
        localStorage.setItem("sucursal_activa_nombre", sucObj.nombre);
        document.cookie = `sucursal_activa_nombre=${encodeURIComponent(
          sucObj.nombre
        )}; path=/; max-age=86400; SameSite=Lax`;
      }
    }

    const uid = usuarioId || (await resolverUsuarioId());
    if (uid && empNum) {
      await sincronizarContextoUsuario({
        usuarioId: uid,
        empresaId: empNum,
        sucursalId: sucNum,
      });
    }

    if (empNum) {
      await refrescarBodegas(empNum, sucNum);
    }
  };

  const handleCambioEmpresa = async (val: string) => {
    if (!val) return;
    if (empresas.length > 0 && !empresas.some((e) => String(e.id) === String(val))) {
      setMensaje({ tipo: "err", texto: "No tiene permisos para la empresa seleccionada." });
      return;
    }
    setMensaje(null);
    setEmpresaId(val);
    setSucursalId("");
    limpiarFormulario();
    await aplicarContextoEnStorageYPerfil(val, "");
  };

  const handleCambioSucursal = async (val: string) => {
    if (
      val &&
      !sucursales.some(
        (s) => String(s.id) === String(val) && (!empresaId || String(s.empresa_id) === String(empresaId))
      )
    ) {
      setMensaje({ tipo: "err", texto: "La sucursal seleccionada no pertenece a la empresa." });
      return;
    }
    setMensaje(null);
    setSucursalId(val);
    limpiarFormulario();
    await aplicarContextoEnStorageYPerfil(empresaId, val);
  };

  const handleEditar = (b: BodegaRegistro) => {
    setEditId(b.id);
    setEditEstadoActual(b.estado || "Activa");
    setCodigo(b.codigo);
    setNombre(b.nombre);
    setTipoBodega(b.tipo_bodega || "GENERAL");
    setSucursalId(b.sucursal_id ? String(b.sucursal_id) : "");
    setMensaje(null);
  };

  const handleEliminar = async (b: BodegaRegistro) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`¿Desea eliminar la bodega "${b.codigo} - ${b.nombre}"?`)
    ) {
      return;
    }

    setMensaje(null);
    const res = await eliminarBodega(b.id);
    if (!res.ok) {
      setMensaje({ tipo: "err", texto: res.error || "No se pudo eliminar la bodega." });
      return;
    }

    if (editId === b.id) {
      limpiarFormulario();
    }

    setMensaje({ tipo: "ok", texto: "Bodega eliminada correctamente." });
    if (empresaId) {
      await refrescarBodegas(Number(empresaId), sucursalId ? Number(sucursalId) : null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMensaje(null);

    if (!empresaId) {
      setMensaje({ tipo: "err", texto: "Seleccione una empresa." });
      return;
    }

    if (!codigo.trim()) {
      setMensaje({ tipo: "err", texto: "Ingrese el código de la bodega." });
      return;
    }

    if (!nombre.trim()) {
      setMensaje({ tipo: "err", texto: "Ingrese el nombre de la bodega." });
      return;
    }

    const uid = usuarioId || (await resolverUsuarioId()) || "";
    setGuardando(true);
    const estadoFinal = editId ? editEstadoActual : "Activa";

    const res = await guardarBodega({
      id: editId,
      empresa_id: Number(empresaId),
      sucursal_id: sucursalId ? Number(sucursalId) : null,
      codigo: codigo.trim().toUpperCase(),
      nombre: nombre.trim(),
      tipo_bodega: tipoBodega,
      estado: estadoFinal,
      usuario_id: uid,
    });

    if (!res.ok) {
      setMensaje({ tipo: "err", texto: res.error || "No se pudo guardar la bodega." });
      setGuardando(false);
      return;
    }

    setMensaje({
      tipo: "ok",
      texto: editId
        ? `Bodega (${codigo.trim().toUpperCase()}) actualizada`
        : `Bodega (${codigo.trim().toUpperCase()}) creada`,
    });

    limpiarFormulario();
    await refrescarBodegas(Number(empresaId), sucursalId ? Number(sucursalId) : null);
    setGuardando(false);
  };

  const sucursalesFiltradas = sucursales.filter(
    (s) => !empresaId || String(s.empresa_id) === empresaId
  );

  if (!isMounted || cargando) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-500 text-sm">
        Cargando administración de bodegas...
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6">
      {/* BARRA SUPERIOR UNIFORME */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-5 py-3.5 rounded-2xl shadow-sm flex flex-col xl:flex-row justify-between items-start xl:items-center gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => router.push("/inventarios/configuracion")}
            title="Volver a Configuración"
            aria-label="Volver a Configuración"
            className="inline-flex items-center justify-center p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-blue-600 text-white shadow-sm shrink-0">
              <Warehouse className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-100 leading-tight">
                  Bodegas
                </h1>
                <span className="text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 px-2.5 py-0.5 rounded-full border border-blue-200/80 dark:border-blue-800 whitespace-nowrap">
                  Inventarios y Bodegas
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Registro y mantenimiento de bodegas por empresa y sucursal.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-2 bg-zinc-50 dark:bg-zinc-800/70 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs">
            <div className="flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <select
                aria-label="Empresa activa"
                value={empresaId}
                disabled={empresas.length <= 1}
                onChange={(e) => handleCambioEmpresa(e.target.value)}
                className="bg-transparent font-bold text-indigo-600 dark:text-indigo-400 focus:outline-none cursor-pointer disabled:cursor-default max-w-[180px] truncate"
              >
                {empresas.length === 0 ? (
                  <option value="" className="dark:bg-zinc-900">
                    Sin empresas
                  </option>
                ) : (
                  empresas.map((emp) => (
                    <option
                      key={emp.id}
                      value={emp.id}
                      className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                    >
                      {emp.nombre}
                    </option>
                  ))
                )}
              </select>
            </div>

            <span className="text-zinc-300 dark:text-zinc-600">|</span>

            <div className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <select
                aria-label="Sucursal activa"
                value={sucursalId}
                disabled={!empresaId}
                onChange={(e) => handleCambioSucursal(e.target.value)}
                className="bg-transparent font-semibold text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer disabled:opacity-60 max-w-[180px] truncate"
              >
                <option
                  value=""
                  className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                >
                  Todas / General
                </option>
                {sucursalesFiltradas.map((suc) => (
                  <option
                    key={suc.id}
                    value={suc.id}
                    className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                  >
                    {suc.nombre}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 bg-zinc-50 dark:bg-zinc-800/70 px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs whitespace-nowrap">
            <UserCheck className="w-4 h-4 text-blue-600 shrink-0" />
            <div className="leading-tight">
              <p className="font-bold text-zinc-800 dark:text-zinc-200">{usuarioNombre}</p>
              <span className="text-[10px] font-bold uppercase text-blue-600 dark:text-blue-400">
                {tipoUsuario}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* FORMULARIO DE BODEGA EN UNA SOLA FILA */}
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-5 rounded-2xl shadow-sm space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
            {editId ? `Editando Bodega #${editId}` : "Nueva Bodega"}
          </h2>
          {editId && (
            <button
              type="button"
              onClick={limpiarFormulario}
              className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-500 hover:text-zinc-800 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Cancelar edición
            </button>
          )}
        </div>

        {mensaje && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
              mensaje.tipo === "ok"
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-red-50 text-red-600 border-red-200"
            }`}
          >
            {mensaje.tipo === "ok" ? (
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            )}
            <span>{mensaje.texto}</span>
          </div>
        )}

        <div className="flex flex-col lg:flex-row items-stretch lg:items-end gap-3">
          <div className="lg:w-32 shrink-0">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Código *
            </label>
            <input
              type="text"
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              placeholder="BOD-01"
              maxLength={15}
              className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm font-mono uppercase focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex-1 min-w-0">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Nombre de Bodega *
            </label>
            <input
              type="text"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Ej: Bodega Principal"
              className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="lg:w-40 shrink-0">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Tipo de Bodega
            </label>
            <select
              value={tipoBodega}
              onChange={(e) => setTipoBodega(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm focus:outline-none focus:border-blue-600"
            >
              <option value="GENERAL" className="dark:bg-zinc-900">
                General
              </option>
              <option value="INTERNA" className="dark:bg-zinc-900">
                Uso Interno
              </option>
              <option value="VENTAS" className="dark:bg-zinc-900">
                Ventas
              </option>
              <option value="TRANSITO" className="dark:bg-zinc-900">
                Tránsito
              </option>
            </select>
          </div>

          <div className="shrink-0">
            <button
              type="submit"
              disabled={guardando || !empresaId}
              className="w-full lg:w-auto inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-xl text-xs font-semibold transition shadow-sm disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {guardando ? "Guardando..." : editId ? "Actualizar" : "Registrar"}
            </button>
          </div>
        </div>
      </form>

      {/* TABLA DE BODEGAS */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
          <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
            Bodegas Registradas ({bodegas.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-bold uppercase text-zinc-500 bg-zinc-50/60 dark:bg-zinc-800/40">
                <th className="py-3 px-3 w-24">Código</th>
                <th className="py-3 px-4">Nombre</th>
                <th className="py-3 px-4">Tipo</th>
                <th className="py-3 px-4">Sucursal</th>
                <th className="py-3 px-4">Estado</th>
                <th className="py-3 px-4 text-right w-28">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
              {bodegas.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-zinc-400">
                    No hay bodegas registradas para este filtro.
                  </td>
                </tr>
              ) : (
                bodegas.map((b) => (
                  <tr
                    key={b.id}
                    className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40 transition"
                  >
                    <td className="py-3 px-3 w-24 font-mono font-bold text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                      {b.codigo}
                    </td>
                    <td className="py-3 px-4 font-semibold text-zinc-900 dark:text-zinc-100">
                      {b.nombre}
                    </td>
                    <td className="py-3 px-4 text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                      {b.tipo_bodega}
                    </td>
                    <td className="py-3 px-4 text-zinc-600 dark:text-zinc-400">
                      {b.sucursal_nombre}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                          b.estado === "Activa"
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-zinc-200 text-zinc-600"
                        }`}
                      >
                        {b.estado}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleEditar(b)}
                          title="Editar bodega"
                          aria-label="Editar bodega"
                          className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEliminar(b)}
                          title="Eliminar bodega"
                          aria-label="Eliminar bodega"
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}