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
  Package,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Barcode,
  Printer,
  Upload,
  FileSpreadsheet,
  ScanBarcode,
  ImagePlus,
  X,
} from "lucide-react";
import {
  cargarCatalogosArticulos,
  listarDatosArticulosEmpresa,
  buscarArticuloPorCodigoBarras,
  guardarArticuloInventario,
  validarYPrepararImportacionArticulos,
  registrarArticulosImportados,
  sincronizarContextoArticulos,
  type OpcionSelect,
  type ProveedorOption,
  type ClaseItem,
  type CodigoParametroItem,
  type FilaImportacionArticulo,
  type FilaImportacionPreview,
} from "./actions";

const ESTADOS_ARTICULO = [
  { value: "DISPONIBLE", label: "Disponible" },
  { value: "AVERIADO", label: "Averiado" },
  { value: "RESERVADO", label: "Reservado" },
  { value: "EN_TRANSITO", label: "En Tránsito" },
  { value: "EN_CONSIGNACION", label: "En Consignación" },
  { value: "TRASLADADO", label: "Trasladado" },
];

const PRESENTACIONES = [
  "UNIDAD",
  "PAQUETE",
  "SOBRE",
  "CAJA",
  "PALLET",
  "ROLLO",
  "GALON",
  "BOTELLA",
];

const TARIFAS_IVA = [5, 10, 19, 30];

const SIN_FLECHAS_NUM =
  "[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

function aMayusculaInicial(texto: string): string {
  return texto
    .toLowerCase()
    .replace(/(^|\s+)(\S)/g, (_, sep, letra) => `${sep}${letra.toUpperCase()}`);
}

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

function parsearCsvExcel(texto: string): FilaImportacionArticulo[] {
  const lineas = texto
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lineas.length < 2) return [];

  const separador = lineas[0].includes(";") ? ";" : ",";
  const headers = lineas[0]
    .split(separador)
    .map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ""));

  const filas: FilaImportacionArticulo[] = [];

  for (let i = 1; i < lineas.length; i++) {
    const celdas = lineas[i]
      .split(separador)
      .map((c) => c.trim().replace(/^"|"$/g, ""));

    const getCol = (names: string[]) => {
      for (const n of names) {
        const idx = headers.indexOf(n);
        if (idx !== -1 && celdas[idx] !== undefined) return celdas[idx];
      }
      return "";
    };

    const nombre = getCol(["nombre", "nombre_articulo", "articulo", "descripcion"]);
    if (!nombre) continue;

    filas.push({
      codigo_parametro: getCol(["codigo_parametro", "codigo_tipo", "clase_codigo", "tipo"]),
      nombre,
      foto_url: getCol(["foto_url", "foto", "imagen", "imagen_url"]) || "",
      presentacion: getCol(["presentacion", "unidad_medida", "unidad"]) || "UNIDAD",
      tipo_uso: getCol(["tipo_uso", "uso"]) || "AMBOS",
      estado_articulo: getCol(["estado_articulo", "estado"]) || "DISPONIBLE",
      maneja_iva: getCol(["maneja_iva", "iva"]),
      porcentaje_iva: getCol(["porcentaje_iva", "pct_iva", "tarifa_iva"]) || "0",
      proveedor_principal: getCol(["proveedor_principal", "prov_principal"]) || "",
      nit_proveedor_principal: getCol(["nit_proveedor_principal", "nit_prov_principal"]) || "",
      proveedor_secundario: getCol(["proveedor_secundario", "prov_secundario"]) || "",
      nit_proveedor_secundario: getCol(["nit_proveedor_secundario", "nit_prov_secundario"]) || "",
      codigo_barras: getCol(["codigo_barras", "barcode", "ean"]) || "",
      lote_codigo: getCol(["lote_codigo", "lote"]) || "",
      serie_codigo: getCol(["serie_codigo", "serie"]) || "",
      fecha_caducidad: getCol(["fecha_caducidad", "caducidad", "vencimiento"]) || "",
      costo_unitario: getCol(["costo_unitario", "costo"]) || "0",
      precio_venta: getCol(["precio_venta", "venta", "precio"]) || "0",
      stock_minimo: getCol(["stock_minimo", "stock_min"]) || "0",
    });
  }

  return filas;
}

