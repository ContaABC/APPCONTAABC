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
  Layers,
  Download,
  Search,
  Calendar,
  FileText,
  RotateCcw,
} from "lucide-react";
import {
  consultarSaldosYEdadCartera,
  consultarMoraPendienteCartera,
  obtenerDetalleFacturaCartera,
  type FacturaCarteraCorte,
  type TramoEdadCartera,
} from "../actions";

const SIN_FLECHAS_NUM =
  "[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

const UMBRAL_ALERTA_PORCENTAJE = 90; // Cerca del límite (>= 90%), igual o mayor (>= 100%)

type FiltroTramo = "TODOS" | TramoEdadCartera;

interface EmpresaOption {
  id: number;
  nombre: string;
}

interface SucursalOption {
  id: number;
  empresa_id: number;
  nombre: string;
}

interface TerceroCarteraInfo {
  id: number;
  numero_identificacion: string;
  razon_social: string;
  limite_deuda: number | null;
  bloqueo_cartera: boolean;
  es_cliente?: boolean;
  es_proveedor?: boolean;
}

interface ClienteConsolidado {
  clienteKey: string;
  clienteNit: string;
  clienteNombre: string;
  terceroId: number | null;
  limiteDeuda: number | null;
  porcentajeCumplido: number | null;
  bloqueoCartera: boolean;
  puedeBloquear: boolean;
  facturasCount: number;
  valorOriginal: number;
  efectoNotas: number;
  abonosCorte: number;
  moraPendiente: number;
  saldoTotal: number;
  porVencer: number;
  d1_30: number;
  d31_60: number;
  d61_90: number;
  d91_180: number;
  mas180: number;
  maxDiasMora: number;
}

interface DetalleFacturaModalData {
  items: Array<Record<string, unknown>>;
  cobros: Array<Record<string, unknown>>;
  notas: Array<Record<string, unknown>>;
}

function normalizarDigitos(val: string | null | undefined): string {
  return String(val ?? "").replace(/[^0-9]/g, "");
}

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

function formatoMoneda(val: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(Number(val || 0));
}

function formatoPorcentaje(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return "—";
  return `${pct.toFixed(1)}%`;
}

function etiquetaTramo(tramo: TramoEdadCartera): string {
  switch (tramo) {
    case "POR_VENCER":
      return "Por vencer";
    case "1_30":
      return "1 - 30 días";
    case "31_60":
      return "31 - 60 días";
    case "61_90":
      return "61 - 90 días";
    case "91_180":
      return "91 - 180 días";
    case "MAS_180":
      return "> 180 días";
  }
}

function obtenerClaveMoraFactura(
  fac: any,
  mapaMora: Record<string, number>
): string | undefined {
  const candidatos = [
    fac?.id,
    fac?.factura_id,
    fac?.factura_emitida_id,
    fac?.facturaEmitidaId,
  ]
    .map((v) => String(v ?? "").trim().toLowerCase())
    .filter(Boolean);

  return candidatos.find((k) => mapaMora[k] !== undefined);
}

