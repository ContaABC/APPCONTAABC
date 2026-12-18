"use client";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

import React, { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import {
  ArrowLeft,
  Building2,
  MapPin,
  UserCheck,
  Hash,
  Plus,
  Pencil,
  Trash2,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import {
  cargarCatalogosCodificacion,
  listarClasesParaCodificacion,
  listarParametrosCodigos,
  guardarParametroCodigo,
  eliminarParametroCodigo,
  sincronizarContextoCodificacion,
  type ClaseOption,
  type ParametroCodigoRegistro,
  type OpcionSelect,
} from "./actions";
import { construirCodigoArticulo } from "./formatoCodigo";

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

export default function CodificacionPage() {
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
  const [clasesDisponibles, setClasesDisponibles] = useState<ClaseOption[]>([]);

  const [empresaId, setEmpresaId] = useState<string>("");
  const [sucursalId, setSucursalId] = useState<string>("");

  const [parametros, setParametros] = useState<ParametroCodigoRegistro[]>([]);
  const [editId, setEditId] = useState<number | null>(null);
  const [consecutivoEdicion, setConsecutivoEdicion] = useState<number>(1);

  const [claseId, setClaseId] = useState<string>("");
  const [claseCodigo, setClaseCodigo] = useState("");
  const [nombreClase, setNombreClase] = useState("");
  const [codigoTipo, setCodigoTipo] = useState("");
  const [nombreCodigo, setNombreCodigo] = useState("");
  const [grupoNombre, setGrupoNombre] = useState("");
  const [tipoUsoSugerido, setTipoUsoSugerido] = useState("AMBOS");
  const [separador, setSeparador] = useState("-");
  const [longitudConsecutivo, setLongitudConsecutivo] = useState<number>(6);
  const [incluirClaseEnCodigo, setIncluirClaseEnCodigo] = useState<boolean>(false);

  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "err"; texto: string } | null>(
    null
  );

  const resolverUsuarioId = useCallback(async (): Promise<string | null> => {
    if (usuarioIdRef.current) return usuarioIdRef.current;
    const localUid = obtenerUsuarioIdDesdeLocalStorage();
    if (localUid) {
      usuarioIdRef.current = localUid;
      return localUid;
    }
    try {
      const { data } = await supabase.auth.getUser();
      if (data?.user?.id) {
        usuarioIdRef.current = data.user.id;
        return data.user.id;
      }
    } catch {
      // Ignorar
    }
    return null;
  }, []);

  const refrescarDatosEmpresa = useCallback(async (empNum: number) => {
    if (!empNum) return;
    const [resClases, resParams] = await Promise.all([
      listarClasesParaCodificacion(empNum),
      listarParametrosCodigos(empNum),
    ]);
    if (resClases.ok) {
      setClasesDisponibles(resClases.clases);
    }
    if (resParams.ok) {
      setParametros(resParams.parametros);
    }
  }, []);

  const limpiarFormulario = () => {
    setEditId(null);
    setConsecutivoEdicion(1);
    setClaseId("");
    setClaseCodigo("");
    setNombreClase("");
    setCodigoTipo("");
    setNombreCodigo("");
    setGrupoNombre("");
    setTipoUsoSugerido("AMBOS");
    setSeparador("-");
    setLongitudConsecutivo(6);
    setIncluirClaseEnCodigo(false);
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
        } = await cargarCatalogosCodificacion(uid);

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
          await refrescarDatosEmpresa(Number(empInicial));
        }
      } catch (err) {
        console.error("Error inicializando codificación:", err);
      } finally {
        if (!cancelado) setCargando(false);
      }
    }

    init();
    return () => {
      cancelado = true;
    };
  }, [isMounted, router, resolverUsuarioId, refrescarDatosEmpresa]);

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
      await sincronizarContextoCodificacion({
        usuarioId: uid,
        empresaId: empNum,
        sucursalId: sucNum,
      });
    }

    if (empNum) {
      await refrescarDatosEmpresa(empNum);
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
        (s) =>
          String(s.id) === String(val) &&
          (!empresaId || String(s.empresa_id) === String(empresaId))
      )
    ) {
      setMensaje({
        tipo: "err",
        texto: "La sucursal seleccionada no pertenece a la empresa.",
      });
      return;
    }
    setMensaje(null);
    setSucursalId(val);
    await aplicarContextoEnStorageYPerfil(empresaId, val);
  };

  const handleSeleccionarClase = (idStr: string) => {
    setClaseId(idStr);
    const encontrada = clasesDisponibles.find((c) => String(c.id) === idStr);
    if (encontrada) {
      setClaseCodigo(encontrada.codigo);
      setNombreClase(encontrada.nombre);
      setGrupoNombre(encontrada.grupo_nombre || encontrada.nombre);
      setTipoUsoSugerido(encontrada.tipo_uso || "AMBOS");
    } else {
      setClaseCodigo("");
      setNombreClase("");
      setGrupoNombre("");
      setTipoUsoSugerido("AMBOS");
    }
  };

  const handleEditar = (p: ParametroCodigoRegistro) => {
    setEditId(p.id);
    setConsecutivoEdicion(p.siguiente_consecutivo || 1);
    setClaseId(p.clase_id ? String(p.clase_id) : "");
    setClaseCodigo(p.clase_codigo);
    setNombreClase(p.nombre_clase);
    setCodigoTipo(p.codigo_tipo || p.prefijo || "");
    setNombreCodigo(p.nombre_codigo || p.nombre_clase || "");
    setGrupoNombre(p.grupo_nombre || p.nombre_clase);
    setTipoUsoSugerido(p.tipo_uso_sugerido || "AMBOS");
    setSeparador(p.separador ?? "-");
    setLongitudConsecutivo(p.longitud_consecutivo || 6);
    setIncluirClaseEnCodigo(Boolean(p.incluir_clase_en_codigo));
    setMensaje(null);
  };

  const handleEliminar = async (p: ParametroCodigoRegistro) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(
        `¿Desea eliminar el código "${p.clase_codigo}-${p.codigo_tipo}" (${p.nombre_codigo})?`
      )
    ) {
      return;
    }

    setMensaje(null);
    const res = await eliminarParametroCodigo(p.id);
    if (!res.ok) {
      setMensaje({ tipo: "err", texto: res.error || "No se pudo eliminar el registro." });
      return;
    }

    if (editId === p.id) {
      limpiarFormulario();
    }

    setMensaje({ tipo: "ok", texto: `Código (${p.clase_codigo}-${p.codigo_tipo}) eliminado` });
    if (empresaId) {
      await refrescarDatosEmpresa(Number(empresaId));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMensaje(null);

    if (!empresaId) {
      setMensaje({ tipo: "err", texto: "Seleccione una empresa." });
      return;
    }

    if (!claseCodigo.trim()) {
      setMensaje({ tipo: "err", texto: "Seleccione un Cód. Clase." });
      return;
    }

    if (!codigoTipo.trim() || !nombreCodigo.trim()) {
      setMensaje({
        tipo: "err",
        texto: "Ingrese el código y el nombre del tipo de código (ej. RES - Resma de Hojas).",
      });
      return;
    }

    const uid = usuarioId || (await resolverUsuarioId()) || "";
    setGuardando(true);

    const etiquetaCodigo = `${claseCodigo.trim().toUpperCase()}${separador}${codigoTipo
      .trim()
      .toUpperCase()}`;

    const res = await guardarParametroCodigo({
      id: editId,
      empresa_id: Number(empresaId),
      clase_id: claseId ? Number(claseId) : null,
      clase_codigo: claseCodigo,
      nombre_clase: nombreClase,
      codigo_tipo: codigoTipo,
      nombre_codigo: nombreCodigo,
      grupo_nombre: grupoNombre,
      tipo_uso_sugerido: tipoUsoSugerido,
      prefijo: etiquetaCodigo,
      separador,
      longitud_consecutivo: longitudConsecutivo,
      incluir_clase_en_codigo: incluirClaseEnCodigo,
      usuario_id: uid,
    });

    if (!res.ok) {
      setMensaje({ tipo: "err", texto: res.error || "No se pudo guardar el código." });
      setGuardando(false);
      return;
    }

    setMensaje({
      tipo: "ok",
      texto: editId ? `Código (${etiquetaCodigo}) actualizado` : `Código (${etiquetaCodigo}) creado`,
    });

    limpiarFormulario();
    await refrescarDatosEmpresa(Number(empresaId));
    setGuardando(false);
  };

  const vistaPreviaCodigo = useMemo(() => {
    return construirCodigoArticulo({
      prefijo: codigoTipo || "RES",
      separador,
      claseCodigo: claseCodigo || "PAP",
      codigoTipo: codigoTipo || "RES",
      incluirClase: incluirClaseEnCodigo,
      consecutivo: editId ? consecutivoEdicion : 1,
      longitud: longitudConsecutivo,
    });
  }, [
    claseCodigo,
    codigoTipo,
    separador,
    incluirClaseEnCodigo,
    editId,
    consecutivoEdicion,
    longitudConsecutivo,
  ]);

  const sucursalesFiltradas = sucursales.filter(
    (s) => !empresaId || String(s.empresa_id) === empresaId
  );

  if (!isMounted || cargando) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-500 text-sm">
        Cargando parámetros de códigos...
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
              <Hash className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-100 leading-tight">
                  1.2 Parámetros de Códigos
                </h1>
                <span className="text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 px-2.5 py-0.5 rounded-full border border-blue-200/80 dark:border-blue-800 whitespace-nowrap">
                  Configuración
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Códigos asignados a una clase y regla de consecutivo para crear artículos.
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

      {/* FORMULARIO EN UNA FILA */}
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-sm space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
              {editId ? `Editando Código #${editId}` : "Nuevo Código por Clase"}
            </h2>
            <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
              Formato: {vistaPreviaCodigo}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => router.push("/inventarios/configuracion/clases")}
              className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
            >
              + Clases (1.3)
            </button>
            {editId && (
              <button
                type="button"
                onClick={limpiarFormulario}
                className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-500 hover:text-zinc-800 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Cancelar
              </button>
            )}
          </div>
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

        <div className="flex flex-col xl:flex-row items-stretch xl:items-end gap-2.5">
          <div className="xl:w-32 shrink-0">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Cód. Clase *
            </label>
            <select
              aria-label="Cód. Clase"
              value={claseId}
              onChange={(e) => handleSeleccionarClase(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono focus:outline-none focus:border-blue-600"
            >
              <option value="" className="dark:bg-zinc-900">
                {clasesDisponibles.length === 0 ? "Sin clases" : "Clase..."}
              </option>
              {clasesDisponibles.map((c) => (
                <option key={c.id} value={c.id} className="dark:bg-zinc-900">
                  {c.codigo}
                </option>
              ))}
            </select>
          </div>

          <div className="xl:w-40 min-w-0">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Clase / Agrupación
            </label>
            <input
              type="text"
              readOnly
              value={nombreClase}
              placeholder="Automático"
              className="w-full px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/60 text-xs text-zinc-700 dark:text-zinc-300 focus:outline-none"
            />
          </div>

          <div className="xl:w-24 shrink-0">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Cód. Tipo *
            </label>
            <input
              type="text"
              aria-label="Cód. Tipo"
              value={codigoTipo}
              onChange={(e) => setCodigoTipo(e.target.value.toUpperCase())}
              placeholder="RES"
              maxLength={12}
              className="w-full px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono uppercase focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex-1 min-w-0">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Nombre del Código *
            </label>
            <input
              type="text"
              aria-label="Nombre del Código"
              value={nombreCodigo}
              onChange={(e) => setNombreCodigo(e.target.value)}
              placeholder="Ej: Resma de Hojas"
              className="w-full px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="xl:w-16 shrink-0">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Sep.
            </label>
            <select
              aria-label="Separador"
              value={separador}
              onChange={(e) => setSeparador(e.target.value)}
              className="w-full px-2 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono focus:outline-none focus:border-blue-600"
            >
              <option value="-" className="dark:bg-zinc-900">
                -
              </option>
              <option value="" className="dark:bg-zinc-900">
                (vacío)
              </option>
              <option value="." className="dark:bg-zinc-900">
                .
              </option>
              <option value="/" className="dark:bg-zinc-900">
                /
              </option>
            </select>
          </div>

          <div className="xl:w-16 shrink-0">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Dígitos
            </label>
            <input
              type="number"
              aria-label="Dígitos"
              min={1}
              max={10}
              value={longitudConsecutivo}
              onChange={(e) => setLongitudConsecutivo(Number(e.target.value || 6))}
              className="w-full px-2 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="xl:w-28 shrink-0">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Tipo de Uso
            </label>
            <select
              aria-label="Tipo de Uso"
              value={tipoUsoSugerido}
              onChange={(e) => setTipoUsoSugerido(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs focus:outline-none focus:border-blue-600"
            >
              <option value="AMBOS" className="dark:bg-zinc-900">
                Ambos
              </option>
              <option value="USO_INTERNO" className="dark:bg-zinc-900">
                Uso Interno
              </option>
              <option value="VENTA" className="dark:bg-zinc-900">
                Venta
              </option>
            </select>
          </div>

          <div className="shrink-0">
            <button
              type="submit"
              disabled={guardando || !empresaId}
              className="w-full xl:w-auto inline-flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 rounded-xl text-xs font-semibold transition shadow-sm disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {guardando ? "Guardando..." : editId ? "Actualizar" : "Registrar"}
            </button>
          </div>
        </div>
      </form>

      {/* TABLA DE CÓDIGOS CONFIGURADOS */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
          <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
            Códigos por Clase ({parametros.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-bold uppercase text-zinc-500 bg-zinc-50/60 dark:bg-zinc-800/40">
                <th className="py-3 px-3 w-20">Clase</th>
                <th className="py-3 px-3 w-24">Cód. Tipo</th>
                <th className="py-3 px-4">Nombre del Código</th>
                <th className="py-3 px-4">Uso</th>
                <th className="py-3 px-3 w-16 text-center">Dígitos</th>
                <th className="py-3 px-4">Siguiente Código</th>
                <th className="py-3 px-4 text-right w-24">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
              {parametros.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-zinc-400">
                    No hay códigos configurados para esta empresa.
                  </td>
                </tr>
              ) : (
                parametros.map((p) => {
                  const proximo = construirCodigoArticulo({
                    prefijo: p.codigo_tipo || p.prefijo,
                    separador: p.separador,
                    claseCodigo: p.clase_codigo,
                    codigoTipo: p.codigo_tipo,
                    incluirClase: p.incluir_clase_en_codigo,
                    consecutivo: p.siguiente_consecutivo,
                    longitud: p.longitud_consecutivo,
                  });

                  return (
                    <tr
                      key={p.id}
                      className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40 transition"
                    >
                      <td className="py-3 px-3 w-20 font-mono font-bold text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                        {p.clase_codigo}
                      </td>
                      <td className="py-3 px-3 w-24 font-mono font-bold text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                        {p.codigo_tipo}
                      </td>
                      <td className="py-3 px-4 font-semibold text-zinc-900 dark:text-zinc-100">
                        {p.nombre_codigo}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300">
                          {p.tipo_uso_sugerido === "USO_INTERNO"
                            ? "Uso Interno"
                            : p.tipo_uso_sugerido === "VENTA"
                              ? "Venta"
                              : "Ambos"}
                        </span>
                      </td>
                      <td className="py-3 px-3 w-16 text-center font-mono text-zinc-700 dark:text-zinc-300">
                        {p.longitud_consecutivo}
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                        {proximo}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEditar(p)}
                            title="Editar código"
                            aria-label="Editar código"
                            className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEliminar(p)}
                            title="Eliminar código"
                            aria-label="Eliminar código"
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 transition cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}