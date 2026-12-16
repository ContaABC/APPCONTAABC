"use client";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

import React, { Suspense, useEffect, useState, useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import {
  consultarBaseMoraCartera,
  obtenerParametrizacionClaseAction,
  causarMoraNiifAction,
} from "@/app/cartera/actions";
import {
  ArrowLeft,
  Building2,
  MapPin,
  UserCheck,
  Percent,
  Download,
  Calendar,
  Calculator,
  BookOpenCheck,
  RefreshCw,
} from "lucide-react";

const SIN_FLECHAS_NUM =
  "[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

type ModoCalculo = "POR_CLIENTE" | "CONSOLIDADO";
type TipoFechaMora = "EMISION" | "VENCIMIENTO";

interface EmpresaOption {
  id: number;
  nombre: string;
}

interface SucursalOption {
  id: number;
  empresa_id: number;
  nombre: string;
}

interface ClaseDocumentoOption {
  id: number;
  codigo?: string;
  nombre: string;
}

interface ParametrizacionClaseMora {
  debitoId: number | null;
  creditoId: number | null;
  ivaId: number | null;
  debitoLabel: string;
  creditoLabel: string;
  ivaLabel: string;
}

interface DetalleFacturaMora {
  facturaEmitidaId: string;
  sucursalId: number | null;
  clienteId?: number | null;
  clienteNit: string;
  clienteNombre: string;
  documento: string;
  fechaEmision: string;
  fechaVencimiento: string;
  fechaDesdeMora: string;
  fechaHastaMora: string;
  diasMora: number;
  baseSaldo: number;
  tasaUsada: number;
  valorMora: number;
  ivaMora: number;
  moraPreviaPendiente: number;
  valorTotal: number;
}

interface FilaMoraCalculada {
  id: string;
  clienteId?: number | null;
  clienteNit: string;
  clienteNombre: string;
  documento: string;
  fechaEmision: string;
  fechaVencimiento: string;
  fechaDesdeMora: string;
  diasMora: number;
  baseSaldo: number;
  tasaUsada: number;
  valorMora: number;
  ivaMora: number;
  moraPreviaPendiente: number;
  valorTotal: number;
  facturasIncluidas: number;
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

function toFechaIso(val?: string | null): string {
  if (!val) return "";
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const latam = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (latam) return `${latam[3]}-${latam[2]}-${latam[1]}`;
  return str.slice(0, 10);
}

function diferenciaDias(fechaInicioIso: string, fechaFinIso: string): number {
  const i = toFechaIso(fechaInicioIso);
  const f = toFechaIso(fechaFinIso);
  if (!i || !f) return 0;
  const d1 = new Date(`${i}T00:00:00Z`).getTime();
  const d2 = new Date(`${f}T00:00:00Z`).getTime();
  if (Number.isNaN(d1) || Number.isNaN(d2)) return 0;
  return Math.max(0, Math.floor((d2 - d1) / (1000 * 60 * 60 * 24)));
}

function formatoMoneda(val: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(Number(val || 0));
}

function CalculoMoraContenido() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [mounted, setMounted] = useState(false);
  const [cargandoContexto, setCargandoContexto] = useState(true);
  const [cargandoTasa, setCargandoTasa] = useState(false);
  const [procesandoCalculo, setProcesandoCalculo] = useState(false);
  const [causandoMora, setCausandoMora] = useState(false);
  const [exportando, setExportando] = useState(false);

  const [mensajeEstado, setMensajeEstado] = useState<{
    tipo: "ok" | "error" | "info";
    texto: string;
  } | null>(null);

  const [usuarioNombre, setUsuarioNombre] = useState("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState("OPERADOR");

  const [empresaId, setEmpresaId] = useState<string>("");
  const [sucursalId, setSucursalId] = useState<string>("");
  const [fechaProceso, setFechaProceso] = useState<string>("");

  const [empresas, setEmpresas] = useState<EmpresaOption[]>([]);
  const [sucursales, setSucursales] = useState<SucursalOption[]>([]);

  const [modoCalculo, setModoCalculo] = useState<ModoCalculo>("POR_CLIENTE");
  const [tasaMoraAnual, setTasaMoraAnual] = useState<string>("28.74");
  const [origenTasa, setOrigenTasa] = useState<string>("Referencia editable");

  const [tipoFechaMora, setTipoFechaMora] = useState<TipoFechaMora>("VENCIMIENTO");

  const [facturasRaw, setFacturasRaw] = useState<Array<Record<string, any>>>([]);
  const [notasRaw, setNotasRaw] = useState<Array<Record<string, any>>>([]);
  const [cobrosRaw, setCobrosRaw] = useState<Array<Record<string, any>>>([]);
  const [moraPreviaRaw, setMoraPreviaRaw] = useState<Array<Record<string, any>>>([]);

  const [detalleFacturasMora, setDetalleFacturasMora] = useState<
    DetalleFacturaMora[]
  >([]);
  const [filasCalculadas, setFilasCalculadas] = useState<FilaMoraCalculada[]>([]);

  const [habilitarCausacion, setHabilitarCausacion] = useState<boolean>(false);
  const [clasesDocumento, setClasesDocumento] = useState<ClaseDocumentoOption[]>([]);
  const [claseDocumentoId, setClaseDocumentoId] = useState<string>("");
  const [cargandoConceptos, setCargandoConceptos] = useState<boolean>(false);
  const [paramClase, setParamClase] = useState<ParametrizacionClaseMora>({
    debitoId: null,
    creditoId: null,
    ivaId: null,
    debitoLabel: "Sin parametrizar",
    creditoLabel: "Sin parametrizar",
    ivaLabel: "No aplica",
  });

  const obtenerTasaAutomatica = useCallback(async (fechaRef: string) => {
    setCargandoTasa(true);
    try {
      const resp = await fetch(
        `/api/tasas/mora-banrep?fecha=${encodeURIComponent(fechaRef || "")}`,
        { cache: "no-store" }
      ).catch(() => null);

      if (resp && resp.ok) {
        const json = await resp.json().catch(() => null);
        const tasaApi = Number(json?.tasa ?? json?.tasa_mora ?? json?.usura);
        if (Number.isFinite(tasaApi) && tasaApi > 0) {
          setTasaMoraAnual(String(tasaApi));
          setOrigenTasa(
            String(json?.fuente || "Banco de la República / SFC (automática)")
          );
          return;
        }
      }
      setOrigenTasa("Referencia editable (ajusta según vigencia)");
    } finally {
      setCargandoTasa(false);
    }
  }, []);

  const cargarDatosBaseEmpresa = useCallback(async (empStr: string) => {
    if (!empStr) return;
    const res = await consultarBaseMoraCartera({ empresaId: Number(empStr) });

    if (!res.success) {
      setMensajeEstado({
        tipo: "error",
        texto: `Error cargando base de cartera: ${res.error || "desconocido"}`,
      });
      return;
    }

    setFacturasRaw(res.facturas || []);
    setNotasRaw(res.notas || []);
    setCobrosRaw(res.cobros || []);
    setMoraPreviaRaw(res.moraCausadaPrevia || []);

    const listaClases: ClaseDocumentoOption[] = (res.clasesDocumento || []).map(
      (c: any) => ({
        id: Number(c.id),
        codigo: c.codigo ? String(c.codigo) : undefined,
        nombre:
          String(c.nombre || c.descripcion || c.nombre_clase || "").trim() ||
          `Clase #${c.id}`,
      })
    );
    setClasesDocumento(listaClases);
  }, []);

  const cargarConceptosPorClase = useCallback(
    async (empStr: string, claseStr: string) => {
      if (!empStr || !claseStr) {
        setParamClase({
          debitoId: null,
          creditoId: null,
          ivaId: null,
          debitoLabel: "Sin parametrizar",
          creditoLabel: "Sin parametrizar",
          ivaLabel: "No aplica",
        });
        return;
      }

      setCargandoConceptos(true);
      try {
        const res = await obtenerParametrizacionClaseAction({
          empresaId: Number(empStr),
          claseDocumentoId: Number(claseStr),
        });

        setParamClase({
          debitoId: res.debitoId,
          creditoId: res.creditoId,
          ivaId: res.ivaId,
          debitoLabel: res.debitoLabel,
          creditoLabel: res.creditoLabel,
          ivaLabel: res.ivaLabel,
        });
      } finally {
        setCargandoConceptos(false);
      }
    },
    []
  );

  useEffect(() => {
    setMounted(true);
    const hoy = new Date().toISOString().slice(0, 10);
    setFechaProceso(hoy);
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

      const fechaIni = new Date().toISOString().slice(0, 10);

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
      setFechaProceso(fechaIni);
      setCargandoContexto(false);

      if (empResuelta) {
        await Promise.all([
          cargarDatosBaseEmpresa(String(empResuelta)),
          obtenerTasaAutomatica(fechaIni),
        ]);
      }
    }
    init();
  }, [router, searchParams, cargarDatosBaseEmpresa, obtenerTasaAutomatica]);

  const empresaNombre = useMemo(() => {
    const found = empresas.find((e) => String(e.id) === String(empresaId));
    if (found) return found.nombre.toUpperCase();
    return "EMPRESA ACTIVA";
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

  const ejecutarCalculoMora = useCallback(async () => {
    setMensajeEstado(null);

    const tasaNum = Number(String(tasaMoraAnual).replace(",", "."));
    if (!Number.isFinite(tasaNum) || tasaNum < 0) {
      setMensajeEstado({
        tipo: "error",
        texto: "Ingresa una tasa de mora válida (0 o mayor).",
      });
      return;
    }

    setProcesandoCalculo(true);
    try {
      let baseFacturas = facturasRaw;
      let baseNotas = notasRaw;
      let baseCobros = cobrosRaw;
      let baseMoraPrevia = moraPreviaRaw;

      if (empresaId) {
        const fresh = await consultarBaseMoraCartera({
          empresaId: Number(empresaId),
        });
        if (fresh.success) {
          baseFacturas = fresh.facturas || [];
          baseNotas = fresh.notas || [];
          baseCobros = fresh.cobros || [];
          baseMoraPrevia = fresh.moraCausadaPrevia || [];
          setFacturasRaw(baseFacturas);
          setNotasRaw(baseNotas);
          setCobrosRaw(baseCobros);
          setMoraPreviaRaw(baseMoraPrevia);
        }
      }

      const sucNum =
        sucursalId && /^\d+$/.test(String(sucursalId).trim()) && Number(sucursalId) > 0
          ? Number(sucursalId)
          : null;
      const corteIso =
        toFechaIso(fechaProceso) || new Date().toISOString().slice(0, 10);

      // Mapear último corte de mora ya causado y saldo de mora previa pendiente por factura_emitida_id
      const ultimoCortePorFactura = new Map<string, string>();
      const moraPreviaPendientePorFactura = new Map<string, number>();

      for (const m of baseMoraPrevia) {
        const fid = String(m.factura_emitida_id || "");
        if (!fid) continue;
        const fHasta = toFechaIso(m.fecha_hasta);
        if (fHasta) {
          const prevCorte = ultimoCortePorFactura.get(fid);
          if (!prevCorte || fHasta > prevCorte) {
            ultimoCortePorFactura.set(fid, fHasta);
          }
        }
        const totalCausado = Number(m.valor_mora || 0) + Number(m.iva_mora || 0);
        const recaudado = Number(m.valor_recaudado || 0);
        const saldoMoraPrev = Math.max(0, totalCausado - recaudado);
        moraPreviaPendientePorFactura.set(
          fid,
          Number(
            ((moraPreviaPendientePorFactura.get(fid) || 0) + saldoMoraPrev).toFixed(2)
          )
        );
      }

      const detallesNuevos: DetalleFacturaMora[] = [];

      for (const fac of baseFacturas) {
        if (String(fac.estado_factura || "").toUpperCase() === "ANULADA") {
          continue;
        }
        if (
          sucNum &&
          fac.sucursal_id !== null &&
          fac.sucursal_id !== undefined &&
          String(fac.sucursal_id).trim() !== "" &&
          Number(fac.sucursal_id) !== sucNum
        ) {
          continue;
        }

        const fechaEmision = toFechaIso(fac.fecha_emision);
        if (corteIso && fechaEmision && fechaEmision > corteIso) continue;

        const fechaVencimiento = toFechaIso(fac.fecha_vencimiento);
        const fechaBaseOriginal =
          tipoFechaMora === "EMISION" ? fechaEmision : fechaVencimiento;

        if (!fechaBaseOriginal || fechaBaseOriginal > corteIso) {
          continue;
        }

        const fId = String(fac.id);
        const ultimoCorteCausado = ultimoCortePorFactura.get(fId);

        // Si ya fue causada hasta una fecha >= fechaProceso, no volver a liquidar el mismo período
        if (ultimoCorteCausado && ultimoCorteCausado >= corteIso) {
          continue;
        }

        // Iniciar desde la fecha posterior al último corte ya causado (si existe), o desde la fecha base
        const fechaInicioCalculo =
          ultimoCorteCausado && ultimoCorteCausado > fechaBaseOriginal
            ? ultimoCorteCausado
            : fechaBaseOriginal;

        const diasMora = diferenciaDias(fechaInicioCalculo, corteIso);
        if (diasMora <= 0) {
          continue;
        }

        const totalFactura = Number(fac.total_factura ?? 0);

        const efectoNotas = baseNotas
          .filter((n) => {
            if (String(n.factura_emitida_id ?? "") !== fId) return false;
            const fNota = toFechaIso(n.fecha_emision);
            return !corteIso || !fNota || fNota <= corteIso;
          })
          .reduce((acc, n) => {
            const val = Number(n.total_nota ?? 0);
            const tipo = String(n.tipo_nota || "").toUpperCase();
            return tipo.includes("DEBITO") || tipo.includes("DÉBITO")
              ? acc + val
              : acc - val;
          }, 0);

        const abonosHastaCorte = baseCobros
          .filter((c) => {
            if (String(c.factura_emitida_id ?? "") !== fId) return false;
            const fCob = toFechaIso(c.fecha_cobro);
            return !corteIso || !fCob || fCob <= corteIso;
          })
          .reduce((acc, c) => acc + Number(c.monto_abono ?? 0), 0);

        const saldoBase = Math.max(
          0,
          Number((totalFactura + efectoNotas - abonosHastaCorte).toFixed(2))
        );

        if (saldoBase <= 0) continue;

        const valorMora = Number(
          ((saldoBase * (tasaNum / 100) * diasMora) / 365).toFixed(2)
        );

        // Regla Art. 447 (parágrafo): IVA solo sobre la mora del capital neto si la factura original tuvo IVA
        const subtotalFac = Number(fac.subtotal ?? 0);
        const ivaFac = Number(fac.iva ?? 0);
        let ivaMora = 0;
        if (subtotalFac > 0 && ivaFac > 0 && totalFactura > 0) {
          const tarifaIva = ivaFac / subtotalFac;
          const proporcionCapitalNeto = Math.min(1, subtotalFac / totalFactura);
          const moraCapitalNeto = valorMora * proporcionCapitalNeto;
          ivaMora = Number((moraCapitalNeto * tarifaIva).toFixed(2));
        }

        const moraPreviaPendiente = moraPreviaPendientePorFactura.get(fId) || 0;
        const valorTotal = Number(
          (saldoBase + valorMora + ivaMora + moraPreviaPendiente).toFixed(2)
        );

        const numDoc =
          [fac.prefijo, fac.numero_factura].filter(Boolean).join("-").trim() ||
          String(fac.id);

        detallesNuevos.push({
          facturaEmitidaId: fId,
          sucursalId: fac.sucursal_id ? Number(fac.sucursal_id) : null,
          clienteId: fac.cliente_id ? Number(fac.cliente_id) : null,
          clienteNit: String(fac.cliente_nit ?? "").trim(),
          clienteNombre:
            String(fac.cliente_nombre ?? "").trim() || "SIN NOMBRE",
          documento: numDoc,
          fechaEmision,
          fechaVencimiento,
          fechaDesdeMora: fechaInicioCalculo,
          fechaHastaMora: corteIso,
          diasMora,
          baseSaldo: saldoBase,
          tasaUsada: tasaNum,
          valorMora,
          ivaMora,
          moraPreviaPendiente,
          valorTotal,
        });
      }

      setDetalleFacturasMora(detallesNuevos);

      if (modoCalculo === "POR_CLIENTE") {
        const filasPorFactura: FilaMoraCalculada[] = detallesNuevos
          .map((d) => ({
            id: d.facturaEmitidaId,
            clienteId: d.clienteId,
            clienteNit: d.clienteNit,
            clienteNombre: d.clienteNombre,
            documento: d.documento,
            fechaEmision: d.fechaEmision,
            fechaVencimiento: d.fechaVencimiento,
            fechaDesdeMora: d.fechaDesdeMora,
            diasMora: d.diasMora,
            baseSaldo: d.baseSaldo,
            tasaUsada: d.tasaUsada,
            valorMora: d.valorMora,
            ivaMora: d.ivaMora,
            moraPreviaPendiente: d.moraPreviaPendiente,
            valorTotal: d.valorTotal,
            facturasIncluidas: 1,
          }))
          .sort((a, b) => {
            const cNom = a.clienteNombre.localeCompare(b.clienteNombre, "es-CO", {
              sensitivity: "base",
            });
            if (cNom !== 0) return cNom;
            return a.fechaEmision.localeCompare(b.fechaEmision);
          });
        setFilasCalculadas(filasPorFactura);
      } else {
        const mapa = new Map<string, FilaMoraCalculada>();
        for (const d of detallesNuevos) {
          const key = d.clienteNit || d.clienteNombre;
          const prev = mapa.get(key);
          if (!prev) {
            mapa.set(key, {
              id: key,
              clienteId: d.clienteId,
              clienteNit: d.clienteNit,
              clienteNombre: d.clienteNombre,
              documento: d.documento,
              fechaEmision: d.fechaEmision,
              fechaVencimiento: d.fechaVencimiento,
              fechaDesdeMora: d.fechaDesdeMora,
              diasMora: d.diasMora,
              baseSaldo: d.baseSaldo,
              tasaUsada: d.tasaUsada,
              valorMora: d.valorMora,
              ivaMora: d.ivaMora,
              moraPreviaPendiente: d.moraPreviaPendiente,
              valorTotal: d.valorTotal,
              facturasIncluidas: 1,
            });
          } else {
            prev.baseSaldo = Number((prev.baseSaldo + d.baseSaldo).toFixed(2));
            prev.valorMora = Number((prev.valorMora + d.valorMora).toFixed(2));
            prev.ivaMora = Number((prev.ivaMora + d.ivaMora).toFixed(2));
            prev.moraPreviaPendiente = Number(
              (prev.moraPreviaPendiente + d.moraPreviaPendiente).toFixed(2)
            );
            prev.valorTotal = Number((prev.valorTotal + d.valorTotal).toFixed(2));
            prev.facturasIncluidas += 1;
            if (d.diasMora > prev.diasMora) prev.diasMora = d.diasMora;
            if (
              d.fechaEmision &&
              (!prev.fechaEmision || d.fechaEmision < prev.fechaEmision)
            ) {
              prev.fechaEmision = d.fechaEmision;
            }
            if (
              d.fechaVencimiento &&
              (!prev.fechaVencimiento || d.fechaVencimiento > prev.fechaVencimiento)
            ) {
              prev.fechaVencimiento = d.fechaVencimiento;
            }
          }
        }

        const consolidado = Array.from(mapa.values()).sort((a, b) =>
          a.clienteNombre.localeCompare(b.clienteNombre, "es-CO", {
            sensitivity: "base",
          })
        );
        setFilasCalculadas(consolidado);
      }

      setMensajeEstado({
        tipo: "info",
        texto: `Cálculo ejecutado (${
          modoCalculo === "CONSOLIDADO"
            ? "Consolidado por NIT"
            : "Por Cliente / Factura"
        }) a fecha ${corteIso} con tasa ${tasaNum}% E.A. · Facturas evaluadas: ${
          baseFacturas.length
        } · Con mora nueva pendiente de causar: ${detallesNuevos.length}.`,
      });
    } finally {
      setProcesandoCalculo(false);
    }
  }, [
    tasaMoraAnual,
    facturasRaw,
    notasRaw,
    cobrosRaw,
    moraPreviaRaw,
    empresaId,
    sucursalId,
    fechaProceso,
    tipoFechaMora,
    modoCalculo,
  ]);

  const comprobantesPorNit = useMemo(() => {
    const mapa = new Map<
      string,
      {
        clienteId?: number | null;
        clienteNit: string;
        clienteNombre: string;
        valorMora: number;
        ivaMora: number;
      }
    >();

    for (const det of detalleFacturasMora) {
      if (det.valorMora <= 0) continue;
      const key = det.clienteNit || det.clienteNombre;
      const prev = mapa.get(key);
      if (!prev) {
        mapa.set(key, {
          clienteId: det.clienteId,
          clienteNit: det.clienteNit,
          clienteNombre: det.clienteNombre,
          valorMora: det.valorMora,
          ivaMora: det.ivaMora,
        });
      } else {
        prev.valorMora = Number((prev.valorMora + det.valorMora).toFixed(2));
        prev.ivaMora = Number((prev.ivaMora + det.ivaMora).toFixed(2));
      }
    }

    return Array.from(mapa.values());
  }, [detalleFacturasMora]);

  const totalesResumen = useMemo(() => {
    return filasCalculadas.reduce(
      (acc, f) => {
        acc.base += f.baseSaldo;
        acc.mora += f.valorMora;
        acc.ivaMora += f.ivaMora;
        acc.moraPrevia += f.moraPreviaPendiente;
        acc.total += f.valorTotal;
        return acc;
      },
      { base: 0, mora: 0, ivaMora: 0, moraPrevia: 0, total: 0 }
    );
  }, [filasCalculadas]);

  const handleCausarMoraNiif = async () => {
    setMensajeEstado(null);

    if (!habilitarCausacion) {
      setMensajeEstado({
        tipo: "error",
        texto:
          "Activa la opción de Causación de Intereses de Mora NIIF para generar comprobantes.",
      });
      return;
    }
    if (!claseDocumentoId) {
      setMensajeEstado({
        tipo: "error",
        texto: "Selecciona una Clase de Documento para la causación.",
      });
      return;
    }
    if (!paramClase.debitoId && !paramClase.creditoId) {
      setMensajeEstado({
        tipo: "error",
        texto:
          "La clase de documento seleccionada no tiene conceptos auxiliares débito/crédito parametrizados en clase_documento_conceptos.",
      });
      return;
    }
    if (comprobantesPorNit.length === 0 || detalleFacturasMora.length === 0) {
      setMensajeEstado({
        tipo: "error",
        texto: "No hay valores de mora mayores a 0 pendientes por causar.",
      });
      return;
    }

    setCausandoMora(true);
    try {
      let usuarioUuid: string | null = null;
      try {
        const { data } = await supabase.auth.getUser();
        usuarioUuid = data?.user?.id || null;
      } catch {
        // Ignorar
      }
      if (!usuarioUuid) {
        usuarioUuid = obtenerUsuarioIdLocal();
      }

      const sucNum =
        sucursalId && /^\d+$/.test(String(sucursalId).trim())
          ? Number(sucursalId)
          : null;
      const fechaContableIso =
        toFechaIso(fechaProceso) || new Date().toISOString().slice(0, 10);

      const res = await causarMoraNiifAction({
        empresaId: Number(empresaId),
        sucursalId: sucNum,
        claseDocumentoId: Number(claseDocumentoId),
        fechaContableIso,
        tasaMoraAnual,
        usuarioUuid,
        comprobantesPorNit,
        detallePorFactura: detalleFacturasMora.map((d) => ({
          facturaEmitidaId: d.facturaEmitidaId,
          sucursalId: d.sucursalId,
          clienteId: d.clienteId,
          clienteNit: d.clienteNit,
          clienteNombre: d.clienteNombre,
          fechaDesde: d.fechaDesdeMora,
          fechaHasta: d.fechaHastaMora,
          diasMora: d.diasMora,
          baseSaldo: d.baseSaldo,
          tasaAnual: d.tasaUsada,
          valorMora: d.valorMora,
          ivaMora: d.ivaMora,
        })),
      });

      if (!res.ok) {
        setMensajeEstado({
          tipo: "error",
          texto: res.error || "No se pudo completar la causación de mora.",
        });
        return;
      }

      await cargarDatosBaseEmpresa(empresaId);
      setDetalleFacturasMora([]);
      setFilasCalculadas([]);

      setMensajeEstado({
        tipo: "ok",
        texto: `Causación NIIF registrada: ${
          res.comprobantesCreados ?? 0
        } comprobante(s) por NIT en transacciones/detalle_transacciones y ${
          res.facturasCausadas ?? 0
        } factura(s) guardadas en mora_facturas_emitidas (último consecutivo: ${
          res.ultimoConsecutivo ?? "—"
        }).`,
      });
    } finally {
      setCausandoMora(false);
    }
  };

  const handleExportarExcel = async () => {
    if (!mounted || exportando) return;
    setExportando(true);
    try {
      const filasExport = filasCalculadas.map((f) => ({
        NIT: f.clienteNit,
        Cliente: f.clienteNombre,
        Documento: f.documento,
        Fecha_Emision: f.fechaEmision,
        Fecha_Vencimiento: f.fechaVencimiento,
        Desde_Corte_Mora: f.fechaDesdeMora,
        Dias_Mora: f.diasMora,
        Base_Saldo_Factura: f.baseSaldo,
        Tasa_Usada_EA: f.tasaUsada,
        Mora_Nueva_Periodo: f.valorMora,
        IVA_Mora_Art447: f.ivaMora,
        Mora_Previa_Pendiente: f.moraPreviaPendiente,
        Valor_Total_Exigible: f.valorTotal,
      }));

      const nombreArchivo = `calculo_mora_${modoCalculo.toLowerCase()}_${
        fechaProceso || "corte"
      }`;

      try {
        const XLSX = await import("xlsx");
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(
            filasExport.length > 0 ? filasExport : [{ Sin_Datos: "—" }]
          ),
          "Calculo Mora"
        );
        XLSX.writeFile(wb, `${nombreArchivo}.xlsx`);
      } catch {
        const headers =
          filasExport.length > 0 ? Object.keys(filasExport[0]) : ["Sin_Datos"];
        const lines = [
          headers.join(";"),
          ...filasExport.map((row) =>
            headers
              .map(
                (h) => `"${String((row as any)[h] ?? "").replace(/"/g, '""')}"`
              )
              .join(";")
          ),
        ];
        const blob = new Blob(["\uFEFF" + lines.join("\n")], {
          type: "text/csv;charset=utf-8;",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${nombreArchivo}.csv`;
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
        Cargando Proceso de Cálculo de Mora y Reconocimiento NIIF...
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
            className="inline-flex items-center justify-center p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-amber-600 text-white shadow-sm shrink-0">
              <Percent className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold text-zinc-900 dark:text-zinc-100 leading-tight">
                  Cálculo de Mora y Reconocimiento NIIF
                </h1>
                <span className="text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 px-2.5 py-0.5 rounded-full border border-amber-200 dark:border-amber-800 whitespace-nowrap">
                  MORA-NIIF
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Liquidación de intereses moratorios a fecha de corte, control anti-duplicidad y causación NIIF.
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

      {mensajeEstado && (
        <div
          className={`px-4 py-2.5 rounded-2xl border font-semibold ${
            mensajeEstado.tipo === "error"
              ? "bg-rose-50 border-rose-200 text-rose-800"
              : mensajeEstado.tipo === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-indigo-50 border-indigo-200 text-indigo-800"
          }`}
        >
          {mensajeEstado.texto}
        </div>
      )}

      {/* PARÁMETROS DEL PROCESO */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-sm space-y-4">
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
                setDetalleFacturasMora([]);
                setFilasCalculadas([]);
                setClaseDocumentoId("");
                setParamClase({
                  debitoId: null,
                  creditoId: null,
                  ivaId: null,
                  debitoLabel: "Sin parametrizar",
                  creditoLabel: "Sin parametrizar",
                  ivaLabel: "No aplica",
                });
                if (val) cargarDatosBaseEmpresa(val);
              }}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-bold cursor-pointer"
            >
              {empresas.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Sucursal
            </label>
            <select
              value={sucursalId}
              onChange={(e) => setSucursalId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-semibold cursor-pointer"
            >
              <option value="">Todas</option>
              {sucursalesEmpresa.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Fecha del Proceso *
            </label>
            <div className="relative">
              <Calendar className="w-3.5 h-3.5 text-zinc-400 left-2.5 top-1/2 -translate-y-1/2 absolute pointer-events-none" />
              <input
                type="date"
                value={fechaProceso}
                onChange={(e) => {
                  const val = e.target.value;
                  setFechaProceso(val);
                  obtenerTasaAutomatica(val);
                }}
                className="w-full pl-8 pr-2 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-mono font-bold"
              />
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Modo de Cálculo
            </label>
            <select
              value={modoCalculo}
              onChange={(e) => setModoCalculo(e.target.value as ModoCalculo)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-bold cursor-pointer"
            >
              <option value="POR_CLIENTE">Por cliente</option>
              <option value="CONSOLIDADO">Consolidado</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-semibold text-zinc-500">
                Tasa Mora (% E.A.) Editable
              </label>
              <button
                type="button"
                onClick={() => obtenerTasaAutomatica(fechaProceso)}
                disabled={cargandoTasa}
                title="Consultar tasa automática"
                className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 hover:underline cursor-pointer"
              >
                <RefreshCw
                  className={`w-3 h-3 ${cargandoTasa ? "animate-spin" : ""}`}
                />
                <span>{cargandoTasa ? "Consultando..." : "BanRep"}</span>
              </button>
            </div>
            <input
              type="number"
              step="0.01"
              value={tasaMoraAnual}
              onChange={(e) => setTasaMoraAnual(e.target.value)}
              className={`w-full px-2.5 py-1.5 rounded-xl border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-mono font-bold text-right ${SIN_FLECHAS_NUM}`}
            />
            <p className="text-[10px] text-zinc-400 mt-0.5 truncate">
              {origenTasa}
            </p>
          </div>
        </div>

        {/* FECHA BASE EXCLUYENTE + BOTÓN EJECUTAR */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-100 dark:border-zinc-800">
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-[11px] font-bold text-zinc-600 dark:text-zinc-300">
              Fecha para cálculo de mora:
            </span>

            <label className="inline-flex items-center gap-1.5 font-semibold text-zinc-700 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={tipoFechaMora === "EMISION"}
                onChange={() => setTipoFechaMora("EMISION")}
                className="rounded cursor-pointer"
              />
              <span>Fecha Emisión</span>
            </label>

            <label className="inline-flex items-center gap-1.5 font-semibold text-zinc-700 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={tipoFechaMora === "VENCIMIENTO"}
                onChange={() => setTipoFechaMora("VENCIMIENTO")}
                className="rounded cursor-pointer"
              />
              <span>Fecha Vencimiento</span>
            </label>
          </div>

          <button
            type="button"
            onClick={ejecutarCalculoMora}
            disabled={procesandoCalculo}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer disabled:opacity-50"
          >
            <Calculator className="w-4 h-4" />
            <span>
              {procesandoCalculo ? "Calculando..." : "Ejecutar Cálculo de Mora"}
            </span>
          </button>
        </div>
      </div>

      {/* CAUSACIÓN NIIF */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 font-extrabold text-zinc-800 dark:text-zinc-100 cursor-pointer">
            <input
              type="checkbox"
              checked={habilitarCausacion}
              onChange={(e) => setHabilitarCausacion(e.target.checked)}
              className="rounded cursor-pointer"
            />
            <BookOpenCheck className="w-4 h-4 text-emerald-600" />
            <span>
              Causar Intereses de Mora NIIF (1 transacción · n líneas por NIT · control por factura)
            </span>
          </label>

          {habilitarCausacion && (
            <span className="text-[11px] font-mono text-zinc-500">
              NITs a causar: {comprobantesPorNit.length} · Facturas:{" "}
              {detalleFacturasMora.length}
            </span>
          )}
        </div>

        {habilitarCausacion && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end pt-2 border-t border-zinc-100 dark:border-zinc-800">
            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                Clase de Documento *
              </label>
              <select
                value={claseDocumentoId}
                onChange={(e) => {
                  const val = e.target.value;
                  setClaseDocumentoId(val);
                  cargarConceptosPorClase(empresaId, val);
                }}
                className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-300 dark:border-zinc-600 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-bold cursor-pointer"
              >
                <option value="">Seleccione clase de documento...</option>
                {clasesDocumento.map((cl) => (
                  <option key={cl.id} value={cl.id}>
                    {cl.codigo ? `${cl.codigo} — ${cl.nombre}` : cl.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                Concepto Auxiliar Débito (Parametrizado)
              </label>
              <input
                type="text"
                disabled
                readOnly
                value={cargandoConceptos ? "Consultando..." : paramClase.debitoLabel}
                className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800/60 text-zinc-600 dark:text-zinc-300 font-semibold cursor-not-allowed"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                Concepto Auxiliar Crédito (Parametrizado)
              </label>
              <input
                type="text"
                disabled
                readOnly
                value={
                  cargandoConceptos ? "Consultando..." : paramClase.creditoLabel
                }
                className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800/60 text-zinc-600 dark:text-zinc-300 font-semibold cursor-not-allowed"
              />
            </div>

            <div className="md:col-span-1">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                IVA
              </label>
              <input
                type="text"
                disabled
                readOnly
                value={cargandoConceptos ? "..." : paramClase.ivaLabel}
                className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800/60 text-zinc-600 dark:text-zinc-300 font-semibold cursor-not-allowed truncate"
              />
            </div>

            <div className="md:col-span-2">
              <button
                type="button"
                onClick={handleCausarMoraNiif}
                disabled={causandoMora}
                className="w-full px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {causandoMora ? "Causando..." : "Causar Mora"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* RESUMEN */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3.5 rounded-2xl">
          <div className="text-[10px] font-bold uppercase text-zinc-500">
            Base (Saldo Factura)
          </div>
          <div className="text-sm font-extrabold font-mono text-zinc-900 dark:text-zinc-100 mt-0.5">
            {formatoMoneda(totalesResumen.base)}
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3.5 rounded-2xl">
          <div className="text-[10px] font-bold uppercase text-zinc-500">
            Mora Nueva (Período)
          </div>
          <div className="text-sm font-extrabold font-mono text-amber-600 mt-0.5">
            {formatoMoneda(totalesResumen.mora)}
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3.5 rounded-2xl">
          <div className="text-[10px] font-bold uppercase text-zinc-500">
            IVA Mora (Art. 447)
          </div>
          <div className="text-sm font-extrabold font-mono text-teal-600 mt-0.5">
            {formatoMoneda(totalesResumen.ivaMora)}
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3.5 rounded-2xl">
          <div className="text-[10px] font-bold uppercase text-zinc-500">
            Mora Causada Previa
          </div>
          <div className="text-sm font-extrabold font-mono text-zinc-600 dark:text-zinc-300 mt-0.5">
            {formatoMoneda(totalesResumen.moraPrevia)}
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3.5 rounded-2xl">
          <div className="text-[10px] font-bold uppercase text-zinc-500">
            Valor Total Exigible
          </div>
          <div className="text-sm font-extrabold font-mono text-indigo-600 mt-0.5">
            {formatoMoneda(totalesResumen.total)}
          </div>
        </div>
      </div>

      {/* INFORME */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between font-bold text-zinc-800 dark:text-zinc-200">
          <span>Informe de Cálculo de Mora ({filasCalculadas.length} filas)</span>
          <span className="text-[11px] font-mono text-zinc-500">
            Fecha proceso: {fechaProceso || "—"} · Base:{" "}
            {tipoFechaMora === "EMISION" ? "Fecha Emisión" : "Fecha Vencimiento"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                <th className="py-1.5 px-3">NIT</th>
                <th className="py-1.5 px-3">Cliente</th>
                <th className="py-1.5 px-3">Documento</th>
                <th className="py-1.5 px-3">Vencimiento</th>
                <th className="py-1.5 px-3">Desde Corte</th>
                <th className="py-1.5 px-3 text-right">Días</th>
                <th className="py-1.5 px-3 text-right">Base (Saldo)</th>
                <th className="py-1.5 px-3 text-right">Tasa</th>
                <th className="py-1.5 px-3 text-right">Mora Nueva</th>
                <th className="py-1.5 px-3 text-right">IVA Mora</th>
                <th className="py-1.5 px-3 text-right">Mora Previa</th>
                <th className="py-1.5 px-3 text-right">Total Exigible</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {filasCalculadas.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-6 px-3 text-center text-zinc-400">
                    {facturasRaw.length === 0
                      ? "No se encontraron facturas para la empresa seleccionada o haz clic en 'Ejecutar Cálculo de Mora'."
                      : "No hay facturas con días de mora nuevos pendientes a la fecha del proceso seleccionada."}
                  </td>
                </tr>
              ) : (
                filasCalculadas.map((f) => (
                  <tr
                    key={f.id}
                    className="hover:bg-zinc-50 dark:hover:bg-zinc-800/30"
                  >
                    <td className="py-1.5 px-3 font-mono whitespace-nowrap">
                      {f.clienteNit || "S/N"}
                    </td>
                    <td className="py-1.5 px-3 font-semibold">
                      {f.clienteNombre}
                    </td>
                    <td className="py-1.5 px-3 font-mono whitespace-nowrap">
                      {modoCalculo === "CONSOLIDADO"
                        ? `${f.facturasIncluidas} fact.`
                        : f.documento}
                    </td>
                    <td className="py-1.5 px-3 font-mono whitespace-nowrap">
                      {f.fechaVencimiento || "—"}
                    </td>
                    <td className="py-1.5 px-3 font-mono whitespace-nowrap">
                      {f.fechaDesdeMora || "—"}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono">
                      {f.diasMora}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono">
                      {formatoMoneda(f.baseSaldo)}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono">
                      {f.tasaUsada.toFixed(2)}%
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono font-bold text-amber-700">
                      {formatoMoneda(f.valorMora)}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono font-bold text-teal-700">
                      {formatoMoneda(f.ivaMora)}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono text-zinc-600 dark:text-zinc-300">
                      {formatoMoneda(f.moraPreviaPendiente)}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono font-bold text-indigo-600">
                      {formatoMoneda(f.valorTotal)}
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

export default function CalculoMoraPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-500 text-sm">
          Cargando Proceso de Cálculo de Mora y Reconocimiento NIIF...
        </div>
      }
    >
      <CalculoMoraContenido />
    </Suspense>
  );
}