function SaldosPorClienteContenido() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [mounted, setMounted] = useState(false);
  const [cargandoContexto, setCargandoContexto] = useState(true);
  const [cargandoSaldos, setCargandoSaldos] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [guardandoBloqueoId, setGuardandoBloqueoId] = useState<number | null>(
    null
  );

  const [usuarioNombre, setUsuarioNombre] = useState("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState("OPERADOR");

  const [empresaId, setEmpresaId] = useState<string>("");
  const [sucursalId, setSucursalId] = useState<string>("");
  const [fechaCorte, setFechaCorte] = useState<string>("");

  const [empresas, setEmpresas] = useState<EmpresaOption[]>([]);
  const [sucursales, setSucursales] = useState<SucursalOption[]>([]);
  const [tercerosInfo, setTercerosInfo] = useState<TerceroCarteraInfo[]>([]);
  const [facturasCorte, setFacturasCorte] = useState<FacturaCarteraCorte[]>([]);
  const [moraPorFactura, setMoraPorFactura] = useState<Record<string, number>>(
    {}
  );

  // Filtros y vistas
  const [modoVista, setModoVista] = useState<"CONSOLIDADO" | "FACTURAS">(
    "CONSOLIDADO"
  );
  const [clienteFiltroKey, setClienteFiltroKey] = useState<string>("");
  const [busqueda, setBusqueda] = useState<string>("");
  const [tramoFiltro, setTramoFiltro] = useState<FiltroTramo>("TODOS");
  const [saldoMinimo, setSaldoMinimo] = useState<string>("");
  const [soloConSaldo, setSoloConSaldo] = useState<boolean>(true);

  // Detalle específico de factura
  const [facturaDetalle, setFacturaDetalle] =
    useState<FacturaCarteraCorte | null>(null);
  const [detalleData, setDetalleData] = useState<DetalleFacturaModalData>({
    items: [],
    cobros: [],
    notas: [],
  });
  const [cargandoDetalle, setCargandoDetalle] = useState(false);

  useEffect(() => {
    setMounted(true);
    const hoy = new Date().toISOString().slice(0, 10);
    const corteParam = searchParams.get("fechaCorte");
    setFechaCorte(corteParam && corteParam.trim() ? corteParam.trim() : hoy);

    const nitParam = searchParams.get("clienteNit");
    const cliParam = searchParams.get("cliente");
    if (nitParam) {
      setBusqueda(nitParam);
      setClienteFiltroKey(normalizarDigitos(nitParam));
      setModoVista("FACTURAS");
    } else if (cliParam) {
      setBusqueda(cliParam);
    }
  }, [searchParams]);

  const cargarTercerosCartera = useCallback(async (empStr: string) => {
    if (!empStr) {
      setTercerosInfo([]);
      return;
    }
    const { data, error } = await supabase
      .from("terceros")
      .select(
        "id, numero_identificacion, razon_social, limite_deuda, bloqueo_cartera, es_cliente, es_proveedor"
      )
      .eq("empresa_id", Number(empStr));

    if (error) {
      console.error("Error cargando límites y bloqueo de cartera:", error);
      setTercerosInfo([]);
      return;
    }

    setTercerosInfo(
      (data || []).map((t: any) => ({
        id: Number(t.id),
        numero_identificacion: String(t.numero_identificacion || "").trim(),
        razon_social: String(t.razon_social || "").trim(),
        limite_deuda:
          t.limite_deuda !== null &&
          t.limite_deuda !== undefined &&
          Number.isFinite(Number(t.limite_deuda))
            ? Number(t.limite_deuda)
            : null,
        bloqueo_cartera: Boolean(t.bloqueo_cartera),
        es_cliente: Boolean(t.es_cliente),
        es_proveedor: Boolean(t.es_proveedor),
      }))
    );
  }, []);

  const ejecutarConsultaSaldos = useCallback(
    async (empStr: string, sucStr: string, corteStr: string) => {
      if (!empStr) return;
      setCargandoSaldos(true);
      try {
        const empNum = Number(empStr);
        const sucNum = sucStr ? Number(sucStr) : null;

        const [res, moraRes] = await Promise.all([
          consultarSaldosYEdadCartera({
            empresaId: empNum,
            sucursalId: sucNum,
            fechaCorte: corteStr || null,
          }),
          consultarMoraPendienteCartera({
            empresaId: empNum,
            sucursalId: sucNum,
            fechaCorte: corteStr || null,
          }),
          cargarTercerosCartera(empStr),
        ]);

        if (res.success) {
          setFacturasCorte(res.facturas);
        } else {
          setFacturasCorte([]);
        }

        if (moraRes.success) {
          setMoraPorFactura(moraRes.moraPorFactura);
        } else {
          setMoraPorFactura({});
        }
      } finally {
        setCargandoSaldos(false);
      }
    },
    [cargarTercerosCartera]
  );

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
      const corteParam = searchParams.get("fechaCorte");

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

      const corteResuelta =
        corteParam && corteParam.trim()
          ? corteParam.trim()
          : new Date().toISOString().slice(0, 10);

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
            s.nombre || s.codigo_sucursal || `Sucursal #${s.id}`
          ).trim(),
        }))
      );

      setEmpresaId(empResuelta);
      setSucursalId(String(sucResuelta));
      setFechaCorte(corteResuelta);
      setCargandoContexto(false);

      if (empResuelta) {
        await ejecutarConsultaSaldos(
          empResuelta,
          String(sucResuelta),
          corteResuelta
        );
      }
    }
    init();
  }, [router, searchParams, ejecutarConsultaSaldos]);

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
    setClienteFiltroKey("");
    setModoVista("CONSOLIDADO");
    setFacturaDetalle(null);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("empresa_activa", val);
      window.localStorage.removeItem("sucursal_activa");
      const found = empresas.find((e) => String(e.id) === String(val));
      if (found) {
        window.localStorage.setItem("empresa_activa_nombre", found.nombre);
      }
    }
    if (val) {
      ejecutarConsultaSaldos(val, "", fechaCorte);
    }
  };

  const handleSeleccionarSucursal = (val: string) => {
    setSucursalId(val);
    setClienteFiltroKey("");
    setModoVista("CONSOLIDADO");
    setFacturaDetalle(null);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("sucursal_activa", val);
    }
    if (empresaId) {
      ejecutarConsultaSaldos(empresaId, val, fechaCorte);
    }
  };

  const mapaTercerosPorNit = useMemo(() => {
    const map = new Map<string, TerceroCarteraInfo>();
    for (const t of tercerosInfo) {
      const key = normalizarDigitos(t.numero_identificacion);
      if (key && !map.has(key)) {
        map.set(key, t);
      }
    }
    return map;
  }, [tercerosInfo]);

  const facturasConMora = useMemo(() => {
    return facturasCorte.map((f) => {
      const claveMatch = obtenerClaveMoraFactura(f, moraPorFactura);
      const moraPendiente = Number(
        (claveMatch ? moraPorFactura[claveMatch] : 0).toFixed(2)
      );
      const totalAdeudado = Number((f.saldoCorte + moraPendiente).toFixed(2));
      return {
        ...f,
        moraPendiente,
        totalAdeudado,
      };
    });
  }, [facturasCorte, moraPorFactura]);

  const facturasFiltradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const qDigits = normalizarDigitos(busqueda);
    const minVal = saldoMinimo.trim() !== "" ? Number(saldoMinimo) : null;

    return facturasConMora.filter((f) => {
      if (soloConSaldo && f.totalAdeudado <= 0) return false;
      if (
        clienteFiltroKey &&
        normalizarDigitos(f.clienteKey) !== clienteFiltroKey
      ) {
        return false;
      }
      if (tramoFiltro !== "TODOS" && f.tramo !== tramoFiltro) return false;
      if (
        minVal !== null &&
        Number.isFinite(minVal) &&
        f.totalAdeudado < minVal
      ) {
        return false;
      }
      if (q) {
        const matchDoc = f.documento.toLowerCase().includes(q);
        const matchNom = f.clienteNombre.toLowerCase().includes(q);
        const matchNit =
          f.clienteNit.toLowerCase().includes(q) ||
          (qDigits.length > 0 &&
            normalizarDigitos(f.clienteNit).includes(qDigits));
        if (!matchDoc && !matchNom && !matchNit) return false;
      }
      return true;
    });
  }, [
    facturasConMora,
    soloConSaldo,
    clienteFiltroKey,
    tramoFiltro,
    saldoMinimo,
    busqueda,
  ]);

  const clientesConsolidados = useMemo<ClienteConsolidado[]>(() => {
    const mapa = new Map<string, ClienteConsolidado>();

    for (const f of facturasFiltradas) {
      const nitDigitos = normalizarDigitos(f.clienteNit || f.clienteKey);
      const key = nitDigitos || f.clienteKey;
      let item = mapa.get(key);
      if (!item) {
        const terceroMatch = mapaTercerosPorNit.get(nitDigitos);
        const limiteVal =
          terceroMatch?.limite_deuda && terceroMatch.limite_deuda > 0
            ? terceroMatch.limite_deuda
            : null;

        item = {
          clienteKey: key,
          clienteNit: f.clienteNit,
          clienteNombre: f.clienteNombre,
          terceroId: terceroMatch?.id ?? null,
          limiteDeuda: limiteVal,
          porcentajeCumplido: null,
          bloqueoCartera: Boolean(terceroMatch?.bloqueo_cartera),
          puedeBloquear: false,
          facturasCount: 0,
          valorOriginal: 0,
          efectoNotas: 0,
          abonosCorte: 0,
          moraPendiente: 0,
          saldoTotal: 0,
          porVencer: 0,
          d1_30: 0,
          d31_60: 0,
          d61_90: 0,
          d91_180: 0,
          mas180: 0,
          maxDiasMora: 0,
        };
        mapa.set(key, item);
      }

      item.facturasCount += 1;
      item.valorOriginal = Number(
        (item.valorOriginal + f.valorOriginal).toFixed(2)
      );
      item.efectoNotas = Number(
        (item.efectoNotas + f.efectoNotas).toFixed(2)
      );
      item.abonosCorte = Number(
        (item.abonosCorte + f.abonosCorte).toFixed(2)
      );
      item.moraPendiente = Number(
        (item.moraPendiente + f.moraPendiente).toFixed(2)
      );
      item.saldoTotal = Number(
        (item.saldoTotal + f.totalAdeudado).toFixed(2)
      );
      if (f.diasMora > item.maxDiasMora) item.maxDiasMora = f.diasMora;

      switch (f.tramo) {
        case "POR_VENCER":
          item.porVencer += f.totalAdeudado;
          break;
        case "1_30":
          item.d1_30 += f.totalAdeudado;
          break;
        case "31_60":
          item.d31_60 += f.totalAdeudado;
          break;
        case "61_90":
          item.d61_90 += f.totalAdeudado;
          break;
        case "91_180":
          item.d91_180 += f.totalAdeudado;
          break;
        case "MAS_180":
          item.mas180 += f.totalAdeudado;
          break;
      }
    }

    const lista = Array.from(mapa.values()).map((c) => {
      if (c.limiteDeuda && c.limiteDeuda > 0) {
        const pct = Number(((c.saldoTotal / c.limiteDeuda) * 100).toFixed(1));
        const puedeBloquear =
          pct >= UMBRAL_ALERTA_PORCENTAJE || c.saldoTotal >= c.limiteDeuda;
        return {
          ...c,
          porcentajeCumplido: pct,
          puedeBloquear,
        };
      }
      return c;
    });

    return lista.sort((a, b) => b.saldoTotal - a.saldoTotal);
  }, [facturasFiltradas, mapaTercerosPorNit]);

  const consolidadoGeneral = useMemo(() => {
    const base = facturasFiltradas.reduce(
      (acc, f) => {
        acc.valorOriginal += f.valorOriginal;
        acc.efectoNotas += f.efectoNotas;
        acc.abonosCorte += f.abonosCorte;
        acc.moraPendiente += f.moraPendiente;
        acc.saldoTotal += f.totalAdeudado;
        switch (f.tramo) {
          case "POR_VENCER":
            acc.porVencer += f.totalAdeudado;
            break;
          case "1_30":
            acc.d1_30 += f.totalAdeudado;
            break;
          case "31_60":
            acc.d31_60 += f.totalAdeudado;
            break;
          case "61_90":
            acc.d61_90 += f.totalAdeudado;
            break;
          case "91_180":
            acc.d91_180 += f.totalAdeudado;
            break;
          case "MAS_180":
            acc.mas180 += f.totalAdeudado;
            break;
        }
        return acc;
      },
      {
        valorOriginal: 0,
        efectoNotas: 0,
        abonosCorte: 0,
        moraPendiente: 0,
        saldoTotal: 0,
        porVencer: 0,
        d1_30: 0,
        d31_60: 0,
        d61_90: 0,
        d91_180: 0,
        mas180: 0,
      }
    );

    const limiteConsolidado = clientesConsolidados.reduce(
      (sum, c) => sum + (c.limiteDeuda || 0),
      0
    );
    const porcentajeCumplido =
      limiteConsolidado > 0
        ? Number(((base.saldoTotal / limiteConsolidado) * 100).toFixed(1))
        : null;

    return {
      ...base,
      limiteConsolidado,
      porcentajeCumplido,
    };
  }, [facturasFiltradas, clientesConsolidados]);

  const handleToggleBloqueoFila = async (
    cliente: ClienteConsolidado,
    checked: boolean
  ) => {
    if (!cliente.terceroId || !cliente.puedeBloquear) return;
    setGuardandoBloqueoId(cliente.terceroId);

    setTercerosInfo((prev) =>
      prev.map((t) =>
        t.id === cliente.terceroId ? { ...t, bloqueo_cartera: checked } : t
      )
    );

    try {
      const { error } = await supabase
        .from("terceros")
        .update({ bloqueo_cartera: checked })
        .eq("id", cliente.terceroId);

      if (error) {
        console.error("Error al actualizar bloqueo_cartera:", error);
        setTercerosInfo((prev) =>
          prev.map((t) =>
            t.id === cliente.terceroId
              ? { ...t, bloqueo_cartera: !checked }
              : t
          )
        );
      }
    } finally {
      setGuardandoBloqueoId(null);
    }
  };

  // Mostrar facturas solo cuando se selecciona un cliente/tercero en la tabla
  const mostrarFacturas = Boolean(clienteFiltroKey);

  const handleVerDetalleFactura = async (fac: FacturaCarteraCorte) => {
    setFacturaDetalle(fac);
    setCargandoDetalle(true);
    try {
      const res = await obtenerDetalleFacturaCartera(fac.id, empresaId);
      if (res.success) {
        setDetalleData({
          items: res.items || [],
          cobros: res.cobros || [],
          notas: res.notas || [],
        });
      }
    } finally {
      setCargandoDetalle(false);
    }
  };

  const handleExportarExcel = async () => {
    if (!mounted || exportando) return;
    setExportando(true);
    try {
      const filasConsolidado = clientesConsolidados.map((c) => ({
        NIT: c.clienteNit,
        Cliente: c.clienteNombre,
        Facturas: c.facturasCount,
        Limite_Deuda: c.limiteDeuda ?? 0,
        Porcentaje_Cumplido: c.porcentajeCumplido ?? 0,
        Bloqueo_Cartera: c.bloqueoCartera ? "SI" : "NO",
        Valor_Original: c.valorOriginal,
        Efecto_Notas: c.efectoNotas,
        Abonos_Corte: c.abonosCorte,
        Mora_Pendiente: c.moraPendiente,
        Saldo_Corte: c.saldoTotal,
        Por_Vencer: c.porVencer,
        "1_a_30_Dias": c.d1_30,
        "31_a_60_Dias": c.d31_60,
        "61_a_90_Dias": c.d61_90,
        "91_a_180_Dias": c.d91_180,
        Mas_180_Dias: c.mas180,
        Max_Dias_Mora: c.maxDiasMora,
      }));

      const filasDesgloseFacturas = facturasFiltradas.map((f) => ({
        Documento: f.documento,
        NIT_Cliente: f.clienteNit,
        Cliente: f.clienteNombre,
        Fecha_Emision: f.fechaEmision,
        Fecha_Vencimiento: f.fechaVencimiento,
        Valor_Original: f.valorOriginal,
        Efecto_Notas: f.efectoNotas,
        Abonos_Corte: f.abonosCorte,
        Mora_Pendiente: f.moraPendiente,
        Saldo_Corte: f.totalAdeudado,
        Dias_Mora: f.diasMora,
        Tramo_Vencimiento: etiquetaTramo(f.tramo),
        Estado_Cobro: f.estadoCobro,
      }));

      const archivoBase = `saldos_cartera_${modoVista.toLowerCase()}_${
        fechaCorte || "corte"
      }`;

      try {
        const XLSX = await import("xlsx");
        const wb = XLSX.utils.book_new();

        if (!mostrarFacturas) {
          const wsConsolidado = XLSX.utils.json_to_sheet(
            filasConsolidado.length > 0
              ? filasConsolidado
              : [{ Sin_Datos: "No hay registros consolidados" }]
          );
          XLSX.utils.book_append_sheet(wb, wsConsolidado, "Consolidado Cliente");
        } else {
          const wsFacturas = XLSX.utils.json_to_sheet(
            filasDesgloseFacturas.length > 0
              ? filasDesgloseFacturas
              : [{ Sin_Datos: "No hay facturas en el desglose" }]
          );
          XLSX.utils.book_append_sheet(wb, wsFacturas, "Vencimiento Facturas");
        }

        XLSX.writeFile(wb, `${archivoBase}.xlsx`);
      } catch {
        const descargarCsv = (
          nombreArchivo: string,
          filas: Record<string, string | number>[]
        ) => {
          const headers =
            filas.length > 0 ? Object.keys(filas[0]) : ["Sin_Datos"];
          const lines = [
            headers.join(";"),
            ...filas.map((row) =>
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
          a.download = nombreArchivo;
          a.click();
          URL.revokeObjectURL(url);
        };

        if (!mostrarFacturas) {
          descargarCsv(`${archivoBase}_consolidado.csv`, filasConsolidado);
        } else {
          descargarCsv(`${archivoBase}.csv`, filasDesgloseFacturas);
        }
      }
    } finally {
      setExportando(false);
    }
  };

  if (cargandoContexto) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-500 text-sm">
        Cargando TX Saldos por Cliente y Consolidados...
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-5 space-y-4 text-xs">
      {/* ENCABEZADO CON SELECTORES DE EMPRESA Y SUCURSAL */}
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
            <div className="p-2.5 rounded-xl bg-indigo-600 text-white shadow-sm shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-extrabold text-zinc-900 dark:text-zinc-100 leading-tight whitespace-nowrap">
                1. Saldos por Cliente y Consolidados
              </h1>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Saldos adeudados a fecha de corte, límite de deuda, % cumplido y control de bloqueo.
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

      {/* FILA ÚNICA DE FILTROS, FECHA DE CORTE Y EXPORTAR EXCEL */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 rounded-2xl shadow-sm">
        <div className="flex flex-wrap xl:flex-nowrap items-end justify-between gap-2">
          <div className="flex flex-wrap xl:flex-nowrap items-end gap-2 flex-1 min-w-0">
            <div className="shrink-0">
              <label className="block text-[10px] font-semibold text-zinc-500 mb-0.5">
                Fecha de Corte *
              </label>
              <div className="relative">
                <Calendar className="w-3 h-3 text-zinc-400 left-2 top-1/2 -translate-y-1/2 absolute pointer-events-none" />
                <input
                  type="date"
                  aria-label="Fecha de Corte"
                  value={fechaCorte}
                  onChange={(e) => {
                    const val = e.target.value;
                    setFechaCorte(val);
                    if (empresaId && val) {
                      ejecutarConsultaSaldos(empresaId, sucursalId, val);
                    }
                  }}
                  className="w-[146px] pl-6 pr-2 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-mono font-bold text-[11px]"
                />
              </div>
            </div>

            <div className="shrink-0">
              <label className="block text-[10px] font-semibold text-zinc-500 mb-0.5">
                Tramo de Vencimiento
              </label>
              <select
                aria-label="Tramo de Vencimiento"
                value={tramoFiltro}
                onChange={(e) => setTramoFiltro(e.target.value as FiltroTramo)}
                className="px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-semibold text-xs cursor-pointer"
              >
                <option value="TODOS" className="dark:bg-zinc-900">
                  Todos los tramos
                </option>
                <option value="POR_VENCER" className="dark:bg-zinc-900">
                  Por vencer
                </option>
                <option value="1_30" className="dark:bg-zinc-900">
                  1 - 30 días
                </option>
                <option value="31_60" className="dark:bg-zinc-900">
                  31 - 60 días
                </option>
                <option value="61_90" className="dark:bg-zinc-900">
                  61 - 90 días
                </option>
                <option value="91_180" className="dark:bg-zinc-900">
                  91 - 180 días
                </option>
                <option value="MAS_180" className="dark:bg-zinc-900">
                  &gt; 180 días
                </option>
              </select>
            </div>

            <div className="flex-1 min-w-[180px]">
              <label className="block text-[10px] font-semibold text-zinc-500 mb-0.5">
                Cliente / Proveedor
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-400 left-2.5 top-1/2 -translate-y-1/2 absolute pointer-events-none" />
                <input
                  type="text"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar por NIT o nombre..."
                  aria-label="Buscar cliente o proveedor por NIT o nombre"
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 font-semibold text-xs"
                />
              </div>
            </div>

            <div className="shrink-0">
              <label className="block text-[10px] font-semibold text-zinc-500 mb-0.5">
                Saldo Mín. ($)
              </label>
              <input
                type="number"
                step="any"
                aria-label="Saldo Mínimo"
                value={saldoMinimo}
                onChange={(e) => setSaldoMinimo(e.target.value)}
                placeholder="0"
                className={`w-[105px] px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-mono text-right text-xs ${SIN_FLECHAS_NUM}`}
              />
            </div>

            <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer whitespace-nowrap shrink-0 pb-1.5">
              <input
                type="checkbox"
                checked={soloConSaldo}
                onChange={(e) => setSoloConSaldo(e.target.checked)}
                className="rounded cursor-pointer"
              />
              <span>Solo saldo &gt; 0</span>
            </label>
          </div>

          <button
            type="button"
            onClick={handleExportarExcel}
            disabled={!mounted || exportando}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exportando ? "Exportando..." : "Exportar Excel"}</span>
          </button>
        </div>
      </div>

      {/* RESUMEN CONSOLIDADO A FECHA DE CORTE */}
      <div className="grid grid-cols-2 md:grid-cols-5 lg:grid-cols-10 gap-2">
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-2.5 py-2 rounded-2xl">
          <div className="text-[9px] font-bold uppercase text-zinc-500 truncate">
            Saldo
          </div>
          <div className="text-xs font-extrabold font-mono text-indigo-600 mt-0.5 whitespace-nowrap">
            {formatoMoneda(consolidadoGeneral.saldoTotal)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-indigo-200 dark:border-indigo-800/60 px-2.5 py-2 rounded-2xl">
          <div className="text-[9px] font-bold uppercase text-indigo-700 dark:text-indigo-400 truncate">
            Límite Deuda
          </div>
          <div className="text-xs font-extrabold font-mono text-indigo-700 dark:text-indigo-300 mt-0.5 whitespace-nowrap">
            {formatoMoneda(consolidadoGeneral.limiteConsolidado)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-indigo-200 dark:border-indigo-800/60 px-2.5 py-2 rounded-2xl">
          <div className="text-[9px] font-bold uppercase text-indigo-700 dark:text-indigo-400 truncate">
            % Cumplido
          </div>
          <div className="text-xs font-extrabold font-mono text-indigo-700 dark:text-indigo-300 mt-0.5 whitespace-nowrap">
            {formatoPorcentaje(consolidadoGeneral.porcentajeCumplido)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-800/60 px-2.5 py-2 rounded-2xl">
          <div className="text-[9px] font-bold uppercase text-amber-700 dark:text-amber-400 truncate">
            Mora Pendiente
          </div>
          <div className="text-xs font-extrabold font-mono text-amber-700 dark:text-amber-300 mt-0.5 whitespace-nowrap">
            {formatoMoneda(consolidadoGeneral.moraPendiente)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-2.5 py-2 rounded-2xl">
          <div className="text-[9px] font-bold uppercase text-zinc-500 truncate">
            Por Vencer
          </div>
          <div className="text-xs font-extrabold font-mono text-emerald-700 mt-0.5 whitespace-nowrap">
            {formatoMoneda(consolidadoGeneral.porVencer)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-2.5 py-2 rounded-2xl">
          <div className="text-[9px] font-bold uppercase text-zinc-500 truncate">
            1 - 30 Días
          </div>
          <div className="text-xs font-extrabold font-mono text-amber-700 mt-0.5 whitespace-nowrap">
            {formatoMoneda(consolidadoGeneral.d1_30)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-2.5 py-2 rounded-2xl">
          <div className="text-[9px] font-bold uppercase text-zinc-500 truncate">
            31 - 60 Días
          </div>
          <div className="text-xs font-extrabold font-mono text-orange-700 mt-0.5 whitespace-nowrap">
            {formatoMoneda(consolidadoGeneral.d31_60)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-2.5 py-2 rounded-2xl">
          <div className="text-[9px] font-bold uppercase text-zinc-500 truncate">
            61 - 90 Días
          </div>
          <div className="text-xs font-extrabold font-mono text-red-600 mt-0.5 whitespace-nowrap">
            {formatoMoneda(consolidadoGeneral.d61_90)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-2.5 py-2 rounded-2xl">
          <div className="text-[9px] font-bold uppercase text-zinc-500 truncate">
            91 - 180 Días
          </div>
          <div className="text-xs font-extrabold font-mono text-red-700 mt-0.5 whitespace-nowrap">
            {formatoMoneda(consolidadoGeneral.d91_180)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-2.5 py-2 rounded-2xl">
          <div className="text-[9px] font-bold uppercase text-zinc-500 truncate">
            &gt; 180 Días
          </div>
          <div className="text-xs font-extrabold font-mono text-rose-800 mt-0.5 whitespace-nowrap">
            {formatoMoneda(consolidadoGeneral.mas180)}
          </div>
        </div>
      </div>

      {/* TABLA PRINCIPAL: CONSOLIDADO (CLICK PARA VER FACTURAS + CHECKBOX BLOQUEO) */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2 font-bold text-zinc-800 dark:text-zinc-200">
          <span>
            {!mostrarFacturas
              ? `Saldos Consolidados (${
                  cargandoSaldos ? "..." : clientesConsolidados.length
                })`
              : `Facturas del Tercero Seleccionado (${
                  cargandoSaldos ? "..." : facturasFiltradas.length
                })`}
          </span>

          <div className="flex items-center gap-2 shrink-0">
            {clienteFiltroKey && (
              <button
                type="button"
                onClick={() => {
                  setClienteFiltroKey("");
                  setModoVista("CONSOLIDADO");
                  setFacturaDetalle(null);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-bold cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Consolidado</span>
              </button>
            )}
            <span className="text-[11px] font-mono text-zinc-500">
              Corte: {fechaCorte || "—"}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          {!mostrarFacturas ? (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                  <th className="py-1.5 px-3">Tercero</th>
                  <th className="py-1.5 px-3 text-right">Límite Deuda</th>
                  <th className="py-1.5 px-3 text-right">% Cumplido</th>
                  <th className="py-1.5 px-3 text-right">Por Vencer</th>
                  <th className="py-1.5 px-3 text-right">1-30d</th>
                  <th className="py-1.5 px-3 text-right">31-60d</th>
                  <th className="py-1.5 px-3 text-right">61-90d</th>
                  <th className="py-1.5 px-3 text-right">91-180d</th>
                  <th className="py-1.5 px-3 text-right">&gt;180d</th>
                  <th className="py-1.5 px-3 text-right">Mora</th>
                  <th className="py-1.5 px-3 text-right">Saldo Corte</th>
                  <th className="py-1.5 px-3 text-center">Bloquear</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {clientesConsolidados.length === 0 ? (
                  <tr>
                    <td
                      colSpan={12}
                      className="py-6 px-3 text-center text-zinc-400"
                    >
                      {cargandoSaldos
                        ? "Consultando saldos a la fecha de corte..."
                        : "No hay saldos consolidados para los filtros seleccionados."}
                    </td>
                  </tr>
                ) : (
                  clientesConsolidados.map((c) => (
                    <tr
                      key={c.clienteKey}
                      onClick={() => {
                        setClienteFiltroKey(c.clienteKey);
                        setModoVista("FACTURAS");
                      }}
                      title="Clic en la fila para ver sus facturas"
                      className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30 cursor-pointer"
                    >
                      <td className="py-1.5 px-3 font-semibold">
                        <span className="font-mono text-zinc-500 mr-2">
                          {c.clienteNit || "S/N"}
                        </span>
                        <span>{c.clienteNombre}</span>
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono">
                        {c.limiteDeuda !== null
                          ? formatoMoneda(c.limiteDeuda)
                          : "—"}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono font-bold">
                        <span
                          className={
                            c.porcentajeCumplido !== null &&
                            c.porcentajeCumplido >= UMBRAL_ALERTA_PORCENTAJE
                              ? "text-red-600"
                              : "text-zinc-700 dark:text-zinc-300"
                          }
                        >
                          {formatoPorcentaje(c.porcentajeCumplido)}
                        </span>
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono">
                        {formatoMoneda(c.porVencer)}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono">
                        {formatoMoneda(c.d1_30)}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono">
                        {formatoMoneda(c.d31_60)}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono">
                        {formatoMoneda(c.d61_90)}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono">
                        {formatoMoneda(c.d91_180)}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono">
                        {formatoMoneda(c.mas180)}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono font-semibold text-amber-700 dark:text-amber-300">
                        {formatoMoneda(c.moraPendiente)}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono font-bold text-indigo-600">
                        {formatoMoneda(c.saldoTotal)}
                      </td>
                      <td
                        className="py-1.5 px-3 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={c.bloqueoCartera}
                          disabled={
                            !c.puedeBloquear ||
                            !c.terceroId ||
                            guardandoBloqueoId === c.terceroId
                          }
                          onChange={(e) =>
                            handleToggleBloqueoFila(c, e.target.checked)
                          }
                          title={
                            c.puedeBloquear
                              ? "Bloquear cliente por límite de cartera"
                              : "Disponible cuando la deuda esté cerca, igual o superior al límite"
                          }
                          aria-label={`Bloquear a ${c.clienteNombre}`}
                          className="rounded cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                  <th className="py-1.5 px-3">Factura</th>
                  <th className="py-1.5 px-3">Tercero</th>
                  <th className="py-1.5 px-3">Emisión</th>
                  <th className="py-1.5 px-3">Vencimiento</th>
                  <th className="py-1.5 px-3 text-right">Días Mora</th>
                  <th className="py-1.5 px-3">Tramo</th>
                  <th className="py-1.5 px-3 text-right">Mora</th>
                  <th className="py-1.5 px-3 text-right">Saldo Corte</th>
                  <th className="py-1.5 px-3 text-center">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {facturasFiltradas.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="py-6 px-3 text-center text-zinc-400"
                    >
                      {cargandoSaldos
                        ? "Consultando facturas a la fecha de corte..."
                        : "No hay facturas para el tercero seleccionado."}
                    </td>
                  </tr>
                ) : (
                  facturasFiltradas.map((f) => (
                    <tr
                      key={f.id}
                      className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30"
                    >
                      <td className="py-1.5 px-3 font-mono font-bold text-indigo-600 whitespace-nowrap">
                        {f.documento}
                      </td>
                      <td className="py-1.5 px-3 font-semibold">
                        {f.clienteNit ? `${f.clienteNit} — ` : ""}
                        {f.clienteNombre}
                      </td>
                      <td className="py-1.5 px-3 font-mono whitespace-nowrap">
                        {f.fechaEmision || "—"}
                      </td>
                      <td className="py-1.5 px-3 font-mono whitespace-nowrap">
                        {f.fechaVencimiento || "—"}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono font-bold">
                        {f.diasMora}
                      </td>
                      <td className="py-1.5 px-3 whitespace-nowrap">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                            f.diasMora > 0
                              ? "bg-red-50 text-red-700 border-red-200"
                              : "bg-emerald-50 text-emerald-700 border-emerald-200"
                          }`}
                        >
                          {etiquetaTramo(f.tramo)}
                        </span>
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap">
                        {formatoMoneda(f.moraPendiente)}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                        {formatoMoneda(f.totalAdeudado)}
                      </td>
                      <td className="py-1.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleVerDetalleFactura(f)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-indigo-200 text-indigo-700 hover:bg-indigo-50 font-bold cursor-pointer"
                        >
                          <FileText className="w-3 h-3" />
                          <span>Detalle</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* PANEL DE DETALLE ESPECÍFICO DE FACTURA */}
      {facturaDetalle && (
        <div className="bg-white dark:bg-zinc-900 border border-indigo-200 dark:border-indigo-800 p-4 rounded-2xl shadow-sm space-y-3">
          <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-2">
            <div className="font-bold text-zinc-800 dark:text-zinc-200">
              Detalle de Factura:{" "}
              <span className="font-mono text-indigo-600">
                {facturaDetalle.documento}
              </span>{" "}
              — {facturaDetalle.clienteNombre} (Mora:{" "}
              <span className="font-mono text-amber-700 dark:text-amber-300">
                {formatoMoneda(
                  (() => {
                    const k = obtenerClaveMoraFactura(
                      facturaDetalle,
                      moraPorFactura
                    );
                    return k ? moraPorFactura[k] : 0;
                  })()
                )}
              </span>{" "}
              · Saldo Corte:{" "}
              <span className="font-mono text-indigo-600">
                {formatoMoneda(
                  facturaDetalle.saldoCorte +
                    (() => {
                      const k = obtenerClaveMoraFactura(
                        facturaDetalle,
                        moraPorFactura
                      );
                      return k ? moraPorFactura[k] : 0;
                    })()
                )}
              </span>
              )
            </div>
            <button
              type="button"
              onClick={() => setFacturaDetalle(null)}
              className="text-[11px] font-bold text-zinc-500 hover:text-zinc-800 cursor-pointer"
            >
              Cerrar detalle
            </button>
          </div>

          {cargandoDetalle ? (
            <div className="text-zinc-400 py-3">
              Cargando detalle de factura, cobros y notas...
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]">
              <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-1">
                <div className="font-bold text-zinc-700 dark:text-zinc-200">
                  Ítems ({detalleData.items.length})
                </div>
                {detalleData.items.length === 0 ? (
                  <div className="text-zinc-400">Sin líneas registradas.</div>
                ) : (
                  detalleData.items.map((it, idx) => (
                    <div key={idx} className="flex justify-between gap-2">
                      <span className="truncate">
                        {String(it.cantidad ?? 1)} x{" "}
                        {String(it.nombre_item || it.codigo_ref || "Ítem")}
                      </span>
                      <span className="font-mono font-bold shrink-0">
                        {formatoMoneda(Number(it.total || 0))}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-1">
                <div className="font-bold text-zinc-700 dark:text-zinc-200">
                  Cobros / Recaudos ({detalleData.cobros.length})
                </div>
                {detalleData.cobros.length === 0 ? (
                  <div className="text-zinc-400">Sin cobros registrados.</div>
                ) : (
                  detalleData.cobros.map((cb, idx) => (
                    <div key={idx} className="flex justify-between gap-2">
                      <span className="truncate font-mono">
                        {String(cb.recibo_caja_num || "RC")} (
                        {String(cb.fecha_cobro || "").slice(0, 10)})
                      </span>
                      <span className="font-mono font-bold text-emerald-700 shrink-0">
                        {formatoMoneda(Number(cb.monto_abono || 0))}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-1">
                <div className="font-bold text-zinc-700 dark:text-zinc-200">
                  Notas Crédito / Débito ({detalleData.notas.length})
                </div>
                {detalleData.notas.length === 0 ? (
                  <div className="text-zinc-400">Sin notas asociadas.</div>
                ) : (
                  detalleData.notas.map((nt, idx) => (
                    <div key={idx} className="flex justify-between gap-2">
                      <span className="truncate font-mono">
                        {String(nt.tipo_nota || "NOTA")}{" "}
                        {String(nt.numero_nota || "")}
                      </span>
                      <span className="font-mono font-bold shrink-0">
                        {formatoMoneda(Number(nt.total_nota || 0))}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function SaldosPorClientePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-500 text-sm">
          Cargando TX Saldos por Cliente y Consolidados...
        </div>
      }
    >
      <SaldosPorClienteContenido />
    </Suspense>
  );
}