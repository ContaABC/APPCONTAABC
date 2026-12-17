"use client";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

import React, { Suspense, useEffect, useState, useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import {
  ArrowLeft,
  Building2,
  MapPin,
  UserCheck,
  ShieldCheck,
  Download,
  Search,
  Calendar,
  Save,
  Trash2,
  FolderOpen,
  Layers,
  Columns,
} from "lucide-react";
import { consultarConstructorEntesControl } from "../actions";

type TablaOrigen =
  | "facturas_emitidas"
  | "detalle_facturas_emitidas"
  | "notas_facturas_emitidas"
  | "cobros_facturas_emitidas";

interface CampoDefinicion {
  tabla: TablaOrigen;
  campo: string;
  etiqueta: string;
  claveSalida: string;
  esNumero?: boolean;
}

interface PlantillaInformeControl {
  id: string;
  nombre: string;
  tablas: TablaOrigen[];
  campos: string[];
  creadaEn: string;
}

interface EmpresaOption {
  id: number;
  nombre: string;
}

interface SucursalOption {
  id: number;
  empresa_id: number;
  nombre: string;
}

const PREFIJO_POR_TABLA: Record<TablaOrigen, string> = {
  facturas_emitidas: "factura.",
  detalle_facturas_emitidas: "detalle.",
  notas_facturas_emitidas: "nota.",
  cobros_facturas_emitidas: "cobro.",
};

const CATALOGO_TABLAS: Array<{
  id: TablaOrigen;
  titulo: string;
  descripcion: string;
  campos: CampoDefinicion[];
}> = [
  {
    id: "facturas_emitidas",
    titulo: "Facturas Emitidas (facturas_emitidas)",
    descripcion: "Encabezado de facturas, terceros, fechas, totales y estado.",
    campos: [
      {
        tabla: "facturas_emitidas",
        campo: "numero_factura",
        etiqueta: "N° Factura",
        claveSalida: "factura.numero_factura",
      },
      {
        tabla: "facturas_emitidas",
        campo: "fecha_emision",
        etiqueta: "Fecha Emisión",
        claveSalida: "factura.fecha_emision",
      },
      {
        tabla: "facturas_emitidas",
        campo: "fecha_vencimiento",
        etiqueta: "Fecha Vencimiento",
        claveSalida: "factura.fecha_vencimiento",
      },
      {
        tabla: "facturas_emitidas",
        campo: "cliente_nit",
        etiqueta: "NIT Cliente",
        claveSalida: "factura.cliente_nit",
      },
      {
        tabla: "facturas_emitidas",
        campo: "cliente_nombre",
        etiqueta: "Nombre / Razón Social",
        claveSalida: "factura.cliente_nombre",
      },
      {
        tabla: "facturas_emitidas",
        campo: "subtotal",
        etiqueta: "Subtotal",
        claveSalida: "factura.subtotal",
        esNumero: true,
      },
      {
        tabla: "facturas_emitidas",
        campo: "total_iva",
        etiqueta: "Total IVA",
        claveSalida: "factura.total_iva",
        esNumero: true,
      },
      {
        tabla: "facturas_emitidas",
        campo: "total_factura",
        etiqueta: "Total Factura",
        claveSalida: "factura.total_factura",
        esNumero: true,
      },
      {
        tabla: "facturas_emitidas",
        campo: "estado_factura",
        etiqueta: "Estado Factura",
        claveSalida: "factura.estado_factura",
      },
    ],
  },
  {
    id: "detalle_facturas_emitidas",
    titulo: "Detalle Ítems / Artículos (detalle_facturas_emitidas)",
    descripcion: "Líneas de artículos o servicios facturados por factura.",
    campos: [
      {
        tabla: "detalle_facturas_emitidas",
        campo: "codigo_ref",
        etiqueta: "Código / Ref. Ítem",
        claveSalida: "detalle.codigo_ref",
      },
      {
        tabla: "detalle_facturas_emitidas",
        campo: "nombre_item",
        etiqueta: "Artículo / Ítem",
        claveSalida: "detalle.nombre_item",
      },
      {
        tabla: "detalle_facturas_emitidas",
        campo: "cantidad",
        etiqueta: "Cantidad",
        claveSalida: "detalle.cantidad",
        esNumero: true,
      },
      {
        tabla: "detalle_facturas_emitidas",
        campo: "valor_unitario",
        etiqueta: "Valor Unitario",
        claveSalida: "detalle.valor_unitario",
        esNumero: true,
      },
      {
        tabla: "detalle_facturas_emitidas",
        campo: "total",
        etiqueta: "Total Ítem",
        claveSalida: "detalle.total",
        esNumero: true,
      },
    ],
  },
  {
    id: "notas_facturas_emitidas",
    titulo: "Notas Crédito / Débito (notas_facturas_emitidas)",
    descripcion: "Notas asociadas a las facturas emitidas.",
    campos: [
      {
        tabla: "notas_facturas_emitidas",
        campo: "numero_nota",
        etiqueta: "N° Nota",
        claveSalida: "nota.numero_nota",
      },
      {
        tabla: "notas_facturas_emitidas",
        campo: "fecha_emision",
        etiqueta: "Fecha Nota",
        claveSalida: "nota.fecha_emision",
      },
      {
        tabla: "notas_facturas_emitidas",
        campo: "tipo_nota",
        etiqueta: "Tipo Nota",
        claveSalida: "nota.tipo_nota",
      },
      {
        tabla: "notas_facturas_emitidas",
        campo: "total_nota",
        etiqueta: "Valor Nota",
        claveSalida: "nota.total_nota",
        esNumero: true,
      },
    ],
  },
  {
    id: "cobros_facturas_emitidas",
    titulo: "Cobros / Recaudos (cobros_facturas_emitidas)",
    descripcion: "Pagos y abonos registrados sobre las facturas.",
    campos: [
      {
        tabla: "cobros_facturas_emitidas",
        campo: "fecha_cobro",
        etiqueta: "Fecha Cobro",
        claveSalida: "cobro.fecha_cobro",
      },
      {
        tabla: "cobros_facturas_emitidas",
        campo: "metodo_pago",
        etiqueta: "Método de Pago",
        claveSalida: "cobro.metodo_pago",
      },
      {
        tabla: "cobros_facturas_emitidas",
        campo: "monto_abono",
        etiqueta: "Monto Abono",
        claveSalida: "cobro.monto_abono",
        esNumero: true,
      },
    ],
  },
];

const TODOS_LOS_CAMPOS: CampoDefinicion[] = CATALOGO_TABLAS.flatMap(
  (t) => t.campos
);

const PLANTILLA_PRESET_BASE: PlantillaInformeControl = {
  id: "preset-facturas-items-notas",
  nombre: "Facturas + Artículos/Ítems + Notas",
  tablas: [
    "facturas_emitidas",
    "detalle_facturas_emitidas",
    "notas_facturas_emitidas",
  ],
  campos: [
    "factura.numero_factura",
    "factura.fecha_emision",
    "factura.cliente_nit",
    "factura.cliente_nombre",
    "detalle.codigo_ref",
    "detalle.nombre_item",
    "detalle.cantidad",
    "detalle.total",
    "nota.tipo_nota",
    "nota.total_nota",
  ],
  creadaEn: "2026-01-01",
};

function obtenerUsuarioIdLocal(): string | null {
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

function toFechaIso(val?: string | null): string {
  if (!val) return "";
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  const matchLatam = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (matchLatam) {
    return `${matchLatam[3]}-${matchLatam[2]}-${matchLatam[1]}`;
  }
  return str.slice(0, 10);
}

function estaEnRango(fechaIso: string, desde: string, hasta: string): boolean {
  const f = toFechaIso(fechaIso);
  if (!f) return false;
  const d = toFechaIso(desde);
  const h = toFechaIso(hasta);
  if (d && f < d) return false;
  if (h && f > h) return false;
  return true;
}

function formatoValorCelda(val: any): string {
  if (val === null || val === undefined || val === "") return "—";
  if (typeof val === "number") {
    return new Intl.NumberFormat("es-CO", {
      maximumFractionDigits: 2,
    }).format(val);
  }
  return String(val);
}

function normalizarPlantillasLista(raw: any): PlantillaInformeControl[] {
  if (!Array.isArray(raw)) return [];
  const validas: PlantillaInformeControl[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const nombre = String(item.nombre || "").trim();
    if (!nombre) continue;
    const tablas = Array.isArray(item.tablas)
      ? (item.tablas.filter((t: any) =>
          Object.prototype.hasOwnProperty.call(PREFIJO_POR_TABLA, t)
        ) as TablaOrigen[])
      : (["facturas_emitidas"] as TablaOrigen[]);
    const campos = Array.isArray(item.campos)
      ? item.campos.map((c: any) => String(c))
      : [];
    validas.push({
      id: String(item.id || `plantilla-${nombre.toLowerCase().replace(/\s+/g, "-")}`),
      nombre,
      tablas: tablas.length > 0 ? tablas : ["facturas_emitidas"],
      campos,
      creadaEn: String(item.creadaEn || item.creada_en || "").slice(0, 10) || "2026-01-01",
    });
  }
  return validas;
}

function ConstructorInformesEntesControlContenido() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [mounted, setMounted] = useState(false);
  const [cargandoContexto, setCargandoContexto] = useState(true);
  const [cargandoDatos, setCargandoDatos] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [errorMensaje, setErrorMensaje] = useState<string>("");
  const [avisoPlantilla, setAvisoPlantilla] = useState<string>("");

  const [usuarioId, setUsuarioId] = useState<string>("");
  const [usuarioNombre, setUsuarioNombre] = useState("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState("OPERADOR");

  const [empresaId, setEmpresaId] = useState<string>("");
  const [sucursalId, setSucursalId] = useState<string>("");
  const [fechaDesde, setFechaDesde] = useState<string>("");
  const [fechaHasta, setFechaHasta] = useState<string>("");

  const [empresas, setEmpresas] = useState<EmpresaOption[]>([]);
  const [sucursales, setSucursales] = useState<SucursalOption[]>([]);

  const [facturasRaw, setFacturasRaw] = useState<Array<Record<string, any>>>([]);
  const [detallesRaw, setDetallesRaw] = useState<Array<Record<string, any>>>([]);
  const [notasRaw, setNotasRaw] = useState<Array<Record<string, any>>>([]);
  const [cobrosRaw, setCobrosRaw] = useState<Array<Record<string, any>>>([]);

  const [tablasSeleccionadas, setTablasSeleccionadas] = useState<TablaOrigen[]>([
    "facturas_emitidas",
    "detalle_facturas_emitidas",
    "notas_facturas_emitidas",
  ]);
  const [camposSeleccionados, setCamposSeleccionados] = useState<string[]>([
    "factura.numero_factura",
    "factura.fecha_emision",
    "factura.cliente_nit",
    "factura.cliente_nombre",
    "detalle.codigo_ref",
    "detalle.nombre_item",
    "detalle.cantidad",
    "detalle.total",
    "nota.tipo_nota",
    "nota.total_nota",
  ]);
  const [filtroTexto, setFiltroTexto] = useState<string>("");
  const [soloFacturasVivas, setSoloFacturasVivas] = useState<boolean>(false);

  const [nombrePlantilla, setNombrePlantilla] = useState<string>("");
  const [plantillas, setPlantillas] = useState<PlantillaInformeControl[]>([
    PLANTILLA_PRESET_BASE,
  ]);
  const [plantillaActivaId, setPlantillaActivaId] = useState<string>("");

  const claveStoragePlantillas = useMemo(
    () => `tx_crt_03_plantillas_emp_${empresaId || "global"}`,
    [empresaId]
  );

  useEffect(() => {
    setMounted(true);
    const hoy = new Date();
    const hastaStr = hoy.toISOString().slice(0, 10);
    const desdeStr = `${hoy.getFullYear()}-01-01`;

    const pDesde = searchParams.get("fechaDesde");
    const pHasta =
      searchParams.get("fechaHasta") || searchParams.get("fechaCorte");
    setFechaDesde(pDesde && pDesde.trim() ? pDesde.trim() : desdeStr);
    setFechaHasta(pHasta && pHasta.trim() ? pHasta.trim() : hastaStr);
  }, [searchParams]);

  const cargarPlantillasPersistidas = useCallback(
    async (empStr: string, uidStr: string) => {
      if (typeof window === "undefined" || !empStr) return;

      const claveEmp = `tx_crt_03_plantillas_emp_${empStr}`;
      let locales: PlantillaInformeControl[] | null = null;

      try {
        const raw = window.localStorage.getItem(claveEmp);
        if (raw !== null) {
          locales = normalizarPlantillasLista(JSON.parse(raw));
        }
      } catch {
        locales = null;
      }

      // Intentar cargar desde Supabase si existe tabla de plantillas
      let remotas: PlantillaInformeControl[] | null = null;
      try {
        const { data, error } = await supabase
          .from("plantillas_informes_control")
          .select("id, nombre, tablas, campos, creada_en, usuario_id")
          .eq("empresa_id", Number(empStr))
          .order("id", { ascending: false });

        if (!error && Array.isArray(data)) {
          const filtradas = uidStr
            ? data.filter(
                (r: any) => !r.usuario_id || String(r.usuario_id) === String(uidStr)
              )
            : data;
          remotas = normalizarPlantillasLista(filtradas);
        }
      } catch {
        remotas = null;
      }

      if (remotas && remotas.length > 0) {
        setPlantillas(remotas);
        try {
          window.localStorage.setItem(claveEmp, JSON.stringify(remotas));
        } catch {
          // Ignorar
        }
        return;
      }

      if (locales !== null) {
        setPlantillas(locales);
        return;
      }

      setPlantillas([PLANTILLA_PRESET_BASE]);
    },
    []
  );

  useEffect(() => {
    if (!cargandoContexto && empresaId) {
      cargarPlantillasPersistidas(empresaId, usuarioId);
    }
  }, [cargandoContexto, empresaId, usuarioId, cargarPlantillasPersistidas]);

  const cargarDatos = useCallback(async (empStr: string) => {
    if (!empStr) return;
    setCargandoDatos(true);
    setErrorMensaje("");
    try {
      const res = await consultarConstructorEntesControl({
        empresaId: Number(empStr),
      });
      if (!res.success) {
        setErrorMensaje(res.error || "Error consultando tablas.");
        return;
      }
      setFacturasRaw(res.facturas);
      setDetallesRaw(res.detalles);
      setNotasRaw(res.notas);
      setCobrosRaw(res.cobros);
    } finally {
      setCargandoDatos(false);
    }
  }, []);

  useEffect(() => {
    async function init() {
      let uid: string | null = null;
      let emailRespaldo: string | null = null;

      try {
        const { data } = await supabase.auth.getUser();
        if (data?.user?.id) {
          uid = data.user.id;
          emailRespaldo = data.user.email || null;
        }
      } catch {
        // Respaldo local
      }

      if (!uid) uid = obtenerUsuarioIdLocal();
      if (!uid) {
        router.replace("/login");
        return;
      }

      setUsuarioId(uid);

      const [{ data: perfil }, { data: permsData }] = await Promise.all([
        supabase
          .from("usuarios_perfiles")
          .select(
            "nombres, apellidos, email, tipo_usuario, empresa_activa, sucursal_activa"
          )
          .eq("id", uid)
          .maybeSingle(),
        supabase
          .from("usuario_permisos_tx")
          .select("empresa_id, sucursal_id")
          .eq("usuario_id", uid),
      ]);

      const nombreCompleto =
        [perfil?.nombres, perfil?.apellidos].filter(Boolean).join(" ").trim() ||
        perfil?.email ||
        emailRespaldo ||
        "USUARIO ACTIVO";
      setUsuarioNombre(nombreCompleto.toUpperCase());
      setTipoUsuario((perfil?.tipo_usuario || "OPERADOR").toUpperCase());

      const idsPermitidos = Array.from(
        new Set(
          (permsData || [])
            .map((p: any) => Number(p.empresa_id))
            .filter((n: number) => Number.isFinite(n) && n > 0)
        )
      );

      const empParam = searchParams.get("empresaId");
      const sucParam = searchParams.get("sucursalId");

      const empCandidata =
        empParam ||
        perfil?.empresa_activa ||
        (typeof window !== "undefined"
          ? window.localStorage.getItem("empresa_activa")
          : null) ||
        (idsPermitidos[0] ? String(idsPermitidos[0]) : "");

      const empResuelta =
        idsPermitidos.length > 0 &&
        !idsPermitidos.includes(Number(empCandidata))
          ? String(idsPermitidos[0])
          : String(empCandidata);

      const sucResuelta =
        sucParam !== null
          ? sucParam
          : perfil?.sucursal_activa ||
            (typeof window !== "undefined"
              ? window.localStorage.getItem("sucursal_activa")
              : null) ||
            "";

      const [empList, sucList] = await Promise.all([
        idsPermitidos.length > 0
          ? supabase
              .from("empresas")
              .select("*")
              .in("id", idsPermitidos)
              .order("id", { ascending: true })
          : supabase.from("empresas").select("*").order("id", { ascending: true }),
        supabase.from("sucursales").select("*").order("id", { ascending: true }),
      ]);

      const empresasOrdenadas: EmpresaOption[] = (empList.data || [])
        .map((e: any) => ({
          id: Number(e.id),
          nombre:
            String(e.razon_social || "").trim() ||
            String(e.nombre_comercial || "").trim() ||
            String(e.nombre || "").trim() ||
            `Empresa #${e.id}`,
        }))
        .sort((a, b) =>
          a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" })
        );

      setEmpresas(empresasOrdenadas);

      setSucursales(
        (sucList.data || []).map((s: any) => ({
          id: Number(s.id),
          empresa_id: Number(s.empresa_id),
          nombre: String(
            s.nombre || s.nombre_sucursal || s.descripcion || `Sucursal #${s.id}`
          ).trim(),
        }))
      );

      setEmpresaId(String(empResuelta));
      setSucursalId(String(sucResuelta));
      setCargandoContexto(false);

      if (empResuelta) {
        await cargarDatos(String(empResuelta));
      }
    }
    init();
  }, [router, searchParams, cargarDatos]);

  const sucursalesEmpresa = useMemo(
    () =>
      sucursales.filter(
        (s) => !empresaId || String(s.empresa_id) === String(empresaId)
      ),
    [sucursales, empresaId]
  );

  const handleSeleccionarEmpresa = (val: string) => {
    setEmpresaId(val);
    setSucursalId("");
    setPlantillaActivaId("");
    setNombrePlantilla("");
    if (typeof window !== "undefined") {
      window.localStorage.setItem("empresa_activa", val);
      window.localStorage.removeItem("sucursal_activa");
      const found = empresas.find((e) => String(e.id) === String(val));
      if (found) {
        window.localStorage.setItem("empresa_activa_nombre", found.nombre);
      }
    }
    if (val) {
      cargarDatos(val);
    }
  };

  const handleSeleccionarSucursal = (val: string) => {
    setSucursalId(val);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("sucursal_activa", val);
    }
  };

  const toggleTabla = (tabla: TablaOrigen) => {
    const prefijo = PREFIJO_POR_TABLA[tabla];
    setTablasSeleccionadas((prev) => {
      const existe = prev.includes(tabla);
      if (existe) {
        if (prev.length === 1 && tabla === "facturas_emitidas") return prev;
        const next = prev.filter((t) => t !== tabla);
        setCamposSeleccionados((cPrev) =>
          cPrev.filter((key) => !key.startsWith(prefijo))
        );
        return next;
      } else {
        const next = [...prev, tabla];
        const nuevosCampos = TODOS_LOS_CAMPOS.filter((c) =>
          c.claveSalida.startsWith(prefijo)
        ).map((c) => c.claveSalida);
        setCamposSeleccionados((cPrev) =>
          Array.from(new Set([...cPrev, ...nuevosCampos]))
        );
        return next;
      }
    });
  };

  const toggleCampo = (claveSalida: string) => {
    setCamposSeleccionados((prev) =>
      prev.includes(claveSalida)
        ? prev.filter((k) => k !== claveSalida)
        : [...prev, claveSalida]
    );
  };

  const nuevaPlantilla = () => {
    setPlantillaActivaId("");
    setNombrePlantilla("");
    setTablasSeleccionadas(["facturas_emitidas"]);
    setCamposSeleccionados([
      "factura.numero_factura",
      "factura.fecha_emision",
      "factura.cliente_nit",
      "factura.cliente_nombre",
      "factura.total_factura",
    ]);
    setAvisoPlantilla(
      "Modo nuevo informe listo: configura tablas y columnas, escribe un nombre y haz clic en Guardar."
    );
    setTimeout(() => setAvisoPlantilla(""), 3500);
  };

  const guardarPlantillaActual = async () => {
    const prefijosActivos = tablasSeleccionadas.map((t) => PREFIJO_POR_TABLA[t]);
    const camposFiltrados = camposSeleccionados.filter((clave) =>
      prefijosActivos.some((pref) => clave.startsWith(pref))
    );

    const nombreLimpio = nombrePlantilla.trim();
    const existentePorId = plantillaActivaId
      ? plantillas.find((p) => p.id === plantillaActivaId)
      : undefined;
    const existentePorNombre =
      !existentePorId && nombreLimpio
        ? plantillas.find(
            (p) => p.nombre.trim().toLowerCase() === nombreLimpio.toLowerCase()
          )
        : undefined;

    const objetivo = existentePorId || existentePorNombre;
    const fechaHoy = new Date().toISOString().slice(0, 10);

    let actualizadas: PlantillaInformeControl[];
    let tituloFinal: string;
    let idFinal: string;
    let plantillaGuardar: PlantillaInformeControl;

    if (objetivo) {
      const cambioNombreANuevo =
        existentePorId &&
        nombreLimpio &&
        nombreLimpio.toLowerCase() !==
          existentePorId.nombre.trim().toLowerCase() &&
        !plantillas.some(
          (p) =>
            p.id !== existentePorId.id &&
            p.nombre.trim().toLowerCase() === nombreLimpio.toLowerCase()
        );

      if (cambioNombreANuevo) {
        tituloFinal = nombreLimpio;
        idFinal = `plantilla-${Date.now()}`;
        plantillaGuardar = {
          id: idFinal,
          nombre: tituloFinal,
          tablas: [...tablasSeleccionadas],
          campos: camposFiltrados,
          creadaEn: fechaHoy,
        };
        actualizadas = [plantillaGuardar, ...plantillas];
      } else {
        tituloFinal = nombreLimpio || objetivo.nombre;
        idFinal = objetivo.id;
        plantillaGuardar = {
          ...objetivo,
          nombre: tituloFinal,
          tablas: [...tablasSeleccionadas],
          campos: camposFiltrados,
          creadaEn: fechaHoy,
        };
        actualizadas = plantillas.map((p) =>
          p.id === objetivo.id ? plantillaGuardar : p
        );
      }
    } else {
      tituloFinal =
        nombreLimpio || `Informe Control (${plantillas.length + 1})`;
      idFinal = `plantilla-${Date.now()}`;
      plantillaGuardar = {
        id: idFinal,
        nombre: tituloFinal,
        tablas: [...tablasSeleccionadas],
        campos: camposFiltrados,
        creadaEn: fechaHoy,
      };
      actualizadas = [plantillaGuardar, ...plantillas];
    }

    setPlantillas(actualizadas);
    setPlantillaActivaId(idFinal);
    setNombrePlantilla(tituloFinal);

    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          claveStoragePlantillas,
          JSON.stringify(actualizadas)
        );
      } catch {
        // Ignorar
      }
    }

    if (empresaId) {
      try {
        await supabase.from("plantillas_informes_control").upsert(
          {
            id: plantillaGuardar.id,
            empresa_id: Number(empresaId),
            usuario_id: usuarioId || null,
            nombre: plantillaGuardar.nombre,
            tablas: plantillaGuardar.tablas,
            campos: plantillaGuardar.campos,
            creada_en: plantillaGuardar.creadaEn,
          },
          { onConflict: "id" }
        );
      } catch {
        // Si no existe la tabla en BD, queda persistida en localStorage
      }
    }

    setAvisoPlantilla(
      objetivo
        ? `Plantilla "${tituloFinal}" actualizada.`
        : `Plantilla "${tituloFinal}" guardada para próximas consultas.`
    );
    setTimeout(() => setAvisoPlantilla(""), 3500);
  };

  const aplicarPlantilla = (p: PlantillaInformeControl) => {
    setPlantillaActivaId(p.id);
    setNombrePlantilla(p.nombre);
    setTablasSeleccionadas(p.tablas);
    const prefijosPlantilla = p.tablas.map((t) => PREFIJO_POR_TABLA[t]);
    setCamposSeleccionados(
      p.campos.filter((clave) =>
        prefijosPlantilla.some((pref) => clave.startsWith(pref))
      )
    );
    setAvisoPlantilla(`Plantilla "${p.nombre}" cargada.`);
    setTimeout(() => setAvisoPlantilla(""), 2500);
  };

  const eliminarPlantilla = async (id: string) => {
    const filtradas = plantillas.filter((p) => p.id !== id);
    setPlantillas(filtradas);
    if (plantillaActivaId === id) {
      setPlantillaActivaId("");
      setNombrePlantilla("");
    }
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          claveStoragePlantillas,
          JSON.stringify(filtradas)
        );
      } catch {
        // Ignorar
      }
    }
    try {
      await supabase.from("plantillas_informes_control").delete().eq("id", id);
    } catch {
      // Ignorar
    }
  };

  const filasArmadas = useMemo(() => {
    const sucNum =
      sucursalId && Number(sucursalId) > 0 ? Number(sucursalId) : null;

    const facturasFiltradas = facturasRaw.filter((f) => {
      if (sucNum && Number(f.sucursal_id) !== sucNum) return false;
      const fechaFac = toFechaIso(f.fecha_emision);
      if (!estaEnRango(fechaFac, fechaDesde, fechaHasta)) return false;

      if (soloFacturasVivas) {
        const saldoPendiente = Number(f.saldo_pendiente ?? 0);
        if (saldoPendiente <= 0) return false;
      }

      return true;
    });

    const usaDetalle = tablasSeleccionadas.includes("detalle_facturas_emitidas");
    const usaNotas = tablasSeleccionadas.includes("notas_facturas_emitidas");
    const usaCobros = tablasSeleccionadas.includes("cobros_facturas_emitidas");

    const filasResultantes: Array<Record<string, any>> = [];

    for (const fac of facturasFiltradas) {
      const fId = String(fac.id);
      const baseFac: Record<string, any> = {
        "factura.numero_factura": fac.numero_factura || fac.id,
        "factura.fecha_emision": toFechaIso(fac.fecha_emision),
        "factura.fecha_vencimiento": toFechaIso(fac.fecha_vencimiento),
        "factura.cliente_nit": fac.cliente_nit || "",
        "factura.cliente_nombre": fac.cliente_nombre || "",
        "factura.subtotal": fac.subtotal ?? fac.valor_neto ?? "",
        "factura.total_iva": fac.total_iva ?? fac.iva ?? 0,
        "factura.total_factura": fac.total_factura ?? 0,
        "factura.estado_factura": fac.estado_factura || "",
      };

      const detsFac = usaDetalle
        ? detallesRaw.filter((d) => String(d.factura_id) === fId)
        : [];
      const notasFac = usaNotas
        ? notasRaw.filter((n) => String(n.factura_emitida_id) === fId)
        : [];
      const cobrosFac = usaCobros
        ? cobrosRaw.filter((c) => String(c.factura_emitida_id) === fId)
        : [];

      const filasDet =
        detsFac.length > 0
          ? detsFac.map((d) => ({
              "detalle.codigo_ref": d.codigo_ref || "",
              "detalle.nombre_item": d.nombre_item || "",
              "detalle.cantidad": d.cantidad ?? 0,
              "detalle.valor_unitario": d.valor_unitario ?? "",
              "detalle.total": d.total ?? 0,
            }))
          : [{}];

      const filasNot =
        notasFac.length > 0
          ? notasFac.map((n) => ({
              "nota.numero_nota": n.numero_nota || n.id,
              "nota.fecha_emision": toFechaIso(n.fecha_emision),
              "nota.tipo_nota": n.tipo_nota || "",
              "nota.total_nota": n.total_nota ?? 0,
            }))
          : [{}];

      const filasCob =
        cobrosFac.length > 0
          ? cobrosFac.map((c) => ({
              "cobro.fecha_cobro": toFechaIso(c.fecha_cobro),
              "cobro.metodo_pago": c.metodo_pago || c.medio_pago || "",
              "cobro.monto_abono": c.monto_abono ?? 0,
            }))
          : [{}];

      for (const fd of filasDet) {
        for (const fn of filasNot) {
          for (const fc of filasCob) {
            filasResultantes.push({
              ...baseFac,
              ...fd,
              ...fn,
              ...fc,
            });
          }
        }
      }
    }

    const q = filtroTexto.trim().toLowerCase();
    const filasFiltradasPorTexto = !q
      ? filasResultantes
      : filasResultantes.filter((row) =>
          Object.values(row).some((val) =>
            String(val ?? "")
              .toLowerCase()
              .includes(q)
          )
        );

    return [...filasFiltradasPorTexto].sort((a, b) => {
      const fechaA = String(a["factura.fecha_emision"] || "");
      const fechaB = String(b["factura.fecha_emision"] || "");
      if (fechaA !== fechaB) {
        return fechaA.localeCompare(fechaB);
      }

      const nombreA = String(a["factura.cliente_nombre"] || "").trim();
      const nombreB = String(b["factura.cliente_nombre"] || "").trim();
      const cmpNombre = nombreA.localeCompare(nombreB, "es-CO", {
        sensitivity: "base",
      });
      if (cmpNombre !== 0) {
        return cmpNombre;
      }

      const numA = String(a["factura.numero_factura"] || "");
      const numB = String(b["factura.numero_factura"] || "");
      return numA.localeCompare(numB, "es-CO", { numeric: true });
    });
  }, [
    facturasRaw,
    detallesRaw,
    notasRaw,
    cobrosRaw,
    sucursalId,
    fechaDesde,
    fechaHasta,
    soloFacturasVivas,
    tablasSeleccionadas,
    filtroTexto,
  ]);

  const columnasActivas = useMemo(() => {
    const prefijosActivos = tablasSeleccionadas.map((t) => PREFIJO_POR_TABLA[t]);
    return TODOS_LOS_CAMPOS.filter(
      (c) =>
        prefijosActivos.some((pref) => c.claveSalida.startsWith(pref)) &&
        camposSeleccionados.includes(c.claveSalida)
    );
  }, [tablasSeleccionadas, camposSeleccionados]);

  const handleExportarExcel = async () => {
    if (!mounted || exportando) return;
    setExportando(true);
    try {
      const datosExport = filasArmadas.map((fila) => {
        const obj: Record<string, any> = {};
        for (const col of columnasActivas) {
          obj[col.etiqueta] = fila[col.claveSalida] ?? "";
        }
        return obj;
      });

      const archivoBase = `informe_control_${fechaDesde || "inicio"}_${
        fechaHasta || "fin"
      }`;

      try {
        const XLSX = await import("xlsx");
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(
            datosExport.length > 0 ? datosExport : [{ Sin_Datos: "—" }]
          ),
          "Informe Control"
        );
        XLSX.writeFile(wb, `${archivoBase}.xlsx`);
      } catch {
        const headers =
          datosExport.length > 0 ? Object.keys(datosExport[0]) : ["Sin_Datos"];
        const lines = [
          headers.join(";"),
          ...datosExport.map((row) =>
            headers
              .map((h) => {
                const val = String((row as any)[h] ?? "").replace(/"/g, '""');
                return `"${val}"`;
              })
              .join(";")
          ),
        ];
        const blob = new Blob(["\uFEFF" + lines.join("\n")], {
          type: "text/csv;charset=utf-8;",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${archivoBase}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      }
    } finally {
      setExportando(false);
    }
  };

  if (cargandoContexto) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-500 text-sm">
        Cargando Constructor de Informes Entes de Control...
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-5 text-xs">
      {/* ENCABEZADO */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-5 py-3.5 rounded-2xl shadow-sm flex flex-col xl:flex-row justify-between items-start xl:items-center gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => router.push("/cartera")}
            title="Volver a Cartera y Cobranza"
            aria-label="Volver a Cartera y Cobranza"
            className="inline-flex items-center justify-center p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-slate-800 text-white shadow-sm shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-extrabold text-zinc-900 dark:text-zinc-100 leading-tight whitespace-nowrap">
                3. Constructor de Informes Entes de Control
              </h1>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Combina tablas, selecciona campos y guarda plantillas reutilizables para entes de control.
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
                onChange={(e) => handleSeleccionarEmpresa(e.target.value)}
                className="bg-transparent font-bold text-indigo-600 dark:text-indigo-400 focus:outline-none cursor-pointer disabled:cursor-default max-w-[170px] truncate"
              >
                {empresas.map((emp) => (
                  <option
                    key={emp.id}
                    value={emp.id}
                    className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                  >
                    {emp.nombre}
                  </option>
                ))}
              </select>
            </div>

            <span className="text-zinc-300 dark:text-zinc-600">|</span>

            <div className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <select
                aria-label="Sucursal activa"
                value={sucursalId}
                onChange={(e) => handleSeleccionarSucursal(e.target.value)}
                className="bg-transparent font-semibold text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer max-w-[170px] truncate"
              >
                <option
                  value=""
                  className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                >
                  Todas las sucursales
                </option>
                {sucursalesEmpresa.map((s) => (
                  <option
                    key={s.id}
                    value={s.id}
                    className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                  >
                    {s.nombre}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 bg-zinc-50 dark:bg-zinc-800/70 px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs whitespace-nowrap">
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

      {errorMensaje && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2.5 rounded-2xl font-semibold">
          {errorMensaje}
        </div>
      )}

      {avisoPlantilla && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-2xl font-semibold">
          {avisoPlantilla}
        </div>
      )}

      {/* PERIODO, FILTRO RÁPIDO Y EXPORTAR EXCEL */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-sm grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-2">
          <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
            Fecha Desde *
          </label>
          <div className="relative">
            <Calendar className="w-3.5 h-3.5 text-zinc-400 left-2.5 top-1/2 -translate-y-1/2 absolute pointer-events-none" />
            <input
              type="date"
              value={fechaDesde}
              onChange={(e) => setFechaDesde(e.target.value)}
              className="w-full pl-8 pr-2 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-mono font-bold"
            />
          </div>
        </div>

        <div className="md:col-span-2">
          <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
            Fecha Hasta *
          </label>
          <div className="relative">
            <Calendar className="w-3.5 h-3.5 text-zinc-400 left-2.5 top-1/2 -translate-y-1/2 absolute pointer-events-none" />
            <input
              type="date"
              value={fechaHasta}
              onChange={(e) => setFechaHasta(e.target.value)}
              className="w-full pl-8 pr-2 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-mono font-bold"
            />
          </div>
        </div>

        <div className="md:col-span-6">
          <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
            Filtro rápido en resultado
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 left-3 top-1/2 -translate-y-1/2 absolute pointer-events-none" />
            <input
              type="text"
              value={filtroTexto}
              onChange={(e) => setFiltroTexto(e.target.value)}
              placeholder="NIT, cliente, ítem, nota..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-semibold"
            />
          </div>
        </div>

        <div className="md:col-span-2 flex md:justify-end">
          <button
            type="button"
            onClick={handleExportarExcel}
            disabled={!mounted || exportando}
            className="w-full md:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exportando ? "Exportando..." : "Exportar Excel"}</span>
          </button>
        </div>
      </div>

      {/* CONSTRUCTOR: TABLAS, CAMPOS Y PLANTILLAS GUARDADAS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* 1. TABLAS */}
        <div className="lg:col-span-4 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-sm space-y-2.5">
          <div className="flex items-center gap-1.5 font-extrabold text-zinc-800 dark:text-zinc-100">
            <Layers className="w-4 h-4 text-indigo-600" />
            <span>1. Tablas a Combinar</span>
          </div>
          <div className="space-y-2">
            {CATALOGO_TABLAS.map((t) => {
              const activa = tablasSeleccionadas.includes(t.id);
              return (
                <label
                  key={t.id}
                  className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition ${
                    activa
                      ? "bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-300 dark:border-indigo-700"
                      : "bg-zinc-50 dark:bg-zinc-800/50 border-zinc-200 dark:border-zinc-700"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={activa}
                    onChange={() => toggleTabla(t.id)}
                    className="mt-0.5 cursor-pointer"
                  />
                  <div>
                    <div className="font-bold text-zinc-900 dark:text-zinc-100">
                      {t.titulo}
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      {t.descripcion}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {/* 2. CAMPOS */}
        <div className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-sm space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-extrabold text-zinc-800 dark:text-zinc-100">
              <Columns className="w-4 h-4 text-emerald-600" />
              <span>2. Campos del Informe ({columnasActivas.length})</span>
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={soloFacturasVivas}
                onChange={(e) => setSoloFacturasVivas(e.target.checked)}
                className="rounded cursor-pointer"
              />
              <span>Facturas con Saldo</span>
            </label>
          </div>

          <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
            {CATALOGO_TABLAS.filter((t) =>
              tablasSeleccionadas.includes(t.id)
            ).map((t) => (
              <div key={t.id} className="space-y-1">
                <div className="text-[10px] font-bold uppercase text-zinc-500">
                  {t.id}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {t.campos.map((c) => {
                    const marcado = camposSeleccionados.includes(c.claveSalida);
                    return (
                      <button
                        key={c.claveSalida}
                        type="button"
                        onClick={() => toggleCampo(c.claveSalida)}
                        className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer transition ${
                          marcado
                            ? "bg-emerald-600 text-white border-emerald-600"
                            : "bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700"
                        }`}
                      >
                        {c.etiqueta}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 3. PLANTILLAS GUARDADAS */}
        <div className="lg:col-span-3 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-sm space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-extrabold text-zinc-800 dark:text-zinc-100">
              <FolderOpen className="w-4 h-4 text-amber-600" />
              <span>3. Plantillas Guardadas</span>
            </div>
            <button
              type="button"
              onClick={nuevaPlantilla}
              title="Crear un informe nuevo sin sobrescribir el seleccionado"
              className="px-2 py-0.5 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-[11px] font-bold text-zinc-700 dark:text-zinc-200 cursor-pointer shrink-0"
            >
              Nueva
            </button>
          </div>

          <div className="flex gap-1.5">
            <input
              type="text"
              value={nombrePlantilla}
              onChange={(e) => setNombrePlantilla(e.target.value)}
              placeholder="Nombre de plantilla..."
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100"
            />
            <button
              type="button"
              onClick={guardarPlantillaActual}
              title="Guardar plantilla actual"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Guardar</span>
            </button>
          </div>

          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {plantillas.length === 0 ? (
              <div className="text-zinc-400 text-center py-4">
                Sin plantillas guardadas.
              </div>
            ) : (
              plantillas.map((p) => {
                const activa = plantillaActivaId === p.id;
                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border ${
                      activa
                        ? "bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700"
                        : "bg-zinc-50 dark:bg-zinc-800/50 border-zinc-200 dark:border-zinc-700"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => aplicarPlantilla(p)}
                      className="text-left font-bold text-zinc-800 dark:text-zinc-100 truncate flex-1 cursor-pointer"
                    >
                      {p.nombre}
                    </button>
                    <button
                      type="button"
                      onClick={() => eliminarPlantilla(p.id)}
                      title="Eliminar plantilla"
                      className="text-rose-600 hover:text-rose-800 p-1 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* TABLA DINÁMICA RESULTANTE */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between font-bold text-zinc-800 dark:text-zinc-200">
          <span>
            Resultado del Informe ({cargandoDatos ? "..." : filasArmadas.length}{" "}
            registros · {columnasActivas.length} columnas)
          </span>
          <span className="text-[11px] font-mono text-zinc-500">
            Periodo: {fechaDesde || "—"} a {fechaHasta || "—"} · Orden: Fecha Emisión, Nombre / Razón Social
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                {columnasActivas.map((col) => (
                  <th
                    key={col.claveSalida}
                    className={`py-1.5 px-3 whitespace-nowrap ${
                      col.esNumero ? "text-right" : "text-left"
                    }`}
                  >
                    {col.etiqueta}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {filasArmadas.length === 0 ? (
                <tr>
                  <td
                    colSpan={Math.max(1, columnasActivas.length)}
                    className="py-6 px-3 text-center text-zinc-400"
                  >
                    {cargandoDatos
                      ? "Construyendo informe..."
                      : "No hay registros para la combinación de tablas y periodo seleccionado."}
                  </td>
                </tr>
              ) : (
                filasArmadas.map((fila, idx) => (
                  <tr
                    key={idx}
                    className="hover:bg-zinc-50 dark:hover:bg-zinc-800/30"
                  >
                    {columnasActivas.map((col) => (
                      <td
                        key={col.claveSalida}
                        className={`py-1.5 px-3 font-mono whitespace-nowrap ${
                          col.esNumero ? "text-right" : "text-left"
                        }`}
                      >
                        {formatoValorCelda(fila[col.claveSalida])}
                      </td>
                    ))}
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

export default function ConstructorInformesEntesControlPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-500 text-sm">
          Cargando Constructor de Informes Entes de Control...
        </div>
      }
    >
      <ConstructorInformesEntesControlContenido />
    </Suspense>
  );
}