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
  ClipboardList,
  Plus,
  Trash2,
  Pencil,
  Search,
  Save,
  CheckCircle2,
  AlertTriangle,
  Package,
  Building,
  Truck,
  FolderPlus,
  FileEdit,
  Upload,
  Download,
  ShieldCheck,
  FileSpreadsheet,
  ArrowRightLeft,
  X,
} from "lucide-react";
import {
  cargarCatalogosOrdenesPedido,
  listarDatosOrdenesPedidoEmpresa,
  crearAreaEmpresaRapida,
  cargarDetalleOrdenPedido,
  aprobarOrdenPedido,
  convertirPedidoInternoAExterno,
  consolidarOrdenCompraDesdeProveedor,
  guardarOrdenPedido,
  sincronizarContextoOrdenesPedido,
  type TipoPedidoOrden,
  type OpcionSelect,
  type AreaEmpresaOption,
  type ProveedorOption,
  type ArticuloPedidoOption,
  type OrdenPedidoResumen,
} from "./actions";

interface LineaPedidoUi {
  uid: string;
  articulo_id: number;
  codigo: string;
  nombre: string;
  foto_url: string;
  presentacion: string;
  cantidad: number;
  costo_estimado: number;
  porcentaje_iva: number;
  valor_iva: number;
  total_linea: number;
  lote_codigo: string;
  observacion_linea: string;
}

interface LineaOcModal {
  key: string;
  orden_pedido_id: number | null;
  articulo_id: number;
  codigo_articulo: string;
  nombre_articulo: string;
  foto_url: string | null;
  presentacion: string;
  cantidad: number;
  costo_unitario: number;
  porcentaje_iva: number;
}

const SIN_FLECHAS_NUM =
  "[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

function normalizarDigitos(s: string): string {
  return s.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
}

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

function crearConsecutivoPrePedido(tipo: TipoPedidoOrden): string {
  const prefijo = tipo === "INTERNO" ? "PRE-OPI" : "PRE-OPE";
  const ahora = new Date();
  const yyyymm = `${ahora.getFullYear()}${String(ahora.getMonth() + 1).padStart(2, "0")}`;
  const sufijo = String(Date.now()).slice(-6);
  return `${prefijo}-${yyyymm}-${sufijo}`;
}

function MiniaturaFoto({ src, alt }: { src?: string; alt: string }) {
  const url = (src || "").trim();
  if (!url) {
    return (
      <div className="w-7 h-7 rounded-md bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-400 shrink-0">
        <Package className="w-3.5 h-3.5" />
      </div>
    );
  }
  return (
    <img
      src={url}
      alt={alt}
      className="w-7 h-7 rounded-md object-cover border border-zinc-200 dark:border-zinc-700 bg-white shrink-0"
    />
  );
}

function formatoMoneda(val: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(Number(val || 0));
}

