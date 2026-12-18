"use client";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { pdf } from "@react-pdf/renderer";
import QRCode from "qrcode";
import {
  ArrowLeft,
  Building2,
  MapPin,
  UserCheck,
  PackageCheck,
  Plus,
  Trash2,
  Save,
  Search,
  CheckCircle2,
  AlertTriangle,
  Warehouse,
  Barcode,
  FileCode2,
  Printer,
  Scale,
} from "lucide-react";
import {
  FacturaPDFTemplate,
  type FacturaData,
  type ItemPDF,
} from "@/components/pdf/FacturaPDFTemplate";
import {
  obtenerContextoVentaInventario,
  registrarFacturaVentaInventario,
  construirXmlFacturaVenta,
  type ItemFacturaVentaInventario,
} from "./actions";

const SIN_FLECHAS_NUM =
  "[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

interface EmpresaOption {
  id: number;
  nombre: string;
  nit: string;
}

interface SucursalOption {
  id: number;
  empresa_id: number;
  nombre: string;
}

interface BodegaOption {
  id: number;
  empresa_id: number;
  sucursal_id: number | null;
  codigo: string;
  nombre: string;
}

interface ClienteOption {
  id: number;
  nit: string;
  nombre: string;
}

interface ArticuloVentaOption {
  id: number;
  clase_id: number | null;
  clase_codigo: string;
  codigo: string;
  codigo_barras: string;
  nombre: string;
  unidad_medida: string;
  precio_venta: number;
  costo_unitario: number;
  porcentaje_iva: number;
  stock_total: number;
  stock_por_bodega: Record<string, number>;
}

interface ClaseDocOption {
  id: number;
  empresa_id: number;
  codigo_clase: string;
  nombre_clase: string;
}

interface LineaFacturaVenta {
  key: string;
  articulo_id: number;
  bodega_id: number | null;
  codigo_ref: string;
  nombre_item: string;
  unidad_medida: string;
  stock_disponible: number;
  cantidad: number;
  valor_unitario: number;
  costo_unitario: number;
  porcentaje_iva: number;
}

interface FacturaEmitidaSnapshot {
  numeroFactura: string;
  numeroDocumentoContable?: string | null;
  fechaEmision: string;
  fechaVencimiento: string;
  empresaNombre: string;
  empresaNit: string;
  clienteNit: string;
  clienteNombre: string;
  subtotal: number;
  iva: number;
  total: number;
  cufe: string;
  items: ItemFacturaVentaInventario[];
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

function limpiarNombreSinCorreo(valor?: string | null): string {
  const txt = String(valor || "").trim();
  if (!txt || txt.includes("@")) return "";
  return txt;
}

function formatoMoneda(val: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(Number(val || 0));
}

function parsearPesos(raw: string): number {
  const limpio = String(raw || "")
    .replace(/[^\d,-]/g, "")
    .replace(/\./g, "")
    .replace(",", ".");
  const num = Number(limpio);
  return Number.isFinite(num) ? Math.max(0, num) : 0;
}

function unirNitYRazon(nit: string, razon: string): string {
  const n = String(nit || "").trim();
  const r = String(razon || "").trim();
  if (!n) return r || "CLIENTE";
  if (!r) return n;
  if (r.includes(n)) return r;
  return `${n} — ${r}`;
}

export default function FacturasVentaInventarioPage() {
  const router = useRouter();
  const buscadorClienteRef = useRef<HTMLDivElement | null>(null);
  const buscadorArticuloRef = useRef<HTMLDivElement | null>(null);
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);