function generarSvgCode128(textoRaw: string): string {
  const texto = (textoRaw || "000000").trim();
  const PATRONES: Record<number, string> = {
    0: "212222", 1: "222122", 2: "222221", 3: "121223", 4: "121322", 5: "131222",
    6: "122213", 7: "122312", 8: "132212", 9: "221213", 10: "221312", 11: "231212",
    12: "112232", 13: "122132", 14: "122231", 15: "113222", 16: "123122", 17: "123221",
    18: "223211", 19: "221132", 20: "221231", 21: "213212", 22: "223112", 23: "312131",
    24: "311222", 25: "321122", 26: "321221", 27: "312212", 28: "322112", 29: "322211",
    30: "212123", 31: "212321", 32: "232121", 33: "111323", 34: "131123", 35: "131321",
    36: "112313", 37: "132113", 38: "132311", 39: "211313", 40: "231113", 41: "231311",
    42: "112133", 43: "112331", 44: "132131", 45: "113123", 46: "113321", 47: "133121",
    48: "313121", 49: "211331", 50: "231131", 51: "213113", 52: "213311", 53: "213131",
    54: "311123", 55: "311321", 56: "331121", 57: "312113", 58: "312311", 59: "332111",
    60: "314111", 61: "221411", 62: "431111", 63: "111224", 64: "111422", 65: "121124",
    66: "121421", 67: "141122", 68: "141221", 69: "112214", 70: "112412", 71: "122114",
    72: "122411", 73: "142112", 74: "142211", 75: "241211", 76: "221114", 77: "413111",
    78: "241112", 79: "134111", 80: "111242", 81: "121142", 82: "121241", 83: "114212",
    84: "124112", 85: "124211", 86: "411212", 87: "421112", 88: "421211", 89: "212141",
    90: "214121", 91: "412121", 92: "111143", 93: "111341", 94: "131141",
    104: "211214",
    106: "2331112",
  };

  const codigos: number[] = [104];
  for (let i = 0; i < texto.length; i++) {
    const code = texto.charCodeAt(i);
    codigos.push(code >= 32 && code <= 126 ? code - 32 : 0);
  }

  let suma = codigos[0];
  for (let i = 1; i < codigos.length; i++) {
    suma += codigos[i] * i;
  }
  const checksum = suma % 103;
  codigos.push(checksum);
  codigos.push(106);

  let x = 8;
  const altura = 46;
  const rects: string[] = [];

  for (const idx of codigos) {
    const patron = PATRONES[idx] || PATRONES[0];
    for (let j = 0; j < patron.length; j++) {
      const ancho = Number(patron[j]);
      if (j % 2 === 0) {
        rects.push(
          `<rect x="${x}" y="4" width="${ancho}" height="${altura}" fill="#000000" />`
        );
      }
      x += ancho;
    }
  }

  const anchoTotal = x + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${anchoTotal}" height="${altura + 8}" viewBox="0 0 ${anchoTotal} ${altura + 8}">${rects.join("")}</svg>`;
}

