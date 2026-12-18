"use client";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import {
  ArrowLeft,
  Building2,
  MapPin,
  FileText,
  Plus,
  Trash2,
  Send,
  Save,
  CheckCircle2,
  AlertTriangle,
  Mail,
  Search,
} from "lucide-react";
import {
  cargarDatosOrdenCompraDirecta,
  crearOrdenCompraDirecta,
  marcarOrdenCompraEnviada,
  type EmpresaOption,
  type SucursalOption,
  type ProveedorOption,
  type ArticuloCompraOption,
  type OrdenCompraResumen,
} from "./actions";

const SIN_FLECHAS_NUM =
  "[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

interface LineaOcForm {
  key: string;
  articulo_id: number;
  codigo_articulo: string;
  nombre_articulo: string;
  presentacion: string;
  cantidad: number;
  costo_unitario: number;
  porcentaje_iva: number;
}

function getBrowserSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || "",
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""
  );
}

function getCookieValue(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split("=")[1]) : null;
}

function formatoMoneda(val: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(Number(val || 0));
}

function formatearProveedorNitRazon(
  nombreGuardado: string,
  proveedorId: number | null,
  listaProveedores: ProveedorOption[],
  proveedorActual?: ProveedorOption | null
): string {
  const txt = String(nombreGuardado || "").trim();
  const partes = txt.split(/\s+[—-]\s+/);
  const nitEnTexto = partes.length > 1 ? partes[0].trim() : "";
  const razonEnTexto =
    partes.length > 1 ? partes.slice(1).join(" — ").trim() : txt;

  const prov =
    (proveedorActual && proveedorActual.id === proveedorId
      ? proveedorActual
      : null) ||
    listaProveedores.find((p) => p.id === proveedorId) ||
    listaProveedores.find(
      (p) =>
        razonEnTexto &&
        p.nombre.toUpperCase() === razonEnTexto.toUpperCase()
    ) ||
    listaProveedores.find(
      (p) =>
        razonEnTexto &&
        p.nombre.toUpperCase().includes(razonEnTexto.toUpperCase())
    ) ||
    null;

  const nitFinal = nitEnTexto || String(prov?.nit || "").trim();
  const razonFinal = razonEnTexto || String(prov?.nombre || "").trim() || "PROVEEDOR";

  if (nitFinal && !razonFinal.includes(nitFinal)) {
    return `${nitFinal} — ${razonFinal}`;
  }
  return razonFinal;
}

function InputMonedaEditable({
  value,
  onChange,
  className = "",
}: {
  value: number;
  onChange: (nuevoValor: number) => void;
  className?: string;
}) {
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(String(value ?? 0));

  useEffect(() => {
    if (!editando) {
      setTexto(String(value ?? 0));
    }
  }, [value, editando]);

  if (editando) {
    return (
      <input
        type="number"
        step="any"
        autoFocus
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          const num = Number(e.target.value);
          if (Number.isFinite(num) && num >= 0) {
            onChange(num);
          }
        }}
        onBlur={() => {
          setEditando(false);
          const num = Math.max(0, Number(texto || 0));
          onChange(Number.isFinite(num) ? num : 0);
        }}
        className={`px-2 py-0.5 rounded-lg border border-indigo-400 bg-white dark:bg-zinc-900 font-mono text-right ${SIN_FLECHAS_NUM} ${className}`}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => setEditando(true)}
      title="Clic para editar costo unitario"
      className={`px-2 py-0.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-indigo-300 bg-transparent font-mono text-right cursor-text ${className}`}
    >
      {formatoMoneda(value)}
    </button>
  );
}

