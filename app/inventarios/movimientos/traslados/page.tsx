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
  ArrowLeftRight,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  ScanBarcode,
  Barcode,
  Package,
} from "lucide-react";
import {
  cargarCatalogosTraslados,
  listarDatosTrasladoEmpresa,
  obtenerExistenciaBodegaArticulo,
  registrarTrasladoBodegas,
  sincronizarContextoTraslados,
  type OpcionSelect,
  type BodegaItem,
  type ArticuloTrasladoItem,
} from "./actions";

interface LineaTrasladoUi {
  uid: string;
  articulo_id: number;
  codigo: string;
  nombre: string;
  foto_url: string;
  presentacion: string;
  disponible_origen: number;
  cantidad: string;
  lote_codigo: string;
  serie_codigo: string;
}

const SIN_FLECHAS_NUM =
  "[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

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

function MiniaturaFoto({ src, alt }: { src?: string; alt: string }) {
  const url = (src || "").trim();
  if (!url) {
    return (
      <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-400 shrink-0">
        <Package className="w-4 h-4" />
      </div>
    );
  }
  return (
    <img
      src={url}
      alt={alt}
      className="w-8 h-8 rounded-lg object-cover border border-zinc-200 dark:border-zinc-700 bg-white shrink-0"
    />
  );
}