export default function ArticulosCatalogoPage() {
  const router = useRouter();
  const usuarioIdRef = useRef<string | null>(null);
  const inicializadoRef = useRef<boolean>(false);
  const archivoInputRef = useRef<HTMLInputElement | null>(null);
  const fotoInputRef = useRef<HTMLInputElement | null>(null);
  const lectorInputRef = useRef<HTMLInputElement | null>(null);

  const [isMounted, setIsMounted] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [importando, setImportando] = useState(false);
  const [subiendoFoto, setSubiendoFoto] = useState(false);

  const [usuarioId, setUsuarioId] = useState("");
  const [usuarioNombre, setUsuarioNombre] = useState("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState("OPERADOR");

  const [empresas, setEmpresas] = useState<OpcionSelect[]>([]);
  const [sucursales, setSucursales] = useState<OpcionSelect[]>([]);
  const [clases, setClases] = useState<ClaseItem[]>([]);
  const [codigosParametro, setCodigosParametro] = useState<CodigoParametroItem[]>([]);
  const [proveedores, setProveedores] = useState<ProveedorOption[]>([]);
  const [filasImportadas, setFilasImportadas] = useState<FilaImportacionPreview[]>([]);

  const [empresaId, setEmpresaId] = useState("");
  const [sucursalId, setSucursalId] = useState("");

  const [editId, setEditId] = useState<number | null>(null);
  const [codigoEditActual, setCodigoEditActual] = useState("");
  const [claseFiltro, setClaseFiltro] = useState("");
  const [parametroCodigoId, setParametroCodigoId] = useState("");
  const [nombre, setNombre] = useState("");
  const [fotoUrl, setFotoUrl] = useState("");
  const [presentacion, setPresentacion] = useState("UNIDAD");
  const [tipoUso, setTipoUso] = useState("AMBOS");
  const [estadoArticulo, setEstadoArticulo] = useState("DISPONIBLE");

  const [manejaIva, setManejaIva] = useState(false);
  const [porcentajeIva, setPorcentajeIva] = useState<number>(19);

  const [manejaLotes, setManejaLotes] = useState(false);
  const [loteCodigo, setLoteCodigo] = useState("");
  const [manejaSeries, setManejaSeries] = useState(false);
  const [serieCodigo, setSerieCodigo] = useState("");
  const [fechaCaducidad, setFechaCaducidad] = useState("");

  const [proveedorPrincipalTexto, setProveedorPrincipalTexto] = useState("");
  const [proveedorPrincipalId, setProveedorPrincipalId] = useState<number | null>(null);
  const [dropdownPrincipalAbierto, setDropdownPrincipalAbierto] = useState(false);

  const [proveedorSecundarioTexto, setProveedorSecundarioTexto] = useState("");
  const [proveedorSecundarioId, setProveedorSecundarioId] = useState<number | null>(null);
  const [dropdownSecundarioAbierto, setDropdownSecundarioAbierto] = useState(false);

  const [codigoBarras, setCodigoBarras] = useState("");
  const [lectorActivo, setLectorActivo] = useState(false);

  const [costoUnitario, setCostoUnitario] = useState("0");
  const [precioVenta, setPrecioVenta] = useState("0");
  const [stockMinimo, setStockMinimo] = useState("0");
  const [activo, setActivo] = useState(true);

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
    const res = await listarDatosArticulosEmpresa(empNum);
    setClases(res.clases);
    setCodigosParametro(res.codigosParametro);
    setProveedores(res.proveedores);
    if (res.error) {
      setMensaje({ tipo: "err", texto: res.error });
    }
  }, []);

  const limpiarFormulario = () => {
    setEditId(null);
    setCodigoEditActual("");
    setParametroCodigoId("");
    setNombre("");
    setFotoUrl("");
    setPresentacion("UNIDAD");
    setTipoUso("AMBOS");
    setEstadoArticulo("DISPONIBLE");
    setManejaIva(false);
    setPorcentajeIva(19);
    setManejaLotes(false);
    setLoteCodigo("");
    setManejaSeries(false);
    setSerieCodigo("");
    setFechaCaducidad("");
    setProveedorPrincipalTexto("");
    setProveedorPrincipalId(null);
    setProveedorSecundarioTexto("");
    setProveedorSecundarioId(null);
    setCodigoBarras("");
    setCostoUnitario("0");
    setPrecioVenta("0");
    setStockMinimo("0");
    setActivo(true);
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
        } = await cargarCatalogosArticulos(uid);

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
        console.error("Error cargando artículos:", err);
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
      await sincronizarContextoArticulos({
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
    setFilasImportadas([]);
    limpiarFormulario();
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

  const codigosFiltrados = useMemo(() => {
    if (!claseFiltro) return codigosParametro;
    return codigosParametro.filter((c) => c.clase_codigo === claseFiltro);
  }, [codigosParametro, claseFiltro]);

  const parametroSeleccionado = useMemo(() => {
    return codigosParametro.find((c) => String(c.id) === parametroCodigoId) || null;
  }, [codigosParametro, parametroCodigoId]);

  const handleSeleccionarParametro = (idStr: string) => {
    setParametroCodigoId(idStr);
    const encontrada = codigosParametro.find((c) => String(c.id) === idStr);
    if (encontrada) {
      setClaseFiltro(encontrada.clase_codigo);
      if (!editId) {
        setTipoUso(encontrada.tipo_uso_sugerido || "AMBOS");
        if (!codigoBarras.trim()) {
          setCodigoBarras(encontrada.proximo_codigo_generado);
        }
      }
    }
  };

  const resolverProveedorPorTexto = (val: string): ProveedorOption | null => {
    const limpio = val.trim();
    if (!limpio) return null;
    const lower = limpio.toLowerCase();
    const norm = normalizarDigitos(limpio);

    return (
      proveedores.find((p) => {
        const nitSoloBase = p.nit ? p.nit.split("-")[0] : "";
        return (
          p.etiqueta.toLowerCase() === lower ||
          p.nombre.toLowerCase() === lower ||
          (p.nit && p.nit.toLowerCase() === lower) ||
          (norm && p.nit && normalizarDigitos(p.nit) === norm) ||
          (norm && nitSoloBase && normalizarDigitos(nitSoloBase) === norm)
        );
      }) || null
    );
  };

  const filtrarProveedores = (texto: string): ProveedorOption[] => {
    const limpio = texto.trim();
    if (!limpio) return proveedores.slice(0, 25);
    const lower = limpio.toLowerCase();
    const norm = normalizarDigitos(limpio);

    return proveedores
      .filter((p) => {
        const nitSoloBase = p.nit ? p.nit.split("-")[0] : "";
        const matchNombre = p.nombre.toLowerCase().includes(lower);
        const matchEtiqueta = p.etiqueta.toLowerCase().includes(lower);
        const matchNitDirecto = p.nit ? p.nit.toLowerCase().includes(lower) : false;
        const matchNitNorm =
          norm && p.nit
            ? normalizarDigitos(p.nit).includes(norm) ||
              normalizarDigitos(nitSoloBase).includes(norm)
            : false;
        return matchNombre || matchEtiqueta || matchNitDirecto || matchNitNorm;
      })
      .slice(0, 25);
  };

  const proveedoresPrincipalesFiltrados = useMemo(
    () => filtrarProveedores(proveedorPrincipalTexto),
    [proveedores, proveedorPrincipalTexto]
  );

  const proveedoresSecundariosFiltrados = useMemo(
    () => filtrarProveedores(proveedorSecundarioTexto),
    [proveedores, proveedorSecundarioTexto]
  );

  const handleCambioProveedorPrincipal = (val: string) => {
    setProveedorPrincipalTexto(val);
    const match = resolverProveedorPorTexto(val);
    setProveedorPrincipalId(match ? match.id : null);
  };

  const handleCambioProveedorSecundario = (val: string) => {
    setProveedorSecundarioTexto(val);
    const match = resolverProveedorPorTexto(val);
    setProveedorSecundarioId(match ? match.id : null);
  };

  const seleccionarProveedorPrincipal = (prov: ProveedorOption) => {
    setProveedorPrincipalId(prov.id);
    setProveedorPrincipalTexto(prov.etiqueta);
    setDropdownPrincipalAbierto(false);
  };

  const seleccionarProveedorSecundario = (prov: ProveedorOption) => {
    setProveedorSecundarioId(prov.id);
    setProveedorSecundarioTexto(prov.etiqueta);
    setDropdownSecundarioAbierto(false);
  };

  const handleSeleccionarFotoArchivo = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      setMensaje({
        tipo: "err",
        texto: "La foto supera los 2 MB. Seleccione una imagen más liviana.",
      });
      if (fotoInputRef.current) fotoInputRef.current.value = "";
      return;
    }

    setSubiendoFoto(true);
    setMensaje(null);

    try {
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
      const rutaStorage = `emp-${empresaId || "general"}/${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}.${ext}`;

      const { error: upErr } = await supabase.storage
        .from("articulos-fotos")
        .upload(rutaStorage, file, { upsert: true, contentType: file.type });

      if (upErr) {
        setMensaje({
          tipo: "err",
          texto: `Error subiendo foto a Storage: ${upErr.message}`,
        });
        return;
      }

      const { data: pubData } = supabase.storage
        .from("articulos-fotos")
        .getPublicUrl(rutaStorage);

      if (!pubData?.publicUrl) {
        setMensaje({
          tipo: "err",
          texto: "No se pudo obtener la URL pública de la foto.",
        });
        return;
      }

      setFotoUrl(pubData.publicUrl);
      setMensaje({ tipo: "ok", texto: "Foto subida a Storage correctamente." });
    } catch (err: any) {
      setMensaje({
        tipo: "err",
        texto: `Fallo de red al subir la foto: ${err?.message || "NetworkError"}`,
      });
    } finally {
      setSubiendoFoto(false);
      if (fotoInputRef.current) fotoInputRef.current.value = "";
    }
  };

  const handleImprimirEtiqueta = (params: {
    codigo: string;
    nombre: string;
    barcode: string;
    lote?: string;
    serie?: string;
    caducidad?: string;
  }) => {
    if (typeof window === "undefined") return;
    const valorBarras = (params.barcode || params.codigo || "").trim();
    const svgBarras = generarSvgCode128(valorBarras);
    const ventana = window.open("", "_blank", "width=440,height=320");
    if (!ventana) return;

    ventana.document.write(`
      <html>
        <head>
          <title>Etiqueta ${params.codigo}</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 14px; text-align: center; }
            .box { border: 1px dashed #333; padding: 12px; border-radius: 8px; }
            .title { font-size: 12px; font-weight: bold; margin-bottom: 4px; }
            .code { font-family: monospace; font-size: 12px; color: #333; margin-bottom: 6px; }
            .barcode-wrap { display: flex; justify-content: center; margin: 6px 0; }
            .barcode-text { font-family: monospace; font-size: 12px; font-weight: bold; letter-spacing: 1px; margin-bottom: 6px; }
            .meta { font-size: 10px; color: #555; }
          </style>
        </head>
        <body>
          <div class="box">
            <div class="title">${params.nombre}</div>
            <div class="code">Artículo: ${params.codigo}</div>
            <div class="barcode-wrap">${svgBarras}</div>
            <div class="barcode-text">${valorBarras}</div>
            <div class="meta">
              ${params.lote ? `Lote: ${params.lote} ` : ""}
              ${params.serie ? `| Serie: ${params.serie} ` : ""}
              ${params.caducidad ? `| Cad: ${params.caducidad}` : ""}
            </div>
          </div>
          <script>window.onload = function() { window.print(); window.close(); };</script>
        </body>
      </html>
    `);
    ventana.document.close();
  };

  const handleDescargarPlantillaCsv = () => {
    if (typeof window === "undefined") return;
    const encabezado =
      "codigo_parametro;nombre;foto_url;presentacion;tipo_uso;estado_articulo;maneja_iva;porcentaje_iva;proveedor_principal;nit_proveedor_principal;proveedor_secundario;nit_proveedor_secundario;codigo_barras;lote_codigo;serie_codigo;fecha_caducidad;costo_unitario;precio_venta;stock_minimo";
    const ejemplo =
      "PAP-RES;Resma Carta 75g x 500;https://ejemplo.com/resma.jpg;PAQUETE;USO_INTERNO;DISPONIBLE;SI;19;Proveedor Principal SAS;900123456;Proveedor Alterno SAS;900654321;7701234567890;LT-2026-01;;2026-12-31;14500;18000;10";
    const blob = new Blob([`${encabezado}\n${ejemplo}\n`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "plantilla_articulos.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleArchivoExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !empresaId) return;

    setImportando(true);
    setMensaje(null);

    try {
      const texto = await file.text();
      const filas = parsearCsvExcel(texto);
      if (filas.length === 0) {
        setMensaje({
          tipo: "err",
          texto: "No se encontraron filas válidas en el archivo seleccionado.",
        });
        setImportando(false);
        return;
      }

      const res = await validarYPrepararImportacionArticulos({
        empresa_id: Number(empresaId),
        filas,
      });

      if (!res.ok) {
        setMensaje({
          tipo: "err",
          texto: res.error || "No se pudo validar el archivo.",
        });
        setImportando(false);
        return;
      }

      setFilasImportadas(res.filasPreview);
      const validasCount = res.filasPreview.filter((f) => f.valida).length;
      setMensaje({
        tipo: "ok",
        texto: `Vista previa cargada (${res.filasPreview.length} filas; ${validasCount} válidas con NIT en terceros). Pulse + Registrar para guardar.`,
      });
    } catch (err: any) {
      setMensaje({
        tipo: "err",
        texto: err?.message || "Error al procesar el archivo.",
      });
    } finally {
      setImportando(false);
      if (archivoInputRef.current) archivoInputRef.current.value = "";
    }
  };

  const handleEscaneoLector = async (valorEscaneado: string) => {
    const limpio = valorEscaneado.trim();
    if (!limpio || !empresaId) return;

    const art = await buscarArticuloPorCodigoBarras(Number(empresaId), limpio);
    if (art) {
      setEditId(Number(art.id));
      setCodigoEditActual(String(art.codigo || ""));
      setClaseFiltro(String(art.clase_codigo || ""));
      setParametroCodigoId(art.parametro_codigo_id ? String(art.parametro_codigo_id) : "");
      if (art.sucursal_id) setSucursalId(String(art.sucursal_id));
      setNombre(aMayusculaInicial(String(art.nombre || "")));
      setFotoUrl(String(art.foto_url || ""));
      setPresentacion(String(art.presentacion || "UNIDAD"));
      setTipoUso(String(art.tipo_uso || "AMBOS"));
      setEstadoArticulo(String(art.estado_articulo || "DISPONIBLE"));
      setManejaIva(Boolean(art.maneja_iva));
      setPorcentajeIva(Number(art.porcentaje_iva || 19));
      setManejaLotes(Boolean(art.maneja_lotes));
      setLoteCodigo(String(art.lote_codigo || ""));
      setManejaSeries(Boolean(art.maneja_series));
      setSerieCodigo(String(art.serie_codigo || ""));
      setFechaCaducidad(
        art.fecha_caducidad ? String(art.fecha_caducidad).slice(0, 10) : ""
      );
      setProveedorPrincipalId(
        art.proveedor_principal_id ? Number(art.proveedor_principal_id) : null
      );
      setProveedorPrincipalTexto(String(art.proveedor_principal_nombre || ""));
      setProveedorSecundarioId(
        art.proveedor_secundario_id ? Number(art.proveedor_secundario_id) : null
      );
      setProveedorSecundarioTexto(String(art.proveedor_secundario_nombre || ""));
      setCodigoBarras(String(art.codigo_barras || art.codigo || ""));
      setCostoUnitario(String(art.costo_unitario ?? 0));
      setPrecioVenta(String(art.precio_venta ?? 0));
      setStockMinimo(String(art.stock_minimo ?? 0));
      setActivo(art.activo !== false);
      setMensaje({
        tipo: "ok",
        texto: `Artículo cargado desde lector: ${art.codigo} - ${art.nombre}`,
      });
    } else {
      setCodigoBarras(limpio);
      setMensaje({
        tipo: "ok",
        texto: `Código de barras "${limpio}" capturado desde lector`,
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMensaje(null);

    if (!empresaId) {
      setMensaje({ tipo: "err", texto: "Seleccione una empresa." });
      return;
    }

    const uid = usuarioId || (await resolverUsuarioId()) || "";
    setGuardando(true);

    if (filasImportadas.length > 0 && !editId) {
      const resImp = await registrarArticulosImportados({
        empresa_id: Number(empresaId),
        sucursal_id: sucursalId ? Number(sucursalId) : null,
        usuario_id: uid,
        filas: filasImportadas,
      });

      if (!resImp.ok) {
        setMensaje({
          tipo: "err",
          texto: resImp.error || "No se pudieron registrar los artículos importados.",
        });
        setGuardando(false);
        return;
      }

      setFilasImportadas([]);
      await refrescarEmpresa(Number(empresaId));
      setMensaje({
        tipo: "ok",
        texto:
          resImp.errores && resImp.errores.length > 0
            ? `Artículo creado: ${resImp.registrados} registrados. Observaciones: ${resImp.errores.join(" | ")}`
            : `Artículo creado: se registraron ${resImp.registrados} artículos importados`,
      });
      setGuardando(false);
      return;
    }

    if (!parametroCodigoId) {
      setMensaje({
        tipo: "err",
        texto: "Seleccione el código configurado en 1.2.",
      });
      setGuardando(false);
      return;
    }
    if (!nombre.trim()) {
      setMensaje({ tipo: "err", texto: "Ingrese el nombre del artículo." });
      setGuardando(false);
      return;
    }

    const esEdicion = Boolean(editId);

    const res = await guardarArticuloInventario({
      id: editId,
      empresa_id: Number(empresaId),
      sucursal_id: sucursalId ? Number(sucursalId) : null,
      parametro_codigo_id: Number(parametroCodigoId),
      nombre: aMayusculaInicial(nombre.trim()),
      foto_url: fotoUrl.trim(),
      presentacion,
      tipo_uso: tipoUso,
      estado_articulo: estadoArticulo,
      maneja_iva: manejaIva,
      porcentaje_iva: porcentajeIva,
      proveedor_principal_id: proveedorPrincipalId,
      proveedor_principal_nombre: proveedorPrincipalTexto.trim(),
      proveedor_secundario_id: proveedorSecundarioId,
      proveedor_secundario_nombre: proveedorSecundarioTexto.trim(),
      codigo_barras: codigoBarras.trim(),
      maneja_lotes: manejaLotes,
      lote_codigo: loteCodigo.trim().toUpperCase(),
      maneja_series: manejaSeries,
      serie_codigo: serieCodigo.trim().toUpperCase(),
      fecha_caducidad: fechaCaducidad,
      costo_unitario: Number(costoUnitario || 0),
      precio_venta: Number(precioVenta || 0),
      stock_minimo: Number(stockMinimo || 0),
      activo,
      usuario_id: uid,
    });

    if (!res.ok) {
      setMensaje({ tipo: "err", texto: res.error || "No se pudo guardar el artículo." });
      setGuardando(false);
      return;
    }

    setMensaje({
      tipo: "ok",
      texto: esEdicion
        ? `Artículo actualizado (${res.codigoGenerado})`
        : `Artículo creado (${res.codigoGenerado})`,
    });

    const claseActual = claseFiltro;
    limpiarFormulario();
    await refrescarEmpresa(Number(empresaId));
    setClaseFiltro(claseActual);
    setGuardando(false);
  };

  const sucursalesEmpresa = sucursales.filter(
    (s) => !empresaId || String(s.empresa_id) === empresaId
  );

  const codigoMostrado = editId
    ? codigoEditActual
    : parametroSeleccionado?.proximo_codigo_generado || "PENDIENTE";

  if (!isMounted || cargando) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-500 text-sm">
        Cargando catálogo de artículos...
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
              <Package className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-100 leading-tight">
                  1.4 Catálogo de Artículos
                </h1>
                <span className="text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 px-2.5 py-0.5 rounded-full border border-blue-200/80 dark:border-blue-800 whitespace-nowrap">
                  Configuración
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Maestro de artículos, foto, impuestos, proveedores, códigos de barras, lotes y series.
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

      {/* PANEL DE LECTOR Y CARGA EXCEL */}
      <div className="bg-gradient-to-r from-indigo-50 via-blue-50/80 to-white dark:from-indigo-950/50 dark:via-blue-950/30 dark:to-zinc-900 border border-indigo-200 dark:border-indigo-800/70 p-4 rounded-2xl shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
            Herramientas de captura masiva y código de barras
          </span>

          <div className="flex flex-wrap items-center gap-2">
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

            <button
              type="button"
              onClick={handleDescargarPlantillaCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-50 transition cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Plantilla Excel
            </button>

            <input
              ref={archivoInputRef}
              type="file"
              accept=".csv,.txt"
              onChange={handleArchivoExcel}
              className="hidden"
            />
            <button
              type="button"
              disabled={importando || !empresaId}
              onClick={() => archivoInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition disabled:opacity-50 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              {importando ? "Validando..." : "Cargar Excel"}
            </button>
          </div>
        </div>

        {lectorActivo && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-xl p-2.5 flex items-center gap-2">
            <Barcode className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" />
            <input
              ref={lectorInputRef}
              type="text"
              placeholder="Dispare el lector de código de barras aquí y presione Enter..."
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

      {/* FORMULARIO DE ARTÍCULO */}
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-5 rounded-2xl shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono font-extrabold px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
              Código: {codigoMostrado}
            </span>
            {editId && (
              <button
                type="button"
                onClick={limpiarFormulario}
                className="text-xs font-semibold text-zinc-500 hover:text-zinc-800 cursor-pointer"
              >
                Cancelar edición
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={guardando || subiendoFoto || !empresaId}
            className="inline-flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition shadow-sm disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {guardando ? "Guardando..." : "Registrar"}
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

        {/* FILA 1: CLASE, CÓDIGO 1.2, NOMBRE DEL ARTÍCULO, FOTO */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-2">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Clase
            </label>
            <select
              value={claseFiltro}
              disabled={Boolean(editId)}
              onChange={(e) => {
                setClaseFiltro(e.target.value);
                setParametroCodigoId("");
              }}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm focus:outline-none focus:border-blue-600 disabled:opacity-60"
            >
              <option value="" className="dark:bg-zinc-900">
                Todas las clases
              </option>
              {clases.map((c) => (
                <option key={c.id} value={c.codigo} className="dark:bg-zinc-900">
                  {c.codigo} — {c.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Código Configurado (1.2) *
            </label>
            <select
              value={parametroCodigoId}
              disabled={Boolean(editId)}
              onChange={(e) => handleSeleccionarParametro(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm focus:outline-none focus:border-blue-600 disabled:opacity-60"
            >
              <option value="" className="dark:bg-zinc-900">
                {codigosFiltrados.length === 0
                  ? "Sin códigos configurados en 1.2"
                  : "Seleccione código..."}
              </option>
              {codigosFiltrados.map((p) => (
                <option key={p.id} value={p.id} className="dark:bg-zinc-900">
                  {p.clase_codigo}-{p.codigo_tipo} — {p.nombre_codigo} (
                  {p.proximo_codigo_generado})
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-4">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Nombre del Artículo *
            </label>
            <input
              type="text"
              value={nombre}
              onChange={(e) => setNombre(aMayusculaInicial(e.target.value))}
              placeholder="Ej: Resma Papel Carta 75g X 500 Hojas"
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="lg:col-span-3">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Foto del Artículo (URL o Archivo)
            </label>
            <div className="flex items-center gap-2">
              {fotoUrl ? (
                <div className="relative shrink-0">
                  <img
                    src={fotoUrl}
                    alt={nombre || "Artículo"}
                    className="w-10 h-10 rounded-xl object-cover border border-zinc-200 dark:border-zinc-700 bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setFotoUrl("")}
                    title="Quitar foto"
                    className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              ) : (
                <div className="w-10 h-10 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 flex items-center justify-center text-zinc-400 shrink-0">
                  <ImagePlus className="w-4 h-4" />
                </div>
              )}

              <input
                type="text"
                value={fotoUrl}
                onChange={(e) => setFotoUrl(e.target.value)}
                placeholder="https://... o subir foto"
                className="flex-1 min-w-0 px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs focus:outline-none focus:border-blue-600"
              />

              <input
                ref={fotoInputRef}
                type="file"
                accept="image/*"
                onChange={handleSeleccionarFotoArchivo}
                className="hidden"
              />
              <button
                type="button"
                disabled={subiendoFoto}
                onClick={() => fotoInputRef.current?.click()}
                title="Subir imagen del artículo"
                className="h-[38px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 text-xs font-semibold text-zinc-700 dark:text-zinc-200 shrink-0 cursor-pointer"
              >
                {subiendoFoto ? "..." : "Foto"}
              </button>
            </div>
          </div>
        </div>

        {/* FILA 2: PRESENTACIÓN, USO, COSTO, VENTA, STOCK MÍN., ESTADO */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-2">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Presentación
            </label>
            <select
              value={presentacion}
              onChange={(e) => setPresentacion(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm focus:outline-none focus:border-blue-600"
            >
              {PRESENTACIONES.map((pres) => (
                <option key={pres} value={pres} className="dark:bg-zinc-900">
                  {pres}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-1">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Uso
            </label>
            <select
              value={tipoUso}
              onChange={(e) => setTipoUso(e.target.value)}
              className="w-full px-1.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs focus:outline-none focus:border-blue-600"
            >
              <option value="AMBOS" className="dark:bg-zinc-900">
                Ambos
              </option>
              <option value="USO_INTERNO" className="dark:bg-zinc-900">
                Interno
              </option>
              <option value="VENTA" className="dark:bg-zinc-900">
                Venta
              </option>
            </select>
          </div>

          <div className="lg:col-span-3">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Costo
            </label>
            <input
              type="number"
              step="any"
              value={costoUnitario}
              onChange={(e) => setCostoUnitario(e.target.value)}
              className={`w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm font-mono focus:outline-none focus:border-blue-600 ${SIN_FLECHAS_NUM}`}
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Venta
            </label>
            <input
              type="number"
              step="any"
              value={precioVenta}
              onChange={(e) => setPrecioVenta(e.target.value)}
              className={`w-full px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm font-mono focus:outline-none focus:border-blue-600 ${SIN_FLECHAS_NUM}`}
            />
          </div>

          <div className="lg:col-span-1">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Stock Mín.
            </label>
            <input
              type="number"
              step="any"
              value={stockMinimo}
              onChange={(e) => setStockMinimo(e.target.value)}
              className={`w-full px-2 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm font-mono focus:outline-none focus:border-blue-600 ${SIN_FLECHAS_NUM}`}
            />
          </div>

          <div className="lg:col-span-3">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Estado del Artículo
            </label>
            <select
              value={estadoArticulo}
              onChange={(e) => setEstadoArticulo(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm focus:outline-none focus:border-blue-600"
            >
              {ESTADOS_ARTICULO.map((est) => (
                <option key={est.value} value={est.value} className="dark:bg-zinc-900">
                  {est.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* FILA 3: IVA, % IVA, LOTE, SERIE, FECHA CADUCIDAD, CÓD. BARRAS */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-3 pt-2 border-t border-zinc-100 dark:border-zinc-800 items-end">
          <div className="lg:col-span-1">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              IVA
            </label>
            <div className="flex items-center justify-center h-[38px] rounded-xl border border-zinc-200 dark:border-zinc-800">
              <input
                type="checkbox"
                checked={manejaIva}
                onChange={(e) => setManejaIva(e.target.checked)}
                title="Maneja IVA"
                className="rounded border-zinc-300 text-blue-600 cursor-pointer"
              />
            </div>
          </div>

          <div className="lg:col-span-1">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              % IVA
            </label>
            <select
              disabled={!manejaIva}
              value={manejaIva ? porcentajeIva : 19}
              onChange={(e) => setPorcentajeIva(Number(e.target.value))}
              className="w-full px-1.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono disabled:opacity-50"
            >
              {TARIFAS_IVA.map((t) => (
                <option key={t} value={t} className="dark:bg-zinc-900">
                  {t}%
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3 flex items-center gap-2">
            <label className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300 shrink-0 cursor-pointer">
              <input
                type="checkbox"
                checked={manejaLotes}
                onChange={(e) => setManejaLotes(e.target.checked)}
                className="rounded border-zinc-300 text-blue-600"
              />
              Lote
            </label>
            <input
              type="text"
              disabled={!manejaLotes}
              value={loteCodigo}
              onChange={(e) => setLoteCodigo(e.target.value.toUpperCase())}
              placeholder="Ej: LT-2026-01"
              className="w-full px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono uppercase disabled:opacity-50"
            />
          </div>

          <div className="lg:col-span-2 flex items-center gap-2">
            <label className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300 shrink-0 cursor-pointer">
              <input
                type="checkbox"
                checked={manejaSeries}
                onChange={(e) => setManejaSeries(e.target.checked)}
                className="rounded border-zinc-300 text-blue-600"
              />
              Serie
            </label>
            <input
              type="text"
              disabled={!manejaSeries}
              value={serieCodigo}
              onChange={(e) => setSerieCodigo(e.target.value.toUpperCase())}
              placeholder="Ej: SN-001"
              className="w-full px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono uppercase disabled:opacity-50"
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Fecha Caducidad
            </label>
            <input
              type="date"
              value={fechaCaducidad}
              onChange={(e) => setFechaCaducidad(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono"
            />
          </div>

          <div className="lg:col-span-2 flex items-end gap-1.5">
            <div className="flex-1">
              <label className="block text-xs font-semibold text-zinc-500 mb-1">
                Cód. Barras
              </label>
              <input
                type="text"
                value={codigoBarras}
                onChange={(e) => setCodigoBarras(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.preventDefault();
                }}
                placeholder={codigoMostrado}
                className="w-full px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs font-mono"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                handleImprimirEtiqueta({
                  codigo: codigoMostrado,
                  nombre: nombre || "ARTÍCULO",
                  barcode: codigoBarras || codigoMostrado,
                  lote: loteCodigo,
                  serie: serieCodigo,
                  caducidad: fechaCaducidad,
                })
              }
              title="Imprimir etiqueta de código de barras"
              className="h-[38px] px-2.5 inline-flex items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 text-zinc-700 dark:text-zinc-200 cursor-pointer shrink-0"
            >
              <Printer className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* FILA 4: PROVEEDOR PRINCIPAL Y PROVEEDOR SECUNDARIO */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-zinc-100 dark:border-zinc-800">
          <div className="relative">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Proveedor Principal (Buscar por NIT o Nombre)
            </label>
            <input
              type="text"
              autoComplete="off"
              value={proveedorPrincipalTexto}
              onFocus={() => setDropdownPrincipalAbierto(true)}
              onBlur={() => setTimeout(() => setDropdownPrincipalAbierto(false), 160)}
              onChange={(e) => {
                handleCambioProveedorPrincipal(e.target.value);
                setDropdownPrincipalAbierto(true);
              }}
              placeholder="Escriba parte del NIT, NIT completo o nombre..."
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm focus:outline-none focus:border-blue-600"
            />
            {dropdownPrincipalAbierto && (
              <div className="absolute z-30 mt-1 w-full max-h-56 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-lg divide-y divide-zinc-100 dark:divide-zinc-800">
                {proveedoresPrincipalesFiltrados.length === 0 ? (
                  <div className="px-3 py-2.5 text-xs text-zinc-500">
                    No hay proveedores (es_proveedor = TRUE) que coincidan.
                  </div>
                ) : (
                  proveedoresPrincipalesFiltrados.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        seleccionarProveedorPrincipal(p);
                      }}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center justify-between gap-2 cursor-pointer"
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

          <div className="relative">
            <label className="block text-xs font-semibold text-zinc-500 mb-1">
              Proveedor Secundario (Buscar por NIT o Nombre)
            </label>
            <input
              type="text"
              autoComplete="off"
              value={proveedorSecundarioTexto}
              onFocus={() => setDropdownSecundarioAbierto(true)}
              onBlur={() => setTimeout(() => setDropdownSecundarioAbierto(false), 160)}
              onChange={(e) => {
                handleCambioProveedorSecundario(e.target.value);
                setDropdownSecundarioAbierto(true);
              }}
              placeholder="Escriba parte del NIT, NIT completo o nombre..."
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-sm focus:outline-none focus:border-blue-600"
            />
            {dropdownSecundarioAbierto && (
              <div className="absolute z-30 mt-1 w-full max-h-56 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-lg divide-y divide-zinc-100 dark:divide-zinc-800">
                {proveedoresSecundariosFiltrados.length === 0 ? (
                  <div className="px-3 py-2.5 text-xs text-zinc-500">
                    No hay proveedores (es_proveedor = TRUE) que coincidan.
                  </div>
                ) : (
                  proveedoresSecundariosFiltrados.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        seleccionarProveedorSecundario(p);
                      }}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center justify-between gap-2 cursor-pointer"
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
        </div>
      </form>

      {/* VISTA PREVIA DE IMPORTACIÓN EXCEL */}
      {filasImportadas.length > 0 && (
        <div className="bg-white dark:bg-zinc-900 border border-indigo-200 dark:border-indigo-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-5 py-3 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between bg-indigo-50/50 dark:bg-indigo-950/30">
            <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
              Vista Previa de Importación ({filasImportadas.length} filas) — Pulse{" "}
              <span className="text-blue-600">+ Registrar</span> para guardar en base de datos
            </div>
            <button
              type="button"
              onClick={() => setFilasImportadas([])}
              className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
            >
              Descartar importación
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/40">
                  <th className="py-2.5 px-3">Fila</th>
                  <th className="py-2.5 px-3">Foto</th>
                  <th className="py-2.5 px-3">Código</th>
                  <th className="py-2.5 px-3">Nombre</th>
                  <th className="py-2.5 px-3">Prov. Principal</th>
                  <th className="py-2.5 px-3">Prov. Secundario</th>
                  <th className="py-2.5 px-3">Validación</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {filasImportadas.map((f) => (
                  <tr
                    key={f.fila_numero}
                    className={
                      f.valida
                        ? "hover:bg-zinc-50 dark:hover:bg-zinc-800/30"
                        : "bg-red-50/60 dark:bg-red-950/20"
                    }
                  >
                    <td className="py-2.5 px-3 font-mono">{f.fila_numero}</td>
                    <td className="py-2.5 px-3">
                      {f.foto_url_limpia ? (
                        <img
                          src={f.foto_url_limpia}
                          alt={f.nombre_normalizado || "Artículo"}
                          className="w-8 h-8 rounded-lg object-cover border border-zinc-200"
                        />
                      ) : (
                        <span className="text-zinc-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-indigo-600">
                      {f.codigo_preview}
                    </td>
                    <td className="py-2.5 px-3 font-semibold">
                      {f.nombre_normalizado || "—"}
                    </td>
                    <td className="py-2.5 px-3">
                      {f.prov_principal_nombre_resuelto ||
                        f.nit_proveedor_principal ||
                        "—"}
                    </td>
                    <td className="py-2.5 px-3">
                      {f.prov_secundario_nombre_resuelto ||
                        f.nit_proveedor_secundario ||
                        "—"}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                          f.valida
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-red-100 text-red-700"
                        }`}
                      >
                        {f.observacion}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}