  const [mounted, setMounted] = useState<boolean>(false);
  const [usuarioNombre, setUsuarioNombre] = useState<string>("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState<string>("OPERADOR");
  const [usuarioId, setUsuarioId] = useState<string | null>(null);

  const [empresaId, setEmpresaId] = useState<string>("");
  const [sucursalId, setSucursalId] = useState<string>("");
  const [bodegaId, setBodegaId] = useState<string>("");
  const [claseDocumentoId, setClaseDocumentoId] = useState<string>("");
  const [siguienteNumeroFactura, setSiguienteNumeroFactura] = useState<
    string | null
  >(null);

  const [empresas, setEmpresas] = useState<EmpresaOption[]>([]);
  const [sucursales, setSucursales] = useState<SucursalOption[]>([]);
  const [bodegas, setBodegas] = useState<BodegaOption[]>([]);
  const [clientes, setClientes] = useState<ClienteOption[]>([]);
  const [articulos, setArticulos] = useState<ArticuloVentaOption[]>([]);
  const [clasesDoc, setClasesDoc] = useState<ClaseDocOption[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [conceptosClaseDoc, setConceptosClaseDoc] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [conceptosAuxiliares, setConceptosAuxiliares] = useState<any[]>([]);

  const [clienteId, setClienteId] = useState<string>("");
  const [busquedaCliente, setBusquedaCliente] = useState<string>("");
  const [dropdownClienteAbierto, setDropdownClienteAbierto] =
    useState<boolean>(false);

  const [fechaEmision, setFechaEmision] = useState<string>("");
  const [fechaVencimiento, setFechaVencimiento] = useState<string>("");
  const [observaciones, setObservaciones] = useState<string>("");

  const [claseArticuloFiltro, setClaseArticuloFiltro] = useState<string>("");
  const [busquedaArticulo, setBusquedaArticulo] = useState<string>("");
  const [dropdownArticuloAbierto, setDropdownArticuloAbierto] =
    useState<boolean>(false);
  const [articuloSeleccionadoId, setArticuloSeleccionadoId] =
    useState<string>("");
  const [articuloActivoIndex, setArticuloActivoIndex] = useState<number>(0);
  const [filaEnfocadaArticuloId, setFilaEnfocadaArticuloId] = useState<
    number | null
  >(null);
  const [codigoBarrasInput, setCodigoBarrasInput] = useState<string>("");

  const [lineas, setLineas] = useState<LineaFacturaVenta[]>([]);
  const [editandoPrecioKey, setEditandoPrecioKey] = useState<string | null>(
    null
  );
  const [precioDraft, setPrecioDraft] = useState<string>("");

  const [ultimaFacturaEmitida, setUltimaFacturaEmitida] =
    useState<FacturaEmitidaSnapshot | null>(null);

  const [cargando, setCargando] = useState<boolean>(true);
  const [guardando, setGuardando] = useState<boolean>(false);
  const [generandoPdf, setGenerandoPdf] = useState<boolean>(false);
  const [generandoXml, setGenerandoXml] = useState<boolean>(false);
  const [mensaje, setMensaje] = useState<{
    tipo: "ok" | "err";
    texto: string;
  } | null>(null);

  useEffect(() => {
    setMounted(true);
    const hoy = new Date().toISOString().slice(0, 10);
    setFechaEmision(hoy);
    setFechaVencimiento(hoy);
  }, []);

  useEffect(() => {
    function handleClickFuera(ev: MouseEvent) {
      if (
        buscadorClienteRef.current &&
        !buscadorClienteRef.current.contains(ev.target as Node)
      ) {
        setDropdownClienteAbierto(false);
      }
      if (
        buscadorArticuloRef.current &&
        !buscadorArticuloRef.current.contains(ev.target as Node)
      ) {
        setDropdownArticuloAbierto(false);
      }
    }
    document.addEventListener("mousedown", handleClickFuera);
    return () => document.removeEventListener("mousedown", handleClickFuera);
  }, []);

  const cargarContextoEmpresa = useCallback(
    async (empNum: number, sucVal?: string, uid?: string | null) => {
      setCargando(true);
      try {
        const client = getBrowserSupabase();

        let idsPermitidos: number[] | null = null;
        if (uid) {
          const { data: perms } = await client
            .from("usuario_permisos_tx")
            .select("empresa_id")
            .eq("usuario_id", uid);
          if (perms && perms.length > 0) {
            idsPermitidos = Array.from(
              new Set(
                perms
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  .map((p: any) => Number(p.empresa_id))
                  .filter((n: number) => Number.isFinite(n) && n > 0)
              )
            );
          }
        }

        let empQuery = client
          .from("empresas")
          .select("*")
          .order("id", { ascending: true });
        if (idsPermitidos && idsPermitidos.length > 0) {
          empQuery = empQuery.in("id", idsPermitidos);
        }

        const [empRes, sucRes, ctxRes] = await Promise.all([
          empQuery,
          client.from("sucursales").select("*").order("id", { ascending: true }),
          obtenerContextoVentaInventario(empNum, sucVal || null),
        ]);

        const emps: EmpresaOption[] = (empRes.data || [])
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          .map((e: any) => ({
            id: Number(e.id),
            nombre:
              String(e.razon_social || "").trim() ||
              String(e.nombre_comercial || "").trim() ||
              String(e.nombre || "").trim() ||
              `Empresa #${e.id}`,
            nit: String(
              e.nit_identificacion || e.nit || e.numero_identificacion || ""
            ).trim(),
          }))
          .sort((a, b) =>
            a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" })
          );
        setEmpresas(emps);

        const sucs: SucursalOption[] = (sucRes.data || []).map(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (s: any) => ({
            id: Number(s.id),
            empresa_id: Number(s.empresa_id),
            nombre: String(
              s.nombre || s.nombre_sucursal || s.descripcion || `Sucursal #${s.id}`
            ).trim(),
          })
        );
        setSucursales(sucs);

        const sucsEmp = sucs.filter((s) => s.empresa_id === empNum);
        setSucursalId((prev) => {
          const candidata = sucVal !== undefined ? sucVal : prev;
          return candidata && sucsEmp.some((s) => String(s.id) === candidata)
            ? candidata
            : "";
        });

        if (ctxRes.success) {
          setClientes(ctxRes.clientes || []);
          const bods: BodegaOption[] = (ctxRes.bodegas || []).map(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (b: any) => ({
              id: Number(b.id),
              empresa_id: Number(b.empresa_id),
              sucursal_id: b.sucursal_id ? Number(b.sucursal_id) : null,
              codigo: String(b.codigo || `BOD-${b.id}`).trim(),
              nombre: String(b.nombre || `Bodega #${b.id}`).trim(),
            })
          );
          setBodegas(bods);
          setBodegaId((prev) =>
            prev && bods.some((b) => String(b.id) === prev)
              ? prev
              : bods.length > 0
              ? String(bods[0].id)
              : ""
          );

          const arts: ArticuloVentaOption[] = ctxRes.articulos || [];
          setArticulos(arts);

          const clases: ClaseDocOption[] = (ctxRes.clasesDocumento || []).map(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (cd: any) => ({
              id: Number(cd.id),
              empresa_id: Number(cd.empresa_id),
              codigo_clase: String(cd.codigo_clase || "FV").trim(),
              nombre_clase: String(cd.nombre_clase || `Clase #${cd.id}`).trim(),
            })
          );
          setClasesDoc(clases);
          setClaseDocumentoId((prev) =>
            prev && clases.some((c) => String(c.id) === prev)
              ? prev
              : clases.length > 0
              ? String(clases[0].id)
              : ""
          );

          setConceptosClaseDoc(ctxRes.conceptosClaseDoc || []);
          setConceptosAuxiliares(ctxRes.conceptosAuxiliares || []);
          setSiguienteNumeroFactura(ctxRes.siguienteNumeroFactura || null);
        }
      } finally {
        setCargando(false);
      }
    },
    []
  );

  useEffect(() => {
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
      let nombreUsr = "USUARIO ACTIVO";
      let rolUsr = "OPERADOR";

      try {
        const { data: authData } = await client.auth.getUser();
        uid = authData?.user?.id || null;
        setUsuarioId(uid);

        if (authData?.user) {
          nombreUsr =
            limpiarNombreSinCorreo(authData.user.user_metadata?.full_name) ||
            limpiarNombreSinCorreo(authData.user.user_metadata?.name) ||
            limpiarNombreSinCorreo(
              [
                authData.user.user_metadata?.nombres,
                authData.user.user_metadata?.apellidos,
              ]
                .filter(Boolean)
                .join(" ")
            ) ||
            limpiarNombreSinCorreo(authData.user.user_metadata?.nombre) ||
            "USUARIO ACTIVO";
        }

        if (uid) {
          const { data: perfil } = await client
            .from("usuarios")
            .select("nombres, apellidos, nombre, tipo_usuario")
            .eq("id", uid)
            .maybeSingle();

          if (perfil) {
            const fullPerfil =
              limpiarNombreSinCorreo(
                [perfil.nombres, perfil.apellidos].filter(Boolean).join(" ")
              ) || limpiarNombreSinCorreo((perfil as { nombre?: string }).nombre);
            if (fullPerfil) nombreUsr = fullPerfil;
            if (perfil.tipo_usuario) {
              rolUsr = String(perfil.tipo_usuario).trim().toUpperCase();
            }
          }

          const { data: perms } = await client
            .from("usuario_permisos_tx")
            .select("empresa_id, es_activa")
            .eq("usuario_id", uid);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const activaRow = (perms || []).find((p: any) => p.es_activa);
          if (activaRow?.empresa_id) empActiva = String(activaRow.empresa_id);
        }
      } catch {
        // Fallback
      }

      setUsuarioNombre(nombreUsr.toUpperCase());
      setTipoUsuario(rolUsr);

      const empNum = Number(empActiva) > 0 ? Number(empActiva) : 1;
      setEmpresaId(String(empNum));
      await cargarContextoEmpresa(empNum, sucActiva, uid);
    }
    init();
  }, [cargarContextoEmpresa]);

  const obtenerStockArticulo = useCallback(
    (art: ArticuloVentaOption): number => {
      if (bodegaId) {
        return Number(art.stock_por_bodega?.[bodegaId] ?? 0);
      }
      return Number(art.stock_total ?? 0);
    },
    [bodegaId]
  );

  useEffect(() => {
    if (articulos.length === 0) return;
    const artMap = new Map<number, ArticuloVentaOption>();
    for (const a of articulos) artMap.set(a.id, a);

    setLineas((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next = prev.map((l) => {
        const art = artMap.get(l.articulo_id);
        const nuevoStock = art ? obtenerStockArticulo(art) : l.stock_disponible;
        const nuevaBod = bodegaId ? Number(bodegaId) : null;
        if (nuevoStock !== l.stock_disponible || nuevaBod !== l.bodega_id) {
          changed = true;
          return {
            ...l,
            bodega_id: nuevaBod,
            stock_disponible: nuevoStock,
          };
        }
        return l;
      });
      return changed ? next : prev;
    });
  }, [bodegaId, articulos, obtenerStockArticulo]);

  const handleSeleccionEmpresa = async (val: string) => {
    if (!val) return;
    if (
      empresas.length > 0 &&
      !empresas.some((e) => String(e.id) === String(val))
    ) {
      setMensaje({
        tipo: "err",
        texto: "No tiene permisos para la empresa seleccionada.",
      });
      return;
    }
    setMensaje(null);
    setEmpresaId(val);
    setSucursalId("");
    setBodegaId("");
    setClienteId("");
    setBusquedaCliente("");
    setClaseArticuloFiltro("");
    setLineas([]);
    setUltimaFacturaEmitida(null);

    if (typeof window !== "undefined") {
      const empObj = empresas.find((e) => String(e.id) === String(val));
      localStorage.setItem("empresa_activa", val);
      localStorage.setItem("empresa_id", val);
      if (empObj) {
        localStorage.setItem("empresa_activa_nombre", empObj.nombre);
      }
      document.cookie = `empresa_activa=${encodeURIComponent(
        val
      )}; path=/; max-age=86400; SameSite=Lax`;
      localStorage.removeItem("sucursal_activa");
      localStorage.removeItem("sucursal_activa_nombre");
      document.cookie = "sucursal_activa=; path=/; max-age=0; SameSite=Lax";
      document.cookie = "sucursal_activa_nombre=; path=/; max-age=0; SameSite=Lax";
    }

    await cargarContextoEmpresa(Number(val), "", usuarioId);
  };

  const handleSeleccionSucursal = async (val: string) => {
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
        if (sucObj) {
          localStorage.setItem("sucursal_activa_nombre", sucObj.nombre);
        }
        document.cookie = `sucursal_activa=${encodeURIComponent(
          val
        )}; path=/; max-age=86400; SameSite=Lax`;
      } else {
        localStorage.removeItem("sucursal_activa");
        localStorage.removeItem("sucursal_activa_nombre");
        document.cookie = "sucursal_activa=; path=/; max-age=0; SameSite=Lax";
        document.cookie = "sucursal_activa_nombre=; path=/; max-age=0; SameSite=Lax";
      }
    }