export default function TrasladoBodegasPage() {
  const router = useRouter();
  const usuarioIdRef = useRef<string | null>(null);
  const inicializadoRef = useRef<boolean>(false);
  const lectorInputRef = useRef<HTMLInputElement | null>(null);

  const [isMounted, setIsMounted] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);

  const [usuarioId, setUsuarioId] = useState("");
  const [usuarioNombre, setUsuarioNombre] = useState("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState("OPERADOR");

  const [empresas, setEmpresas] = useState<OpcionSelect[]>([]);
  const [sucursales, setSucursales] = useState<OpcionSelect[]>([]);
  const [bodegas, setBodegas] = useState<BodegaItem[]>([]);
  const [articulos, setArticulos] = useState<ArticuloTrasladoItem[]>([]);

  const [empresaId, setEmpresaId] = useState("");
  const [sucursalId, setSucursalId] = useState("");
  const [bodegaOrigenId, setBodegaOrigenId] = useState("");
  const [bodegaDestinoId, setBodegaDestinoId] = useState("");
  const [observaciones, setObservaciones] = useState("");

  const [lectorActivo, setLectorActivo] = useState(false);
  const [busquedaArticulo, setBusquedaArticulo] = useState("");
  const [dropdownArtAbierto, setDropdownArtAbierto] = useState(false);
  const [articuloSeleccionado, setArticuloSeleccionado] =
    useState<ArticuloTrasladoItem | null>(null);
  const [disponibleActual, setDisponibleActual] = useState<number>(0);
  const [cantidadNueva, setCantidadNueva] = useState("1");
  const [loteNuevo, setLoteNuevo] = useState("");
  const [serieNueva, setSerieNueva] = useState("");

  const [lineas, setLineas] = useState<LineaTrasladoUi[]>([]);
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

  const refrescarEmpresa = useCallback(async (empNum: number) => {
    if (!empNum) return;
    const res = await listarDatosTrasladoEmpresa(empNum);
    setBodegas(res.bodegas);
    setArticulos(res.articulos);
    if (res.error) {
      setMensaje({ tipo: "err", texto: res.error });
    }
  }, []);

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
        } = await cargarCatalogosTraslados(uid);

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
          await refrescarEmpresa(Number(empInicial));
        }
      } catch (err) {
        console.error("Error cargando traslados:", err);
      } finally {
        if (!cancelado) setCargando(false);
      }
    }

    init();
    return () => {
      cancelado = true;
    };
  }, [isMounted, router, resolverUsuarioId, refrescarEmpresa]);

  const aplicarContexto = async (nuevaEmpId: string, nuevaSucId: string) => {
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
      await sincronizarContextoTraslados({
        usuarioId: uid,
        empresaId: empNum,
        sucursalId: sucNum,
      });
    }

    if (empNum) {
      await refrescarEmpresa(empNum);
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
    setBodegaOrigenId("");
    setBodegaDestinoId("");
    setLineas([]);
    setArticuloSeleccionado(null);
    setBusquedaArticulo("");
    await aplicarContexto(val, "");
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
    setBodegaOrigenId("");
    setBodegaDestinoId("");
    await aplicarContexto(empresaId, val);
  };

  const sucursalesEmpresa = sucursales.filter(
    (s) => !empresaId || String(s.empresa_id) === empresaId
  );

  const bodegasDisponibles = useMemo(() => {
    return bodegas.filter((b) => {
      if (empresaId && String(b.empresa_id) !== empresaId) return false;
      if (sucursalId && b.sucursal_id && String(b.sucursal_id) !== sucursalId) {
        return false;
      }
      return true;
    });
  }, [bodegas, empresaId, sucursalId]);

  const articulosFiltrados = useMemo(() => {
    const q = busquedaArticulo.trim().toLowerCase();
    if (!q) return articulos.slice(0, 25);
    return articulos
      .filter(
        (a) =>
          a.codigo.toLowerCase().includes(q) ||
          a.nombre.toLowerCase().includes(q) ||
          a.codigo_barras.toLowerCase().includes(q)
      )
      .slice(0, 25);
  }, [articulos, busquedaArticulo]);

  const seleccionarArticulo = async (art: ArticuloTrasladoItem) => {
    setArticuloSeleccionado(art);
    setBusquedaArticulo(`${art.codigo} — ${art.nombre}`);
    setDropdownArtAbierto(false);
    setLoteNuevo(art.lote_codigo || "");
    setSerieNueva(art.serie_codigo || "");

    if (empresaId && bodegaOrigenId) {
      const ext = await obtenerExistenciaBodegaArticulo({
        empresa_id: Number(empresaId),
        bodega_id: Number(bodegaOrigenId),
        articulo_id: art.id,
      });
      setDisponibleActual(ext.cantidad);
    } else {
      setDisponibleActual(0);
    }
  };

  const handleEscaneoLector = async (valor: string) => {
    const limpio = valor.trim().toLowerCase();
    if (!limpio) return;
    const found = articulos.find(
      (a) =>
        a.codigo_barras.toLowerCase() === limpio ||
        a.codigo.toLowerCase() === limpio
    );
    if (found) {
      await seleccionarArticulo(found);
      setMensaje({
        tipo: "ok",
        texto: `Artículo detectado por lector: ${found.codigo} - ${found.nombre}`,
      });
    } else {
      setMensaje({
        tipo: "err",
        texto: `No se encontró artículo con código/barras "${valor.trim()}".`,
      });
    }
  };

  const agregarLineaTraslado = () => {
    setMensaje(null);
    if (!articuloSeleccionado) {
      setMensaje({ tipo: "err", texto: "Seleccione un artículo para trasladar." });
      return;
    }
    const cantNum = Number(cantidadNueva);
    if (!Number.isFinite(cantNum) || cantNum <= 0) {
      setMensaje({ tipo: "err", texto: "Ingrese una cantidad mayor a cero." });
      return;
    }

    setLineas((prev) => [
      ...prev,
      {
        uid: `${articuloSeleccionado.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        articulo_id: articuloSeleccionado.id,
        codigo: articuloSeleccionado.codigo,
        nombre: articuloSeleccionado.nombre,
        foto_url: articuloSeleccionado.foto_url || "",
        presentacion: articuloSeleccionado.presentacion,
        disponible_origen: disponibleActual,
        cantidad: String(cantNum),
        lote_codigo: loteNuevo.trim().toUpperCase(),
        serie_codigo: serieNueva.trim().toUpperCase(),
      },
    ]);

    setArticuloSeleccionado(null);
    setBusquedaArticulo("");
    setCantidadNueva("1");
    setLoteNuevo("");
    setSerieNueva("");
    setDisponibleActual(0);
  };

  const eliminarLinea = (uid: string) => {
    setLineas((prev) => prev.filter((l) => l.uid !== uid));
  };

  const handleRegistrarTraslado = async (e: React.FormEvent) => {
    e.preventDefault();
    setMensaje(null);

    if (!empresaId) {
      setMensaje({ tipo: "err", texto: "Seleccione una empresa." });
      return;
    }
    if (!bodegaOrigenId || !bodegaDestinoId) {
      setMensaje({
        tipo: "err",
        texto: "Seleccione la bodega de origen y la bodega de destino.",
      });
      return;
    }
    if (bodegaOrigenId === bodegaDestinoId) {
      setMensaje({
        tipo: "err",
        texto: "La bodega origen y la bodega destino deben ser diferentes.",
      });
      return;
    }
    if (lineas.length === 0) {
      setMensaje({
        tipo: "err",
        texto: "Agregue al menos un artículo a la tabla de traslado.",
      });
      return;
    }

    const uid = usuarioId || (await resolverUsuarioId()) || "";
    setGuardando(true);

    const res = await registrarTrasladoBodegas({
      empresa_id: Number(empresaId),
      sucursal_id: sucursalId ? Number(sucursalId) : null,
      bodega_origen_id: Number(bodegaOrigenId),
      bodega_destino_id: Number(bodegaDestinoId),
      observaciones: observaciones.trim(),
      usuario_id: uid,
      lineas: lineas.map((l) => ({
        articulo_id: l.articulo_id,
        cantidad: Number(l.cantidad),
        lote_codigo: l.lote_codigo,
        serie_codigo: l.serie_codigo,
      })),
    });

    if (!res.ok) {
      setMensaje({
        tipo: "err",
        texto: res.error || "No se pudo registrar el traslado.",
      });
      setGuardando(false);
      return;
    }

    setLineas([]);
    setObservaciones("");
    setMensaje({
      tipo: "ok",
      texto: `Traslado ${res.consecutivo} registrado (${res.totalLineas} ítems).`,
    });
    setGuardando(false);
  };

  if (!isMounted || cargando) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-500 text-sm">
        Cargando traslado entre bodegas...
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
            onClick={() => router.push("/inventarios")}
            title="Volver a Inventarios"
            aria-label="Volver a Inventarios"
            className="inline-flex items-center justify-center p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-blue-600 text-white shadow-sm shrink-0">
              <ArrowLeftRight className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-100 leading-tight">
                  Traslado entre Bodegas
                </h1>
                <span className="text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 px-2.5 py-0.5 rounded-full border border-blue-200/80 dark:border-blue-800 whitespace-nowrap">
                  Movimientos
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Desplazamiento de artículos entre bodegas con actualización de existencias y consolidado.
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
                {sucursalesEmpresa.map((suc) => (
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

      {/* LECTOR DE CÓDIGO DE BARRAS */}
      <div className="bg-gradient-to-r from-indigo-50 via-blue-50/80 to-white dark:from-indigo-950/50 dark:via-blue-950/30 dark:to-zinc-900 border border-indigo-200 dark:border-indigo-800/70 p-4 rounded-2xl shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
            Captura rápida de artículos para traslado
          </span>

          <button
            type="button"
            onClick={() => {
              setLectorActivo((prev) => !prev);
              setTimeout(() => lectorInputRef.current?.focus(), 50);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
              lectorActivo
                ? "bg-amber-500 text-white border-amber-600"
                : "bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50"
            }`}
          >
            <ScanBarcode className="w-4 h-4" />
            {lectorActivo ? "Lector Listo" : "Lector Barras"}
          </button>
        </div>

        {lectorActivo && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-xl p-2.5 flex items-center gap-2">
            <Barcode className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" />
            <input
              ref={lectorInputRef}
              type="text"
              placeholder="Escanee código de barras o código del artículo y presione Enter..."
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  const val = (e.currentTarget as HTMLInputElement).value;
                  handleEscaneoLector(val);
                  (e.currentTarget as HTMLInputElement).value = "";
                }
              }}
              className="w-full bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-xs font-mono focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* FORMULARIO DE TRASLADO */}
      <form
        onSubmit={handleRegistrarTraslado}
        className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-5 rounded-2xl shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-100 dark:border-zinc-800">
          <div className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
            Bodegas disponibles en empresa: {bodegasDisponibles.length}
          </div>

          <button
            type="submit"
            disabled={guardando || !empresaId}
            className="inline-flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition shadow-sm disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {guardando ? "Registrando..." : "Registrar Traslado"}
          </button>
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

        {/* BODEGA ORIGEN, BODEGA DESTINO, OBSERVACIONES */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Bodega Origen *
            </label>
            <select
              value={bodegaOrigenId}
              onChange={(e) => setBodegaOrigenId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm focus:outline-none focus:border-blue-600"
            >
              <option value="" className="dark:bg-zinc-900">
                Seleccione bodega origen...
              </option>
              {bodegasDisponibles.map((b) => (
                <option key={b.id} value={b.id} className="dark:bg-zinc-900">
                  {b.codigo} — {b.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Bodega Destino *
            </label>
            <select
              value={bodegaDestinoId}
              onChange={(e) => setBodegaDestinoId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm focus:outline-none focus:border-blue-600"
            >
              <option value="" className="dark:bg-zinc-900">
                Seleccione bodega destino...
              </option>
              {bodegasDisponibles.map((b) => (
                <option key={b.id} value={b.id} className="dark:bg-zinc-900">
                  {b.codigo} — {b.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Observaciones
            </label>
            <input
              type="text"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder="Motivo o referencia del traslado..."
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm focus:outline-none focus:border-blue-600"
            />
          </div>
        </div>

        {/* AGREGAR ARTÍCULO AL TRASLADO */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-zinc-100 dark:border-zinc-800 items-end">
          <div className="md:col-span-5 relative">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Artículo (Código o Nombre)
            </label>
            <div className="flex items-center gap-2">
              {articuloSeleccionado && (
                <MiniaturaFoto
                  src={articuloSeleccionado.foto_url}
                  alt={articuloSeleccionado.nombre}
                />
              )}
              <input
                type="text"
                autoComplete="off"
                value={busquedaArticulo}
                onFocus={() => setDropdownArtAbierto(true)}
                onBlur={() => setTimeout(() => setDropdownArtAbierto(false), 160)}
                onChange={(e) => {
                  setBusquedaArticulo(e.target.value);
                  setArticuloSeleccionado(null);
                  setDropdownArtAbierto(true);
                }}
                placeholder="Escriba código o nombre del artículo..."
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm focus:outline-none focus:border-blue-600"
              />
            </div>

            {dropdownArtAbierto && (
              <div className="absolute z-30 mt-1 w-full max-h-60 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-lg divide-y divide-zinc-100 dark:divide-zinc-800">
                {articulosFiltrados.length === 0 ? (
                  <div className="px-3 py-2.5 text-xs text-zinc-500">
                    No se encontraron artículos activos.
                  </div>
                ) : (
                  articulosFiltrados.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        seleccionarArticulo(a);
                      }}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center gap-2.5 cursor-pointer"
                    >
                      <MiniaturaFoto src={a.foto_url} alt={a.nombre} />
                      <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 shrink-0">
                        {a.codigo}
                      </span>
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200 truncate flex-1 text-right">
                        {a.nombre}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Cantidad *
            </label>
            <input
              type="number"
              step="any"
              value={cantidadNueva}
              onChange={(e) => setCantidadNueva(e.target.value)}
              className={`w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm font-mono focus:outline-none focus:border-blue-600 ${SIN_FLECHAS_NUM}`}
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Lote
            </label>
            <input
              type="text"
              value={loteNuevo}
              onChange={(e) => setLoteNuevo(e.target.value.toUpperCase())}
              placeholder="Opcional"
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono uppercase"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Serie
            </label>
            <input
              type="text"
              value={serieNueva}
              onChange={(e) => setSerieNueva(e.target.value.toUpperCase())}
              placeholder="Opcional"
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono uppercase"
            />
          </div>

          <div className="md:col-span-1">
            <button
              type="button"
              onClick={agregarLineaTraslado}
              className="w-full h-[38px] inline-flex items-center justify-center rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              title="Agregar artículo"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* DETALLE DEL TRASLADO */}
        {lineas.length > 0 && (
          <div className="overflow-x-auto pt-2 border-t border-zinc-100 dark:border-zinc-800">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/40">
                  <th className="py-2 px-3">Foto</th>
                  <th className="py-2 px-3">Código</th>
                  <th className="py-2 px-3">Artículo</th>
                  <th className="py-2 px-3">Lote</th>
                  <th className="py-2 px-3">Serie</th>
                  <th className="py-2 px-3 text-right">Cantidad</th>
                  <th className="py-2 px-3 text-center">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {lineas.map((l) => (
                  <tr key={l.uid}>
                    <td className="py-2 px-3">
                      <MiniaturaFoto src={l.foto_url} alt={l.nombre} />
                    </td>
                    <td className="py-2 px-3 font-mono font-bold text-indigo-600">
                      {l.codigo}
                    </td>
                    <td className="py-2 px-3 font-semibold">{l.nombre}</td>
                    <td className="py-2 px-3 font-mono">{l.lote_codigo || "—"}</td>
                    <td className="py-2 px-3 font-mono">{l.serie_codigo || "—"}</td>
                    <td className="py-2 px-3 text-right font-mono font-bold">
                      {l.cantidad} {l.presentacion}
                    </td>
                    <td className="py-2 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => eliminarLinea(l.uid)}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                        title="Quitar"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </form>
    </div>
  );
}