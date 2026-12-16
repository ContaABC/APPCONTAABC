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
  ArrowUpRight,
  RotateCcw,
} from "lucide-react";
import {
  consultarSaldosYEdadCartera,
  obtenerDetalleFacturaCartera,
  type FacturaCarteraCorte,
  type TramoEdadCartera,
} from "../actions";

const SIN_FLECHAS_NUM =
  "[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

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

interface MoraFacturaRegistro {
  id: string | number;
  factura_emitida_id: string;
  transaccion_id?: number | null;
  fecha_desde?: string | null;
  fecha_hasta?: string | null;
  dias_mora?: number | null;
  tasa_anual?: number | null;
  valor_mora: number;
  iva_mora: number;
  valor_recaudado: number;
  estado: string;
}

interface FacturaEnriquecida extends FacturaCarteraCorte {
  saldoCapital: number;
  moraPendiente: number;
  totalExigible: number;
  saldoEfectivo: number;
}

interface ClienteConsolidado {
  clienteKey: string;
  clienteNit: string;
  clienteNombre: string;
  facturasCount: number;
  valorOriginal: number;
  efectoNotas: number;
  abonosCorte: number;
  saldoCapital: number;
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
  moras: MoraFacturaRegistro[];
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

function SaldosPorClienteContenido() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [mounted, setMounted] = useState(false);
  const [cargandoContexto, setCargandoContexto] = useState(true);
  const [cargandoSaldos, setCargandoSaldos] = useState(false);
  const [exportando, setExportando] = useState(false);

  const [usuarioNombre, setUsuarioNombre] = useState("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState("OPERADOR");

  const [empresaId, setEmpresaId] = useState<string>("");
  const [sucursalId, setSucursalId] = useState<string>("");
  const [fechaCorte, setFechaCorte] = useState<string>("");

  const [empresas, setEmpresas] = useState<EmpresaOption[]>([]);
  const [sucursales, setSucursales] = useState<SucursalOption[]>([]);
  const [facturasCorte, setFacturasCorte] = useState<FacturaCarteraCorte[]>([]);
  const [morasEmpresa, setMorasEmpresa] = useState<MoraFacturaRegistro[]>([]);

  // Filtros y vistas
  const [modoVista, setModoVista] = useState<"CONSOLIDADO" | "FACTURAS">(
    "CONSOLIDADO"
  );
  const [clienteFiltroKey, setClienteFiltroKey] = useState<string>("");
  const [busqueda, setBusqueda] = useState<string>("");
  const [tramoFiltro, setTramoFiltro] = useState<FiltroTramo>("TODOS");
  const [saldoMinimo, setSaldoMinimo] = useState<string>("");
  const [soloConSaldo, setSoloConSaldo] = useState<boolean>(true);
  const [incluirMoraEnSaldo, setIncluirMoraEnSaldo] = useState<boolean>(true);

  // Detalle específico de factura
  const [facturaDetalle, setFacturaDetalle] =
    useState<FacturaEnriquecida | null>(null);
  const [detalleData, setDetalleData] = useState<DetalleFacturaModalData>({
    items: [],
    cobros: [],
    notas: [],
    moras: [],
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
      setClienteFiltroKey(nitParam.replace(/[^0-9]/g, ""));
    } else if (cliParam) {
      setBusqueda(cliParam);
    }
  }, [searchParams]);