    if (empresaId) {
      await cargarContextoEmpresa(Number(empresaId), val, usuarioId);
    }
  };

  const empresaActual = useMemo(
    () => empresas.find((e) => String(e.id) === empresaId) || null,
    [empresas, empresaId]
  );

  const sucursalesFiltradas = useMemo(
    () =>
      sucursales.filter(
        (s) => !empresaId || String(s.empresa_id) === String(empresaId)
      ),
    [sucursales, empresaId]
  );

  const clientesFiltrados = useMemo(() => {
    const q = busquedaCliente.trim().toLowerCase();
    if (!q) return clientes.slice(0, 40);
    return clientes
      .filter(
        (c) =>
          c.nombre.toLowerCase().includes(q) || c.nit.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [clientes, busquedaCliente]);

  const clienteActual = useMemo(
    () => clientes.find((c) => String(c.id) === clienteId) || null,
    [clientes, clienteId]
  );

  const clasesArticuloDisponibles = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const a of articulos) {
      const key = a.clase_id ? String(a.clase_id) : a.clase_codigo;
      if (!key) continue;
      const etiqueta = a.clase_codigo
        ? `${a.clase_codigo}${a.clase_id ? ` (${a.clase_id})` : ""}`
        : `Clase #${a.clase_id}`;
      if (!mapa.has(key)) mapa.set(key, etiqueta);
    }
    return Array.from(mapa.entries()).map(([value, label]) => ({
      value,
      label,
    }));
  }, [articulos]);

  const articulosPorClase = useMemo(() => {
    if (!claseArticuloFiltro) return articulos;
    return articulos.filter(
      (a) =>
        (a.clase_id && String(a.clase_id) === claseArticuloFiltro) ||
        (a.clase_codigo && a.clase_codigo === claseArticuloFiltro)
    );
  }, [articulos, claseArticuloFiltro]);

  const articulosFiltrados = useMemo(() => {
    const q = busquedaArticulo.trim().toLowerCase();
    const base = !q
      ? articulosPorClase
      : articulosPorClase.filter(
          (a) =>
            a.codigo.toLowerCase().includes(q) ||
            a.codigo_barras.toLowerCase().includes(q) ||
            a.nombre.toLowerCase().includes(q) ||
            a.unidad_medida.toLowerCase().includes(q)
        );
    return base.slice(0, 40);
  }, [articulosPorClase, busquedaArticulo]);

  const agregarArticuloObjeto = useCallback(
    (art: ArticuloVentaOption, incremento = 1) => {
      const stockDisp = obtenerStockArticulo(art);

      setLineas((prev) => {
        const idx = prev.findIndex((l) => l.articulo_id === art.id);
        if (idx >= 0) {
          return prev.map((l, i) =>
            i === idx
              ? {
                  ...l,
                  cantidad: Number(l.cantidad || 0) + incremento,
                  stock_disponible: stockDisp,
                }
              : l
          );
        }
        return [
          ...prev,
          {
            key: `${art.id}-${Date.now()}`,
            articulo_id: art.id,
            bodega_id: bodegaId ? Number(bodegaId) : null,
            codigo_ref: art.codigo,
            nombre_item: art.nombre,
            unidad_medida: art.unidad_medida,
            stock_disponible: stockDisp,
            cantidad: incremento,
            valor_unitario: art.precio_venta,
            costo_unitario: art.costo_unitario,
            porcentaje_iva: art.porcentaje_iva,
          },
        ];
      });

      setArticuloSeleccionadoId("");
      setArticuloActivoIndex(0);
      setBusquedaArticulo("");
      setDropdownArticuloAbierto(false);
    },
    [bodegaId, obtenerStockArticulo]
  );

  const handleAgregarArticulo = () => {
    if (!mounted || articulosPorClase.length === 0) return;

    // 1. Si el usuario seleccionó explícitamente un artículo en el buscador
    const porId = articuloSeleccionadoId
      ? articulosPorClase.find((a) => String(a.id) === articuloSeleccionadoId)
      : undefined;

    // 2. Si el dropdown está abierto, usar el índice activo
    const porIndice =
      dropdownArticuloAbierto && articulosFiltrados.length > 0
        ? articulosFiltrados[
            Math.min(articuloActivoIndex, articulosFiltrados.length - 1)
          ]
        : undefined;

    // 3. Si hay una fila enfocada en la tabla (ej. editando Cantidad), incrementar esa fila
    const porFilaEnfocada =
      !porId && !porIndice && filaEnfocadaArticuloId
        ? articulos.find((a) => a.id === filaEnfocadaArticuloId)
        : undefined;

    const art =
      porId ||
      porIndice ||
      porFilaEnfocada ||
      articulosFiltrados[0] ||
      articulosPorClase[0];

    if (art) {
      agregarArticuloObjeto(art, 1);
    }
  };

  const handleProcesarCodigoBarras = (rawCode?: string) => {
    const code = String(rawCode ?? codigoBarrasInput).trim().toLowerCase();
    if (!code) return;

    const encontrado =
      articulos.find(
        (a) =>
          a.codigo_barras.toLowerCase() === code ||
          a.codigo.toLowerCase() === code
      ) ||
      articulos.find(
        (a) =>
          (a.codigo_barras && a.codigo_barras.toLowerCase().includes(code)) ||
          a.codigo.toLowerCase().includes(code)
      );

    if (!encontrado) {
      setMensaje({
        tipo: "err",
        texto: `No se encontró ningún artículo con el código "${rawCode ?? codigoBarrasInput}".`,
      });
      return;
    }

    setMensaje(null);
    agregarArticuloObjeto(encontrado, 1);
    setCodigoBarrasInput("");
    barcodeInputRef.current?.focus();
  };

  const totales = useMemo(() => {
    let subtotal = 0;
    let iva = 0;
    let costo = 0;

    for (const l of lineas) {
      const cant = Math.max(0, Number(l.cantidad || 0));
      const vUnit = Math.max(0, Number(l.valor_unitario || 0));
      const cUnit = Math.max(0, Number(l.costo_unitario || 0));
      const pct = Math.max(0, Number(l.porcentaje_iva || 0));

      const base = cant * vUnit;
      subtotal += base;
      iva += base * (pct / 100);
      costo += cant * cUnit;
    }

    const subRed = Number(subtotal.toFixed(2));
    const ivaRed = Number(iva.toFixed(2));
    return {
      subtotal: subRed,
      iva: ivaRed,
      total: Number((subRed + ivaRed).toFixed(2)),
      costoTotal: Number(costo.toFixed(2)),
    };
  }, [lineas]);

  const asientoPreview = useMemo(() => {
    const regla = claseDocumentoId
      ? conceptosClaseDoc.find(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (r: any) => String(r.clase_documento_id) === String(claseDocumentoId)
        )
      : null;

    const auxMap = new Map<number, { codigo: string; nombre: string }>();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const ax of conceptosAuxiliares) {
      auxMap.set(Number(ax.id), {
        codigo: String(ax.codigo_auxiliar || ax.id).trim(),
        nombre: String(
          ax.nombre || ax.descripcion || `Auxiliar #${ax.id}`
        ).trim(),
      });
    }

    if (!regla) {
      return {
        filas: [],
        sumDebito: 0,
        sumCredito: 0,
        cuadrado: totales.total === 0,
        sinConfiguracion: true,
      };
    }

    const filas: Array<{
      key: string;
      codigo: string;
      nombre: string;
      debito: number;
      credito: number;
    }> = [];

    const debId = Number(regla.concepto_auxiliar_debito || 0);
    if (debId > 0 && totales.total > 0) {
      const aux = auxMap.get(debId);
      filas.push({
        key: `deb-${debId}`,
        codigo: aux?.codigo || `AUX-${debId}`,
        nombre: aux?.nombre || `Auxiliar Débito #${debId}`,
        debito: totales.total,
        credito: 0,
      });
    }

    const credId = Number(regla.concepto_auxiliar_credito || 0);
    if (credId > 0 && totales.subtotal > 0) {
      const aux = auxMap.get(credId);
      filas.push({
        key: `cred-${credId}`,
        codigo: aux?.codigo || `AUX-${credId}`,
        nombre: aux?.nombre || `Auxiliar Crédito #${credId}`,
        debito: 0,
        credito: totales.subtotal,
      });
    }

    const ivaId = Number(regla.concepto_auxiliar_iva_id || 0);
    if (ivaId > 0 && totales.iva > 0) {
      const aux = auxMap.get(ivaId);
      filas.push({
        key: `iva-${ivaId}`,
        codigo: aux?.codigo || `AUX-${ivaId}`,
        nombre: aux?.nombre || `Auxiliar IVA #${ivaId}`,
        debito: 0,
        credito: totales.iva,
      });
    }

    const sumDebito = Number(
      filas.reduce((acc, f) => acc + f.debito, 0).toFixed(2)
    );
    const sumCredito = Number(
      filas.reduce((acc, f) => acc + f.credito, 0).toFixed(2)
    );
    const cuadrado =
      filas.length > 0 && Math.abs(sumDebito - sumCredito) <= 0.01;

    return {
      filas,
      sumDebito,
      sumCredito,
      cuadrado,
      sinConfiguracion: false,
    };
  }, [claseDocumentoId, conceptosClaseDoc, conceptosAuxiliares, totales]);

  const handleDescargarXmlEmitido = async () => {
    if (!ultimaFacturaEmitida || generandoXml) return;
    setGenerandoXml(true);
    try {
      const xml = await construirXmlFacturaVenta({
        numeroFactura: ultimaFacturaEmitida.numeroFactura,
        fechaEmision: ultimaFacturaEmitida.fechaEmision,
        fechaVencimiento: ultimaFacturaEmitida.fechaVencimiento,
        empresaNombre: ultimaFacturaEmitida.empresaNombre,
        empresaNit: ultimaFacturaEmitida.empresaNit,
        clienteNit: ultimaFacturaEmitida.clienteNit,
        clienteNombre: ultimaFacturaEmitida.clienteNombre,
        subtotal: ultimaFacturaEmitida.subtotal,
        iva: ultimaFacturaEmitida.iva,
        total: ultimaFacturaEmitida.total,
        items: ultimaFacturaEmitida.items,
      });

      const blob = new Blob([xml], { type: "application/xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${ultimaFacturaEmitida.numeroFactura}.xml`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setGenerandoXml(false);
    }
  };

  const handleDescargarPdfEmitido = async () => {
    if (!ultimaFacturaEmitida || generandoPdf) return;
    setGenerandoPdf(true);
    try {
      const payloadQr = [
        `NumFac=${ultimaFacturaEmitida.numeroFactura}`,
        `FecFac=${ultimaFacturaEmitida.fechaEmision}`,
        `NitFac=${ultimaFacturaEmitida.empresaNit}`,
        `DocAdq=${ultimaFacturaEmitida.clienteNit}`,
        `ValFac=${ultimaFacturaEmitida.subtotal}`,
        `ValIva=${ultimaFacturaEmitida.iva}`,
        `ValTot=${ultimaFacturaEmitida.total}`,
        `CUFE=${ultimaFacturaEmitida.cufe}`,
      ].join("|");

      const qrBase64 = await QRCode.toDataURL(payloadQr, {
        errorCorrectionLevel: "M",
        margin: 1,
        width: 240,
      });

      const facturaPdf: FacturaData = {
        numero_factura: ultimaFacturaEmitida.numeroFactura,
        fecha_emision: ultimaFacturaEmitida.fechaEmision,
        cliente_nombre: ultimaFacturaEmitida.clienteNombre,
        cliente_nit: ultimaFacturaEmitida.clienteNit,
        subtotal: ultimaFacturaEmitida.subtotal,
        iva: ultimaFacturaEmitida.iva,
        total_factura: ultimaFacturaEmitida.total,
        cufe: ultimaFacturaEmitida.cufe,
      };

      const itemsPdf: ItemPDF[] = ultimaFacturaEmitida.items.map((l) => {
        const sub = Number((l.cantidad * l.valor_unitario).toFixed(2));
        const tot = Number((sub * (1 + l.porcentaje_iva / 100)).toFixed(2));
        return {
          nombre_item: `${l.codigo_ref} - ${l.nombre_item}`,
          cantidad: Number(l.cantidad),
          valor_unitario: Number(l.valor_unitario),
          total: tot,
        };
      });

      const blob = await pdf(
        <FacturaPDFTemplate
          factura={facturaPdf}
          items={itemsPdf}
          qrBase64={qrBase64}
        />
      ).toBlob();

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${facturaPdf.numero_factura}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setGenerandoPdf(false);
    }
  };

  const handleEmitirFactura = async () => {
    if (!mounted || guardando) return;
    setMensaje(null);

    if (!empresaId) {
      setMensaje({ tipo: "err", texto: "Seleccione una empresa válida." });
      return;
    }
    if (!clienteActual) {
      setMensaje({ tipo: "err", texto: "Seleccione un cliente válido." });
      return;
    }
    if (lineas.length === 0) {
      setMensaje({
        tipo: "err",
        texto: "Agregue al menos un artículo a la factura de venta.",
      });
      return;
    }
    if (!asientoPreview.cuadrado) {
      setMensaje({
        tipo: "err",
        texto: `El documento contable está descuadrado (Débito: ${formatoMoneda(
          asientoPreview.sumDebito
        )} vs Crédito: ${formatoMoneda(asientoPreview.sumCredito)}).`,
      });
      return;
    }

    for (const l of lineas) {
      if (Number(l.cantidad) <= 0) {
        setMensaje({
          tipo: "err",
          texto: `La cantidad para "${l.nombre_item}" debe ser mayor a cero.`,
        });
        return;
      }
      if (Number(l.cantidad) > Number(l.stock_disponible)) {
        setMensaje({
          tipo: "err",
          texto: `Stock insuficiente para "${l.nombre_item}" (${l.stock_disponible} disponibles).`,
        });
        return;
      }
    }

    setGuardando(true);
    try {
      const itemsPayload: ItemFacturaVentaInventario[] = lineas.map((l) => ({
        articulo_id: l.articulo_id,
        bodega_id: l.bodega_id,
        codigo_ref: l.codigo_ref,
        nombre_item: l.nombre_item,
        cantidad: Number(l.cantidad),
        valor_unitario: Number(l.valor_unitario),
        costo_unitario: Number(l.costo_unitario),
        porcentaje_iva: Number(l.porcentaje_iva),
      }));

      const res = await registrarFacturaVentaInventario({
        empresaId: Number(empresaId),
        sucursalId: sucursalId ? Number(sucursalId) : null,
        bodegaId: bodegaId ? Number(bodegaId) : null,
        claseDocumentoId: claseDocumentoId ? Number(claseDocumentoId) : null,
        usuarioId,
        clienteId: clienteActual.id,
        clienteNit: clienteActual.nit,
        clienteNombre: clienteActual.nombre,
        fechaEmision,
        fechaVencimiento: fechaVencimiento || fechaEmision,
        observaciones: observaciones.trim() || undefined,
        items: itemsPayload,
      });

      if (!res.success) {
        setMensaje({
          tipo: "err",
          texto: res.error || "No se pudo emitir la factura de venta.",
        });
        return;
      }

      const numeroReal = res.numeroFactura || siguienteNumeroFactura || "FV";
      const totalReal = Number(res.totalFactura ?? totales.total);

      setUltimaFacturaEmitida({
        numeroFactura: numeroReal,
        numeroDocumentoContable: res.numeroDocumentoContable,
        fechaEmision,
        fechaVencimiento: fechaVencimiento || fechaEmision,
        empresaNombre: empresaActual?.nombre || "",
        empresaNit: empresaActual?.nit || "",
        clienteNit: clienteActual.nit,
        clienteNombre: clienteActual.nombre,
        subtotal: totales.subtotal,
        iva: totales.iva,
        total: totalReal,
        cufe: `INV-${empresaId || "0"}-${numeroReal}`,
        items: itemsPayload,
      });

      setMensaje({
        tipo: "ok",
        texto: `Factura ${numeroReal} emitida por ${formatoMoneda(
          totalReal
        )}. Existencias descontadas${
          res.numeroDocumentoContable
            ? ` y documento contable ${res.numeroDocumentoContable} registrado.`
            : "."
        }`,
      });

      setObservaciones("");
      setFilaEnfocadaArticuloId(null);
      setLineas([]);
      await cargarContextoEmpresa(Number(empresaId), sucursalId, usuarioId);
    } finally {
      setGuardando(false);
    }
  };

  const bloqueaAgregar = !mounted || articulosPorClase.length === 0;
  const bloqueaGuardar =
    !mounted ||
    guardando ||
    !clienteActual ||
    lineas.length === 0 ||
    !asientoPreview.cuadrado;

  const empresaBloqueada = mounted && empresas.length <= 1;
  const sucursalBloqueada = mounted && !empresaId;

  return (
    <div className="max-w-7xl mx-auto px-4 py-4 space-y-4 text-xs">
      {/* ENCABEZADO */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-4 py-3 rounded-2xl shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => router.back()}
            className="inline-flex items-center justify-center p-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="p-2 rounded-xl bg-indigo-600 text-white shadow-sm shrink-0">
            <PackageCheck className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100 truncate">
              Facturas de Venta — Inventarios y Mercancías
            </h1>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              Consecutivo base:{" "}
              <strong className="font-mono text-indigo-600">
                {siguienteNumeroFactura || "—"}
              </strong>{" "}
              (se asigna al emitir) · XML y PDF disponibles tras grabar.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-2 bg-zinc-50 dark:bg-zinc-800/70 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs">
            <div className="flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <select
                aria-label="Empresa activa"
                aria-disabled={empresaBloqueada}
                value={empresaId}
                onChange={(e) => {
                  if (empresaBloqueada) return;
                  handleSeleccionEmpresa(e.target.value);
                }}
                className={`bg-transparent font-bold text-indigo-600 dark:text-indigo-400 focus:outline-none max-w-[180px] truncate ${
                  empresaBloqueada
                    ? "pointer-events-none opacity-80"
                    : "cursor-pointer"
                }`}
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
                aria-disabled={sucursalBloqueada}
                value={sucursalId}
                onChange={(e) => {
                  if (sucursalBloqueada) return;
                  handleSeleccionSucursal(e.target.value);
                }}
                className={`bg-transparent font-medium text-zinc-600 dark:text-zinc-300 focus:outline-none max-w-[180px] truncate ${
                  sucursalBloqueada
                    ? "pointer-events-none opacity-60"
                    : "cursor-pointer"
                }`}
              >
                <option
                  value=""
                  className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                >
                  Todas las sucursales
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

          <div className="flex items-center gap-2 bg-zinc-50 dark:bg-zinc-800/70 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs whitespace-nowrap">
            <UserCheck className="w-4 h-4 text-blue-600 shrink-0" />
            <div className="leading-tight">
              <p className="font-bold text-zinc-800 dark:text-zinc-200">
                {usuarioNombre}
              </p>
              <span className="text-[10px] font-bold uppercase text-blue-600 dark:text-blue-400">
                {tipoUsuario}
              </span>
            </div>
          </div>
        </div>
      </div>

      {mensaje && (
        <div
          className={`px-4 py-2.5 rounded-xl font-semibold flex flex-col sm:flex-row sm:items-center justify-between gap-2 border ${
            mensaje.tipo === "ok"
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : "bg-red-50 text-red-600 border-red-200"
          }`}
        >
          <div className="flex items-center gap-2">
            {mensaje.tipo === "ok" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{mensaje.texto}</span>
          </div>

          {mensaje.tipo === "ok" && ultimaFacturaEmitida && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDescargarXmlEmitido}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-white text-emerald-800 font-bold cursor-pointer"
              >
                <FileCode2 className="w-3.5 h-3.5" />
                {generandoXml ? "XML..." : `XML ${ultimaFacturaEmitida.numeroFactura}`}
              </button>
              <button
                type="button"
                onClick={handleDescargarPdfEmitido}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-white text-emerald-800 font-bold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                {generandoPdf ? "PDF..." : `PDF ${ultimaFacturaEmitida.numeroFactura}`}
              </button>
            </div>
          )}
        </div>
      )}

      {/* FORMULARIO DE EMISIÓN DE FACTURA DE INVENTARIO */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-3">
            <span className="font-bold text-zinc-800 dark:text-zinc-200">
              Datos del Comprobante y Bodega de Despacho
            </span>
            <span className="px-2.5 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono font-bold text-[11px]">
              Consecutivo base: {siguienteNumeroFactura || "—"}
            </span>
          </div>
          <span
            title="Indicador de catálogo cargado para la empresa activa"
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500"
          >
            <Warehouse className="w-3.5 h-3.5 text-indigo-600" />
            {cargando
              ? "Cargando inventario..."
              : `${articulos.length} artículos activos · ${bodegas.length} bodegas`}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div ref={buscadorClienteRef} className="md:col-span-5 relative">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Cliente (Terceros — es_cliente) *
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={
                  clienteActual && !dropdownClienteAbierto
                    ? unirNitYRazon(clienteActual.nit, clienteActual.nombre)
                    : busquedaCliente
                }
                onFocus={() => {
                  setBusquedaCliente("");
                  setDropdownClienteAbierto(true);
                }}
                onChange={(e) => {
                  setBusquedaCliente(e.target.value);
                  setClienteId("");
                  setDropdownClienteAbierto(true);
                }}
                placeholder="Buscar cliente por NIT o nombre..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-bold"
              />
            </div>

            {dropdownClienteAbierto && clientesFiltrados.length > 0 && (
              <div className="absolute z-30 mt-1 w-full max-h-56 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-lg divide-y divide-zinc-100 dark:divide-zinc-800">
                {clientesFiltrados.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setClienteId(String(c.id));
                      setBusquedaCliente(unirNitYRazon(c.nit, c.nombre));
                      setDropdownClienteAbierto(false);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200 truncate">
                      {c.nombre}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-500 shrink-0">
                      {c.nit}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Bodega de Salida
            </label>
            <select
              value={bodegaId}
              onChange={(e) => setBodegaId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-semibold cursor-pointer"
            >
              <option value="" className="dark:bg-zinc-900">
                Todas las bodegas (automático)
              </option>
              {bodegas.map((b) => (
                <option key={b.id} value={b.id} className="dark:bg-zinc-900">
                  {b.codigo} — {b.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Clase Documento Contable
            </label>
            <select
              value={claseDocumentoId}
              onChange={(e) => setClaseDocumentoId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-semibold cursor-pointer"
            >
              <option value="" className="dark:bg-zinc-900">
                -- Sin contabilizar --
              </option>
              {clasesDoc.map((cd) => (
                <option key={cd.id} value={cd.id} className="dark:bg-zinc-900">
                  {cd.codigo_clase} — {cd.nombre_clase}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Fecha Emisión *
            </label>
            <input
              type="date"
              value={fechaEmision}
              onChange={(e) => setFechaEmision(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Fecha Vencimiento
            </label>
            <input
              type="date"
              value={fechaVencimiento}
              onChange={(e) => setFechaVencimiento(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono"
            />
          </div>

          <div className="md:col-span-8">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Observaciones
            </label>
            <input
              type="text"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder="Condición de pago, entrega o nota..."
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent"
            />
          </div>
        </div>

        {/* LECTOR CÓDIGO DE BARRAS VISIBLE + CLASE + BUSCADOR */}
        <div className="space-y-2 pt-1">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                Clase de Artículo
              </label>
              <select
                value={claseArticuloFiltro}
                onChange={(e) => {
                  setClaseArticuloFiltro(e.target.value);
                  setBusquedaArticulo("");
                  setArticuloSeleccionadoId("");
                  setArticuloActivoIndex(0);
                }}
                className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-semibold cursor-pointer"
              >
                <option value="" className="dark:bg-zinc-900">
                  Todas las clases
                </option>
                {clasesArticuloDisponibles.map((cl) => (
                  <option
                    key={cl.value}
                    value={cl.value}
                    className="dark:bg-zinc-900"
                  >
                    {cl.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] font-bold text-indigo-700 dark:text-indigo-400 mb-1">
                Lector Código de Barras
              </label>
              <div className="relative">
                <Barcode className="w-4 h-4 text-indigo-600 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={barcodeInputRef}
                  type="text"
                  value={codigoBarrasInput}
                  onChange={(e) => setCodigoBarrasInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleProcesarCodigoBarras(e.currentTarget.value);
                    }
                  }}
                  placeholder="Escanee código de barras..."
                  className="w-full pl-9 pr-2.5 py-1.5 rounded-xl border-2 border-indigo-300 dark:border-indigo-700 bg-indigo-50/40 dark:bg-indigo-950/20 font-mono font-bold focus:outline-none focus:border-indigo-600"
                />
              </div>
            </div>

            <div ref={buscadorArticuloRef} className="md:col-span-4 relative">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                Artículo / Mercancía (código o nombre)
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={busquedaArticulo}
                  onFocus={() => {
                    setBusquedaArticulo("");
                    setArticuloSeleccionadoId("");
                    setArticuloActivoIndex(0);
                    setDropdownArticuloAbierto(true);
                  }}
                  onChange={(e) => {
                    setBusquedaArticulo(e.target.value);
                    setArticuloSeleccionadoId("");
                    setArticuloActivoIndex(0);
                    setDropdownArticuloAbierto(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setDropdownArticuloAbierto(true);
                      setArticuloActivoIndex((prev) =>
                        articulosFiltrados.length > 0
                          ? (prev + 1) % articulosFiltrados.length
                          : 0
                      );
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setDropdownArticuloAbierto(true);
                      setArticuloActivoIndex((prev) =>
                        articulosFiltrados.length > 0
                          ? (prev - 1 + articulosFiltrados.length) %
                            articulosFiltrados.length
                          : 0
                      );
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      handleAgregarArticulo();
                    }
                  }}
                  placeholder={
                    articulosPorClase.length === 0
                      ? "Sin artículos en la clase"
                      : "Clic para elegir otro artículo..."
                  }
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-semibold"
                />
              </div>

              {dropdownArticuloAbierto && articulosFiltrados.length > 0 && (
                <div className="absolute z-30 mt-1 w-full max-h-60 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-lg divide-y divide-zinc-100 dark:divide-zinc-800">
                  {articulosFiltrados.map((a, idx) => {
                    const disp = obtenerStockArticulo(a);
                    const activo = idx === articuloActivoIndex;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onMouseEnter={() => setArticuloActivoIndex(idx)}
                        onClick={() => {
                          setArticuloSeleccionadoId(String(a.id));
                          agregarArticuloObjeto(a, 1);
                        }}
                        className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 cursor-pointer ${
                          activo
                            ? "bg-indigo-50 dark:bg-indigo-950/40"
                            : "hover:bg-indigo-50/70 dark:hover:bg-indigo-950/30"
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-indigo-600 mr-2">
                            {a.codigo}
                          </span>
                          <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                            {a.nombre}
                          </span>
                          <span className="ml-2 text-[10px] text-zinc-500 font-mono">
                            (Stock: {disp} {a.unidad_medida})
                          </span>
                        </div>
                        <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                          {formatoMoneda(a.precio_venta)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="md:col-span-2">
              <button
                type="button"
                onClick={handleAgregarArticulo}
                aria-disabled={bloqueaAgregar}
                className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold ${
                  bloqueaAgregar
                    ? "opacity-50 cursor-not-allowed"
                    : "cursor-pointer"
                }`}
              >
                <Plus className="w-4 h-4 shrink-0" />
                Agregar Artículo
              </button>
            </div>
          </div>

          {lineas.length > 0 && (
            <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-xl">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                    <th className="py-1.5 px-3">Código</th>
                    <th className="py-1.5 px-3">Artículo / Mercancía</th>
                    <th className="py-1.5 px-3 text-right">Stock Disp.</th>
                    <th className="py-1.5 px-3 text-right">Cantidad</th>
                    <th className="py-1.5 px-3 text-right">Precio Unit.</th>
                    <th className="py-1.5 px-3 text-right">IVA %</th>
                    <th className="py-1.5 px-3 text-right">Subtotal</th>
                    <th className="py-1.5 px-3 text-right">Total</th>
                    <th className="py-1.5 px-3 text-center">Quitar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {lineas.map((l, idx) => {
                    const cant = Number(l.cantidad || 0);
                    const vUnit = Number(l.valor_unitario || 0);
                    const sub = cant * vUnit;
                    const tot = sub * (1 + Number(l.porcentaje_iva || 0) / 100);
                    const excedeStock = cant > Number(l.stock_disponible);
                    const estaEditandoPrecio = editandoPrecioKey === l.key;

                    return (
                      <tr key={l.key}>
                        <td className="py-1 px-3 font-mono font-bold text-indigo-600 whitespace-nowrap">
                          {l.codigo_ref}
                        </td>
                        <td className="py-1 px-3 font-semibold">
                          {l.nombre_item}
                        </td>
                        <td
                          className={`py-1 px-3 text-right font-mono font-bold whitespace-nowrap ${
                            excedeStock ? "text-red-600" : "text-zinc-600"
                          }`}
                        >
                          {l.stock_disponible}
                        </td>
                        <td className="py-1 px-3 text-right whitespace-nowrap">
                          <input
                            type="number"
                            step="any"
                            value={l.cantidad}
                            onFocus={() =>
                              setFilaEnfocadaArticuloId(l.articulo_id)
                            }
                            onChange={(e) => {
                              const val = Math.max(
                                0,
                                Number(e.target.value || 0)
                              );
                              setLineas((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, cantidad: val } : it
                                )
                              );
                            }}
                            className={`w-20 text-right px-2 py-0.5 rounded-lg border bg-transparent font-mono font-bold ${
                              excedeStock
                                ? "border-red-400 text-red-600"
                                : "border-zinc-200 dark:border-zinc-700"
                            } ${SIN_FLECHAS_NUM}`}
                          />
                        </td>
                        <td className="py-1 px-3 text-right whitespace-nowrap">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={
                              estaEditandoPrecio
                                ? precioDraft
                                : formatoMoneda(vUnit)
                            }
                            onFocus={() => {
                              setEditandoPrecioKey(l.key);
                              setPrecioDraft(String(vUnit));
                            }}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setPrecioDraft(raw);
                              const num = parsearPesos(raw);
                              setLineas((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, valor_unitario: num } : it
                                )
                              );
                            }}
                            onBlur={() => {
                              setEditandoPrecioKey(null);
                            }}
                            className="w-32 text-right px-2 py-0.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono font-bold"
                          />
                        </td>
                        <td className="py-1 px-3 text-right font-mono whitespace-nowrap">
                          {l.porcentaje_iva}%
                        </td>
                        <td className="py-1 px-3 text-right font-mono font-semibold whitespace-nowrap">
                          {formatoMoneda(sub)}
                        </td>
                        <td className="py-1 px-3 text-right font-mono font-bold whitespace-nowrap">
                          {formatoMoneda(tot)}
                        </td>
                        <td className="py-1 px-3 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setLineas((prev) =>
                                prev.filter((_, i) => i !== idx)
                              )
                            }
                            className="p-1 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* COMPROBANTE CONTABLE (SIN COLUMNA IVA) */}
        {lineas.length > 0 && (
          <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 bg-zinc-50/60 dark:bg-zinc-800/30 space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-bold text-zinc-800 dark:text-zinc-200">
                <Scale className="w-4 h-4 text-indigo-600" />
                Documento Contable (clase_documento_conceptos)
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  asientoPreview.cuadrado
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-red-100 text-red-700"
                }`}
              >
                {asientoPreview.cuadrado ? "CUADRADO" : "DESCUADRADO"}
              </span>
            </div>

            {asientoPreview.filas.length > 0 ? (
              <div className="overflow-x-auto bg-white dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500">
                      <th className="py-1.5 px-3">Auxiliar</th>
                      <th className="py-1.5 px-3">Concepto Auxiliar</th>
                      <th className="py-1.5 px-3 text-right">Débito</th>
                      <th className="py-1.5 px-3 text-right">Crédito</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {asientoPreview.filas.map((f) => (
                      <tr key={f.key}>
                        <td className="py-1 px-3 font-mono font-bold text-indigo-600">
                          {f.codigo}
                        </td>
                        <td className="py-1 px-3 font-semibold">{f.nombre}</td>
                        <td className="py-1 px-3 text-right font-mono">
                          {formatoMoneda(f.debito)}
                        </td>
                        <td className="py-1 px-3 text-right font-mono">
                          {formatoMoneda(f.credito)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-zinc-300 dark:border-zinc-700 font-mono font-bold bg-zinc-50 dark:bg-zinc-800/50">
                      <td colSpan={2} className="py-1.5 px-3 text-right">
                        SUMATORIAS:
                      </td>
                      <td className="py-1.5 px-3 text-right text-indigo-700">
                        {formatoMoneda(asientoPreview.sumDebito)}
                      </td>
                      <td className="py-1.5 px-3 text-right text-indigo-700">
                        {formatoMoneda(asientoPreview.sumCredito)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <p className="text-[11px] text-zinc-500">
                {asientoPreview.sinConfiguracion
                  ? "No hay conceptos configurados en clase_documento_conceptos para la clase seleccionada."
                  : "Agrega valores mayores a cero para calcular el asiento contable."}
              </p>
            )}
          </div>
        )}

        {/* RESUMEN Y EMITIR (XML y PDF solo después de grabar) */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-2 border-t border-zinc-100 dark:border-zinc-800">
          <div className="flex flex-wrap items-center gap-4 bg-zinc-50 dark:bg-zinc-800/50 px-4 py-2 rounded-xl">
            <div>
              <span className="text-zinc-500">Subtotal: </span>
              <strong className="font-mono">
                {formatoMoneda(totales.subtotal)}
              </strong>
            </div>
            <div>
              <span className="text-zinc-500">IVA: </span>
              <strong className="font-mono">{formatoMoneda(totales.iva)}</strong>
            </div>
            <div>
              <span className="text-zinc-500">Total Factura: </span>
              <strong className="font-mono text-indigo-600 text-sm">
                {formatoMoneda(totales.total)}
              </strong>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-disabled={bloqueaGuardar}
              onClick={handleEmitirFactura}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shrink-0 ${
                bloqueaGuardar
                  ? "opacity-50 cursor-not-allowed"
                  : "cursor-pointer"
              }`}
            >
              <Save className="w-4 h-4" />
              {guardando ? "Emitiendo..." : "Emitir Factura"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}