export default function OrdenesCompraDirectasPage() {
  const router = useRouter();
  const buscadorRef = useRef<HTMLDivElement | null>(null);

  const [mounted, setMounted] = useState<boolean>(false);
  const [usuarioId, setUsuarioId] = useState<string | null>(null);
  const [empresaId, setEmpresaId] = useState<string>("1");
  const [sucursalId, setSucursalId] = useState<string>("");
  const [empresas, setEmpresas] = useState<EmpresaOption[]>([]);
  const [sucursales, setSucursales] = useState<SucursalOption[]>([]);
  const [proveedores, setProveedores] = useState<ProveedorOption[]>([]);
  const [articulos, setArticulos] = useState<ArticuloCompraOption[]>([]);
  const [ordenes, setOrdenes] = useState<OrdenCompraResumen[]>([]);

  const [proveedorId, setProveedorId] = useState<string>("");
  const [fechaOrden, setFechaOrden] = useState<string>("");
  const [fechaEntrega, setFechaEntrega] = useState<string>("");
  const [observaciones, setObservaciones] = useState<string>("");

  const [busquedaArticulo, setBusquedaArticulo] = useState<string>("");
  const [dropdownAbierto, setDropdownAbierto] = useState<boolean>(false);
  const [articuloSeleccionadoId, setArticuloSeleccionadoId] = useState<string>("");
  const [lineas, setLineas] = useState<LineaOcForm[]>([]);

  const [cargando, setCargando] = useState<boolean>(true);
  const [guardando, setGuardando] = useState<boolean>(false);
  const [mensaje, setMensaje] = useState<{
    tipo: "ok" | "err";
    texto: string;
  } | null>(null);

  useEffect(() => {
    setMounted(true);
    const ahora = new Date();
    const yyyy = ahora.getFullYear();
    const mm = String(ahora.getMonth() + 1).padStart(2, "0");
    const dd = String(ahora.getDate()).padStart(2, "0");
    setFechaOrden(`${yyyy}-${mm}-${dd}`);
  }, []);

  useEffect(() => {
    function handleClickFuera(ev: MouseEvent) {
      if (
        buscadorRef.current &&
        !buscadorRef.current.contains(ev.target as Node)
      ) {
        setDropdownAbierto(false);
      }
    }
    document.addEventListener("mousedown", handleClickFuera);
    return () => document.removeEventListener("mousedown", handleClickFuera);
  }, []);

  const cargarEmpresasAsignadas = useCallback(async (uid: string | null) => {
    const client = getBrowserSupabase();
    if (!uid) return [] as EmpresaOption[];

    const { data: perms } = await client
      .from("usuario_permisos_tx")
      .select("empresa_id")
      .eq("usuario_id", uid);

    const idsPermitidos = Array.from(
      new Set(
        (perms || [])
          .map((p: any) => Number(p.empresa_id))
          .filter((n: number) => Number.isFinite(n) && n > 0)
      )
    );

    if (idsPermitidos.length === 0) return [] as EmpresaOption[];

    const { data: empRows } = await client
      .from("empresas")
      .select("*")
      .in("id", idsPermitidos)
      .order("id", { ascending: true });

    return (empRows || []).map((e: any) => ({
      id: Number(e.id),
      nombre:
        String(e.razon_social || "").trim() ||
        String(e.nombre_comercial || "").trim() ||
        String(e.nombre || "").trim() ||
        `Empresa #${e.id}`,
      nit: String(e.nit_identificacion || e.nit || "").trim(),
    }));
  }, []);

  const cargarTodo = useCallback(
    async (empNum: number, uid?: string | null, sucNum?: number | null) => {
      setCargando(true);
      try {
        const res = await cargarDatosOrdenCompraDirecta(
          empNum,
          uid ?? usuarioId,
          sucNum ?? (sucursalId ? Number(sucursalId) : null)
        );
        if (!res.ok) return;

        const asignadas = await cargarEmpresasAsignadas(uid ?? usuarioId);
        const listaEmpresas = (asignadas.length > 0 ? asignadas : res.empresas).sort(
          (a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" })
        );
        setEmpresas(listaEmpresas);

        if (listaEmpresas.length > 0) {
          setEmpresaId((prev) =>
            listaEmpresas.some((e) => String(e.id) === String(prev))
              ? String(prev)
              : String(listaEmpresas[0].id)
          );
        }

        setSucursales(res.sucursales);
        setProveedores(res.proveedores);
        setArticulos(res.articulos);
        setOrdenes(
          (res.ordenes || []).filter(
            (o) => String(o.estado || "").toUpperCase() !== "ENVIADA"
          )
        );

        if (res.proveedores.length > 0) {
          setProveedorId((prev) =>
            res.proveedores.some((p) => String(p.id) === prev)
              ? prev
              : String(res.proveedores[0].id)
          );
        } else {
          setProveedorId("");
        }

        if (res.articulos.length > 0) {
          setArticuloSeleccionadoId((prev) =>
            res.articulos.some((a) => String(a.id) === prev)
              ? prev
              : String(res.articulos[0].id)
          );
        } else {
          setArticuloSeleccionadoId("");
        }
      } finally {
        setCargando(false);
      }
    },
    [usuarioId, sucursalId, cargarEmpresasAsignadas]
  );

  useEffect(() => {
    if (!mounted) return;
    async function init() {
      const client = getBrowserSupabase();
      let empActiva =
        localStorage.getItem("empresa_activa") ||
        localStorage.getItem("empresa_id") ||
        getCookieValue("empresa_activa") ||
        "";
      const sucActiva =
        localStorage.getItem("sucursal_activa") ||
        getCookieValue("sucursal_activa") ||
        "";

      let uid: string | null = null;
      try {
        const { data: authData } = await client.auth.getUser();
        uid = authData?.user?.id || null;
        setUsuarioId(uid);

        if (uid) {
          const { data: perms } = await client
            .from("usuario_permisos_tx")
            .select("empresa_id, es_activa")
            .eq("usuario_id", uid);
          const activaRow = (perms || []).find((p: any) => p.es_activa);
          if (activaRow?.empresa_id) {
            empActiva = String(activaRow.empresa_id);
          }
        }
      } catch {
        // Fallback
      }

      const empNum = Number(empActiva) > 0 ? Number(empActiva) : 1;
      const sucNum = Number(sucActiva) > 0 ? Number(sucActiva) : null;
      setEmpresaId(String(empNum));
      setSucursalId(sucActiva);
      await cargarTodo(empNum, uid, sucNum);
    }

    init();
  }, [mounted, cargarTodo]);

  const handleCambioEmpresaEncabezado = (val: string) => {
    if (!val) return;
    if (empresas.length > 0 && !empresas.some((e) => String(e.id) === String(val))) {
      setMensaje({ tipo: "err", texto: "No tiene permisos para la empresa seleccionada." });
      return;
    }
    setMensaje(null);
    setEmpresaId(val);
    setSucursalId("");
    setLineas([]);
    setBusquedaArticulo("");

    if (typeof window !== "undefined") {
      const empObj = empresas.find((e) => String(e.id) === String(val));
      localStorage.setItem("empresa_activa", val);
      localStorage.setItem("empresa_id", val);
      localStorage.removeItem("sucursal_activa");
      localStorage.removeItem("sucursal_activa_nombre");
      if (empObj) {
        localStorage.setItem("empresa_activa_nombre", empObj.nombre);
        document.cookie = `empresa_activa_nombre=${encodeURIComponent(
          empObj.nombre
        )}; path=/; max-age=86400; SameSite=Lax`;
      }
      document.cookie = `empresa_activa=${encodeURIComponent(
        val
      )}; path=/; max-age=86400; SameSite=Lax`;
      document.cookie = "sucursal_activa=; path=/; max-age=0; SameSite=Lax";
      document.cookie = "sucursal_activa_nombre=; path=/; max-age=0; SameSite=Lax";
    }

    cargarTodo(Number(val), usuarioId, null);
  };

  const handleCambioSucursalEncabezado = (val: string) => {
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

    if (typeof window !== "undefined") {
      if (val) {
        const sucObj = sucursales.find((s) => String(s.id) === String(val));
        localStorage.setItem("sucursal_activa", val);
        document.cookie = `sucursal_activa=${encodeURIComponent(
          val
        )}; path=/; max-age=86400; SameSite=Lax`;
        if (sucObj) {
          localStorage.setItem("sucursal_activa_nombre", sucObj.nombre);
          document.cookie = `sucursal_activa_nombre=${encodeURIComponent(
            sucObj.nombre
          )}; path=/; max-age=86400; SameSite=Lax`;
        }
      } else {
        localStorage.removeItem("sucursal_activa");
        localStorage.removeItem("sucursal_activa_nombre");
        document.cookie = "sucursal_activa=; path=/; max-age=0; SameSite=Lax";
        document.cookie = "sucursal_activa_nombre=; path=/; max-age=0; SameSite=Lax";
      }
    }

    if (empresaId) {
      cargarTodo(Number(empresaId), usuarioId, val ? Number(val) : null);
    }
  };

  const empresaNombre = useMemo(() => {
    const found = empresas.find((e) => String(e.id) === String(empresaId));
    return found ? found.nombre.toUpperCase() : "EMPRESA";
  }, [empresas, empresaId]);

  const sucursalesFiltradas = useMemo(
    () =>
      sucursales.filter(
        (s) => !empresaId || String(s.empresa_id) === String(empresaId)
      ),
    [sucursales, empresaId]
  );

  const proveedorActual = useMemo(
    () => proveedores.find((p) => String(p.id) === proveedorId) || null,
    [proveedores, proveedorId]
  );

  const articulosFiltrados = useMemo(() => {
    const q = busquedaArticulo.trim().toLowerCase();
    if (!q) return articulos.slice(0, 40);
    return articulos
      .filter(
        (a) =>
          a.codigo.toLowerCase().includes(q) ||
          a.nombre.toLowerCase().includes(q) ||
          a.presentacion.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [articulos, busquedaArticulo]);

  const agregarArticuloObjeto = (art: ArticuloCompraOption) => {
    setArticuloSeleccionadoId(String(art.id));
    setBusquedaArticulo(`${art.codigo} — ${art.nombre}`);
    setDropdownAbierto(false);

    setLineas((prev) => {
      const existenteIdx = prev.findIndex((l) => l.articulo_id === art.id);
      if (existenteIdx >= 0) {
        return prev.map((l, i) =>
          i === existenteIdx ? { ...l, cantidad: Number(l.cantidad || 0) + 1 } : l
        );
      }
      return [
        ...prev,
        {
          key: `${art.id}-${Date.now()}`,
          articulo_id: art.id,
          codigo_articulo: art.codigo,
          nombre_articulo: art.nombre,
          presentacion: art.presentacion,
          cantidad: 1,
          costo_unitario: art.costo_unitario,
          porcentaje_iva: art.porcentaje_iva,
        },
      ];
    });
  };

  const handleAgregarArticulo = () => {
    if (!mounted || articulos.length === 0) return;
    const art =
      articulos.find((a) => String(a.id) === articuloSeleccionadoId) ||
      articulosFiltrados[0];
    if (!art) return;
    agregarArticuloObjeto(art);
  };

  const totales = useMemo(() => {
    let subtotal = 0;
    let totalIva = 0;
    for (const l of lineas) {
      const cant = Math.max(0, Number(l.cantidad || 0));
      const costo = Math.max(0, Number(l.costo_unitario || 0));
      const iva = Math.max(0, Number(l.porcentaje_iva || 0));
      const base = cant * costo;
      subtotal += base;
      totalIva += base * (iva / 100);
    }
    return {
      subtotal,
      totalIva,
      total: subtotal + totalIva,
    };
  }, [lineas]);

  const abrirCorreoProveedor = (oc: {
    consecutivo: string;
    proveedor_nombre: string;
    proveedor_email?: string;
    total: number;
    fecha: string;
  }) => {
    if (typeof window === "undefined") return;
    const asunto = encodeURIComponent(
      `Orden de Compra ${oc.consecutivo} - ${empresaNombre}`
    );
    const cuerpo = encodeURIComponent(
      `Estimado/a ${oc.proveedor_nombre},\n\n` +
        `Compartimos la Orden de Compra ${oc.consecutivo} con fecha ${oc.fecha} por un total de ${formatoMoneda(
          oc.total
        )}.\n\n` +
        `Agradecemos confirmar su recepción y fecha estimada de entrega.\n\n` +
        `Cordialmente,\n${empresaNombre}`
    );
    const destino = oc.proveedor_email
      ? encodeURIComponent(oc.proveedor_email)
      : "";
    window.open(`mailto:${destino}?subject=${asunto}&body=${cuerpo}`, "_blank");
  };

  const handleGuardarOc = async (enviarAlProveedor: boolean) => {
    if (!mounted || guardando) return;
    setMensaje(null);

    if (!empresaId) {
      setMensaje({ tipo: "err", texto: "Seleccione una empresa." });
      return;
    }
    if (!proveedorActual) {
      setMensaje({ tipo: "err", texto: "Seleccione un proveedor." });
      return;
    }
    if (!fechaOrden) {
      setMensaje({ tipo: "err", texto: "Ingrese la fecha de la orden." });
      return;
    }
    if (lineas.length === 0) {
      setMensaje({
        tipo: "err",
        texto: "Agregue al menos un artículo a la orden de compra.",
      });
      return;
    }

    const proveedorEtiqueta = formatearProveedorNitRazon(
      proveedorActual.nombre,
      proveedorActual.id,
      proveedores,
      proveedorActual
    );

    setGuardando(true);
    const res = await crearOrdenCompraDirecta({
      empresa_id: Number(empresaId),
      sucursal_id: sucursalId ? Number(sucursalId) : null,
      proveedor_id: proveedorActual.id,
      proveedor_nit: proveedorActual.nit,
      proveedor_nombre: proveedorEtiqueta,
      fecha_orden: fechaOrden,
      fecha_entrega_estimada: fechaEntrega || null,
      observaciones: observaciones.trim(),
      enviarAlProveedor,
      items: lineas,
    });
    setGuardando(false);

    if (!res.ok) {
      setMensaje({
        tipo: "err",
        texto: res.error || "No se pudo guardar la orden de compra.",
      });
      return;
    }

    setMensaje({
      tipo: "ok",
      texto: `Orden de Compra ${res.consecutivo} guardada en estado ${res.estado} por ${formatoMoneda(
        res.totalOrden || 0
      )}.`,
    });

    if (enviarAlProveedor) {
      abrirCorreoProveedor({
        consecutivo: res.consecutivo || "",
        proveedor_nombre: proveedorEtiqueta,
        proveedor_email: proveedorActual.email,
        total: res.totalOrden || totales.total,
        fecha: fechaOrden,
      });
    }

    setLineas([]);
    setObservaciones("");
    setBusquedaArticulo("");
    await cargarTodo(
      Number(empresaId),
      usuarioId,
      sucursalId ? Number(sucursalId) : null
    );
  };

  const handleEnviarExistente = async (oc: OrdenCompraResumen) => {
    setMensaje(null);
    const res = await marcarOrdenCompraEnviada(oc.id);
    if (!res.ok) {
      setMensaje({ tipo: "err", texto: res.error || "No se pudo actualizar." });
      return;
    }
    const proveedorEtiqueta = formatearProveedorNitRazon(
      oc.proveedor_nombre,
      oc.proveedor_id,
      proveedores
    );
    abrirCorreoProveedor({
      consecutivo: oc.consecutivo,
      proveedor_nombre: proveedorEtiqueta,
      proveedor_email: oc.proveedor_email,
      total: oc.total_orden,
      fecha: oc.fecha_orden,
    });
    setMensaje({
      tipo: "ok",
      texto: `Orden ${oc.consecutivo} marcada como ENVIADA a ${proveedorEtiqueta}.`,
    });
    await cargarTodo(
      Number(empresaId),
      usuarioId,
      sucursalId ? Number(sucursalId) : null
    );
  };

  const bloqueaAgregar = !mounted || articulos.length === 0;
  const bloqueaGuardar = !mounted || guardando || lineas.length === 0;

  if (!mounted) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-6 text-xs text-zinc-500">
        Cargando órdenes de compra directas...
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-4 space-y-4 text-xs">
      {/* ENCABEZADO */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-4 py-3 rounded-2xl shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => router.push("/inventarios/compras")}
            className="inline-flex items-center justify-center p-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="p-2 rounded-xl bg-indigo-600 text-white shadow-sm shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100 truncate">
              Órdenes de Compra Directas (Sin Pedido)
            </h1>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              Crea órdenes de compra directamente al proveedor y envíalas por correo.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-bold shrink-0">
          <div className="flex items-center gap-1.5 text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 px-3 py-1 rounded-xl border border-indigo-200 dark:border-indigo-800">
            <Building2 className="w-3.5 h-3.5 shrink-0" />
            <select
              aria-label="Empresa activa"
              value={empresaId}
              disabled={empresas.length <= 1}
              onChange={(e) => handleCambioEmpresaEncabezado(e.target.value)}
              className="bg-transparent font-bold text-indigo-700 dark:text-indigo-300 focus:outline-none cursor-pointer disabled:cursor-default max-w-[190px] truncate"
            >
              {empresas.length === 0 ? (
                <option value={empresaId || "1"} className="dark:bg-zinc-900">
                  {empresaNombre}
                </option>
              ) : (
                empresas.map((emp) => (
                  <option
                    key={emp.id}
                    value={String(emp.id)}
                    className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                  >
                    {emp.nombre}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="flex items-center gap-1.5 text-zinc-700 dark:text-zinc-200 bg-zinc-50 dark:bg-zinc-800 px-3 py-1 rounded-xl border border-zinc-200 dark:border-zinc-700">
            <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <select
              aria-label="Sucursal activa"
              value={sucursalId}
              disabled={!empresaId}
              onChange={(e) => handleCambioSucursalEncabezado(e.target.value)}
              className="bg-transparent font-semibold text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer disabled:opacity-60 max-w-[180px] truncate"
            >
              <option
                value=""
                className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
              >
                Principal
              </option>
              {sucursalesFiltradas.map((s) => (
                <option
                  key={s.id}
                  value={String(s.id)}
                  className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                >
                  {s.nombre}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {mensaje && (
        <div
          className={`px-4 py-2.5 rounded-xl font-semibold flex items-center gap-2 border ${
            mensaje.tipo === "ok"
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : "bg-red-50 text-red-600 border-red-200"
          }`}
        >
          {mensaje.tipo === "ok" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{mensaje.texto}</span>
        </div>
      )}

      {/* FORMULARIO NUEVA ORDEN DE COMPRA DIRECTA */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-sm space-y-4">
        <div className="font-bold text-zinc-800 dark:text-zinc-200 pb-2 border-b border-zinc-100 dark:border-zinc-800">
          Nueva Orden de Compra Directa
        </div>

        {/* UNA SOLA FILA: PROVEEDOR, FECHAS, BUSCADOR DE ARTÍCULO Y AGREGAR ÍTEM */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-end pt-1">
          <div className="lg:col-span-3">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1 truncate">
              Proveedor *
            </label>
            <select
              value={proveedorId}
              onChange={(e) => setProveedorId(e.target.value)}
              className="w-full h-[34px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-bold cursor-pointer truncate"
            >
              {proveedores.length === 0 ? (
                <option value="">Sin proveedores</option>
              ) : (
                proveedores.map((p) => (
                  <option key={p.id} value={String(p.id)} className="dark:bg-zinc-900">
                    {p.nit ? `${p.nit} — ${p.nombre}` : p.nombre}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1 truncate">
              Fecha Orden *
            </label>
            <input
              type="date"
              value={fechaOrden}
              onChange={(e) => setFechaOrden(e.target.value)}
              className="w-full h-[34px] px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono text-[11px]"
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1 truncate">
              Entrega Estimada
            </label>
            <input
              type="date"
              value={fechaEntrega}
              onChange={(e) => setFechaEntrega(e.target.value)}
              className="w-full h-[34px] px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono text-[11px]"
            />
          </div>

          <div ref={buscadorRef} className="relative lg:col-span-3">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1 truncate">
              Buscar Artículo (código o nombre)
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={busquedaArticulo}
                onFocus={() => setDropdownAbierto(true)}
                onChange={(e) => {
                  setBusquedaArticulo(e.target.value);
                  setDropdownAbierto(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAgregarArticulo();
                  }
                }}
                placeholder={
                  articulos.length === 0
                    ? "Sin artículos activos"
                    : "Escribe código o nombre..."
                }
                className="w-full h-[34px] pl-8 pr-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-semibold"
              />
            </div>

            {dropdownAbierto && articulosFiltrados.length > 0 && (
              <div className="absolute z-30 mt-1 w-full min-w-[340px] max-h-60 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-lg divide-y divide-zinc-100 dark:divide-zinc-800">
                {articulosFiltrados.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => agregarArticuloObjeto(a)}
                    className="w-full text-left px-3 py-2 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-indigo-600 mr-2">
                        {a.codigo}
                      </span>
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                        {a.nombre}
                      </span>
                      <span className="text-[11px] text-zinc-400 ml-1.5">
                        ({a.presentacion})
                      </span>
                    </div>
                    <span className="font-mono font-bold text-zinc-700 dark:text-zinc-300 shrink-0">
                      {formatoMoneda(a.costo_unitario)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-2">
            <button
              type="button"
              onClick={handleAgregarArticulo}
              aria-disabled={bloqueaAgregar}
              className={`w-full h-[34px] inline-flex items-center justify-center gap-1 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold whitespace-nowrap ${
                bloqueaAgregar ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
              }`}
            >
              <Plus className="w-4 h-4 shrink-0" />
              Agregar Ítem
            </button>
          </div>
        </div>

        {/* TABLA DE ÍTEMS */}
        <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                <th className="py-1.5 px-3">Código</th>
                <th className="py-1.5 px-3">Artículo</th>
                <th className="py-1.5 px-3 text-right">Cantidad</th>
                <th className="py-1.5 px-3 text-right">Costo Unit.</th>
                <th className="py-1.5 px-3 text-right">IVA ($ / %)</th>
                <th className="py-1.5 px-3 text-right">Subtotal</th>
                <th className="py-1.5 px-3 text-center">Quitar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {lineas.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-4 px-3 text-center text-zinc-400">
                    Agrega artículos para armar la orden de compra directa.
                  </td>
                </tr>
              ) : (
                lineas.map((l, idx) => {
                  const cant = Number(l.cantidad || 0);
                  const costo = Number(l.costo_unitario || 0);
                  const ivaPct = Number(l.porcentaje_iva || 0);
                  const sub = cant * costo;
                  const valIva = sub * (ivaPct / 100);

                  return (
                    <tr key={l.key}>
                      <td className="py-1 px-3 font-mono font-bold text-indigo-600 whitespace-nowrap">
                        {l.codigo_articulo}
                      </td>
                      <td className="py-1 px-3 font-semibold">{l.nombre_articulo}</td>
                      <td className="py-1 px-3 text-right whitespace-nowrap">
                        <input
                          type="number"
                          step="any"
                          value={l.cantidad}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value || 0));
                            setLineas((prev) =>
                              prev.map((it, i) =>
                                i === idx ? { ...it, cantidad: val } : it
                              )
                            );
                          }}
                          className={`w-20 text-right px-2 py-0.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono font-bold ${SIN_FLECHAS_NUM}`}
                        />
                      </td>
                      <td className="py-1 px-3 text-right whitespace-nowrap">
                        <InputMonedaEditable
                          value={l.costo_unitario}
                          onChange={(val) => {
                            setLineas((prev) =>
                              prev.map((it, i) =>
                                i === idx ? { ...it, costo_unitario: val } : it
                              )
                            );
                          }}
                          className="w-28"
                        />
                      </td>
                      <td className="py-1 px-3 text-right font-mono whitespace-nowrap">
                        <span className="font-semibold">{formatoMoneda(valIva)}</span>{" "}
                        <span className="text-[11px] text-zinc-500">({ivaPct}%)</span>
                      </td>
                      <td className="py-1 px-3 text-right font-mono font-bold whitespace-nowrap">
                        {formatoMoneda(sub)}
                      </td>
                      <td className="py-1 px-3 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            setLineas((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* OBSERVACIONES, TOTALES Y BOTONES GUARDAR / ENVIAR */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-2 border-t border-zinc-100 dark:border-zinc-800">
          <div className="flex-1">
            <input
              type="text"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder="Observaciones o condiciones de entrega para el proveedor..."
              className="w-full px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 bg-zinc-50 dark:bg-zinc-800/50 px-4 py-2 rounded-xl">
            <div>
              <span className="text-zinc-500">Subtotal: </span>
              <strong className="font-mono">{formatoMoneda(totales.subtotal)}</strong>
            </div>
            <div>
              <span className="text-zinc-500">IVA: </span>
              <strong className="font-mono">{formatoMoneda(totales.totalIva)}</strong>
            </div>
            <div>
              <span className="text-zinc-500">Total OC: </span>
              <strong className="font-mono text-indigo-600 text-sm">
                {formatoMoneda(totales.total)}
              </strong>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-disabled={bloqueaGuardar}
              onClick={() => handleGuardarOc(false)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-900 text-white font-bold ${
                bloqueaGuardar ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
              }`}
            >
              <Save className="w-4 h-4" />
              Guardar OC
            </button>
            <button
              type="button"
              aria-disabled={bloqueaGuardar}
              onClick={() => handleGuardarOc(true)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold ${
                bloqueaGuardar ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
              }`}
            >
              <Send className="w-4 h-4" />
              Guardar y Enviar al Proveedor
            </button>
          </div>
        </div>
      </div>

      {/* LISTADO DE ÓRDENES DE COMPRA PENDIENTES POR ENVIAR */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 font-bold text-zinc-800 dark:text-zinc-200">
          Órdenes de Compra Pendientes por Enviar ({cargando ? "..." : ordenes.length})
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                <th className="py-1.5 px-3">Consecutivo</th>
                <th className="py-1.5 px-3">Fecha</th>
                <th className="py-1.5 px-3">Proveedor</th>
                <th className="py-1.5 px-3">Estado</th>
                <th className="py-1.5 px-3 text-right">Total</th>
                <th className="py-1.5 px-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {ordenes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 px-3 text-center text-zinc-400">
                    No hay órdenes de compra pendientes por enviar para esta empresa.
                  </td>
                </tr>
              ) : (
                ordenes.map((oc) => (
                  <tr
                    key={oc.id}
                    className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30"
                  >
                    <td className="py-1.5 px-3 font-mono font-bold text-indigo-600 whitespace-nowrap">
                      {oc.consecutivo}
                    </td>
                    <td className="py-1.5 px-3 font-mono whitespace-nowrap">
                      {oc.fecha_orden}
                    </td>
                    <td className="py-1.5 px-3 font-semibold">
                      {formatearProveedorNitRazon(
                        oc.proveedor_nombre,
                        oc.proveedor_id,
                        proveedores
                      )}
                    </td>
                    <td className="py-1.5 px-3 whitespace-nowrap">
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-md border bg-amber-50 text-amber-700 border-amber-200">
                        {oc.estado}
                      </span>
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                      {formatoMoneda(oc.total_orden)}
                    </td>
                    <td className="py-1.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleEnviarExistente(oc)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-[11px] cursor-pointer"
                      >
                        <Mail className="w-3 h-3" />
                        Enviar OC
                      </button>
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