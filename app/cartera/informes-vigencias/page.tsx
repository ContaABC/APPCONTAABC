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
  BarChart3,
  Download,
  Search,
  Calendar,
  X,
} from "lucide-react";
import { consultarInformesPeriodoCartera } from "../actions";

interface EmpresaOption {
  id: number;
  nombre: string;
}

interface SucursalOption {
  id: number;
  empresa_id: number;
  nombre: string;
}

interface FilaMesFlujo {
  mes: string;
  ventasNetas: number;
  recaudosMes: number;
  pctRecaudo: number;
  diferencia: number;
}

interface FilaClienteRecaudo {
  clienteKey: string;
  clienteNit: string;
  clienteNombre: string;
  ventasNetas: number;
  recaudos: number;
  pctRecaudo: number;
}

interface FilaItemTop {
  key: string;
  codigo: string;
  nombre: string;
  unidades: number;
  totalVenta: number;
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

function InformesVigenciasCarteraContenido() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [mounted, setMounted] = useState(false);
  const [cargandoContexto, setCargandoContexto] = useState(true);
  const [cargandoDatos, setCargandoDatos] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [errorMensaje, setErrorMensaje] = useState<string>("");

  const [usuarioNombre, setUsuarioNombre] = useState("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState("OPERADOR");

  const [empresaId, setEmpresaId] = useState<string>("");
  const [sucursalId, setSucursalId] = useState<string>("");
  const [fechaDesde, setFechaDesde] = useState<string>("");
  const [fechaHasta, setFechaHasta] = useState<string>("");

  const [empresas, setEmpresas] = useState<EmpresaOption[]>([]);
  const [sucursales, setSucursales] = useState<SucursalOption[]>([]);

  const [todasFacturas, setTodasFacturas] = useState<
    Array<{
      id: string;
      sucursalId: number | null;
      fechaEmision: string;
      clienteKey: string;
      clienteNit: string;
      clienteNombre: string;
      valorOriginal: number;
      estadoFactura: string;
    }>
  >([]);
  const [todosCobros, setTodosCobros] = useState<
    Array<{
      id: string;
      facturaId: string;
      fechaCobro: string;
      montoAbono: number;
    }>
  >([]);
  const [todasNotas, setTodasNotas] = useState<
    Array<{
      id: string;
      facturaId: string;
      fechaEmision: string;
      tipoNota: string;
      totalNota: number;
    }>
  >([]);
  const [detalles, setDetalles] = useState<
    Array<{
      id: number;
      facturaId: string;
      codigoRef: string;
      nombreItem: string;
      cantidad: number;
      total: number;
    }>
  >([]);

  const [tipoInforme, setTipoInforme] = useState<
    "FLUJO_VENTAS" | "FLUJO_PAGOS" | "COMPARATIVO_VIGENCIAS" | "TOP_ITEMS"
  >("FLUJO_VENTAS");
  const [busquedaCliente, setBusquedaCliente] = useState<string>("");
  const [ordenTopItem, setOrdenTopItem] = useState<"VENTA" | "CANTIDAD">(
    "VENTA"
  );

  const [mesSeleccionadoVentas, setMesSeleccionadoVentas] = useState<string>("");
  const [clienteSeleccionadoPagos, setClienteSeleccionadoPagos] =
    useState<string>("");
  const [mesSeleccionadoPagos, setMesSeleccionadoPagos] = useState<string>("");
  const [itemSeleccionadoKey, setItemSeleccionadoKey] = useState<string>("");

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

    const nitParam = searchParams.get("clienteNit");
    const cliParam = searchParams.get("cliente");
    if (nitParam) setBusquedaCliente(nitParam);
    else if (cliParam) setBusquedaCliente(cliParam);
  }, [searchParams]);

  const cargarDatosServidor = useCallback(
    async (
      empStr: string,
      sucStr?: string,
      desdeStr?: string,
      hastaStr?: string
    ) => {
      if (!empStr) return;
      setCargandoDatos(true);
      setErrorMensaje("");
      try {
        const res = await consultarInformesPeriodoCartera({
          empresaId: Number(empStr),
          sucursalId: sucStr ? Number(sucStr) : null,
          fechaDesde: desdeStr || null,
          fechaHasta: hastaStr || null,
        });

        if (!res.success) {
          setErrorMensaje(res.error || "No se pudo consultar la información.");
          return;
        }

        setTodasFacturas(res.todasFacturasEmpresa);
        setTodosCobros(res.todosCobrosEmpresa);
        setTodasNotas(res.todasNotasEmpresa);
        setDetalles(res.detallesEmpresa);
      } finally {
        setCargandoDatos(false);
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

      const hoy = new Date();
      const hastaInicial = hoy.toISOString().slice(0, 10);
      const desdeInicial = `${hoy.getFullYear()}-01-01`;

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
      setCargandoContexto(false);

      if (empResuelta) {
        await cargarDatosServidor(
          String(empResuelta),
          String(sucResuelta),
          desdeInicial,
          hastaInicial
        );
      }
    }
    init();
  }, [router, searchParams, cargarDatosServidor]);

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
    setMesSeleccionadoVentas("");
    setClienteSeleccionadoPagos("");
    setMesSeleccionadoPagos("");
    setItemSeleccionadoKey("");
    if (typeof window !== "undefined") {
      window.localStorage.setItem("empresa_activa", val);
      window.localStorage.removeItem("sucursal_activa");
      const found = empresas.find((e) => String(e.id) === String(val));
      if (found) {
        window.localStorage.setItem("empresa_activa_nombre", found.nombre);
      }
    }
    if (val) {
      cargarDatosServidor(val, "", fechaDesde, fechaHasta);
    }
  };

  const handleSeleccionarSucursal = (val: string) => {
    setSucursalId(val);
    setMesSeleccionadoVentas("");
    setClienteSeleccionadoPagos("");
    setMesSeleccionadoPagos("");
    setItemSeleccionadoKey("");
    if (typeof window !== "undefined") {
      window.localStorage.setItem("sucursal_activa", val);
    }
    if (empresaId) {
      cargarDatosServidor(empresaId, val, fechaDesde, fechaHasta);
    }
  };

  const facturasPorClienteYSucursal = useMemo(() => {
    const q = busquedaCliente.trim().toLowerCase();
    const qDigits = busquedaCliente.replace(/[^0-9]/g, "");
    const sucNum =
      sucursalId && Number(sucursalId) > 0 ? Number(sucursalId) : null;

    return todasFacturas.filter((f) => {
      if (f.estadoFactura === "ANULADA") return false;
      if (sucNum && f.sucursalId !== sucNum) return false;
      if (q) {
        const matchNom = f.clienteNombre.toLowerCase().includes(q);
        const matchNit =
          f.clienteNit.toLowerCase().includes(q) ||
          (qDigits.length > 0 &&
            f.clienteNit.replace(/[^0-9]/g, "").includes(qDigits));
        if (!matchNom && !matchNit) return false;
      }
      return true;
    });
  }, [todasFacturas, sucursalId, busquedaCliente]);

  const mapaFacturasValidas = useMemo(() => {
    const m = new Map<string, (typeof facturasPorClienteYSucursal)[number]>();
    for (const f of facturasPorClienteYSucursal) m.set(f.id, f);
    return m;
  }, [facturasPorClienteYSucursal]);

  const facturasEnPeriodo = useMemo(() => {
    return facturasPorClienteYSucursal.filter((f) =>
      estaEnRango(f.fechaEmision, fechaDesde, fechaHasta)
    );
  }, [facturasPorClienteYSucursal, fechaDesde, fechaHasta]);

  const cobrosEnPeriodo = useMemo(() => {
    return todosCobros.filter(
      (c) =>
        mapaFacturasValidas.has(c.facturaId) &&
        estaEnRango(c.fechaCobro, fechaDesde, fechaHasta)
    );
  }, [todosCobros, mapaFacturasValidas, fechaDesde, fechaHasta]);

  const efectoNotasEnPeriodo = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const n of todasNotas) {
      if (!mapaFacturasValidas.has(n.facturaId)) continue;
      if (!estaEnRango(n.fechaEmision, fechaDesde, fechaHasta)) continue;
      const delta = n.tipoNota.includes("DEBIT") ? n.totalNota : -n.totalNota;
      mapa.set(n.facturaId, (mapa.get(n.facturaId) || 0) + delta);
    }
    return mapa;
  }, [todasNotas, mapaFacturasValidas, fechaDesde, fechaHasta]);

  const filasPorMes = useMemo<FilaMesFlujo[]>(() => {
    const mapa = new Map<string, { ventasNetas: number; recaudosMes: number }>();

    for (const f of facturasEnPeriodo) {
      const mes = f.fechaEmision.slice(0, 7);
      const cur = mapa.get(mes) || { ventasNetas: 0, recaudosMes: 0 };
      const notaDelta = efectoNotasEnPeriodo.get(f.id) || 0;
      cur.ventasNetas = Number(
        (cur.ventasNetas + f.valorOriginal + notaDelta).toFixed(2)
      );
      mapa.set(mes, cur);
    }

    for (const c of cobrosEnPeriodo) {
      const mes = c.fechaCobro.slice(0, 7);
      const cur = mapa.get(mes) || { ventasNetas: 0, recaudosMes: 0 };
      cur.recaudosMes = Number((cur.recaudosMes + c.montoAbono).toFixed(2));
      mapa.set(mes, cur);
    }

    return Array.from(mapa.entries())
      .map(([mes, val]) => {
        const pctRecaudo =
          val.ventasNetas > 0
            ? Number(((val.recaudosMes / val.ventasNetas) * 100).toFixed(1))
            : val.recaudosMes > 0
            ? 100
            : 0;
        return {
          mes,
          ventasNetas: val.ventasNetas,
          recaudosMes: val.recaudosMes,
          pctRecaudo,
          diferencia: Number((val.ventasNetas - val.recaudosMes).toFixed(2)),
        };
      })
      .sort((a, b) => a.mes.localeCompare(b.mes));
  }, [facturasEnPeriodo, cobrosEnPeriodo, efectoNotasEnPeriodo]);

  const detalleMesVentas = useMemo(() => {
    if (!mesSeleccionadoVentas) return [];
    return facturasEnPeriodo
      .filter((f) => f.fechaEmision.startsWith(mesSeleccionadoVentas))
      .map((f) => {
        const notaDelta = efectoNotasEnPeriodo.get(f.id) || 0;
        const valorNeto = Number((f.valorOriginal + notaDelta).toFixed(2));
        const abonosFac = cobrosEnPeriodo
          .filter((c) => c.facturaId === f.id)
          .reduce((acc, c) => acc + c.montoAbono, 0);
        return {
          id: f.id,
          fecha: f.fechaEmision,
          clienteNit: f.clienteNit,
          clienteNombre: f.clienteNombre,
          valorNeto,
          recaudado: Number(abonosFac.toFixed(2)),
        };
      })
      .sort((a, b) => b.valorNeto - a.valorNeto);
  }, [
    mesSeleccionadoVentas,
    facturasEnPeriodo,
    efectoNotasEnPeriodo,
    cobrosEnPeriodo,
  ]);

  const recaudosPorClienteOrdenado = useMemo<FilaClienteRecaudo[]>(() => {
    const mapa = new Map<string, FilaClienteRecaudo>();

    for (const f of facturasEnPeriodo) {
      const cur = mapa.get(f.clienteKey) || {
        clienteKey: f.clienteKey,
        clienteNit: f.clienteNit,
        clienteNombre: f.clienteNombre,
        ventasNetas: 0,
        recaudos: 0,
        pctRecaudo: 0,
      };
      const notaDelta = efectoNotasEnPeriodo.get(f.id) || 0;
      cur.ventasNetas = Number(
        (cur.ventasNetas + f.valorOriginal + notaDelta).toFixed(2)
      );
      mapa.set(f.clienteKey, cur);
    }

    for (const c of cobrosEnPeriodo) {
      const fac = mapaFacturasValidas.get(c.facturaId);
      if (!fac) continue;
      const cur = mapa.get(fac.clienteKey) || {
        clienteKey: fac.clienteKey,
        clienteNit: fac.clienteNit,
        clienteNombre: fac.clienteNombre,
        ventasNetas: 0,
        recaudos: 0,
        pctRecaudo: 0,
      };
      cur.recaudos = Number((cur.recaudos + c.montoAbono).toFixed(2));
      mapa.set(fac.clienteKey, cur);
    }

    return Array.from(mapa.values())
      .map((x) => ({
        ...x,
        pctRecaudo:
          x.ventasNetas > 0
            ? Number(((x.recaudos / x.ventasNetas) * 100).toFixed(1))
            : x.recaudos > 0
            ? 100
            : 0,
      }))
      .sort((a, b) => b.pctRecaudo - a.pctRecaudo || b.recaudos - a.recaudos);
  }, [
    facturasEnPeriodo,
    cobrosEnPeriodo,
    mapaFacturasValidas,
    efectoNotasEnPeriodo,
  ]);

  const detalleClientePagos = useMemo(() => {
    if (!clienteSeleccionadoPagos) return null;
    const cli = recaudosPorClienteOrdenado.find(
      (c) => c.clienteKey === clienteSeleccionadoPagos
    );
    const cobrosCli = cobrosEnPeriodo
      .filter((c) => {
        const fac = mapaFacturasValidas.get(c.facturaId);
        return fac?.clienteKey === clienteSeleccionadoPagos;
      })
      .map((c) => {
        const fac = mapaFacturasValidas.get(c.facturaId)!;
        return {
          id: c.id,
          fechaCobro: c.fechaCobro,
          facturaId: c.facturaId,
          clienteNombre: fac.clienteNombre,
          montoAbono: c.montoAbono,
        };
      })
      .sort((a, b) => b.fechaCobro.localeCompare(a.fechaCobro));

    return {
      clienteNombre: cli?.clienteNombre || clienteSeleccionadoPagos,
      clienteNit: cli?.clienteNit || "",
      cobros: cobrosCli,
    };
  }, [
    clienteSeleccionadoPagos,
    recaudosPorClienteOrdenado,
    cobrosEnPeriodo,
    mapaFacturasValidas,
  ]);

  const detalleMesPagos = useMemo(() => {
    if (!mesSeleccionadoPagos) return [];
    return cobrosEnPeriodo
      .filter((c) => c.fechaCobro.startsWith(mesSeleccionadoPagos))
      .map((c) => {
        const fac = mapaFacturasValidas.get(c.facturaId);
        return {
          id: c.id,
          fechaCobro: c.fechaCobro,
          clienteNit: fac?.clienteNit || "",
          clienteNombre: fac?.clienteNombre || "CLIENTE",
          montoAbono: c.montoAbono,
        };
      })
      .sort((a, b) => b.montoAbono - a.montoAbono);
  }, [mesSeleccionadoPagos, cobrosEnPeriodo, mapaFacturasValidas]);

  const comparativoVigencias = useMemo(() => {
    const anioActual = fechaHasta
      ? Number(fechaHasta.slice(0, 4))
      : new Date().getFullYear();
    const anioAnterior = anioActual - 1;

    const mmddDesde = fechaDesde ? fechaDesde.slice(5) : "01-01";
    const mmddHasta = fechaHasta ? fechaHasta.slice(5) : "12-31";

    const calcVigencia = (anio: number) => {
      const desdeVig = `${anio}-${mmddDesde}`;
      const hastaVig = `${anio}-${mmddHasta}`;

      let ventas = 0;
      let recaudos = 0;
      const ventasCli = new Map<
        string,
        { key: string; nit: string; nombre: string; total: number }
      >();
      const recaudosCli = new Map<
        string,
        { key: string; nit: string; nombre: string; total: number }
      >();

      for (const f of facturasPorClienteYSucursal) {
        if (estaEnRango(f.fechaEmision, desdeVig, hastaVig)) {
          const notaDelta = todasNotas
            .filter(
              (n) =>
                n.facturaId === f.id &&
                estaEnRango(n.fechaEmision, desdeVig, hastaVig)
            )
            .reduce(
              (acc, n) =>
                acc + (n.tipoNota.includes("DEBIT") ? n.totalNota : -n.totalNota),
              0
            );
          const neto = Number((f.valorOriginal + notaDelta).toFixed(2));
          ventas += neto;

          const curV = ventasCli.get(f.clienteKey) || {
            key: f.clienteKey,
            nit: f.clienteNit,
            nombre: f.clienteNombre,
            total: 0,
          };
          curV.total = Number((curV.total + neto).toFixed(2));
          ventasCli.set(f.clienteKey, curV);
        }
      }

      for (const c of todosCobros) {
        const fac = mapaFacturasValidas.get(c.facturaId);
        if (fac && estaEnRango(c.fechaCobro, desdeVig, hastaVig)) {
          recaudos += c.montoAbono;

          const curR = recaudosCli.get(fac.clienteKey) || {
            key: fac.clienteKey,
            nit: fac.clienteNit,
            nombre: fac.clienteNombre,
            total: 0,
          };
          curR.total = Number((curR.total + c.montoAbono).toFixed(2));
          recaudosCli.set(fac.clienteKey, curR);
        }
      }

      return {
        anio: String(anio),
        rango: `${desdeVig} a ${hastaVig}`,
        ventas: Number(ventas.toFixed(2)),
        recaudos: Number(recaudos.toFixed(2)),
        saldo: Math.max(0, Number((ventas - recaudos).toFixed(2))),
        topVentasClientes: Array.from(ventasCli.values())
          .sort((a, b) => b.total - a.total)
          .slice(0, 10),
        topRecaudosClientes: Array.from(recaudosCli.values())
          .sort((a, b) => b.total - a.total)
          .slice(0, 10),
      };
    };

    return {
      actual: calcVigencia(anioActual),
      anterior: calcVigencia(anioAnterior),
    };
  }, [
    facturasPorClienteYSucursal,
    todosCobros,
    todasNotas,
    mapaFacturasValidas,
    fechaDesde,
    fechaHasta,
  ]);

  const topItems = useMemo<FilaItemTop[]>(() => {
    const idsEnPeriodo = new Set(facturasEnPeriodo.map((f) => f.id));
    const mapa = new Map<string, FilaItemTop>();

    for (const d of detalles) {
      if (!idsEnPeriodo.has(d.facturaId)) continue;
      const key = `${d.codigoRef || ""}::${d.nombreItem.toUpperCase()}`;
      const cur = mapa.get(key) || {
        key,
        codigo: d.codigoRef || "—",
        nombre: d.nombreItem || "ÍTEM",
        unidades: 0,
        totalVenta: 0,
      };
      cur.unidades = Number((cur.unidades + d.cantidad).toFixed(2));
      cur.totalVenta = Number((cur.totalVenta + d.total).toFixed(2));
      mapa.set(key, cur);
    }

    return Array.from(mapa.values()).sort((a, b) =>
      ordenTopItem === "VENTA"
        ? b.totalVenta - a.totalVenta
        : b.unidades - a.unidades
    );
  }, [facturasEnPeriodo, detalles, ordenTopItem]);

  const compradoresItemSeleccionado = useMemo(() => {
    if (!itemSeleccionadoKey) return null;
    const itemObj = topItems.find((i) => i.key === itemSeleccionadoKey);
    const idsEnPeriodo = new Set(facturasEnPeriodo.map((f) => f.id));

    const mapaClientes = new Map<
      string,
      { key: string; nit: string; nombre: string; unidades: number; compra: number }
    >();

    for (const d of detalles) {
      if (!idsEnPeriodo.has(d.facturaId)) continue;
      const key = `${d.codigoRef || ""}::${d.nombreItem.toUpperCase()}`;
      if (key !== itemSeleccionadoKey) continue;

      const fac = mapaFacturasValidas.get(d.facturaId);
      if (!fac) continue;

      const cur = mapaClientes.get(fac.clienteKey) || {
        key: fac.clienteKey,
        nit: fac.clienteNit,
        nombre: fac.clienteNombre,
        unidades: 0,
        compra: 0,
      };
      cur.unidades = Number((cur.unidades + d.cantidad).toFixed(2));
      cur.compra = Number((cur.compra + d.total).toFixed(2));
      mapaClientes.set(fac.clienteKey, cur);
    }

    return {
      nombreItem: itemObj?.nombre || itemSeleccionadoKey,
      codigoItem: itemObj?.codigo || "",
      clientes: Array.from(mapaClientes.values()).sort((a, b) =>
        ordenTopItem === "VENTA"
          ? b.compra - a.compra
          : b.unidades - a.unidades
      ),
    };
  }, [
    itemSeleccionadoKey,
    topItems,
    facturasEnPeriodo,
    detalles,
    mapaFacturasValidas,
    ordenTopItem,
  ]);

  const totalesPeriodo = useMemo(() => {
    return filasPorMes.reduce(
      (acc, r) => {
        acc.ventas += r.ventasNetas;
        acc.recaudos += r.recaudosMes;
        return acc;
      },
      { ventas: 0, recaudos: 0 }
    );
  }, [filasPorMes]);

  const handleExportarExcel = async () => {
    if (!mounted || exportando) return;
    setExportando(true);
    try {
      const hojaMeses = filasPorMes.map((m) => ({
        Mes: m.mes,
        Ventas_Netas: m.ventasNetas,
        Recaudos_Mes: m.recaudosMes,
        Pct_Recaudo: m.pctRecaudo,
        Diferencia: m.diferencia,
      }));

      const hojaClientes = recaudosPorClienteOrdenado.map((c) => ({
        NIT: c.clienteNit,
        Cliente: c.clienteNombre,
        Ventas_Netas: c.ventasNetas,
        Recaudos: c.recaudos,
        Pct_Recaudo: c.pctRecaudo,
      }));

      const hojaItems = topItems.map((it) => ({
        Codigo: it.codigo,
        Articulo_Item: it.nombre,
        Unidades_Vendidas: it.unidades,
        Total_Venta: it.totalVenta,
      }));

      let hojaDetalleActivo: Array<Record<string, any>> = [];
      let nombreHojaDetalle = "Detalle Consulta";

      if (tipoInforme === "FLUJO_VENTAS") {
        if (mesSeleccionadoVentas) {
          nombreHojaDetalle = `Ventas_${mesSeleccionadoVentas}`;
          hojaDetalleActivo = detalleMesVentas.map((r) => ({
            Fecha: r.fecha,
            NIT: r.clienteNit,
            Cliente: r.clienteNombre,
            Valor_Neto: r.valorNeto,
            Recaudado: r.recaudado,
          }));
        } else {
          nombreHojaDetalle = "Detalle_Ventas_Periodo";
          hojaDetalleActivo = facturasEnPeriodo.map((f) => {
            const notaDelta = efectoNotasEnPeriodo.get(f.id) || 0;
            const valorNeto = Number((f.valorOriginal + notaDelta).toFixed(2));
            const recaudado = Number(
              cobrosEnPeriodo
                .filter((c) => c.facturaId === f.id)
                .reduce((acc, c) => acc + c.montoAbono, 0)
                .toFixed(2)
            );
            return {
              Fecha: f.fechaEmision,
              NIT: f.clienteNit,
              Cliente: f.clienteNombre,
              Valor_Neto: valorNeto,
              Recaudado: recaudado,
            };
          });
        }
      } else if (tipoInforme === "FLUJO_PAGOS") {
        if (clienteSeleccionadoPagos && detalleClientePagos) {
          nombreHojaDetalle = "Detalle_Pagos_Cliente";
          hojaDetalleActivo = detalleClientePagos.cobros.map((cb) => ({
            Fecha_Pago: cb.fechaCobro,
            NIT: detalleClientePagos.clienteNit,
            Cliente: detalleClientePagos.clienteNombre,
            Monto_Recaudado: cb.montoAbono,
          }));
        } else if (mesSeleccionadoPagos) {
          nombreHojaDetalle = `Pagos_${mesSeleccionadoPagos}`;
          hojaDetalleActivo = detalleMesPagos.map((cb) => ({
            Fecha_Pago: cb.fechaCobro,
            NIT: cb.clienteNit,
            Cliente: cb.clienteNombre,
            Monto_Recaudado: cb.montoAbono,
          }));
        } else {
          nombreHojaDetalle = "Detalle_Pagos_Periodo";
          hojaDetalleActivo = cobrosEnPeriodo.map((cb) => {
            const fac = mapaFacturasValidas.get(cb.facturaId);
            return {
              Fecha_Pago: cb.fechaCobro,
              NIT: fac?.clienteNit || "",
              Cliente: fac?.clienteNombre || "CLIENTE",
              Monto_Recaudado: cb.montoAbono,
            };
          });
        }
      } else if (tipoInforme === "COMPARATIVO_VIGENCIAS") {
        nombreHojaDetalle = `Top_Cli_Vig_${comparativoVigencias.actual.anio}`;
        hojaDetalleActivo = comparativoVigencias.actual.topVentasClientes.map(
          (c) => {
            const recCli =
              comparativoVigencias.actual.topRecaudosClientes.find(
                (r) => r.key === c.key
              )?.total || 0;
            return {
              Vigencia: comparativoVigencias.actual.anio,
              NIT: c.nit,
              Cliente: c.nombre,
              Ventas: c.total,
              Recaudos: recCli,
            };
          }
        );
      } else if (tipoInforme === "TOP_ITEMS") {
        if (itemSeleccionadoKey && compradoresItemSeleccionado) {
          nombreHojaDetalle = "Compradores_Item";
          hojaDetalleActivo = compradoresItemSeleccionado.clientes.map(
            (cl) => ({
              Articulo_Item: compradoresItemSeleccionado.nombreItem,
              NIT: cl.nit,
              Cliente: cl.nombre,
              Unidades: cl.unidades,
              Total_Compra: cl.compra,
            })
          );
        } else {
          nombreHojaDetalle = "Detalle_Articulos_Periodo";
          hojaDetalleActivo = hojaItems;
        }
      }

      const archivoBase = `flujos_cartera_${fechaDesde || "inicio"}_${
        fechaHasta || "fin"
      }`;

      try {
        const XLSX = await import("xlsx");
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(
            hojaMeses.length > 0 ? hojaMeses : [{ Sin_Datos: "—" }]
          ),
          "Flujo Mensual"
        );
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(
            hojaClientes.length > 0 ? hojaClientes : [{ Sin_Datos: "—" }]
          ),
          "Recaudo por Cliente"
        );
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(
            hojaItems.length > 0 ? hojaItems : [{ Sin_Datos: "—" }]
          ),
          "Top Articulos"
        );
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(
            hojaDetalleActivo.length > 0
              ? hojaDetalleActivo
              : [{ Sin_Datos: "—" }]
          ),
          nombreHojaDetalle.slice(0, 31)
        );
        XLSX.writeFile(wb, `${archivoBase}.xlsx`);
      } catch {
        const filasCsv =
          hojaDetalleActivo.length > 0 ? hojaDetalleActivo : hojaMeses;
        const headers =
          filasCsv.length > 0 ? Object.keys(filasCsv[0]) : ["Sin_Datos"];
        const lines = [
          headers.join(";"),
          ...filasCsv.map((row) =>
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
        Cargando TX Informes y Flujos...
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-5 space-y-4 text-xs">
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
            <div className="p-2.5 rounded-xl bg-emerald-600 text-white shadow-sm shrink-0">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-extrabold text-zinc-900 dark:text-zinc-100 leading-tight whitespace-nowrap">
                2. Informes y Flujos por Vigencias
              </h1>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Flujo de ventas y recaudos por mes en el periodo, comparativo anual y top de artículos.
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

      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 rounded-2xl shadow-sm">
        <div className="flex flex-wrap xl:flex-nowrap items-end justify-between gap-2">
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-zinc-500 mb-0.5">
                Desde *
              </label>
              <div className="relative">
                <Calendar className="w-3 h-3 text-zinc-400 left-2 top-1/2 -translate-y-1/2 absolute pointer-events-none" />
                <input
                  type="date"
                  aria-label="Fecha Desde"
                  value={fechaDesde}
                  onChange={(e) => setFechaDesde(e.target.value)}
                  className="w-[146px] pl-6 pr-2 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-mono font-bold text-[11px]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-zinc-500 mb-0.5">
                Hasta *
              </label>
              <div className="relative">
                <Calendar className="w-3 h-3 text-zinc-400 left-2 top-1/2 -translate-y-1/2 absolute pointer-events-none" />
                <input
                  type="date"
                  aria-label="Fecha Hasta"
                  value={fechaHasta}
                  onChange={(e) => setFechaHasta(e.target.value)}
                  className="w-[146px] pl-6 pr-2 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-mono font-bold text-[11px]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setTipoInforme("FLUJO_VENTAS");
                  setClienteSeleccionadoPagos("");
                  setMesSeleccionadoPagos("");
                  setItemSeleccionadoKey("");
                }}
                className={`px-2.5 py-1.5 rounded-xl font-bold border cursor-pointer whitespace-nowrap ${
                  tipoInforme === "FLUJO_VENTAS"
                    ? "bg-indigo-600 text-white border-indigo-600"
                    : "bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700"
                }`}
              >
                Flujo de Ventas
              </button>

              <button
                type="button"
                onClick={() => {
                  setTipoInforme("FLUJO_PAGOS");
                  setMesSeleccionadoVentas("");
                  setItemSeleccionadoKey("");
                }}
                className={`px-2.5 py-1.5 rounded-xl font-bold border cursor-pointer whitespace-nowrap ${
                  tipoInforme === "FLUJO_PAGOS"
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : "bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700"
                }`}
              >
                Flujo de Pagos
              </button>

              <button
                type="button"
                onClick={() => {
                  setTipoInforme("COMPARATIVO_VIGENCIAS");
                  setMesSeleccionadoVentas("");
                  setClienteSeleccionadoPagos("");
                  setMesSeleccionadoPagos("");
                  setItemSeleccionadoKey("");
                }}
                className={`px-2.5 py-1.5 rounded-xl font-bold border cursor-pointer whitespace-nowrap ${
                  tipoInforme === "COMPARATIVO_VIGENCIAS"
                    ? "bg-amber-600 text-white border-amber-600"
                    : "bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700"
                }`}
              >
                Vigencia Actual vs. Anterior
              </button>

              <button
                type="button"
                onClick={() => {
                  setTipoInforme("TOP_ITEMS");
                  setMesSeleccionadoVentas("");
                  setClienteSeleccionadoPagos("");
                  setMesSeleccionadoPagos("");
                }}
                className={`px-2.5 py-1.5 rounded-xl font-bold border cursor-pointer whitespace-nowrap ${
                  tipoInforme === "TOP_ITEMS"
                    ? "bg-violet-600 text-white border-violet-600"
                    : "bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700"
                }`}
              >
                Artículos / Ítems Top
              </button>
            </div>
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

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-stretch">
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-3 py-2 rounded-2xl flex flex-col justify-center">
          <div className="text-[10px] font-bold uppercase text-zinc-500">
            Ventas Netas
          </div>
          <div className="text-xs font-extrabold font-mono text-indigo-600 mt-0.5">
            {cargandoDatos ? "..." : formatoMoneda(totalesPeriodo.ventas)}
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-3 py-2 rounded-2xl flex flex-col justify-center">
          <div className="text-[10px] font-bold uppercase text-zinc-500">
            Recaudos
          </div>
          <div className="text-xs font-extrabold font-mono text-emerald-700 mt-0.5">
            {cargandoDatos ? "..." : formatoMoneda(totalesPeriodo.recaudos)}
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-3 py-2 rounded-2xl flex flex-col justify-center">
          <div className="text-[10px] font-bold uppercase text-zinc-500">
            % Recaudo
          </div>
          <div className="text-xs font-extrabold font-mono text-zinc-800 dark:text-zinc-200 mt-0.5">
            {totalesPeriodo.ventas > 0
              ? `${(
                  (totalesPeriodo.recaudos / totalesPeriodo.ventas) *
                  100
                ).toFixed(1)}%`
              : "0.0%"}
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-3 py-2 rounded-2xl flex items-center">
          <div className="relative w-full">
            <Search className="w-3.5 h-3.5 text-zinc-500 left-2.5 top-1/2 -translate-y-1/2 absolute pointer-events-none" />
            <input
              type="text"
              value={busquedaCliente}
              onChange={(e) => setBusquedaCliente(e.target.value)}
              placeholder="Buscar cliente por NIT o nombre..."
              aria-label="Buscar cliente por NIT o nombre"
              className="w-full pl-8 pr-2.5 py-1 rounded-xl border border-zinc-300 dark:border-zinc-600 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 font-semibold text-xs"
            />
          </div>
        </div>
      </div>

      {tipoInforme === "FLUJO_VENTAS" && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between font-bold text-zinc-800 dark:text-zinc-200">
              <span>
                Flujo de Ventas por Mes ({cargandoDatos ? "..." : filasPorMes.length}{" "}
                meses — haz clic en un mes para ver su detalle)
              </span>
              <span className="text-[11px] font-mono text-zinc-500">
                Periodo: {fechaDesde || "—"} a {fechaHasta || "—"}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                    <th className="py-1.5 px-3">Mes</th>
                    <th className="py-1.5 px-3 text-right">Ventas Netas</th>
                    <th className="py-1.5 px-3 text-right">Recaudos del Mes</th>
                    <th className="py-1.5 px-3 text-right">Diferencia</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {filasPorMes.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="py-6 px-3 text-center text-zinc-400"
                      >
                        {cargandoDatos
                          ? "Consultando movimientos del periodo..."
                          : `No hay facturas ni recaudos entre ${
                              fechaDesde || "—"
                            } y ${fechaHasta || "—"}.`}
                      </td>
                    </tr>
                  ) : (
                    filasPorMes.map((m) => {
                      const activo = mesSeleccionadoVentas === m.mes;
                      return (
                        <tr
                          key={m.mes}
                          onClick={() =>
                            setMesSeleccionadoVentas(activo ? "" : m.mes)
                          }
                          className={`cursor-pointer transition ${
                            activo
                              ? "bg-indigo-50/80 dark:bg-indigo-950/40"
                              : "hover:bg-zinc-50 dark:hover:bg-zinc-800/30"
                          }`}
                        >
                          <td className="py-1.5 px-3 font-mono font-bold text-indigo-600">
                            {m.mes}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono font-bold">
                            {formatoMoneda(m.ventasNetas)}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono text-emerald-700">
                            {formatoMoneda(m.recaudosMes)}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono">
                            {formatoMoneda(m.diferencia)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {mesSeleccionadoVentas && (
            <div className="bg-white dark:bg-zinc-900 border border-indigo-200 dark:border-indigo-800 rounded-2xl shadow-sm overflow-hidden">
              <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between font-bold text-zinc-800 dark:text-zinc-200">
                <span>
                  Detalle de Ventas del Mes:{" "}
                  <span className="font-mono text-indigo-600">
                    {mesSeleccionadoVentas}
                  </span>{" "}
                  ({detalleMesVentas.length} facturas)
                </span>
                <button
                  type="button"
                  onClick={() => setMesSeleccionadoVentas("")}
                  className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cerrar</span>
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                      <th className="py-1.5 px-3">Fecha</th>
                      <th className="py-1.5 px-3">Cliente</th>
                      <th className="py-1.5 px-3 text-right">Valor Neto</th>
                      <th className="py-1.5 px-3 text-right">Recaudado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {detalleMesVentas.map((row) => (
                      <tr key={row.id}>
                        <td className="py-1.5 px-3 font-mono">{row.fecha}</td>
                        <td className="py-1.5 px-3 font-semibold">
                          {row.clienteNit ? `${row.clienteNit} — ` : ""}
                          {row.clienteNombre}
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono font-bold text-indigo-600">
                          {formatoMoneda(row.valorNeto)}
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono text-emerald-700">
                          {formatoMoneda(row.recaudado)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tipoInforme === "FLUJO_PAGOS" && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 font-bold text-zinc-800 dark:text-zinc-200">
              Flujo de Pagos / Recaudos por Cliente (Mayor a Menor % Recaudo — clic en cliente para ver detalle)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                    <th className="py-1.5 px-3">Cliente</th>
                    <th className="py-1.5 px-3 text-right">Ventas Periodo</th>
                    <th className="py-1.5 px-3 text-right">Recaudos Periodo</th>
                    <th className="py-1.5 px-3 text-right">% Recaudo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {recaudosPorClienteOrdenado.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="py-6 px-3 text-center text-zinc-400"
                      >
                        No hay recaudos en el periodo seleccionado.
                      </td>
                    </tr>
                  ) : (
                    recaudosPorClienteOrdenado.map((c) => {
                      const activo = clienteSeleccionadoPagos === c.clienteKey;
                      return (
                        <tr
                          key={c.clienteKey}
                          onClick={() => {
                            setMesSeleccionadoPagos("");
                            setClienteSeleccionadoPagos(
                              activo ? "" : c.clienteKey
                            );
                          }}
                          className={`cursor-pointer transition ${
                            activo
                              ? "bg-emerald-50/80 dark:bg-emerald-950/40"
                              : "hover:bg-zinc-50 dark:hover:bg-zinc-800/30"
                          }`}
                        >
                          <td className="py-1.5 px-3 font-semibold">
                            <span className="font-mono text-zinc-500 mr-2">
                              {c.clienteNit || "S/N"}
                            </span>
                            <span>{c.clienteNombre}</span>
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono">
                            {formatoMoneda(c.ventasNetas)}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono font-bold text-emerald-700">
                            {formatoMoneda(c.recaudos)}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono font-extrabold text-indigo-600">
                            {c.pctRecaudo.toFixed(1)}%
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 font-bold text-zinc-800 dark:text-zinc-200">
              Recaudos por Mes (clic en un mes para ver los recaudos del mes)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                    <th className="py-1.5 px-3">Mes</th>
                    <th className="py-1.5 px-3 text-right">Recaudos del Mes</th>
                    <th className="py-1.5 px-3 text-right">Ventas del Mes</th>
                    <th className="py-1.5 px-3 text-right">% Recaudo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {filasPorMes.map((m) => {
                    const activo = mesSeleccionadoPagos === m.mes;
                    return (
                      <tr
                        key={m.mes}
                        onClick={() => {
                          setClienteSeleccionadoPagos("");
                          setMesSeleccionadoPagos(activo ? "" : m.mes);
                        }}
                        className={`cursor-pointer transition ${
                          activo
                            ? "bg-emerald-50/80 dark:bg-emerald-950/40"
                            : "hover:bg-zinc-50 dark:hover:bg-zinc-800/30"
                        }`}
                      >
                        <td className="py-1.5 px-3 font-mono font-bold text-emerald-700">
                          {m.mes}
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono font-bold text-emerald-700">
                          {formatoMoneda(m.recaudosMes)}
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono">
                          {formatoMoneda(m.ventasNetas)}
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono font-bold">
                          {m.pctRecaudo.toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {detalleClientePagos && (
            <div className="bg-white dark:bg-zinc-900 border border-emerald-200 dark:border-emerald-800 rounded-2xl shadow-sm overflow-hidden">
              <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between font-bold text-zinc-800 dark:text-zinc-200">
                <span>
                  Recaudos del Cliente:{" "}
                  <span className="text-emerald-700">
                    {detalleClientePagos.clienteNit
                      ? `${detalleClientePagos.clienteNit} — `
                      : ""}
                    {detalleClientePagos.clienteNombre}
                  </span>{" "}
                  ({detalleClientePagos.cobros.length} pagos)
                </span>
                <button
                  type="button"
                  onClick={() => setClienteSeleccionadoPagos("")}
                  className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cerrar</span>
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                      <th className="py-1.5 px-3">Fecha Pago</th>
                      <th className="py-1.5 px-3">Cliente</th>
                      <th className="py-1.5 px-3 text-right">Monto Recaudado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {detalleClientePagos.cobros.length === 0 ? (
                      <tr>
                        <td
                          colSpan={3}
                          className="py-4 px-3 text-center text-zinc-400"
                        >
                          Sin pagos registrados en el periodo para este cliente.
                        </td>
                      </tr>
                    ) : (
                      detalleClientePagos.cobros.map((cb) => (
                        <tr key={cb.id}>
                          <td className="py-1.5 px-3 font-mono">
                            {cb.fechaCobro}
                          </td>
                          <td className="py-1.5 px-3 font-semibold">
                            {cb.clienteNombre}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono font-bold text-emerald-700">
                            {formatoMoneda(cb.montoAbono)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {mesSeleccionadoPagos && (
            <div className="bg-white dark:bg-zinc-900 border border-emerald-200 dark:border-emerald-800 rounded-2xl shadow-sm overflow-hidden">
              <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between font-bold text-zinc-800 dark:text-zinc-200">
                <span>
                  Recaudos del Mes:{" "}
                  <span className="font-mono text-emerald-700">
                    {mesSeleccionadoPagos}
                  </span>{" "}
                  ({detalleMesPagos.length} pagos)
                </span>
                <button
                  type="button"
                  onClick={() => setMesSeleccionadoPagos("")}
                  className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cerrar</span>
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                      <th className="py-1.5 px-3">Fecha Pago</th>
                      <th className="py-1.5 px-3">Cliente</th>
                      <th className="py-1.5 px-3 text-right">Monto Recaudado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {detalleMesPagos.map((cb) => (
                      <tr key={cb.id}>
                        <td className="py-1.5 px-3 font-mono">
                          {cb.fechaCobro}
                        </td>
                        <td className="py-1.5 px-3 font-semibold">
                          {cb.clienteNit ? `${cb.clienteNit} — ` : ""}
                          {cb.clienteNombre}
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono font-bold text-emerald-700">
                          {formatoMoneda(cb.montoAbono)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tipoInforme === "COMPARATIVO_VIGENCIAS" && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between font-bold text-zinc-800 dark:text-zinc-200">
              <span>
                Comparativo Vigencia Actual ({comparativoVigencias.actual.anio})
                vs. Vigencia Anterior ({comparativoVigencias.anterior.anio})
              </span>
              <span className="text-[11px] font-mono text-zinc-500">
                {comparativoVigencias.anterior.rango} vs{" "}
                {comparativoVigencias.actual.rango}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                    <th className="py-1.5 px-3">Rubro</th>
                    <th className="py-1.5 px-3 text-right">
                      Vigencia {comparativoVigencias.anterior.anio}
                    </th>
                    <th className="py-1.5 px-3 text-right">
                      Vigencia {comparativoVigencias.actual.anio}
                    </th>
                    <th className="py-1.5 px-3 text-right">Variación ($)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  <tr>
                    <td className="py-1.5 px-3 font-semibold">Ventas Netas</td>
                    <td className="py-1.5 px-3 text-right font-mono">
                      {formatoMoneda(comparativoVigencias.anterior.ventas)}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono font-bold text-indigo-600">
                      {formatoMoneda(comparativoVigencias.actual.ventas)}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono font-bold">
                      {formatoMoneda(
                        comparativoVigencias.actual.ventas -
                          comparativoVigencias.anterior.ventas
                      )}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-semibold">Recaudos</td>
                    <td className="py-1.5 px-3 text-right font-mono">
                      {formatoMoneda(comparativoVigencias.anterior.recaudos)}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono font-bold text-emerald-700">
                      {formatoMoneda(comparativoVigencias.actual.recaudos)}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono font-bold">
                      {formatoMoneda(
                        comparativoVigencias.actual.recaudos -
                          comparativoVigencias.anterior.recaudos
                      )}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-3 font-semibold">
                      Saldo Periodo
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono">
                      {formatoMoneda(comparativoVigencias.anterior.saldo)}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono font-bold">
                      {formatoMoneda(comparativoVigencias.actual.saldo)}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono font-bold">
                      {formatoMoneda(
                        comparativoVigencias.actual.saldo -
                          comparativoVigencias.anterior.saldo
                      )}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
              <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 font-bold text-zinc-800 dark:text-zinc-200">
                Clientes con Mayores Ventas — Vigencia{" "}
                {comparativoVigencias.actual.anio}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                      <th className="py-1.5 px-3">Cliente</th>
                      <th className="py-1.5 px-3 text-right">Ventas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {comparativoVigencias.actual.topVentasClientes.length ===
                    0 ? (
                      <tr>
                        <td
                          colSpan={2}
                          className="py-4 px-3 text-center text-zinc-400"
                        >
                          Sin ventas en vigencia {comparativoVigencias.actual.anio}.
                        </td>
                      </tr>
                    ) : (
                      comparativoVigencias.actual.topVentasClientes.map((c) => (
                        <tr key={c.key}>
                          <td className="py-1.5 px-3 font-semibold">
                            {c.nit ? `${c.nit} — ` : ""}
                            {c.nombre}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono font-bold text-indigo-600">
                            {formatoMoneda(c.total)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
              <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 font-bold text-zinc-800 dark:text-zinc-200">
                Clientes con Mayores Recaudos — Vigencia{" "}
                {comparativoVigencias.actual.anio}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                      <th className="py-1.5 px-3">Cliente</th>
                      <th className="py-1.5 px-3 text-right">Recaudos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {comparativoVigencias.actual.topRecaudosClientes.length ===
                    0 ? (
                      <tr>
                        <td
                          colSpan={2}
                          className="py-4 px-3 text-center text-zinc-400"
                        >
                          Sin recaudos en vigencia {comparativoVigencias.actual.anio}.
                        </td>
                      </tr>
                    ) : (
                      comparativoVigencias.actual.topRecaudosClientes.map(
                        (c) => (
                          <tr key={c.key}>
                            <td className="py-1.5 px-3 font-semibold">
                              {c.nit ? `${c.nit} — ` : ""}
                              {c.nombre}
                            </td>
                            <td className="py-1.5 px-3 text-right font-mono font-bold text-emerald-700">
                              {formatoMoneda(c.total)}
                            </td>
                          </tr>
                        )
                      )
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {tipoInforme === "TOP_ITEMS" && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2">
              <span className="font-bold text-zinc-800 dark:text-zinc-200">
                Artículos / Ítems en el Periodo ({topItems.length} — clic en un artículo para ver compradores)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOrdenTopItem("VENTA")}
                  className={`px-2.5 py-1 rounded-lg font-bold border cursor-pointer ${
                    ordenTopItem === "VENTA"
                      ? "bg-violet-600 text-white border-violet-600"
                      : "bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700"
                  }`}
                >
                  Mayor Venta ($)
                </button>
                <button
                  type="button"
                  onClick={() => setOrdenTopItem("CANTIDAD")}
                  className={`px-2.5 py-1 rounded-lg font-bold border cursor-pointer ${
                    ordenTopItem === "CANTIDAD"
                      ? "bg-violet-600 text-white border-violet-600"
                      : "bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700"
                  }`}
                >
                  Más Vendidos (Unid.)
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                    <th className="py-1.5 px-3">Código</th>
                    <th className="py-1.5 px-3">Artículo / Ítem</th>
                    <th className="py-1.5 px-3 text-right">Unidades</th>
                    <th className="py-1.5 px-3 text-right">Total Venta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {topItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="py-6 px-3 text-center text-zinc-400"
                      >
                        No hay ítems registrados en facturas dentro del periodo{" "}
                        {fechaDesde || "—"} a {fechaHasta || "—"}.
                      </td>
                    </tr>
                  ) : (
                    topItems.map((it) => {
                      const activo = itemSeleccionadoKey === it.key;
                      return (
                        <tr
                          key={it.key}
                          onClick={() =>
                            setItemSeleccionadoKey(activo ? "" : it.key)
                          }
                          className={`cursor-pointer transition ${
                            activo
                              ? "bg-violet-50/80 dark:bg-violet-950/40"
                              : "hover:bg-zinc-50 dark:hover:bg-zinc-800/30"
                          }`}
                        >
                          <td className="py-1.5 px-3 font-mono font-bold text-violet-600">
                            {it.codigo}
                          </td>
                          <td className="py-1.5 px-3 font-semibold">
                            {it.nombre}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono font-bold">
                            {it.unidades}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono font-bold text-indigo-600">
                            {formatoMoneda(it.totalVenta)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {compradoresItemSeleccionado && (
            <div className="bg-white dark:bg-zinc-900 border border-violet-200 dark:border-violet-800 rounded-2xl shadow-sm overflow-hidden">
              <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between font-bold text-zinc-800 dark:text-zinc-200">
                <span>
                  Clientes que más compraron:{" "}
                  <span className="text-violet-700">
                    {compradoresItemSeleccionado.codigoItem
                      ? `${compradoresItemSeleccionado.codigoItem} — `
                      : ""}
                    {compradoresItemSeleccionado.nombreItem}
                  </span>{" "}
                  ({compradoresItemSeleccionado.clientes.length} clientes)
                </span>
                <button
                  type="button"
                  onClick={() => setItemSeleccionadoKey("")}
                  className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cerrar</span>
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                      <th className="py-1.5 px-3">Cliente</th>
                      <th className="py-1.5 px-3 text-right">Unidades</th>
                      <th className="py-1.5 px-3 text-right">Total Compra</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {compradoresItemSeleccionado.clientes.length === 0 ? (
                      <tr>
                        <td
                          colSpan={3}
                          className="py-4 px-3 text-center text-zinc-400"
                        >
                          Sin compras registradas para este artículo en el periodo.
                        </td>
                      </tr>
                    ) : (
                      compradoresItemSeleccionado.clientes.map((cl) => (
                        <tr key={cl.key}>
                          <td className="py-1.5 px-3 font-semibold">
                            {cl.nit ? `${cl.nit} — ` : ""}
                            {cl.nombre}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono font-bold">
                            {cl.unidades}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono font-bold text-indigo-600">
                            {formatoMoneda(cl.compra)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function InformesVigenciasCarteraPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-500 text-sm">
          Cargando TX Informes y Flujos...
        </div>
      }
    >
      <InformesVigenciasCarteraContenido />
    </Suspense>
  );
}