export default function OrdenesPedidosPage() {
  const router = useRouter();
  const usuarioIdRef = useRef<string | null>(null);
  const inicializadoRef = useRef<boolean>(false);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const [isMounted, setIsMounted] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);

  const [usuarioId, setUsuarioId] = useState("");
  const [usuarioNombre, setUsuarioNombre] = useState("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState("OPERADOR");
  const [usuarioAreaId, setUsuarioAreaId] = useState<number | null>(null);

  const [empresas, setEmpresas] = useState<OpcionSelect[]>([]);
  const [sucursales, setSucursales] = useState<OpcionSelect[]>([]);
  const [areas, setAreas] = useState<AreaEmpresaOption[]>([]);
  const [proveedores, setProveedores] = useState<ProveedorOption[]>([]);
  const [articulos, setArticulos] = useState<ArticuloPedidoOption[]>([]);
  const [ordenesRecientes, setOrdenesRecientes] = useState<OrdenPedidoResumen[]>([]);

  const [empresaId, setEmpresaId] = useState("");
  const [sucursalId, setSucursalId] = useState("");

  const [tipoPedido, setTipoPedido] = useState<TipoPedidoOrden>("INTERNO");

  const [ordenEditId, setOrdenEditId] = useState<number | null>(null);
  const [consecutivoActual, setConsecutivoActual] = useState<string>("");
  const [estadoPedido, setEstadoPedido] = useState<
    "BORRADOR" | "SOLICITADO" | "APROBADO"
  >("BORRADOR");

  const hoyIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [fechaPedido, setFechaPedido] = useState(hoyIso);
  const [fechaRequerida, setFechaRequerida] = useState("");
  const [prioridad, setPrioridad] = useState("NORMAL");
  const [areaId, setAreaId] = useState("");
  const [creandoArea, setCreandoArea] = useState(false);
  const [nuevaAreaNombre, setNuevaAreaNombre] = useState("");

  const [proveedorTexto, setProveedorTexto] = useState("");
  const [proveedorId, setProveedorId] = useState<number | null>(null);
  const [dropdownProvAbierto, setDropdownProvAbierto] = useState(false);

  const [observaciones, setObservaciones] = useState("");

  const [busquedaArticulo, setBusquedaArticulo] = useState("");
  const [dropdownArtAbierto, setDropdownArtAbierto] = useState(false);
  const [articuloSeleccionado, setArticuloSeleccionado] =
    useState<ArticuloPedidoOption | null>(null);
  const [cantidadNueva, setCantidadNueva] = useState("1");
  const [costoNuevo, setCostoNuevo] = useState("0");
  const [ivaNuevo, setIvaNuevo] = useState("0");
  const [loteNuevo, setLoteNuevo] = useState("");
  const [obsLineaNueva, setObsLineaNueva] = useState("");
  const [editandoLineaUid, setEditandoLineaUid] = useState<string | null>(null);

  const [filtroLineas, setFiltroLineas] = useState("");
  const [lineas, setLineas] = useState<LineaPedidoUi[]>([]);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "err"; texto: string } | null>(
    null
  );

  // Modal / Formulario Elaboración Orden de Compra
  const [modalOcAbierto, setModalOcAbierto] = useState(false);
  const [ocProveedorId, setOcProveedorId] = useState<number | null>(null);
  const [ocProveedorNombre, setOcProveedorNombre] = useState("");
  const [ocPedidoIds, setOcPedidoIds] = useState<number[]>([]);
  const [ocConsecutivosOrigen, setOcConsecutivosOrigen] = useState<string[]>([]);
  const [ocFechaEntrega, setOcFechaEntrega] = useState("");
  const [ocObservaciones, setOcObservaciones] = useState("");
  const [ocLineas, setOcLineas] = useState<LineaOcModal[]>([]);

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

  const refrescarEmpresa = useCallback(
    async (empNum: number, areaUsuarioPreferida?: number | null) => {
      if (!empNum) return;
      const res = await listarDatosOrdenesPedidoEmpresa(empNum);
      setAreas(res.areas);
      setProveedores(res.proveedores);
      setArticulos(res.articulos);
      setOrdenesRecientes(res.ordenes);

      const areaObj =
        res.areas.find((a) => a.id === Number(areaUsuarioPreferida)) ||
        res.areas[0] ||
        null;
      setAreaId(areaObj ? String(areaObj.id) : "");

      if (res.error) {
        setMensaje({ tipo: "err", texto: res.error });
      }
    },
    []
  );

  useEffect(() => {
    setIsMounted(true);
    setConsecutivoActual(crearConsecutivoPrePedido("INTERNO"));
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
        } = await cargarCatalogosOrdenesPedido(uid);

        if (cancelado) return;

        const nombreUsr =
          [perfil?.nombres, perfil?.apellidos].filter(Boolean).join(" ").trim() ||
          perfil?.email ||
          "USUARIO ACTIVO";

        const areaUsr = perfil?.area_id ? Number(perfil.area_id) : null;
        setUsuarioAreaId(areaUsr);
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
          await refrescarEmpresa(Number(empInicial), areaUsr);
        }
      } catch (err) {
        console.error("Error cargando órdenes de pedido:", err);
      } finally {
        if (!cancelado) setCargando(false);
      }
    }

    init();
    return () => {
      cancelado = true;
    };
  }, [isMounted, router, resolverUsuarioId, refrescarEmpresa]);

  const iniciarNuevoPrePedido = (nuevoTipo: TipoPedidoOrden) => {
    setOrdenEditId(null);
    setEstadoPedido("BORRADOR");
    setConsecutivoActual(crearConsecutivoPrePedido(nuevoTipo));
    setLineas([]);
    setFiltroLineas("");
    setObservaciones("");
    setProveedorId(null);
    setProveedorTexto("");
    setEditandoLineaUid(null);
    setArticuloSeleccionado(null);
    setBusquedaArticulo("");
  };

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
      await sincronizarContextoOrdenesPedido({
        usuarioId: uid,
        empresaId: empNum,
        sucursalId: sucNum,
      });
    }

    if (empNum) {
      await refrescarEmpresa(empNum, usuarioAreaId);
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
    iniciarNuevoPrePedido(tipoPedido);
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
    await aplicarContexto(empresaId, val);
  };

  const handleCrearAreaRapida = async () => {
    if (!empresaId || !nuevaAreaNombre.trim()) return;
    const uid = usuarioId || (await resolverUsuarioId()) || undefined;
    const res = await crearAreaEmpresaRapida({
      empresa_id: Number(empresaId),
      sucursal_id: sucursalId ? Number(sucursalId) : null,
      codigo: "",
      nombre: nuevaAreaNombre,
      usuario_id: uid,
    });
    if (!res.ok || !res.area) {
      setMensaje({ tipo: "err", texto: res.error || "No se pudo crear el área." });
      return;
    }
    setAreas((prev) => [...prev, res.area!]);
    setAreaId(String(res.area.id));
    setUsuarioAreaId(res.area.id);
    setNuevaAreaNombre("");
    setCreandoArea(false);
    setMensaje({
      tipo: "ok",
      texto: `Área "${res.area.nombre}" creada y asignada a tu usuario.`,
    });
  };

  const sucursalesEmpresa = sucursales.filter(
    (s) => !empresaId || String(s.empresa_id) === empresaId
  );

  const areaSeleccionadaObj = useMemo(
    () => areas.find((a) => String(a.id) === areaId) || null,
    [areas, areaId]
  );

  const proveedoresFiltrados = useMemo(() => {
    const q = proveedorTexto.trim();
    if (!q) return proveedores.slice(0, 25);
    const lower = q.toLowerCase();
    const norm = normalizarDigitos(q);

    return proveedores
      .filter((p) => {
        const nitBase = p.nit ? p.nit.split("-")[0] : "";
        return (
          p.nombre.toLowerCase().includes(lower) ||
          p.etiqueta.toLowerCase().includes(lower) ||
          (p.nit && p.nit.toLowerCase().includes(lower)) ||
          (norm &&
            p.nit &&
            (normalizarDigitos(p.nit).includes(norm) ||
              normalizarDigitos(nitBase).includes(norm)))
        );
      })
      .slice(0, 25);
  }, [proveedores, proveedorTexto]);

  const seleccionarProveedor = (prov: ProveedorOption) => {
    setProveedorId(prov.id);
    setProveedorTexto(prov.etiqueta);
    setDropdownProvAbierto(false);
  };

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

  const seleccionarArticulo = (art: ArticuloPedidoOption) => {
    setArticuloSeleccionado(art);
    setBusquedaArticulo(`${art.codigo} — ${art.nombre}`);
    setDropdownArtAbierto(false);
    setCostoNuevo(String(art.costo_unitario || 0));
    setIvaNuevo(String(art.porcentaje_iva || 0));
    setLoteNuevo(art.lote_codigo || "");
  };

  const agregarOActualizarLinea = () => {
    setMensaje(null);
    if (!articuloSeleccionado) {
      setMensaje({ tipo: "err", texto: "Seleccione un artículo de la lista." });
      return;
    }
    const cant = Number(cantidadNueva);
    if (!Number.isFinite(cant) || cant <= 0) {
      setMensaje({ tipo: "err", texto: "Ingrese una cantidad mayor a cero." });
      return;
    }

    const esInterno = tipoPedido === "INTERNO";
    const costo = esInterno ? 0 : Math.max(0, Number(costoNuevo || 0));
    const pctIva = esInterno ? 0 : Math.max(0, Number(ivaNuevo || 0));
    const base = cant * costo;
    const valIva = base * (pctIva / 100);
    const totalLinea = base + valIva;

    const nuevaLinea: LineaPedidoUi = {
      uid:
        editandoLineaUid ||
        `${articuloSeleccionado.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      articulo_id: articuloSeleccionado.id,
      codigo: articuloSeleccionado.codigo,
      nombre: articuloSeleccionado.nombre,
      foto_url: articuloSeleccionado.foto_url || "",
      presentacion: articuloSeleccionado.presentacion,
      cantidad: cant,
      costo_estimado: costo,
      porcentaje_iva: pctIva,
      valor_iva: valIva,
      total_linea: totalLinea,
      lote_codigo: loteNuevo.trim().toUpperCase(),
      observacion_linea: obsLineaNueva.trim(),
    };

    if (editandoLineaUid) {
      setLineas((prev) =>
        prev.map((l) => (l.uid === editandoLineaUid ? nuevaLinea : l))
      );
      setEditandoLineaUid(null);
    } else {
      setLineas((prev) => [...prev, nuevaLinea]);
    }

    setArticuloSeleccionado(null);
    setBusquedaArticulo("");
    setCantidadNueva("1");
    setCostoNuevo("0");
    setIvaNuevo("0");
    setLoteNuevo("");
    setObsLineaNueva("");
  };

  const iniciarEdicionLinea = (linea: LineaPedidoUi) => {
    const artCatalogo = articulos.find((a) => a.id === linea.articulo_id) || {
      id: linea.articulo_id,
      empresa_id: Number(empresaId),
      codigo: linea.codigo,
      nombre: linea.nombre,
      foto_url: linea.foto_url,
      presentacion: linea.presentacion,
      codigo_barras: linea.codigo,
      costo_unitario: linea.costo_estimado,
      maneja_iva: linea.porcentaje_iva > 0,
      porcentaje_iva: linea.porcentaje_iva,
      lote_codigo: linea.lote_codigo,
    };

    setEditandoLineaUid(linea.uid);
    setArticuloSeleccionado(artCatalogo);
    setBusquedaArticulo(`${linea.codigo} — ${linea.nombre}`);
    setCantidadNueva(String(linea.cantidad));
    setCostoNuevo(String(linea.costo_estimado));
    setIvaNuevo(String(linea.porcentaje_iva));
    setLoteNuevo(linea.lote_codigo || "");
    setObsLineaNueva(linea.observacion_linea || "");
  };

  const eliminarLinea = (uid: string) => {
    if (editandoLineaUid === uid) {
      setEditandoLineaUid(null);
    }
    setLineas((prev) => prev.filter((l) => l.uid !== uid));
  };

  const handleDescargarPlantillaCsv = () => {
    const contenido =
      "codigo,cantidad,costo_estimado,porcentaje_iva\nPAP-RES-000001,10,14500,19\nREP-RIN-000001,4,125000,0\n";
    const blob = new Blob([contenido], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "plantilla_pedido_externo.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCargarArchivoMasivo = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMensaje(null);

    try {
      const texto = await file.text();
      const filas = texto
        .split(/\r?\n/)
        .map((r) => r.trim())
        .filter(Boolean);

      if (filas.length === 0) {
        setMensaje({ tipo: "err", texto: "El archivo está vacío." });
        return;
      }

      const mapaPorCodigo = new Map<string, ArticuloPedidoOption>();
      for (const art of articulos) {
        mapaPorCodigo.set(art.codigo.trim().toLowerCase(), art);
        if (art.codigo_barras) {
          mapaPorCodigo.set(art.codigo_barras.trim().toLowerCase(), art);
        }
      }

      const nuevasLineas: LineaPedidoUi[] = [];
      let noEncontrados = 0;

      for (let i = 0; i < filas.length; i++) {
        const sep = filas[i].includes("\t")
          ? "\t"
          : filas[i].includes(";")
            ? ";"
            : ",";
        const cols = filas[i].split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
        if (i === 0 && cols[0]?.toLowerCase().includes("codigo")) {
          continue;
        }

        const cod = (cols[0] || "").toLowerCase();
        const cant = Number(cols[1] || 0);
        if (!cod || !Number.isFinite(cant) || cant <= 0) continue;

        const art = mapaPorCodigo.get(cod);
        if (!art) {
          noEncontrados += 1;
          continue;
        }

        const costo =
          cols[2] !== undefined && cols[2] !== "" && Number.isFinite(Number(cols[2]))
            ? Math.max(0, Number(cols[2]))
            : Number(art.costo_unitario || 0);
        const pctIva =
          cols[3] !== undefined && cols[3] !== "" && Number.isFinite(Number(cols[3]))
            ? Math.max(0, Number(cols[3]))
            : Number(art.porcentaje_iva || 0);

        const base = cant * costo;
        const valIva = base * (pctIva / 100);

        nuevasLineas.push({
          uid: `${art.id}-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
          articulo_id: art.id,
          codigo: art.codigo,
          nombre: art.nombre,
          foto_url: art.foto_url || "",
          presentacion: art.presentacion,
          cantidad: cant,
          costo_estimado: costo,
          porcentaje_iva: pctIva,
          valor_iva: valIva,
          total_linea: base + valIva,
          lote_codigo: art.lote_codigo || "",
          observacion_linea: "",
        });
      }

      if (nuevasLineas.length === 0) {
        setMensaje({
          tipo: "err",
          texto: "No se encontraron artículos válidos en el archivo cargado.",
        });
        return;
      }

      setLineas((prev) => [...prev, ...nuevasLineas]);
      setMensaje({
        tipo: "ok",
        texto: `Cargados ${nuevasLineas.length} ítems desde hoja de cálculo${
          noEncontrados > 0 ? ` (${noEncontrados} códigos no encontrados)` : ""
        }.`,
      });
    } catch {
      setMensaje({
        tipo: "err",
        texto: "No se pudo leer el archivo de hoja de cálculo.",
      });
    } finally {
      if (csvInputRef.current) csvInputRef.current.value = "";
    }
  };

  const retomarBorrador = async (orden: OrdenPedidoResumen) => {
    setMensaje(null);
    const det = await cargarDetalleOrdenPedido(orden.id);
    if (!det.ok) {
      setMensaje({
        tipo: "err",
        texto: det.error || "No se pudo cargar el borrador.",
      });
      return;
    }

    setTipoPedido(orden.tipo_pedido);
    setOrdenEditId(orden.id);
    setConsecutivoActual(orden.consecutivo);
    setEstadoPedido("BORRADOR");
    setFechaPedido(orden.fecha_pedido || hoyIso);
    setFechaRequerida(orden.fecha_requerida || "");
    setPrioridad(orden.prioridad || "NORMAL");
    if (orden.area_id) setAreaId(String(orden.area_id));
    setProveedorId(orden.proveedor_id || null);
    setProveedorTexto(orden.proveedor_nombre || "");
    setObservaciones(orden.observaciones || "");
    setFiltroLineas("");
    setEditandoLineaUid(null);

    setLineas(
      det.lineas.map((l: any, idx: number) => ({
        uid: `${l.articulo_id}-${idx}-${Date.now()}`,
        articulo_id: l.articulo_id,
        codigo: l.codigo,
        nombre: l.nombre,
        foto_url: l.foto_url || "",
        presentacion: l.presentacion || "UNIDAD",
        cantidad: Number(l.cantidad || 1),
        costo_estimado: Number(l.costo_estimado || 0),
        porcentaje_iva: Number(l.porcentaje_iva || 0),
        valor_iva: Number(l.valor_iva || 0),
        total_linea: Number(l.total_linea || 0),
        lote_codigo: l.lote_codigo || "",
        observacion_linea: l.observacion_linea || "",
      }))
    );

    setMensaje({
      tipo: "ok",
      texto: `Pre-pedido ${orden.consecutivo} cargado para continuar editando.`,
    });
  };

  const handleConvertirInternoAExterno = async (orden: OrdenPedidoResumen) => {
    if (!empresaId) return;
    setMensaje(null);
    setGuardando(true);

    const res = await convertirPedidoInternoAExterno(orden.id, Number(empresaId));
    setGuardando(false);

    if (!res.ok) {
      setMensaje({
        tipo: "err",
        texto: res.error || "No se pudo convertir el pedido interno a externo.",
      });
      return;
    }

    setTipoPedido("EXTERNO");
    setOrdenEditId(null);
    setEstadoPedido("BORRADOR");
    setConsecutivoActual(crearConsecutivoPrePedido("EXTERNO"));
    setFechaPedido(hoyIso);
    setFechaRequerida(res.pedidoBase?.fecha_requerida || "");
    setPrioridad(res.pedidoBase?.prioridad || "NORMAL");
    setProveedorId(null);
    setProveedorTexto("");
    setEditandoLineaUid(null);
    setArticuloSeleccionado(null);
    setBusquedaArticulo("");
    setFiltroLineas("");
    setObservaciones(
      [
        res.pedidoBase?.observaciones || "",
        `Base pedido interno: ${res.pedidoBase?.consecutivo || orden.consecutivo}`,
      ]
        .filter(Boolean)
        .join(" | ")
    );

    setLineas(
      (res.lineas || []).map((l: any, idx: number) => ({
        uid: `${l.articulo_id}-conv-${idx}-${Date.now()}`,
        articulo_id: l.articulo_id,
        codigo: l.codigo,
        nombre: l.nombre,
        foto_url: l.foto_url || "",
        presentacion: l.presentacion || "UNIDAD",
        cantidad: Number(l.cantidad || 1),
        costo_estimado: Number(l.costo_estimado || 0),
        porcentaje_iva: Number(l.porcentaje_iva || 0),
        valor_iva: Number(l.valor_iva || 0),
        total_linea: Number(l.total_linea || 0),
        lote_codigo: l.lote_codigo || "",
        observacion_linea: l.observacion_linea || "",
      }))
    );

    setMensaje({
      tipo: "ok",
      texto: `Pedido interno ${orden.consecutivo} convertido a borrador externo con valores. Seleccione el proveedor, adicione artículos si requiere y registre el Pedido Externo.`,
    });
  };

  const handleAprobarPedido = async (orden: OrdenPedidoResumen) => {
    setMensaje(null);
    setGuardando(true);
    const res = await aprobarOrdenPedido(orden.id);
    await refrescarEmpresa(Number(empresaId), usuarioAreaId);
    setGuardando(false);

    if (!res.ok) {
      setMensaje({ tipo: "err", texto: res.error || "No se pudo aprobar el pedido." });
      return;
    }

    setMensaje({
      tipo: "ok",
      texto: `Pedido ${res.consecutivo} APROBADO.`,
    });
  };

  const abrirFormularioOcDesdeProveedor = async (ordenBase: OrdenPedidoResumen) => {
    if (!empresaId) return;
    setMensaje(null);
    setGuardando(true);

    try {
      const pedidosMismoProveedor = ordenesRecientes.filter((o) => {
        if (o.estado !== "APROBADO" || o.orden_compra_id) return false;
        if (o.tipo_pedido !== "EXTERNO") return false;
        if (ordenBase.proveedor_id && o.proveedor_id) {
          return Number(o.proveedor_id) === Number(ordenBase.proveedor_id);
        }
        return (
          (o.proveedor_nombre || "").trim().toLowerCase() ===
          (ordenBase.proveedor_nombre || "").trim().toLowerCase()
        );
      });

      const candidatos =
        pedidosMismoProveedor.length > 0 ? pedidosMismoProveedor : [ordenBase];

      const detallesPorPedido = await Promise.all(
        candidatos.map((p) => cargarDetalleOrdenPedido(p.id))
      );

      const mapaConsolidado = new Map<string, LineaOcModal>();

      for (let idx = 0; idx < candidatos.length; idx++) {
        const ped = candidatos[idx];
        const det = detallesPorPedido[idx];
        if (!det?.ok) continue;

        for (const l of det.lineas) {
          const cant = Number(l.cantidad || 0);
          const costo = Number(l.costo_estimado || 0);
          const iva = Number(l.porcentaje_iva || 0);
          const key = `${l.articulo_id}__${costo}__${iva}`;
          const prev = mapaConsolidado.get(key);
          if (prev) {
            prev.cantidad = Number((prev.cantidad + cant).toFixed(4));
          } else {
            mapaConsolidado.set(key, {
              key,
              orden_pedido_id: ped.id,
              articulo_id: Number(l.articulo_id),
              codigo_articulo: String(l.codigo || ""),
              nombre_articulo: String(l.nombre || ""),
              foto_url: l.foto_url || null,
              presentacion: String(l.presentacion || "UNIDAD"),
              cantidad: cant,
              costo_unitario: costo,
              porcentaje_iva: iva,
            });
          }
        }
      }

      const consecutivos = candidatos.map((c) => c.consecutivo);
      setOcProveedorId(ordenBase.proveedor_id);
      setOcProveedorNombre(ordenBase.proveedor_nombre || "PROVEEDOR");
      setOcPedidoIds(candidatos.map((c) => c.id));
      setOcConsecutivosOrigen(consecutivos);
      setOcLineas(Array.from(mapaConsolidado.values()));
      setOcFechaEntrega("");
      setOcObservaciones(
        `Consolidada de pedidos aprobados: ${consecutivos.join(", ")}`
      );
      setModalOcAbierto(true);
    } catch (err: any) {
      setMensaje({
        tipo: "err",
        texto: err?.message || "No se pudo preparar la Orden de Compra.",
      });
    } finally {
      setGuardando(false);
    }
  };

  const totalesOcModal = useMemo(() => {
    let subtotal = 0;
    let totalIva = 0;
    for (const l of ocLineas) {
      const base = Number(l.cantidad || 0) * Number(l.costo_unitario || 0);
      subtotal += base;
      totalIva += base * (Number(l.porcentaje_iva || 0) / 100);
    }
    return {
      subtotal,
      totalIva,
      total: subtotal + totalIva,
    };
  }, [ocLineas]);

  const handleEmitirOcDesdeModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!empresaId) return;
    setMensaje(null);
    setGuardando(true);

    try {
      const uid = usuarioId || (await resolverUsuarioId()) || "";
      const { createClient } = await import("@supabase/supabase-js");
      const sb = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL || "",
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""
      );

      const ahora = new Date();
      const yyyymm = `${ahora.getFullYear()}${String(ahora.getMonth() + 1).padStart(2, "0")}`;
      const consecutivoOc = `OC-${yyyymm}-${String(Date.now()).slice(-6)}`;

      const { data: ocCab, error: ocErr } = await sb
        .from("ordenes_compra")
        .insert({
          empresa_id: Number(empresaId),
          sucursal_id: sucursalId ? Number(sucursalId) : null,
          consecutivo: consecutivoOc,
          fecha_orden: hoyIso,
          fecha_entrega_estimada: ocFechaEntrega || null,
          proveedor_id: ocProveedorId,
          proveedor_nombre: ocProveedorNombre || "PROVEEDOR",
          estado: "EMITIDA",
          observaciones:
            ocObservaciones.trim() ||
            `Consolidada de pedidos: ${ocConsecutivosOrigen.join(", ")}`,
          subtotal: Number(totalesOcModal.subtotal.toFixed(2)),
          total_iva: Number(totalesOcModal.totalIva.toFixed(2)),
          total_orden: Number(totalesOcModal.total.toFixed(2)),
          creado_por_user_id: uid || null,
        })
        .select()
        .single();

      if (ocErr || !ocCab) {
        throw new Error(ocErr?.message || "No se pudo emitir la Orden de Compra.");
      }

      const filasDet = ocLineas
        .filter((l) => Number(l.cantidad) > 0)
        .map((l) => {
          const base = Number(l.cantidad) * Number(l.costo_unitario);
          const valIva = base * (Number(l.porcentaje_iva || 0) / 100);
          return {
            orden_compra_id: Number(ocCab.id),
            orden_pedido_id: l.orden_pedido_id,
            empresa_id: Number(empresaId),
            articulo_id: Number(l.articulo_id),
            codigo_articulo: l.codigo_articulo,
            nombre_articulo: l.nombre_articulo,
            foto_url: l.foto_url,
            presentacion: l.presentacion,
            cantidad: Number(l.cantidad),
            costo_unitario: Number(l.costo_unitario),
            porcentaje_iva: Number(l.porcentaje_iva || 0),
            valor_iva: Number(valIva.toFixed(2)),
            total_linea: Number((base + valIva).toFixed(2)),
          };
        });

      if (filasDet.length > 0) {
        const { error: detErr } = await sb
          .from("ordenes_compra_detalle")
          .insert(filasDet);
        if (detErr) throw new Error(detErr.message);
      }

      if (ocPedidoIds.length > 0) {
        await sb
          .from("ordenes_pedido")
          .update({
            estado: "OC_ELABORADA",
            orden_compra_id: Number(ocCab.id),
            updated_at: new Date().toISOString(),
          })
          .in("id", ocPedidoIds);
      }

      // Marcar pedido interno origen si venía convertido en observaciones
      const internosReferenciados: string[] = [];
      for (const c of ocConsecutivosOrigen) {
        const pedOrig = ordenesRecientes.find((o) => o.consecutivo === c);
        const match = String(pedOrig?.observaciones || "").match(
          /Base pedido interno:\s*([A-Z0-9-]+)/i
        );
        if (match?.[1]) internosReferenciados.push(match[1].trim());
      }
      if (internosReferenciados.length > 0) {
        await sb
          .from("ordenes_pedido")
          .update({
            estado: "OC_ELABORADA",
            orden_compra_id: Number(ocCab.id),
            updated_at: new Date().toISOString(),
          })
          .eq("empresa_id", Number(empresaId))
          .eq("tipo_pedido", "INTERNO")
          .in("consecutivo", internosReferenciados);
      }

      await refrescarEmpresa(Number(empresaId), usuarioAreaId);
      setModalOcAbierto(false);
      setMensaje({
        tipo: "ok",
        texto: `Orden de Compra ${consecutivoOc} emitida (${ocConsecutivosOrigen.length} pedido(s) consolidados — Total ${formatoMoneda(totalesOcModal.total)}).`,
      });
    } catch (err: any) {
      setMensaje({
        tipo: "err",
        texto: err?.message || "Error al emitir la Orden de Compra.",
      });
    } finally {
      setGuardando(false);
    }
  };

  const lineasFiltradas = useMemo(() => {
    const q = filtroLineas.trim().toLowerCase();
    if (!q) return lineas;
    return lineas.filter(
      (l) =>
        l.codigo.toLowerCase().includes(q) ||
        l.nombre.toLowerCase().includes(q) ||
        l.lote_codigo.toLowerCase().includes(q)
    );
  }, [lineas, filtroLineas]);

  const totales = useMemo(() => {
    let subtotal = 0;
    let totalIva = 0;
    for (const l of lineas) {
      const base = l.cantidad * l.costo_estimado;
      subtotal += base;
      totalIva += base * (l.porcentaje_iva / 100);
    }
    return {
      subtotal,
      totalIva,
      total: subtotal + totalIva,
    };
  }, [lineas]);

  const ejecutarGuardado = async (modo: "BORRADOR" | "DEFINITIVO") => {
    setMensaje(null);
    const esInterno = tipoPedido === "INTERNO";

    if (!empresaId) {
      setMensaje({ tipo: "err", texto: "Seleccione una empresa." });
      return;
    }
    if (!fechaPedido) {
      setMensaje({ tipo: "err", texto: "Ingrese la fecha del pedido." });
      return;
    }
    if (esInterno && !areaSeleccionadaObj) {
      setMensaje({
        tipo: "err",
        texto: "Seleccione o cree el Área / Dependencia solicitante.",
      });
      return;
    }
    if (
      modo === "DEFINITIVO" &&
      !esInterno &&
      !proveedorId &&
      !proveedorTexto.trim()
    ) {
      setMensaje({
        tipo: "err",
        texto: "Seleccione o escriba el proveedor para registrar el pedido externo.",
      });
      return;
    }
    if (lineas.length === 0) {
      setMensaje({
        tipo: "err",
        texto: "Agregue al menos un artículo al pedido.",
      });
      return;
    }

    const uid = usuarioId || (await resolverUsuarioId()) || "";
    setGuardando(true);

    const res = await guardarOrdenPedido({
      id: ordenEditId,
      empresa_id: Number(empresaId),
      sucursal_id: sucursalId ? Number(sucursalId) : null,
      tipo_pedido: tipoPedido,
      consecutivo_actual: consecutivoActual,
      modo_guardado: modo,
      fecha_pedido: fechaPedido,
      fecha_requerida: fechaRequerida,
      proveedor_id: proveedorId,
      proveedor_nombre: proveedorTexto.trim(),
      area_id: esInterno && areaSeleccionadaObj ? areaSeleccionadaObj.id : null,
      area_solicitante: esInterno && areaSeleccionadaObj ? areaSeleccionadaObj.nombre : "",
      prioridad,
      observaciones: observaciones.trim(),
      usuario_id: uid,
      lineas: lineas.map((l) => ({
        articulo_id: l.articulo_id,
        cantidad: l.cantidad,
        costo_estimado: l.costo_estimado,
        porcentaje_iva: l.porcentaje_iva,
        lote_codigo: l.lote_codigo,
        observacion_linea: l.observacion_linea,
      })),
    });

    if (!res.ok) {
      setMensaje({
        tipo: "err",
        texto: res.error || "No se pudo guardar la orden de pedido.",
      });
      setGuardando(false);
      return;
    }

    await refrescarEmpresa(Number(empresaId), usuarioAreaId);

    if (modo === "BORRADOR") {
      setOrdenEditId(res.ordenId || null);
      setConsecutivoActual(res.consecutivo || consecutivoActual);
      setEstadoPedido("BORRADOR");
      setMensaje({
        tipo: "ok",
        texto: `Pre-pedido ${res.consecutivo} guardado en BORRADOR (${res.totalLineas} ítems). Puede continuar después.`,
      });
    } else {
      iniciarNuevoPrePedido(tipoPedido);
      setMensaje({
        tipo: "ok",
        texto: esInterno
          ? `Pedido Interno ${res.consecutivo} SOLICITADO (${res.totalLineas} ítems).`
          : `Pedido Externo ${res.consecutivo} SOLICITADO (${res.totalLineas} ítems — Total ${formatoMoneda(res.totalPedido || 0)}).`,
      });
    }

    setGuardando(false);
  };

  const ordenesFiltradasPestana = useMemo(() => {
    const sinOc = ordenesRecientes.filter(
      (o) => o.estado !== "OC_ELABORADA" && !o.orden_compra_id
    );
    if (tipoPedido === "INTERNO") {
      return sinOc.filter((o) => o.tipo_pedido === "INTERNO");
    }
    return sinOc.filter(
      (o) =>
        o.tipo_pedido === "EXTERNO" ||
        (o.tipo_pedido === "INTERNO" && o.estado === "APROBADO")
    );
  }, [ordenesRecientes, tipoPedido]);

  if (!isMounted || cargando) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-500 text-sm">
        Cargando órdenes de pedido...
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-5 space-y-4">
      {/* BARRA SUPERIOR UNIFORME */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-4 py-3 rounded-2xl shadow-sm flex flex-col xl:flex-row justify-between items-start xl:items-center gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => router.push("/inventarios/compras")}
            title="Volver a Compras"
            aria-label="Volver a Compras"
            className="inline-flex items-center justify-center p-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-blue-600 text-white shadow-sm shrink-0">
              <ClipboardList className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold text-zinc-900 dark:text-zinc-100 leading-tight">
                  Órdenes de Pedido
                </h1>
                <span className="text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 px-2 py-0.5 rounded-full border border-blue-200/80 dark:border-blue-800 whitespace-nowrap">
                  Compras
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                Pedidos internos por área y pedidos externos basados en pedidos internos con cargue masivo y OC.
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
                className="bg-transparent font-medium text-zinc-600 dark:text-zinc-300 focus:outline-none cursor-pointer disabled:opacity-60 max-w-[180px] truncate"
              >
                <option
                  value=""
                  className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                >
                  Todas las sucursales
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

          <div className="flex items-center gap-2 bg-zinc-50 dark:bg-zinc-800/70 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs whitespace-nowrap">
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

      {/* PESTAÑAS DE TIPO DE PEDIDO */}
      <div className="bg-gradient-to-r from-indigo-50 via-blue-50/80 to-white dark:from-indigo-950/50 dark:via-blue-950/30 dark:to-zinc-900 border border-indigo-200 dark:border-indigo-800/70 px-4 py-2.5 rounded-2xl shadow-sm flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
          Modalidad de solicitud de pedido
        </span>

        <div className="inline-flex rounded-xl bg-white dark:bg-zinc-900 p-1 border border-zinc-200 dark:border-zinc-700 shadow-2xs">
          <button
            type="button"
            onClick={() => {
              setTipoPedido("INTERNO");
              iniciarNuevoPrePedido("INTERNO");
              setMensaje(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              tipoPedido === "INTERNO"
                ? "bg-blue-600 text-white shadow-2xs"
                : "text-zinc-600 dark:text-zinc-300 hover:text-zinc-900"
            }`}
          >
            <Building className="w-3.5 h-3.5" />
            Pedido Interno
          </button>

          <button
            type="button"
            onClick={() => {
              setTipoPedido("EXTERNO");
              iniciarNuevoPrePedido("EXTERNO");
              setMensaje(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              tipoPedido === "EXTERNO"
                ? "bg-indigo-600 text-white shadow-2xs"
                : "text-zinc-600 dark:text-zinc-300 hover:text-zinc-900"
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            Pedido Externo
          </button>
        </div>
      </div>

      {/* FORMULARIO PRINCIPAL */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutarGuardado("DEFINITIVO");
        }}
        className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-sm space-y-3.5"
      >
        {/* CONSECUTIVO PRE-PEDIDO + ACCIONES + CARGUE MASIVO EN EXTERNO */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono font-extrabold px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              Pre-pedido: {consecutivoActual}
            </span>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
              Estado: {estadoPedido}
            </span>
            {ordenEditId && (
              <button
                type="button"
                onClick={() => iniciarNuevoPrePedido(tipoPedido)}
                className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
              >
                + Nuevo pre-pedido
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tipoPedido === "EXTERNO" && (
              <>
                <input
                  ref={csvInputRef}
                  type="file"
                  accept=".csv,.txt,.tsv"
                  onChange={handleCargarArchivoMasivo}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => csvInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-3 py-2 rounded-xl text-xs font-bold border border-indigo-200 dark:border-indigo-800 transition cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Cargue Masivo (Hoja)
                </button>
                <button
                  type="button"
                  onClick={handleDescargarPlantillaCsv}
                  className="inline-flex items-center gap-1 bg-zinc-50 hover:bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 px-2.5 py-2 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 transition cursor-pointer"
                  title="Descargar plantilla CSV"
                >
                  <Download className="w-3.5 h-3.5" />
                  Plantilla
                </button>
              </>
            )}

            <button
              type="button"
              disabled={guardando}
              onClick={() => ejecutarGuardado("BORRADOR")}
              className="inline-flex items-center gap-1.5 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 px-3.5 py-2 rounded-xl text-xs font-bold border border-zinc-200 dark:border-zinc-700 transition disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Guardar Borrador
            </button>

            <button
              type="submit"
              disabled={guardando}
              className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-xs font-bold transition shadow-xs disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {guardando
                ? "Guardando..."
                : tipoPedido === "INTERNO"
                  ? "Registrar Pedido Interno"
                  : "Registrar Pedido Externo"}
            </button>
          </div>
        </div>

        {mensaje && (
          <div
            className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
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

        {/* PRIMERA FILA COMPACTA */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Fecha Pedido *
            </label>
            <input
              type="date"
              value={fechaPedido}
              onChange={(e) => setFechaPedido(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Fecha Requerida
            </label>
            <input
              type="date"
              value={fechaRequerida}
              onChange={(e) => setFechaRequerida(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Prioridad
            </label>
            <select
              value={prioridad}
              onChange={(e) => setPrioridad(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs"
            >
              <option value="BAJA" className="dark:bg-zinc-900">Baja</option>
              <option value="NORMAL" className="dark:bg-zinc-900">Normal</option>
              <option value="URGENTE" className="dark:bg-zinc-900">Urgente</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Estado
            </label>
            <input
              type="text"
              readOnly
              value={estadoPedido}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/60 text-xs font-bold text-zinc-600 dark:text-zinc-300"
            />
          </div>

          {tipoPedido === "INTERNO" ? (
            <div className="md:col-span-4">
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[11px] font-semibold text-zinc-500">
                  Área / Dependencia Solicitante *
                </label>
                <button
                  type="button"
                  onClick={() => setCreandoArea((v) => !v)}
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                >
                  <FolderPlus className="w-3 h-3" />
                  {creandoArea ? "Cancelar" : "+ Nueva Área"}
                </button>
              </div>

              {creandoArea ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={nuevaAreaNombre}
                    onChange={(e) => setNuevaAreaNombre(e.target.value)}
                    placeholder="Nombre dependencia..."
                    className="flex-1 px-2.5 py-1.5 rounded-xl border border-blue-300 bg-transparent text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleCrearAreaRapida}
                    className="px-2.5 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-bold cursor-pointer"
                  >
                    Crear
                  </button>
                </div>
              ) : (
                <select
                  value={areaId}
                  onChange={(e) => setAreaId(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-semibold"
                >
                  <option value="" className="dark:bg-zinc-900">
                    {areas.length === 0
                      ? "Sin áreas creadas (pulse + Nueva Área)"
                      : "Seleccione área asignada..."}
                  </option>
                  {areas.map((a) => (
                    <option key={a.id} value={a.id} className="dark:bg-zinc-900">
                      {a.codigo} — {a.nombre}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : (
            <div className="md:col-span-4 relative">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                Proveedor Externo (NIT o Nombre) *
              </label>
              <input
                type="text"
                autoComplete="off"
                value={proveedorTexto}
                onFocus={() => setDropdownProvAbierto(true)}
                onBlur={() => setTimeout(() => setDropdownProvAbierto(false), 160)}
                onChange={(e) => {
                  setProveedorTexto(e.target.value);
                  setProveedorId(null);
                  setDropdownProvAbierto(true);
                }}
                placeholder="Escriba NIT o razón social del proveedor..."
                className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs"
              />
              {dropdownProvAbierto && (
                <div className="absolute z-30 mt-1 w-full max-h-52 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-lg divide-y divide-zinc-100 dark:divide-zinc-800">
                  {proveedoresFiltrados.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-zinc-500">
                      No hay proveedores activos que coincidan.
                    </div>
                  ) : (
                    proveedoresFiltrados.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          seleccionarProveedor(p);
                        }}
                        className="w-full text-left px-3 py-1.5 text-xs hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 shrink-0">
                          {p.nit || "SIN NIT"}
                        </span>
                        <span className="font-semibold text-zinc-800 dark:text-zinc-200 truncate flex-1 text-right">
                          {p.nombre}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* AGREGAR / MODIFICAR ARTÍCULO */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800 items-end">
          <div
            className={`${
              tipoPedido === "INTERNO" ? "md:col-span-9" : "md:col-span-5"
            } relative`}
          >
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Artículo (Código, Barras o Nombre)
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
                placeholder="Buscar artículo..."
                className="w-full px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs"
              />
            </div>

            {dropdownArtAbierto && (
              <div className="absolute z-30 mt-1 w-full max-h-56 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-lg divide-y divide-zinc-100 dark:divide-zinc-800">
                {articulosFiltrados.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-zinc-500">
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
                      className="w-full text-left px-3 py-1.5 text-xs hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center gap-2 cursor-pointer"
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
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Cantidad *
            </label>
            <input
              type="number"
              step="any"
              value={cantidadNueva}
              onChange={(e) => setCantidadNueva(e.target.value)}
              className={`w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono ${SIN_FLECHAS_NUM}`}
            />
          </div>

          {tipoPedido === "EXTERNO" && (
            <>
              <div className="md:col-span-2">
                <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                  Costo Est.
                </label>
                <input
                  type="number"
                  step="any"
                  value={costoNuevo}
                  onChange={(e) => setCostoNuevo(e.target.value)}
                  className={`w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono ${SIN_FLECHAS_NUM}`}
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                  % IVA
                </label>
                <input
                  type="number"
                  step="any"
                  value={ivaNuevo}
                  onChange={(e) => setIvaNuevo(e.target.value)}
                  className={`w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono ${SIN_FLECHAS_NUM}`}
                />
              </div>
            </>
          )}

          <div className="md:col-span-1 flex items-center gap-1">
            <button
              type="button"
              onClick={agregarOActualizarLinea}
              className={`w-full h-[34px] inline-flex items-center justify-center rounded-xl text-white text-xs font-bold cursor-pointer ${
                editandoLineaUid
                  ? "bg-amber-600 hover:bg-amber-700"
                  : "bg-emerald-600 hover:bg-emerald-700"
              }`}
              title={editandoLineaUid ? "Actualizar línea" : "Agregar ítem"}
            >
              {editandoLineaUid ? (
                <Pencil className="w-3.5 h-3.5" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* BARRA DE BÚSQUEDA EN EL PEDIDO + TABLA COMPACTA */}
        {lineas.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-zinc-600 dark:text-zinc-300">
                Ítems en el pedido: {lineas.length}
              </span>

              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={filtroLineas}
                  onChange={(e) => setFiltroLineas(e.target.value)}
                  placeholder="Filtrar artículos agregados..."
                  className="w-full pl-8 pr-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto max-h-72 overflow-y-auto rounded-xl border border-zinc-100 dark:border-zinc-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800">
                    <th className="py-1.5 px-2.5">Foto</th>
                    <th className="py-1.5 px-2.5">Código</th>
                    <th className="py-1.5 px-2.5">Artículo</th>
                    <th className="py-1.5 px-2.5 text-right">Cant.</th>
                    {tipoPedido === "EXTERNO" && (
                      <>
                        <th className="py-1.5 px-2.5 text-right">Costo Est.</th>
                        <th className="py-1.5 px-2.5 text-right">IVA</th>
                        <th className="py-1.5 px-2.5 text-right">Total Línea</th>
                      </>
                    )}
                    <th className="py-1.5 px-2.5 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {lineasFiltradas.map((l) => (
                    <tr
                      key={l.uid}
                      className={
                        editandoLineaUid === l.uid
                          ? "bg-amber-50/70 dark:bg-amber-950/20"
                          : "hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30"
                      }
                    >
                      <td className="py-1 px-2.5">
                        <MiniaturaFoto src={l.foto_url} alt={l.nombre} />
                      </td>
                      <td className="py-1 px-2.5 font-mono font-bold text-indigo-600">
                        {l.codigo}
                      </td>
                      <td className="py-1 px-2.5 font-semibold">{l.nombre}</td>
                      <td className="py-1 px-2.5 text-right font-mono font-semibold">
                        {l.cantidad} {l.presentacion}
                      </td>
                      {tipoPedido === "EXTERNO" && (
                        <>
                          <td className="py-1 px-2.5 text-right font-mono">
                            {formatoMoneda(l.costo_estimado)}
                          </td>
                          <td className="py-1 px-2.5 text-right font-mono">
                            {l.porcentaje_iva}%
                          </td>
                          <td className="py-1 px-2.5 text-right font-mono font-bold">
                            {formatoMoneda(l.total_linea)}
                          </td>
                        </>
                      )}
                      <td className="py-1 px-2.5 text-center">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => iniciarEdicionLinea(l)}
                            className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md cursor-pointer"
                            title="Modificar"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => eliminarLinea(l.uid)}
                            className="p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md cursor-pointer"
                            title="Eliminar"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {tipoPedido === "EXTERNO" && (
              <div className="flex flex-wrap justify-end gap-6 text-xs bg-zinc-50 dark:bg-zinc-800/40 px-3 py-2 rounded-xl">
                <div>
                  <span className="text-zinc-500">Subtotal: </span>
                  <strong className="font-mono">{formatoMoneda(totales.subtotal)}</strong>
                </div>
                <div>
                  <span className="text-zinc-500">IVA: </span>
                  <strong className="font-mono">{formatoMoneda(totales.totalIva)}</strong>
                </div>
                <div>
                  <span className="text-zinc-500">Total Pedido: </span>
                  <strong className="font-mono text-blue-600 text-sm">
                    {formatoMoneda(totales.total)}
                  </strong>
                </div>
              </div>
            )}
          </div>
        )}

        {/* OBSERVACIONES */}
        <div>
          <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
            Observaciones Generales
          </label>
          <input
            type="text"
            value={observaciones}
            onChange={(e) => setObservaciones(e.target.value)}
            placeholder="Notas adicionales para el pedido..."
            className="w-full px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs"
          />
        </div>
      </form>

      {/* TABLA INFERIOR */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 text-xs font-bold text-zinc-800 dark:text-zinc-200 flex items-center justify-between">
          <span>
            {tipoPedido === "INTERNO"
              ? "Pedidos Internos — Borrador, Solicitados y Aprobados"
              : "Pedidos Externos y Pedidos Internos Aprobados para Convertir / Elaborar OC"}
          </span>
          <span className="text-[11px] font-normal text-zinc-500">
            {ordenesFiltradasPestana.length} registro(s)
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/40">
                <th className="py-1.5 px-3">Consecutivo</th>
                <th className="py-1.5 px-3">Fecha</th>
                {tipoPedido === "INTERNO" ? (
                  <th className="py-1.5 px-3">Área Solicitante</th>
                ) : (
                  <th className="py-1.5 px-3">Origen / Proveedor</th>
                )}
                <th className="py-1.5 px-3">Prioridad</th>
                <th className="py-1.5 px-3">Estado</th>
                {tipoPedido === "EXTERNO" && (
                  <th className="py-1.5 px-3 text-right">Total</th>
                )}
                <th className="py-1.5 px-3 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {ordenesFiltradasPestana.length === 0 ? (
                <tr>
                  <td
                    colSpan={tipoPedido === "EXTERNO" ? 7 : 6}
                    className="py-3 px-3 text-center text-zinc-500"
                  >
                    Sin pedidos registrados en esta pestaña para la empresa activa.
                  </td>
                </tr>
              ) : (
                ordenesFiltradasPestana.map((o) => (
                  <tr key={o.id}>
                    <td className="py-1.5 px-3 font-mono font-bold text-indigo-600">
                      {o.consecutivo}
                    </td>
                    <td className="py-1.5 px-3 font-mono">{o.fecha_pedido}</td>
                    <td className="py-1.5 px-3">
                      {tipoPedido === "INTERNO" ? (
                        o.area_solicitante || "—"
                      ) : o.tipo_pedido === "INTERNO" ? (
                        <span>
                          <strong className="text-[10px] uppercase text-blue-600 mr-1">
                            [Interno]
                          </strong>
                          {o.area_solicitante || "—"}
                        </span>
                      ) : (
                        o.proveedor_nombre || "—"
                      )}
                    </td>
                    <td className="py-1.5 px-3">{o.prioridad}</td>
                    <td className="py-1.5 px-3">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          o.estado === "BORRADOR"
                            ? "bg-amber-100 text-amber-800"
                            : o.estado === "APROBADO"
                              ? "bg-blue-100 text-blue-800"
                              : o.estado === "OC_ELABORADA"
                                ? "bg-purple-100 text-purple-800"
                                : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {o.estado === "OC_ELABORADA" ? "OC ELABORADA" : o.estado}
                      </span>
                    </td>
                    {tipoPedido === "EXTERNO" && (
                      <td className="py-1.5 px-3 text-right font-mono font-bold">
                        {o.tipo_pedido === "INTERNO" ? "—" : formatoMoneda(o.total_pedido)}
                      </td>
                    )}
                    <td className="py-1.5 px-3 text-center">
                      <div className="inline-flex items-center gap-1.5">
                        {o.estado === "BORRADOR" && (
                          <button
                            type="button"
                            onClick={() => retomarBorrador(o)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold cursor-pointer"
                          >
                            <FileEdit className="w-3 h-3" />
                            Continuar
                          </button>
                        )}

                        {o.estado === "SOLICITADO" && (
                          <button
                            type="button"
                            disabled={guardando}
                            onClick={() => handleAprobarPedido(o)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold cursor-pointer"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            Aprobar
                          </button>
                        )}

                        {tipoPedido === "EXTERNO" &&
                          o.tipo_pedido === "INTERNO" &&
                          o.estado === "APROBADO" && (
                            <button
                              type="button"
                              disabled={guardando}
                              onClick={() => handleConvertirInternoAExterno(o)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              Convertir a Externo
                            </button>
                          )}

                        {tipoPedido === "EXTERNO" &&
                          o.tipo_pedido === "EXTERNO" &&
                          o.estado === "APROBADO" &&
                          !o.orden_compra_id && (
                            <button
                              type="button"
                              disabled={guardando}
                              onClick={() => abrirFormularioOcDesdeProveedor(o)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              <FileSpreadsheet className="w-3 h-3" />
                              Elaborar OC
                            </button>
                          )}

                        {tipoPedido === "EXTERNO" && o.orden_compra_id && (
                          <span className="text-[10px] font-bold text-indigo-600">
                            OC #{o.orden_compra_id}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* FORMULARIO / MODAL DE ELABORACIÓN DE ORDEN DE COMPRA */}
      {modalOcAbierto && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-2xs flex items-center justify-center p-4">
          <form
            onSubmit={handleEmitirOcDesdeModal}
            className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100">
                  Elaborar Orden de Compra Consolidada
                </h2>
                <p className="text-[11px] text-zinc-500">
                  Proveedor: <strong>{ocProveedorNombre}</strong> · Pedidos consolidados:{" "}
                  <span className="font-mono">{ocConsecutivosOrigen.join(", ")}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOcAbierto(false)}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                    Fecha de Emisión
                  </label>
                  <input
                    type="date"
                    readOnly
                    value={hoyIso}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/60 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                    Fecha Entrega Estimada
                  </label>
                  <input
                    type="date"
                    value={ocFechaEntrega}
                    onChange={(e) => setOcFechaEntrega(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                    Observaciones OC
                  </label>
                  <input
                    type="text"
                    value={ocObservaciones}
                    onChange={(e) => setOcObservaciones(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent"
                  />
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800">
                      <th className="py-1.5 px-2.5">Código</th>
                      <th className="py-1.5 px-2.5">Artículo</th>
                      <th className="py-1.5 px-2.5 text-right">Cantidad</th>
                      <th className="py-1.5 px-2.5 text-right">Costo Unit.</th>
                      <th className="py-1.5 px-2.5 text-right">% IVA</th>
                      <th className="py-1.5 px-2.5 text-right">Total Línea</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {ocLineas.map((l, idx) => {
                      const base = Number(l.cantidad || 0) * Number(l.costo_unitario || 0);
                      const totalLin = base + base * (Number(l.porcentaje_iva || 0) / 100);
                      return (
                        <tr key={l.key}>
                          <td className="py-1.5 px-2.5 font-mono font-bold text-indigo-600">
                            {l.codigo_articulo}
                          </td>
                          <td className="py-1.5 px-2.5 font-semibold">
                            {l.nombre_articulo}
                          </td>
                          <td className="py-1.5 px-2.5 text-right">
                            <input
                              type="number"
                              step="any"
                              value={l.cantidad}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value || 0));
                                setOcLineas((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, cantidad: val } : item
                                  )
                                );
                              }}
                              className={`w-24 text-right px-2 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono ${SIN_FLECHAS_NUM}`}
                            />
                          </td>
                          <td className="py-1.5 px-2.5 text-right">
                            <input
                              type="number"
                              step="any"
                              value={l.costo_unitario}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value || 0));
                                setOcLineas((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, costo_unitario: val } : item
                                  )
                                );
                              }}
                              className={`w-28 text-right px-2 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono ${SIN_FLECHAS_NUM}`}
                            />
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono">
                            {l.porcentaje_iva}%
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono font-bold">
                            {formatoMoneda(totalLin)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap justify-end gap-6 bg-zinc-50 dark:bg-zinc-800/50 px-4 py-2.5 rounded-xl">
                <div>
                  <span className="text-zinc-500">Subtotal: </span>
                  <strong className="font-mono">
                    {formatoMoneda(totalesOcModal.subtotal)}
                  </strong>
                </div>
                <div>
                  <span className="text-zinc-500">IVA: </span>
                  <strong className="font-mono">
                    {formatoMoneda(totalesOcModal.totalIva)}
                  </strong>
                </div>
                <div>
                  <span className="text-zinc-500">Total OC: </span>
                  <strong className="font-mono text-indigo-600 text-sm">
                    {formatoMoneda(totalesOcModal.total)}
                  </strong>
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-end gap-2 bg-zinc-50/60 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => setModalOcAbierto(false)}
                className="px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-bold text-zinc-700 dark:text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardando}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                {guardando ? "Emitiendo OC..." : "Emitir Orden de Compra"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}