  const ejecutarConsultaSaldos = useCallback(
    async (empStr: string, sucStr: string, corteStr: string) => {
      if (!empStr) return;
      setCargandoSaldos(true);
      try {
        const empNum = Number(empStr);
        const [resSaldos, resMoras] = await Promise.all([
          consultarSaldosYEdadCartera({
            empresaId: empNum,
            sucursalId: sucStr ? Number(sucStr) : null,
            fechaCorte: corteStr || null,
          }),
          supabase
            .from("mora_facturas_emitidas")
            .select(
              "id, factura_emitida_id, transaccion_id, fecha_desde, fecha_hasta, dias_mora, tasa_anual, valor_mora, iva_mora, valor_recaudado, estado"
            )
            .eq("empresa_id", empNum),
        ]);

        if (resSaldos.success) {
          setFacturasCorte(resSaldos.facturas);
        } else {
          setFacturasCorte([]);
        }

        const morasValidas: MoraFacturaRegistro[] = (resMoras.data || [])
          .filter((m: any) => String(m.estado || "").toUpperCase() !== "ANULADA")
          .map((m: any) => ({
            id: m.id,
            factura_emitida_id: String(m.factura_emitida_id || ""),
            transaccion_id: m.transaccion_id ? Number(m.transaccion_id) : null,
            fecha_desde: m.fecha_desde ? String(m.fecha_desde).slice(0, 10) : null,
            fecha_hasta: m.fecha_hasta ? String(m.fecha_hasta).slice(0, 10) : null,
            dias_mora: m.dias_mora !== null && m.dias_mora !== undefined ? Number(m.dias_mora) : null,
            tasa_anual: m.tasa_anual !== null && m.tasa_anual !== undefined ? Number(m.tasa_anual) : null,
            valor_mora: Number(m.valor_mora || 0),
            iva_mora: Number(m.iva_mora || 0),
            valor_recaudado: Number(m.valor_recaudado || 0),
            estado: String(m.estado || "Causada"),
          }));

        setMorasEmpresa(morasValidas);
      } finally {
        setCargandoSaldos(false);
      }
    },
    []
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

      const { data: perfil } = await supabase
        .from("usuarios_perfiles")
        .select(
          "nombres, apellidos, email, tipo_usuario, empresa_activa, sucursal_activa"
        )
        .eq("id", uid)
        .maybeSingle();

      const nombreCompleto =
        [perfil?.nombres, perfil?.apellidos].filter(Boolean).join(" ").trim() ||
        perfil?.email ||
        emailRespaldo ||
        "USUARIO ACTIVO";
      setUsuarioNombre(nombreCompleto.toUpperCase());
      setTipoUsuario((perfil?.tipo_usuario || "OPERADOR").toUpperCase());

      const empParam = searchParams.get("empresaId");
      const sucParam = searchParams.get("sucursalId");
      const corteParam = searchParams.get("fechaCorte");

      const empResuelta =
        empParam ||
        perfil?.empresa_activa ||
        (typeof window !== "undefined"
          ? window.localStorage.getItem("empresa_activa")
          : null) ||
        "1";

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
        supabase.from("empresas").select("*").order("id", { ascending: true }),
        supabase.from("sucursales").select("*").order("id", { ascending: true }),
      ]);

      setEmpresas(
        (empList.data || []).map((e: any) => ({
          id: Number(e.id),
          nombre:
            String(e.razon_social || "").trim() ||
            String(e.nombre_comercial || "").trim() ||
            String(e.nombre || "").trim() ||
            `Empresa #${e.id}`,
        }))
      );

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
      setFechaCorte(corteResuelta);
      setCargandoContexto(false);

      await ejecutarConsultaSaldos(
        String(empResuelta),
        String(sucResuelta),
        corteResuelta
      );
    }
    init();
  }, [router, searchParams, ejecutarConsultaSaldos]);

  const empresaNombre = useMemo(() => {
    const found = empresas.find((e) => String(e.id) === String(empresaId));
    if (found) return found.nombre.toUpperCase();
    const localEmp =
      typeof window !== "undefined"
        ? window.localStorage.getItem("empresa_activa_nombre")
        : null;
    return (localEmp || "EMPRESA ACTIVA").toUpperCase();
  }, [empresas, empresaId]);

  const sucursalesEmpresa = useMemo(
    () =>
      sucursales.filter(
        (s) => !empresaId || String(s.empresa_id) === String(empresaId)
      ),
    [sucursales, empresaId]
  );

  const sucursalNombre = useMemo(() => {
    if (!sucursalId) return "TODAS LAS SUCURSALES";
    const found = sucursales.find((s) => String(s.id) === String(sucursalId));
    return found ? found.nombre.toUpperCase() : "SUCURSAL";
  }, [sucursales, sucursalId]);

  // Mapa de mora pendiente por factura_emitida_id (CxC mora)
  const moraPendientePorFactura = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const m of morasEmpresa) {
      if (!m.factura_emitida_id) continue;
      const totalMora = Number(m.valor_mora || 0) + Number(m.iva_mora || 0);
      const recaudado = Number(m.valor_recaudado || 0);
      const pendiente = Math.max(0, Number((totalMora - recaudado).toFixed(2)));
      mapa.set(
        m.factura_emitida_id,
        Number(((mapa.get(m.factura_emitida_id) || 0) + pendiente).toFixed(2))
      );
    }
    return mapa;
  }, [morasEmpresa]);

  const facturasEnriquecidas = useMemo<FacturaEnriquecida[]>(() => {
    return facturasCorte.map((f) => {
      const saldoCapital = Number(f.saldoCorte || 0);
      const moraPendiente = Number(
        (moraPendientePorFactura.get(f.id) || 0).toFixed(2)
      );
      const totalExigible = Number((saldoCapital + moraPendiente).toFixed(2));
      const saldoEfectivo = incluirMoraEnSaldo ? totalExigible : saldoCapital;

      return {
        ...f,
        saldoCapital,
        moraPendiente,
        totalExigible,
        saldoEfectivo,
      };
    });
  }, [facturasCorte, moraPendientePorFactura, incluirMoraEnSaldo]);

  const facturasFiltradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const qDigits = busqueda.replace(/[^0-9]/g, "");
    const minVal = saldoMinimo.trim() !== "" ? Number(saldoMinimo) : null;

    return facturasEnriquecidas.filter((f) => {
      if (soloConSaldo && f.saldoEfectivo <= 0) return false;
      if (clienteFiltroKey && f.clienteKey !== clienteFiltroKey) return false;
      if (tramoFiltro !== "TODOS" && f.tramo !== tramoFiltro) return false;
      if (
        minVal !== null &&
        Number.isFinite(minVal) &&
        f.saldoEfectivo < minVal
      ) {
        return false;
      }
      if (q) {
        const matchDoc = f.documento.toLowerCase().includes(q);
        const matchNom = f.clienteNombre.toLowerCase().includes(q);
        const matchNit =
          f.clienteNit.toLowerCase().includes(q) ||
          (qDigits.length > 0 &&
            f.clienteNit.replace(/[^0-9]/g, "").includes(qDigits));
        if (!matchDoc && !matchNom && !matchNit) return false;
      }
      return true;
    });
  }, [
    facturasEnriquecidas,
    soloConSaldo,
    clienteFiltroKey,
    tramoFiltro,
    saldoMinimo,
    busqueda,
  ]);

  const clientesConsolidados = useMemo<ClienteConsolidado[]>(() => {
    const mapa = new Map<string, ClienteConsolidado>();

    for (const f of facturasFiltradas) {
      let item = mapa.get(f.clienteKey);
      if (!item) {
        item = {
          clienteKey: f.clienteKey,
          clienteNit: f.clienteNit,
          clienteNombre: f.clienteNombre,
          facturasCount: 0,
          valorOriginal: 0,
          efectoNotas: 0,
          abonosCorte: 0,
          saldoCapital: 0,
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
        mapa.set(f.clienteKey, item);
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
      item.saldoCapital = Number(
        (item.saldoCapital + f.saldoCapital).toFixed(2)
      );
      item.moraPendiente = Number(
        (item.moraPendiente + f.moraPendiente).toFixed(2)
      );
      item.saldoTotal = Number(
        (item.saldoTotal + f.saldoEfectivo).toFixed(2)
      );
      if (f.diasMora > item.maxDiasMora) item.maxDiasMora = f.diasMora;

      switch (f.tramo) {
        case "POR_VENCER":
          item.porVencer += f.saldoEfectivo;
          break;
        case "1_30":
          item.d1_30 += f.saldoEfectivo;
          break;
        case "31_60":
          item.d31_60 += f.saldoEfectivo;
          break;
        case "61_90":
          item.d61_90 += f.saldoEfectivo;
          break;
        case "91_180":
          item.d91_180 += f.saldoEfectivo;
          break;
        case "MAS_180":
          item.mas180 += f.saldoEfectivo;
          break;
      }
    }

    return Array.from(mapa.values()).sort(
      (a, b) => b.saldoTotal - a.saldoTotal
    );
  }, [facturasFiltradas]);

  const consolidadoGeneral = useMemo(() => {
    return facturasFiltradas.reduce(
      (acc, f) => {
        acc.valorOriginal += f.valorOriginal;
        acc.efectoNotas += f.efectoNotas;
        acc.abonosCorte += f.abonosCorte;
        acc.saldoCapital += f.saldoCapital;
        acc.moraPendiente += f.moraPendiente;
        acc.saldoTotal += f.saldoEfectivo;
        switch (f.tramo) {
          case "POR_VENCER":
            acc.porVencer += f.saldoEfectivo;
            break;
          case "1_30":
            acc.d1_30 += f.saldoEfectivo;
            break;
          case "31_60":
            acc.d31_60 += f.saldoEfectivo;
            break;
          case "61_90":
            acc.d61_90 += f.saldoEfectivo;
            break;
          case "91_180":
            acc.d91_180 += f.saldoEfectivo;
            break;
          case "MAS_180":
            acc.mas180 += f.saldoEfectivo;
            break;
        }
        return acc;
      },
      {
        valorOriginal: 0,
        efectoNotas: 0,
        abonosCorte: 0,
        saldoCapital: 0,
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
  }, [facturasFiltradas]);

  const handleVerDetalleFactura = async (fac: FacturaEnriquecida) => {
    setFacturaDetalle(fac);
    setCargandoDetalle(true);
    try {
      const morasFac = morasEmpresa.filter(
        (m) => String(m.factura_emitida_id) === String(fac.id)
      );
      const res = await obtenerDetalleFacturaCartera(fac.id, empresaId);
      if (res.success) {
        setDetalleData({
          items: res.items || [],
          cobros: res.cobros || [],
          notas: res.notas || [],
          moras: morasFac,
        });
      } else {
        setDetalleData({
          items: [],
          cobros: [],
          notas: [],
          moras: morasFac,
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
        Valor_Original: c.valorOriginal,
        Efecto_Notas: c.efectoNotas,
        Abonos_Corte: c.abonosCorte,
        Saldo_Capital: c.saldoCapital,
        Mora_CxC_Pendiente: c.moraPendiente,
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
        Saldo_Capital: f.saldoCapital,
        Mora_CxC_Pendiente: f.moraPendiente,
        Saldo_Corte: f.saldoEfectivo,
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

        if (modoVista === "CONSOLIDADO") {
          const wsConsolidado = XLSX.utils.json_to_sheet(
            filasConsolidado.length > 0
              ? filasConsolidado
              : [{ Sin_Datos: "No hay registros consolidados" }]
          );
          const wsFacturas = XLSX.utils.json_to_sheet(
            filasDesgloseFacturas.length > 0
              ? filasDesgloseFacturas
              : [{ Sin_Datos: "No hay facturas en el desglose" }]
          );
          XLSX.utils.book_append_sheet(wb, wsConsolidado, "Consolidado Cliente");
          XLSX.utils.book_append_sheet(wb, wsFacturas, "Desglose Facturas");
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

        if (modoVista === "CONSOLIDADO") {
          descargarCsv(
            `${archivoBase}_consolidado.csv`,
            filasConsolidado
          );
          descargarCsv(
            `${archivoBase}_desglose_facturas.csv`,
            filasDesgloseFacturas
          );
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
            <div className="p-2.5 rounded-xl bg-indigo-600 text-white shadow-sm shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold text-zinc-900 dark:text-zinc-100 leading-tight">
                  1. Saldos por Cliente y Consolidados
                </h1>
                <span className="text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 px-2.5 py-0.5 rounded-full border border-indigo-200/80 dark:border-indigo-800 whitespace-nowrap">
                  TX-CRT-01
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Saldos adeudados a fecha de corte (capital + mora CxC), vencimiento por factura y exportación a Excel.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportarExcel}
            disabled={!mounted || exportando}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exportando ? "Exportando..." : "Exportar Excel"}</span>
          </button>

          <div className="flex items-center gap-2 bg-zinc-50 dark:bg-zinc-800/70 px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs whitespace-nowrap">
            <span className="inline-flex items-center gap-1.5 font-bold text-indigo-600 dark:text-indigo-400">
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              {empresaNombre}
            </span>
            <span className="text-zinc-300 dark:text-zinc-600">|</span>
            <span className="inline-flex items-center gap-1.5 font-medium text-zinc-600 dark:text-zinc-300">
              <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              {sucursalNombre}
            </span>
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

      {/* PARÁMETROS DE CORTE Y FILTROS */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-sm space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Empresa
            </label>
            <select
              value={empresaId}
              onChange={(e) => {
                const val = e.target.value;
                setEmpresaId(val);
                setSucursalId("");
                setClienteFiltroKey("");
                setFacturaDetalle(null);
                if (val) ejecutarConsultaSaldos(val, "", fechaCorte);
              }}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-bold cursor-pointer"
            >
              {empresas.map((emp) => (
                <option
                  key={emp.id}
                  value={emp.id}
                  className="dark:bg-zinc-900"
                >
                  {emp.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Sucursal
            </label>
            <select
              value={sucursalId}
              onChange={(e) => {
                const val = e.target.value;
                setSucursalId(val);
                ejecutarConsultaSaldos(empresaId, val, fechaCorte);
              }}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-semibold cursor-pointer"
            >
              <option value="" className="dark:bg-zinc-900">
                Todas las sucursales
              </option>
              {sucursalesEmpresa.map((s) => (
                <option key={s.id} value={s.id} className="dark:bg-zinc-900">
                  {s.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Fecha de Corte *
            </label>
            <div className="relative">
              <Calendar className="w-3.5 h-3.5 text-zinc-400 left-2.5 top-1/2 -translate-y-1/2 absolute pointer-events-none" />
              <input
                type="date"
                value={fechaCorte}
                onChange={(e) => {
                  const val = e.target.value;
                  setFechaCorte(val);
                  if (empresaId && val) {
                    ejecutarConsultaSaldos(empresaId, sucursalId, val);
                  }
                }}
                className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono font-bold"
              />
            </div>
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Tramo de Vencimiento
            </label>
            <select
              value={tramoFiltro}
              onChange={(e) => setTramoFiltro(e.target.value as FiltroTramo)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-semibold cursor-pointer"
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
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Buscar Cliente (NIT / Nombre) o Factura
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 left-3 top-1/2 -translate-y-1/2 absolute pointer-events-none" />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="NIT, nombre de cliente o número de factura..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-semibold"
              />
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Saldo Mínimo ($)
            </label>
            <input
              type="number"
              step="any"
              value={saldoMinimo}
              onChange={(e) => setSaldoMinimo(e.target.value)}
              placeholder="0"
              className={`w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono text-right ${SIN_FLECHAS_NUM}`}
            />
          </div>

          <div className="md:col-span-6 flex flex-wrap items-center justify-between gap-2 pb-1">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={soloConSaldo}
                  onChange={(e) => setSoloConSaldo(e.target.checked)}
                  className="rounded cursor-pointer"
                />
                <span>Solo saldo &gt; 0</span>
              </label>

              <label className="inline-flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={incluirMoraEnSaldo}
                  onChange={(e) => setIncluirMoraEnSaldo(e.target.checked)}
                  className="rounded cursor-pointer"
                />
                <span>Incluir mora en CxC</span>
              </label>
            </div>

            <div className="flex items-center gap-1.5">
              {clienteFiltroKey && (
                <button
                  type="button"
                  onClick={() => {
                    setClienteFiltroKey("");
                    setBusqueda("");
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 font-bold cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Quitar filtro cliente</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setModoVista("CONSOLIDADO")}
                className={`px-3 py-1 rounded-xl font-bold border cursor-pointer ${
                  modoVista === "CONSOLIDADO"
                    ? "bg-indigo-600 text-white border-indigo-600"
                    : "bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700"
                }`}
              >
                Consolidado Cliente
              </button>

              <button
                type="button"
                onClick={() => setModoVista("FACTURAS")}
                className={`px-3 py-1 rounded-xl font-bold border cursor-pointer ${
                  modoVista === "FACTURAS"
                    ? "bg-indigo-600 text-white border-indigo-600"
                    : "bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700"
                }`}
              >
                Vencimiento Facturas
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* RESUMEN CONSOLIDADO A FECHA DE CORTE */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2">
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 rounded-2xl">
          <div className="text-[10px] font-bold uppercase text-zinc-500">
            Saldo Consolidado
          </div>
          <div className="text-sm font-extrabold font-mono text-indigo-600 mt-0.5">
            {formatoMoneda(consolidadoGeneral.saldoTotal)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-800/60 p-3 rounded-2xl">
          <div className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400">
            Mora CxC Pend.
          </div>
          <div className="text-sm font-extrabold font-mono text-amber-700 dark:text-amber-300 mt-0.5">
            {formatoMoneda(consolidadoGeneral.moraPendiente)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 rounded-2xl">
          <div className="text-[10px] font-bold uppercase text-zinc-500">
            Por Vencer
          </div>
          <div className="text-sm font-extrabold font-mono text-emerald-700 mt-0.5">
            {formatoMoneda(consolidadoGeneral.porVencer)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 rounded-2xl">
          <div className="text-[10px] font-bold uppercase text-zinc-500">
            1 - 30 Días
          </div>
          <div className="text-sm font-extrabold font-mono text-amber-700 mt-0.5">
            {formatoMoneda(consolidadoGeneral.d1_30)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 rounded-2xl">
          <div className="text-[10px] font-bold uppercase text-zinc-500">
            31 - 60 Días
          </div>
          <div className="text-sm font-extrabold font-mono text-orange-700 mt-0.5">
            {formatoMoneda(consolidadoGeneral.d31_60)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 rounded-2xl">
          <div className="text-[10px] font-bold uppercase text-zinc-500">
            61 - 90 Días
          </div>
          <div className="text-sm font-extrabold font-mono text-red-600 mt-0.5">
            {formatoMoneda(consolidadoGeneral.d61_90)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 rounded-2xl">
          <div className="text-[10px] font-bold uppercase text-zinc-500">
            91 - 180 Días
          </div>
          <div className="text-sm font-extrabold font-mono text-red-700 mt-0.5">
            {formatoMoneda(consolidadoGeneral.d91_180)}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 rounded-2xl">
          <div className="text-[10px] font-bold uppercase text-zinc-500">
            &gt; 180 Días
          </div>
          <div className="text-sm font-extrabold font-mono text-rose-800 mt-0.5">
            {formatoMoneda(consolidadoGeneral.mas180)}
          </div>
        </div>
      </div>

      {/* TABLA PRINCIPAL */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between font-bold text-zinc-800 dark:text-zinc-200">
          <span>
            {modoVista === "CONSOLIDADO"
              ? `Saldos Adeudados por Cliente (${
                  cargandoSaldos ? "..." : clientesConsolidados.length
                })`
              : `Análisis de Vencimiento por Factura (${
                  cargandoSaldos ? "..." : facturasFiltradas.length
                })`}
          </span>
          <span className="text-[11px] font-mono text-zinc-500">
            Corte: {fechaCorte || "—"}
          </span>
        </div>

        <div className="overflow-x-auto">
          {modoVista === "CONSOLIDADO" ? (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                  <th className="py-1.5 px-3">Cliente</th>
                  <th className="py-1.5 px-3 text-right">Fact.</th>
                  <th className="py-1.5 px-3 text-right">Por Vencer</th>
                  <th className="py-1.5 px-3 text-right">1-30d</th>
                  <th className="py-1.5 px-3 text-right">31-60d</th>
                  <th className="py-1.5 px-3 text-right">61-90d</th>
                  <th className="py-1.5 px-3 text-right">91-180d</th>
                  <th className="py-1.5 px-3 text-right">&gt;180d</th>
                  <th className="py-1.5 px-3 text-right">Mora CxC</th>
                  <th className="py-1.5 px-3 text-right">Saldo Corte</th>
                  <th className="py-1.5 px-3 text-center">Facturas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {clientesConsolidados.length === 0 ? (
                  <tr>
                    <td
                      colSpan={11}
                      className="py-6 px-3 text-center text-zinc-400"
                    >
                      {cargandoSaldos
                        ? "Consultando saldos a la fecha de corte..."
                        : "No hay saldos de clientes para los filtros seleccionados."}
                    </td>
                  </tr>
                ) : (
                  clientesConsolidados.map((c) => (
                    <tr
                      key={c.clienteKey}
                      className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30"
                    >
                      <td className="py-1.5 px-3 font-semibold">
                        <span className="font-mono text-zinc-500 mr-2">
                          {c.clienteNit || "S/N"}
                        </span>
                        <span>{c.clienteNombre}</span>
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono">
                        {c.facturasCount}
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
                      <td className="py-1.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            setClienteFiltroKey(c.clienteKey);
                            setModoVista("FACTURAS");
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-indigo-200 text-indigo-700 hover:bg-indigo-50 font-bold cursor-pointer"
                        >
                          <span>Ver</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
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
                  <th className="py-1.5 px-3">Cliente</th>
                  <th className="py-1.5 px-3">Emisión</th>
                  <th className="py-1.5 px-3">Vencimiento</th>
                  <th className="py-1.5 px-3 text-right">Días Mora</th>
                  <th className="py-1.5 px-3">Tramo</th>
                  <th className="py-1.5 px-3 text-right">Capital</th>
                  <th className="py-1.5 px-3 text-right">Mora CxC</th>
                  <th className="py-1.5 px-3 text-right">Saldo Corte</th>
                  <th className="py-1.5 px-3 text-center">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {facturasFiltradas.length === 0 ? (
                  <tr>
                    <td
                      colSpan={10}
                      className="py-6 px-3 text-center text-zinc-400"
                    >
                      {cargandoSaldos
                        ? "Consultando facturas a la fecha de corte..."
                        : "No hay facturas para los filtros seleccionados."}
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
                      <td className="py-1.5 px-3 text-right font-mono whitespace-nowrap">
                        {formatoMoneda(f.saldoCapital)}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap">
                        {formatoMoneda(f.moraPendiente)}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                        {formatoMoneda(f.saldoEfectivo)}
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
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 dark:border-zinc-800 pb-2">
            <div className="font-bold text-zinc-800 dark:text-zinc-200">
              Detalle de Factura:{" "}
              <span className="font-mono text-indigo-600">
                {facturaDetalle.documento}
              </span>{" "}
              — {facturaDetalle.clienteNombre} · Capital:{" "}
              <span className="font-mono">
                {formatoMoneda(facturaDetalle.saldoCapital)}
              </span>{" "}
              · Mora CxC:{" "}
              <span className="font-mono text-amber-700 dark:text-amber-300">
                {formatoMoneda(facturaDetalle.moraPendiente)}
              </span>{" "}
              · Total Corte:{" "}
              <span className="font-mono text-indigo-600">
                {formatoMoneda(facturaDetalle.saldoEfectivo)}
              </span>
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
              Cargando detalle de factura, cobros, notas y mora CxC...
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-[11px]">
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

              <div className="border border-amber-200 dark:border-amber-800/70 rounded-xl p-3 space-y-1">
                <div className="font-bold text-amber-800 dark:text-amber-300">
                  Mora Causada CxC ({detalleData.moras.length})
                </div>
                {detalleData.moras.length === 0 ? (
                  <div className="text-zinc-400">Sin mora causada.</div>
                ) : (
                  detalleData.moras.map((m, idx) => {
                    const totalM =
                      Number(m.valor_mora || 0) + Number(m.iva_mora || 0);
                    const pendM = Math.max(
                      0,
                      Number((totalM - Number(m.valor_recaudado || 0)).toFixed(2))
                    );
                    return (
                      <div
                        key={String(m.id ?? idx)}
                        className="flex justify-between gap-2"
                      >
                        <span className="truncate font-mono">
                          {m.estado} ({m.fecha_desde || ""}..{m.fecha_hasta || ""})
                        </span>
                        <span className="font-mono font-bold text-amber-700 dark:text-amber-300 shrink-0">
                          {formatoMoneda(pendM)}
                        </span>
                      </div>
                    );
                  })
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