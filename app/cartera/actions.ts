"use server";

import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";

function getSupabaseAdmin() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "Faltan las variables de entorno NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY."
    );
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function resolverEmpresaId(
  empresaId?: number | string | null
): Promise<number> {
  if (
    empresaId !== null &&
    empresaId !== undefined &&
    String(empresaId).trim() !== ""
  ) {
    const num = Number(empresaId);
    if (Number.isFinite(num) && num > 0) return num;
  }
  const cookieStore = await cookies();
  const idCookie = cookieStore.get("empresa_activa")?.value;
  const numCookie = Number(idCookie || 0);
  return Number.isFinite(numCookie) && numCookie > 0 ? numCookie : 1;
}

export type TramoEdadCartera =
  | "POR_VENCER"
  | "1_30"
  | "31_60"
  | "61_90"
  | "91_180"
  | "MAS_180";

export interface FacturaCarteraCorte {
  id: string;
  documento: string;
  clienteKey: string;
  clienteNit: string;
  clienteNombre: string;
  sucursalId: number | null;
  fechaEmision: string;
  fechaVencimiento: string;
  vigencia: string;
  valorOriginal: number;
  efectoNotas: number;
  abonosCorte: number;
  saldoCorte: number;
  diasMora: number;
  tramo: TramoEdadCartera;
  estadoCobro: string;
}

export interface VigenciaCarteraResumen {
  vigencia: string;
  facturadoNeto: number;
  recaudadoCorte: number;
  saldoCorte: number;
}

function toFechaIso(val?: string | null): string {
  if (!val) return "";
  return String(val).slice(0, 10);
}

function calcularDiasMora(fechaCorte: string, fechaVenc?: string | null): number {
  const venc = toFechaIso(fechaVenc);
  if (!venc || !fechaCorte) return 0;
  const corteDate = new Date(`${fechaCorte}T00:00:00`);
  const vencDate = new Date(`${venc}T00:00:00`);
  if (Number.isNaN(corteDate.getTime()) || Number.isNaN(vencDate.getTime())) {
    return 0;
  }
  const dias = Math.floor(
    (corteDate.getTime() - vencDate.getTime()) / (1000 * 60 * 60 * 24)
  );
  return dias > 0 ? dias : 0;
}

function clasificarTramo(dias: number): TramoEdadCartera {
  if (dias <= 0) return "POR_VENCER";
  if (dias <= 30) return "1_30";
  if (dias <= 60) return "31_60";
  if (dias <= 90) return "61_90";
  if (dias <= 180) return "91_180";
  return "MAS_180";
}

export async function consultarSaldosYEdadCartera(params: {
  empresaId?: number | string | null;
  sucursalId?: number | string | null;
  fechaCorte?: string | null;
}): Promise<{
  success: boolean;
  fechaCorte: string;
  facturas: FacturaCarteraCorte[];
  vigencias: VigenciaCarteraResumen[];
  error?: string;
}> {
  try {
    const supabase = getSupabaseAdmin();
    const empId = await resolverEmpresaId(params.empresaId);
    const sucId =
      params.sucursalId && Number(params.sucursalId) > 0
        ? Number(params.sucursalId)
        : null;
    const corte =
      params.fechaCorte && params.fechaCorte.trim() !== ""
        ? params.fechaCorte.trim().slice(0, 10)
        : new Date().toISOString().slice(0, 10);

    const [facRes, cobRes, notRes] = await Promise.all([
      supabase
        .from("facturas_emitidas")
        .select(
          "id, empresa_id, sucursal_id, prefijo, numero_factura, fecha_emision, fecha_vencimiento, cliente_nit, cliente_nombre, total_factura, estado_cobro, estado_factura"
        )
        .eq("empresa_id", empId)
        .order("fecha_emision", { ascending: false }),
      supabase
        .from("cobros_facturas_emitidas")
        .select("factura_emitida_id, fecha_cobro, monto_abono")
        .eq("empresa_id", empId),
      supabase
        .from("notas_facturas_emitidas")
        .select("factura_emitida_id, fecha_emision, tipo_nota, total_nota")
        .eq("empresa_id", empId),
    ]);

    if (facRes.error) throw new Error(facRes.error.message);

    const cobrosHastaCorte = new Map<string, number>();
    for (const c of cobRes.data || []) {
      const fc = toFechaIso(c.fecha_cobro as string | null);
      if (!fc || fc <= corte) {
        const fid = String(c.factura_emitida_id);
        cobrosHastaCorte.set(
          fid,
          (cobrosHastaCorte.get(fid) || 0) + Number(c.monto_abono || 0)
        );
      }
    }

    const notasHastaCorte = new Map<string, number>();
    for (const n of notRes.data || []) {
      const fn = toFechaIso(n.fecha_emision as string | null);
      if (!fn || fn <= corte) {
        const fid = String(n.factura_emitida_id);
        const monto = Number(n.total_nota || 0);
        const delta = String(n.tipo_nota || "")
          .toUpperCase()
          .includes("DEBIT")
          ? monto
          : -monto;
        notasHastaCorte.set(fid, (notasHastaCorte.get(fid) || 0) + delta);
      }
    }

    const vigenciasMap = new Map<string, VigenciaCarteraResumen>();
    const facturas: FacturaCarteraCorte[] = [];

    for (const f of facRes.data || []) {
      if (String(f.estado_factura || "").toUpperCase() === "ANULADA") continue;
      if (sucId && Number(f.sucursal_id) !== sucId) continue;

      const emisionIso = toFechaIso(f.fecha_emision as string | null);
      if (emisionIso && emisionIso > corte) continue;

      const vencIso =
        toFechaIso(f.fecha_vencimiento as string | null) || emisionIso;
      const vigencia = emisionIso ? emisionIso.slice(0, 4) : "—";
      const fid = String(f.id);
      const valorOriginal = Number(f.total_factura || 0);
      const efectoNotas = Number((notasHastaCorte.get(fid) || 0).toFixed(2));
      const abonosCorte = Number((cobrosHastaCorte.get(fid) || 0).toFixed(2));
      const saldoCorte = Math.max(
        0,
        Number((valorOriginal + efectoNotas - abonosCorte).toFixed(2))
      );
      const diasMora = saldoCorte > 0 ? calcularDiasMora(corte, vencIso) : 0;
      const tramo = clasificarTramo(diasMora);

      const doc =
        [f.prefijo, f.numero_factura].filter(Boolean).join("-").trim() ||
        fid.slice(0, 8);
      const cliNit = String(f.cliente_nit || "").trim();
      const cliNom = String(f.cliente_nombre || "CLIENTE SIN NOMBRE").trim();
      const clienteKey = cliNit.replace(/[^0-9]/g, "") || cliNom.toLowerCase();

      const estadoCobro =
        saldoCorte <= 0
          ? "PAGADA"
          : diasMora > 0
          ? "VENCIDA"
          : String(f.estado_cobro || "PENDIENTE").trim();

      facturas.push({
        id: fid,
        documento: doc,
        clienteKey,
        clienteNit: cliNit,
        clienteNombre: cliNom,
        sucursalId: f.sucursal_id ? Number(f.sucursal_id) : null,
        fechaEmision: emisionIso,
        fechaVencimiento: vencIso,
        vigencia,
        valorOriginal,
        efectoNotas,
        abonosCorte,
        saldoCorte,
        diasMora,
        tramo,
        estadoCobro,
      });

      const vCur = vigenciasMap.get(vigencia) || {
        vigencia,
        facturadoNeto: 0,
        recaudadoCorte: 0,
        saldoCorte: 0,
      };
      vCur.facturadoNeto = Number(
        (vCur.facturadoNeto + valorOriginal + efectoNotas).toFixed(2)
      );
      vCur.recaudadoCorte = Number(
        (vCur.recaudadoCorte + abonosCorte).toFixed(2)
      );
      vCur.saldoCorte = Number((vCur.saldoCorte + saldoCorte).toFixed(2));
      vigenciasMap.set(vigencia, vCur);
    }

    const vigencias = Array.from(vigenciasMap.values()).sort((a, b) =>
      b.vigencia.localeCompare(a.vigencia)
    );

    return {
      success: true,
      fechaCorte: corte,
      facturas,
      vigencias,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      fechaCorte: params.fechaCorte || "",
      facturas: [],
      vigencias: [],
      error: msg,
    };
  }
}

export async function obtenerDetalleFacturaCartera(
  facturaId: string,
  empresaId?: number | string | null
) {
  try {
    const supabase = getSupabaseAdmin();
    const empId = await resolverEmpresaId(empresaId);

    const [detRes, cobRes, notRes] = await Promise.all([
      supabase
        .from("detalle_facturas_emitidas")
        .select("*")
        .eq("factura_id", facturaId)
        .eq("empresa_id", empId),
      supabase
        .from("cobros_facturas_emitidas")
        .select("*")
        .eq("factura_emitida_id", facturaId)
        .eq("empresa_id", empId)
        .order("fecha_cobro", { ascending: false }),
      supabase
        .from("notas_facturas_emitidas")
        .select("*")
        .eq("factura_emitida_id", facturaId)
        .eq("empresa_id", empId)
        .order("fecha_emision", { ascending: false }),
    ]);

    return {
      success: true,
      items: detRes.data || [],
      cobros: cobRes.data || [],
      notas: notRes.data || [],
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, items: [], cobros: [], notas: [], error: msg };
  }
}

export async function consultarInformesPeriodoCartera(params: {
  empresaId?: number | string | null;
  sucursalId?: number | string | null;
  fechaDesde?: string | null;
  fechaHasta?: string | null;
  clienteBusqueda?: string | null;
}): Promise<{
  success: boolean;
  error?: string;
  facturasEnPeriodo: Array<{
    id: string;
    fechaEmision: string;
    clienteKey: string;
    clienteNit: string;
    clienteNombre: string;
    valorNeto: number;
  }>;
  cobrosEnPeriodo: Array<{
    id: string;
    facturaId: string;
    fechaCobro: string;
    montoAbono: number;
    clienteKey: string;
    clienteNit: string;
    clienteNombre: string;
  }>;
  todasFacturasEmpresa: Array<{
    id: string;
    sucursalId: number | null;
    fechaEmision: string;
    clienteKey: string;
    clienteNit: string;
    clienteNombre: string;
    valorOriginal: number;
    estadoFactura: string;
  }>;
  todosCobrosEmpresa: Array<{
    id: string;
    facturaId: string;
    fechaCobro: string;
    montoAbono: number;
  }>;
  todasNotasEmpresa: Array<{
    id: string;
    facturaId: string;
    fechaEmision: string;
    tipoNota: string;
    totalNota: number;
  }>;
  detallesEmpresa: Array<{
    id: number;
    facturaId: string;
    codigoRef: string;
    nombreItem: string;
    cantidad: number;
    total: number;
  }>;
}> {
  try {
    const supabase = getSupabaseAdmin();
    const empId = await resolverEmpresaId(params.empresaId);

    const [facRes, cobRes, notRes, detRes] = await Promise.all([
      supabase
        .from("facturas_emitidas")
        .select(
          "id, sucursal_id, fecha_emision, cliente_nit, cliente_nombre, total_factura, estado_factura"
        )
        .eq("empresa_id", empId)
        .order("fecha_emision", { ascending: false }),
      supabase
        .from("cobros_facturas_emitidas")
        .select("id, factura_emitida_id, fecha_cobro, monto_abono")
        .eq("empresa_id", empId)
        .order("fecha_cobro", { ascending: false }),
      supabase
        .from("notas_facturas_emitidas")
        .select(
          "id, factura_emitida_id, fecha_emision, tipo_nota, total_nota"
        )
        .eq("empresa_id", empId)
        .order("fecha_emision", { ascending: false }),
      supabase
        .from("detalle_facturas_emitidas")
        .select("id, factura_id, codigo_ref, nombre_item, cantidad, total")
        .eq("empresa_id", empId),
    ]);

    if (facRes.error) throw new Error(facRes.error.message);

    const todasFacturasEmpresa = (facRes.data || []).map((f: any) => {
      const nit = String(f.cliente_nit || "").trim();
      const nom = String(f.cliente_nombre || "CLIENTE SIN NOMBRE").trim();
      return {
        id: String(f.id),
        sucursalId:
          f.sucursal_id !== null && f.sucursal_id !== undefined
            ? Number(f.sucursal_id)
            : null,
        fechaEmision: toFechaIso(f.fecha_emision),
        clienteKey: nit.replace(/[^0-9]/g, "") || nom.toLowerCase(),
        clienteNit: nit,
        clienteNombre: nom,
        valorOriginal: Number(f.total_factura || 0),
        estadoFactura: String(f.estado_factura || "").trim().toUpperCase(),
      };
    });

    const todosCobrosEmpresa = (cobRes.data || []).map((c: any) => ({
      id: String(c.id),
      facturaId: String(c.factura_emitida_id),
      fechaCobro: toFechaIso(c.fecha_cobro),
      montoAbono: Number(c.monto_abono || 0),
    }));

    const todasNotasEmpresa = (notRes.data || []).map((n: any) => ({
      id: String(n.id),
      facturaId: String(n.factura_emitida_id),
      fechaEmision: toFechaIso(n.fecha_emision),
      tipoNota: String(n.tipo_nota || "").trim().toUpperCase(),
      totalNota: Number(n.total_nota || 0),
    }));

    const detallesEmpresa = (detRes.data || []).map((d: any) => ({
      id: Number(d.id),
      facturaId: String(d.factura_id),
      codigoRef: String(d.codigo_ref || "").trim(),
      nombreItem: String(d.nombre_item || "ÍTEM").trim(),
      cantidad: Number(d.cantidad || 0),
      total: Number(d.total || 0),
    }));

    const desde = toFechaIso(params.fechaDesde);
    const hasta = toFechaIso(params.fechaHasta);
    const sucNum =
      params.sucursalId && Number(params.sucursalId) > 0
        ? Number(params.sucursalId)
        : null;

    const mapaFac = new Map<string, (typeof todasFacturasEmpresa)[number]>();
    for (const f of todasFacturasEmpresa) {
      if (f.estadoFactura === "ANULADA") continue;
      if (sucNum && f.sucursalId !== sucNum) continue;
      mapaFac.set(f.id, f);
    }

    const notasPorFac = new Map<string, number>();
    for (const n of todasNotasEmpresa) {
      if (!mapaFac.has(n.facturaId)) continue;
      if (desde && n.fechaEmision && n.fechaEmision < desde) continue;
      if (hasta && n.fechaEmision && n.fechaEmision > hasta) continue;
      const delta = n.tipoNota.includes("DEBIT") ? n.totalNota : -n.totalNota;
      notasPorFac.set(n.facturaId, (notasPorFac.get(n.facturaId) || 0) + delta);
    }

    const facturasEnPeriodo = Array.from(mapaFac.values())
      .filter((f) => {
        if (!f.fechaEmision) return false;
        if (desde && f.fechaEmision < desde) return false;
        if (hasta && f.fechaEmision > hasta) return false;
        return true;
      })
      .map((f) => ({
        id: f.id,
        fechaEmision: f.fechaEmision,
        clienteKey: f.clienteKey,
        clienteNit: f.clienteNit,
        clienteNombre: f.clienteNombre,
        valorNeto: Number(
          (f.valorOriginal + (notasPorFac.get(f.id) || 0)).toFixed(2)
        ),
      }));

    const cobrosEnPeriodo = todosCobrosEmpresa
      .filter((c) => {
        if (!mapaFac.has(c.facturaId)) return false;
        if (!c.fechaCobro) return false;
        if (desde && c.fechaCobro < desde) return false;
        if (hasta && c.fechaCobro > hasta) return false;
        return true;
      })
      .map((c) => {
        const fac = mapaFac.get(c.facturaId)!;
        return {
          id: c.id,
          facturaId: c.facturaId,
          fechaCobro: c.fechaCobro,
          montoAbono: c.montoAbono,
          clienteKey: fac.clienteKey,
          clienteNit: fac.clienteNit,
          clienteNombre: fac.clienteNombre,
        };
      });

    return {
      success: true,
      facturasEnPeriodo,
      cobrosEnPeriodo,
      todasFacturasEmpresa,
      todosCobrosEmpresa,
      todasNotasEmpresa,
      detallesEmpresa,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: msg,
      facturasEnPeriodo: [],
      cobrosEnPeriodo: [],
      todasFacturasEmpresa: [],
      todosCobrosEmpresa: [],
      todasNotasEmpresa: [],
      detallesEmpresa: [],
    };
  }
}

export async function consultarInformesEntesControlCartera(params: {
  empresaId?: number | string | null;
  sucursalId?: number | string | null;
  fechaDesde?: string | null;
  fechaHasta?: string | null;
}): Promise<{
  success: boolean;
  error?: string;
  facturas: Array<{
    id: string;
    sucursalId: number | null;
    numeroFactura: string;
    fechaEmision: string;
    fechaVencimiento: string;
    clienteNit: string;
    clienteNombre: string;
    valorOriginal: number;
    estadoFactura: string;
  }>;
  cobros: Array<{
    id: string;
    facturaId: string;
    fechaCobro: string;
    montoAbono: number;
    medioPago: string;
  }>;
  notas: Array<{
    id: string;
    facturaId: string;
    fechaEmision: string;
    tipoNota: string;
    totalNota: number;
  }>;
}> {
  try {
    const supabase = getSupabaseAdmin();
    const empId = await resolverEmpresaId(params.empresaId);

    const [facRes, cobRes, notRes] = await Promise.all([
      supabase
        .from("facturas_emitidas")
        .select(
          "id, sucursal_id, numero_factura, fecha_emision, fecha_vencimiento, cliente_nit, cliente_nombre, total_factura, estado_factura"
        )
        .eq("empresa_id", empId)
        .order("fecha_emision", { ascending: false }),
      supabase
        .from("cobros_facturas_emitidas")
        .select("id, factura_emitida_id, fecha_cobro, monto_abono, medio_pago")
        .eq("empresa_id", empId)
        .order("fecha_cobro", { ascending: false }),
      supabase
        .from("notas_facturas_emitidas")
        .select(
          "id, factura_emitida_id, fecha_emision, tipo_nota, total_nota"
        )
        .eq("empresa_id", empId)
        .order("fecha_emision", { ascending: false }),
    ]);

    if (facRes.error) throw new Error(facRes.error.message);

    const facturas = (facRes.data || []).map((f: any) => ({
      id: String(f.id),
      sucursalId:
        f.sucursal_id !== null && f.sucursal_id !== undefined
          ? Number(f.sucursal_id)
          : null,
      numeroFactura: String(f.numero_factura || f.id).trim(),
      fechaEmision: toFechaIso(f.fecha_emision),
      fechaVencimiento: toFechaIso(f.fecha_vencimiento || f.fecha_emision),
      clienteNit: String(f.cliente_nit || "").trim(),
      clienteNombre: String(f.cliente_nombre || "TERCERO SIN NOMBRE").trim(),
      valorOriginal: Number(f.total_factura || 0),
      estadoFactura: String(f.estado_factura || "ACTIVA").trim().toUpperCase(),
    }));

    const cobros = (cobRes.data || []).map((c: any) => ({
      id: String(c.id),
      facturaId: String(c.factura_emitida_id),
      fechaCobro: toFechaIso(c.fecha_cobro),
      montoAbono: Number(c.monto_abono || 0),
      medioPago: String(c.medio_pago || "NO ESPECIFICADO").trim().toUpperCase(),
    }));

    const notas = (notRes.data || []).map((n: any) => ({
      id: String(n.id),
      facturaId: String(n.factura_emitida_id),
      fechaEmision: toFechaIso(n.fecha_emision),
      tipoNota: String(n.tipo_nota || "").trim().toUpperCase(),
      totalNota: Number(n.total_nota || 0),
    }));

    return {
      success: true,
      facturas,
      cobros,
      notas,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: msg,
      facturas: [],
      cobros: [],
      notas: [],
    };
  }
}

export async function consultarConstructorEntesControl(params: {
  empresaId?: number | string | null;
  sucursalId?: number | string | null;
  fechaDesde?: string | null;
  fechaHasta?: string | null;
}): Promise<{
  success: boolean;
  error?: string;
  facturas: Array<Record<string, any>>;
  detalles: Array<Record<string, any>>;
  notas: Array<Record<string, any>>;
  cobros: Array<Record<string, any>>;
}> {
  try {
    const supabase = getSupabaseAdmin();
    const empId = await resolverEmpresaId(params.empresaId);

    const [facRes, detRes, notRes, cobRes] = await Promise.all([
      supabase
        .from("facturas_emitidas")
        .select("*")
        .eq("empresa_id", empId)
        .order("fecha_emision", { ascending: false }),
      supabase
        .from("detalle_facturas_emitidas")
        .select("*")
        .eq("empresa_id", empId),
      supabase
        .from("notas_facturas_emitidas")
        .select("*")
        .eq("empresa_id", empId)
        .order("fecha_emision", { ascending: false }),
      supabase
        .from("cobros_facturas_emitidas")
        .select("*")
        .eq("empresa_id", empId)
        .order("fecha_cobro", { ascending: false }),
    ]);

    if (facRes.error) throw new Error(facRes.error.message);

    return {
      success: true,
      facturas: facRes.data || [],
      detalles: detRes.data || [],
      notas: notRes.data || [],
      cobros: cobRes.data || [],
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: msg,
      facturas: [],
      detalles: [],
      notas: [],
      cobros: [],
    };
  }
}

export async function consultarBaseMoraCartera(params: {
  empresaId?: number | string | null;
}): Promise<{
  success: boolean;
  error?: string;
  facturas: Array<Record<string, any>>;
  notas: Array<Record<string, any>>;
  cobros: Array<Record<string, any>>;
  moraCausadaPrevia: Array<Record<string, any>>;
  clasesDocumento: Array<Record<string, any>>;
}> {
  try {
    const supabase = getSupabaseAdmin();
    const empId = await resolverEmpresaId(params.empresaId);

    const [facRes, notRes, cobRes, claRes, moraRes] = await Promise.all([
      supabase
        .from("facturas_emitidas")
        .select("*")
        .eq("empresa_id", empId)
        .order("fecha_emision", { ascending: true }),
      supabase
        .from("notas_facturas_emitidas")
        .select("*")
        .eq("empresa_id", empId),
      supabase
        .from("cobros_facturas_emitidas")
        .select("*")
        .eq("empresa_id", empId),
      supabase
        .from("clases_documento")
        .select("*")
        .eq("empresa_id", empId)
        .order("id", { ascending: true }),
      supabase
        .from("mora_facturas_emitidas")
        .select("*")
        .eq("empresa_id", empId)
        .neq("estado", "Anulada"),
    ]);

    if (facRes.error) throw new Error(facRes.error.message);

    return {
      success: true,
      facturas: facRes.data || [],
      notas: notRes.data || [],
      cobros: cobRes.data || [],
      moraCausadaPrevia: moraRes.error ? [] : moraRes.data || [],
      clasesDocumento: claRes.data || [],
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: msg,
      facturas: [],
      notas: [],
      cobros: [],
      moraCausadaPrevia: [],
      clasesDocumento: [],
    };
  }
}

export async function obtenerParametrizacionClaseAction(params: {
  empresaId?: number | string | null;
  claseDocumentoId: number | string;
}): Promise<{
  success: boolean;
  error?: string;
  debitoId: number | null;
  creditoId: number | null;
  ivaId: number | null;
  debitoLabel: string;
  creditoLabel: string;
  ivaLabel: string;
}> {
  try {
    const supabase = getSupabaseAdmin();
    const empNum = await resolverEmpresaId(params.empresaId);
    const claseNum = Number(params.claseDocumentoId);

    if (!Number.isFinite(claseNum) || claseNum <= 0) {
      return {
        success: false,
        debitoId: null,
        creditoId: null,
        ivaId: null,
        debitoLabel: "Sin parametrizar",
        creditoLabel: "Sin parametrizar",
        ivaLabel: "No aplica",
      };
    }

    const { data: rel, error: relError } = await supabase
      .from("clase_documento_conceptos")
      .select(
        "id, clase_documento_id, empresa_id, concepto_auxiliar_debito, concepto_auxiliar_credito, concepto_auxiliar_iva_id"
      )
      .eq("empresa_id", empNum)
      .eq("clase_documento_id", claseNum)
      .maybeSingle();

    if (relError) {
      return {
        success: false,
        error: relError.message,
        debitoId: null,
        creditoId: null,
        ivaId: null,
        debitoLabel: "Error consultando",
        creditoLabel: "Error consultando",
        ivaLabel: "Error",
      };
    }

    if (!rel) {
      return {
        success: true,
        debitoId: null,
        creditoId: null,
        ivaId: null,
        debitoLabel: "No configurado en clase_documento_conceptos",
        creditoLabel: "No configurado en clase_documento_conceptos",
        ivaLabel: "No configurado",
      };
    }

    const debitoId = rel.concepto_auxiliar_debito
      ? Number(rel.concepto_auxiliar_debito)
      : null;
    const creditoId = rel.concepto_auxiliar_credito
      ? Number(rel.concepto_auxiliar_credito)
      : null;
    const ivaId = rel.concepto_auxiliar_iva_id
      ? Number(rel.concepto_auxiliar_iva_id)
      : null;

    const ids = Array.from(
      new Set(
        [debitoId, creditoId, ivaId].filter(
          (n): n is number => typeof n === "number" && Number.isFinite(n) && n > 0
        )
      )
    );

    const mapa = new Map<number, string>();
    if (ids.length > 0) {
      const { data: auxRows } = await supabase
        .from("conceptos_auxiliares")
        .select("id, codigo_auxiliar, nombre")
        .eq("empresa_id", empNum)
        .in("id", ids);

      for (const a of auxRows || []) {
        const aid = Number(a.id);
        const cod = String(a.codigo_auxiliar || "").trim();
        const nom = String(a.nombre || "").trim() || `Concepto #${aid}`;
        mapa.set(aid, cod ? `${cod} — ${nom}` : nom);
      }
    }

    return {
      success: true,
      debitoId,
      creditoId,
      ivaId,
      debitoLabel: debitoId
        ? mapa.get(debitoId) || `Concepto #${debitoId}`
        : "Sin concepto débito",
      creditoLabel: creditoId
        ? mapa.get(creditoId) || `Concepto #${creditoId}`
        : "Sin concepto crédito",
      ivaLabel: ivaId
        ? mapa.get(ivaId) || `Concepto #${ivaId}`
        : "No aplica",
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: msg,
      debitoId: null,
      creditoId: null,
      ivaId: null,
      debitoLabel: "Sin parametrizar",
      creditoLabel: "Sin parametrizar",
      ivaLabel: "No aplica",
    };
  }
}

export async function causarMoraNiifAction(input: {
  empresaId: number;
  sucursalId: number | null;
  claseDocumentoId: number;
  fechaContableIso: string;
  tasaMoraAnual: string;
  usuarioUuid?: string | null;
  estadoTransaccion?: string;
  comprobantesPorNit: Array<{
    clienteId?: number | null;
    clienteNit: string;
    clienteNombre: string;
    valorMora: number;
    ivaMora?: number;
  }>;
  detallePorFactura: Array<{
    facturaEmitidaId: string;
    sucursalId?: number | null;
    clienteId?: number | null;
    clienteNit: string;
    clienteNombre: string;
    fechaDesde: string;
    fechaHasta: string;
    diasMora: number;
    baseSaldo: number;
    tasaAnual: number;
    valorMora: number;
    ivaMora: number;
  }>;
}): Promise<{
  ok: boolean;
  error?: string;
  comprobantesCreados?: number;
  facturasCausadas?: number;
  ultimoConsecutivo?: number;
}> {
  let supabaseAdmin: ReturnType<typeof getSupabaseAdmin> | null = null;
  let consecutivoIdRow: number | null = null;
  let consecutivoInicial: number | null = null;
  const transaccionesCreadasIds: number[] = [];

  async function ejecutarRollback(motivoError: string): Promise<string> {
    const pasosRollback: string[] = [];

    if (supabaseAdmin) {
      if (transaccionesCreadasIds.length > 0) {
        // Borrado explícito por seguridad en tablas hijas y luego en transacciones
        await supabaseAdmin
          .from("mora_facturas_emitidas")
          .delete()
          .in("transaccion_id", transaccionesCreadasIds);

        await supabaseAdmin
          .from("detalle_transacciones")
          .delete()
          .in("transaccion_id", transaccionesCreadasIds);

        const { error: delTxErr } = await supabaseAdmin
          .from("transacciones")
          .delete()
          .in("id", transaccionesCreadasIds);

        if (delTxErr) {
          pasosRollback.push(
            `no se pudieron revertir todas las transacciones (${delTxErr.message})`
          );
        } else {
          pasosRollback.push(
            `${transaccionesCreadasIds.length} transacción(es) revertida(s)`
          );
        }
      }

      if (consecutivoIdRow !== null && consecutivoInicial !== null) {
        const { error: revConsErr } = await supabaseAdmin
          .from("consecutivos")
          .update({
            ultimo_numero: consecutivoInicial,
            actualizado_en: new Date().toISOString(),
          })
          .eq("id", consecutivoIdRow);

        if (revConsErr) {
          pasosRollback.push(
            `no se pudo restaurar el consecutivo a ${consecutivoInicial} (${revConsErr.message})`
          );
        } else {
          pasosRollback.push(
            `consecutivo restaurado a ${consecutivoInicial}`
          );
        }
      }
    }

    const detalleRollback =
      pasosRollback.length > 0 ? ` [Rollback: ${pasosRollback.join(", ")}]` : "";
    return `${motivoError}${detalleRollback}`;
  }

  try {
    const supabase = getSupabaseAdmin();
    supabaseAdmin = supabase;

    const empNum = await resolverEmpresaId(input.empresaId);
    const sucNum =
      input.sucursalId && Number.isFinite(Number(input.sucursalId))
        ? Number(input.sucursalId)
        : null;
    const claseNum = Number(input.claseDocumentoId);
    const fechaContableIso = input.fechaContableIso;
    const estadoTx = (input.estadoTransaccion || "Registrado").trim();

    if (!Number.isFinite(claseNum) || claseNum <= 0) {
      return { ok: false, error: "Clase de documento inválida." };
    }

    const validosNit = (input.comprobantesPorNit || []).filter(
      (c) => Number(c.valorMora) > 0
    );
    const validosFactura = (input.detallePorFactura || []).filter(
      (f) => Number(f.valorMora) > 0 && Boolean(f.facturaEmitidaId)
    );

    if (validosNit.length === 0 || validosFactura.length === 0) {
      return {
        ok: false,
        error: "No hay valores de mora mayores a 0 pendientes por causar.",
      };
    }

    const { data: rel, error: relError } = await supabase
      .from("clase_documento_conceptos")
      .select(
        "id, clase_documento_id, empresa_id, concepto_auxiliar_debito, concepto_auxiliar_credito, concepto_auxiliar_iva_id"
      )
      .eq("empresa_id", empNum)
      .eq("clase_documento_id", claseNum)
      .maybeSingle();

    if (relError) {
      return {
        ok: false,
        error: `Error consultando clase_documento_conceptos: ${relError.message}`,
      };
    }

    const debitoId = rel?.concepto_auxiliar_debito
      ? Number(rel.concepto_auxiliar_debito)
      : null;
    const creditoId = rel?.concepto_auxiliar_credito
      ? Number(rel.concepto_auxiliar_credito)
      : null;
    const ivaId = rel?.concepto_auxiliar_iva_id
      ? Number(rel.concepto_auxiliar_iva_id)
      : null;

    // Validación estricta: ambos conceptos auxiliares (débito y crédito) son obligatorios
    if (!debitoId || !creditoId) {
      return {
        ok: false,
        error:
          "La clase de documento debe tener parametrizados tanto el concepto auxiliar Débito como el Crédito en clase_documento_conceptos.",
      };
    }

    const { data: consRow, error: consError } = await supabase
      .from("consecutivos")
      .select("id, prefijo, ultimo_numero, longitud_numero")
      .eq("empresa_id", empNum)
      .eq("clase_documento_id", claseNum)
      .maybeSingle();

    if (consError || !consRow) {
      return {
        ok: false,
        error: `No se encontró consecutivo para empresa ${empNum} y clase ${claseNum}: ${
          consError?.message || "registro inexistente"
        }`,
      };
    }

    consecutivoIdRow = Number(consRow.id);
    consecutivoInicial = Number(consRow.ultimo_numero ?? 0);
    let consecutivoActual = consecutivoInicial;

    const prefijo = String(consRow.prefijo ?? "").trim();
    const longitudNumero = Math.max(1, Number(consRow.longitud_numero ?? 6));

    let comprobantesCreados = 0;
    let facturasCausadasTotal = 0;

    for (const item of validosNit) {
      const siguienteNumero = consecutivoActual + 1;
      const numeroFormateado = String(siguienteNumero).padStart(
        longitudNumero,
        "0"
      );
      const numeroDoc = prefijo ? `${prefijo}${numeroFormateado}` : numeroFormateado;
      const montoMora = Number(Number(item.valorMora).toFixed(2));
      const montoIva =
        ivaId && Number(item.ivaMora || 0) > 0
          ? Number(Number(item.ivaMora).toFixed(2))
          : 0;
      const totalDebitoCliente = Number((montoMora + montoIva).toFixed(2));
      const terceroVal = item.clienteId ?? null;

      const lineas: Array<Record<string, any>> = [
        {
          transaccion_id: 0, // se asigna tras insertar la cabecera
          concepto_auxiliar_id: debitoId,
          tercero_id: terceroVal,
          debito: totalDebitoCliente,
          credito: 0,
          fecha_contable: fechaContableIso,
        },
        {
          transaccion_id: 0,
          concepto_auxiliar_id: creditoId,
          tercero_id: terceroVal,
          debito: 0,
          credito: montoMora,
          fecha_contable: fechaContableIso,
        },
      ];

      if (ivaId && montoIva > 0) {
        lineas.push({
          transaccion_id: 0,
          concepto_auxiliar_id: ivaId,
          tercero_id: terceroVal,
          debito: 0,
          credito: montoIva,
          fecha_contable: fechaContableIso,
        });
      }

      // Validación estricta de cuadre contable antes de grabar
      const sumaDebitos = Number(
        lineas.reduce((acc, l) => acc + Number(l.debito || 0), 0).toFixed(2)
      );
      const sumaCreditos = Number(
        lineas.reduce((acc, l) => acc + Number(l.credito || 0), 0).toFixed(2)
      );
      const diferenciaCuadre = Number((sumaDebitos - sumaCreditos).toFixed(2));

      if (Math.abs(diferenciaCuadre) > 0.01) {
        const msg = await ejecutarRollback(
          `Comprobante descuadrado para NIT ${
            item.clienteNit || item.clienteNombre
          } (Débito: ${sumaDebitos}, Crédito: ${sumaCreditos}, Diferencia: ${diferenciaCuadre}).`
        );
        return { ok: false, error: msg };
      }

      const payloadTx: Record<string, any> = {
        empresa_id: empNum,
        sucursal_id: sucNum,
        clase_documento_id: claseNum,
        numero_documento: numeroDoc,
        fecha_emision: fechaContableIso,
        fecha_vencimiento: null,
        glosa_concepto: `Causación interés de mora NIIF (${input.tasaMoraAnual}% E.A.) - ${
          item.clienteNombre
        } (${item.clienteNit || "S/N"})`,
        modulo_origen: "FACTURAS_EMITIDAS",
        estado: estadoTx,
        tercero_id: terceroVal,
        fecha_contable: fechaContableIso,
      };

      if (input.usuarioUuid) {
        payloadTx.creado_por_user_id = input.usuarioUuid;
      }

      const { data: txInsertada, error: txError } = await supabase
        .from("transacciones")
        .insert(payloadTx)
        .select("id")
        .single();

      if (txError || !txInsertada?.id) {
        const msg = await ejecutarRollback(
          `Error al insertar en transacciones (NIT ${
            item.clienteNit || item.clienteNombre
          }): ${txError?.message || "sin ID"}`
        );
        return { ok: false, error: msg };
      }

      const transaccionId = Number(txInsertada.id);
      transaccionesCreadasIds.push(transaccionId);

      const lineasConTx = lineas.map((l) => ({
        ...l,
        transaccion_id: transaccionId,
      }));

      const { error: detError } = await supabase
        .from("detalle_transacciones")
        .insert(lineasConTx);

      if (detError) {
        const msg = await ejecutarRollback(
          `Error al insertar en detalle_transacciones (NIT ${
            item.clienteNit || item.clienteNombre
          }): ${detError.message}`
        );
        return { ok: false, error: msg };
      }

      const keyNit = (item.clienteNit || item.clienteNombre).trim();
      const facturasDeEsteNit = validosFactura.filter(
        (f) => (f.clienteNit || f.clienteNombre).trim() === keyNit
      );

      if (facturasDeEsteNit.length > 0) {
        const filasMoraDb = facturasDeEsteNit.map((f) => ({
          empresa_id: empNum,
          sucursal_id: f.sucursalId ?? sucNum,
          factura_emitida_id: f.facturaEmitidaId,
          transaccion_id: transaccionId,
          cliente_id: f.clienteId ?? null,
          cliente_nit: f.clienteNit || null,
          cliente_nombre: f.clienteNombre || null,
          fecha_desde: f.fechaDesde,
          fecha_hasta: f.fechaHasta,
          dias_mora: Number(f.diasMora),
          base_saldo: Number(Number(f.baseSaldo).toFixed(2)),
          tasa_anual: Number(Number(f.tasaAnual).toFixed(4)),
          valor_mora: Number(Number(f.valorMora).toFixed(2)),
          iva_mora: ivaId ? Number(Number(f.ivaMora || 0).toFixed(2)) : 0,
          valor_recaudado: 0,
          estado: "Causada",
        }));

        const { error: moraDbError } = await supabase
          .from("mora_facturas_emitidas")
          .insert(filasMoraDb);

        if (moraDbError) {
          const msg = await ejecutarRollback(
            `Comprobante ${numeroDoc} creado, pero falló guardar en mora_facturas_emitidas: ${moraDbError.message}`
          );
          return { ok: false, error: msg };
        }

        facturasCausadasTotal += filasMoraDb.length;
      }

      const { error: updError } = await supabase
        .from("consecutivos")
        .update({
          ultimo_numero: siguienteNumero,
          actualizado_en: new Date().toISOString(),
        })
        .eq("id", consRow.id);

      if (updError) {
        const msg = await ejecutarRollback(
          `Comprobante ${numeroDoc} creado, pero falló actualizar consecutivos: ${updError.message}`
        );
        return { ok: false, error: msg };
      }

      consecutivoActual = siguienteNumero;
      comprobantesCreados += 1;
    }

    return {
      ok: true,
      comprobantesCreados,
      facturasCausadas: facturasCausadasTotal,
      ultimoConsecutivo: consecutivoActual,
    };
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const msg = await ejecutarRollback(rawMsg);
    return { ok: false, error: msg };
  }
}
export async function consultarMoraPendienteCartera(params: {
  empresaId?: number | string | null;
  sucursalId?: number | string | null;
  fechaCorte?: string | null;
}): Promise<{
  success: boolean;
  moraPorFactura: Record<string, number>;
  error?: string;
}> {
  try {
    const supabase = getSupabaseAdmin();
    const empId = await resolverEmpresaId(params.empresaId);
    const sucId =
      params.sucursalId !== null &&
      params.sucursalId !== undefined &&
      String(params.sucursalId).trim() !== "" &&
      Number(params.sucursalId) > 0
        ? Number(params.sucursalId)
        : null;

    let query = supabase
      .from("mora_facturas_emitidas")
      .select(
        "factura_emitida_id, sucursal_id, fecha_hasta, valor_mora, iva_mora, valor_recaudado, estado"
      )
      .eq("empresa_id", empId);

    if (sucId !== null) {
      query = query.eq("sucursal_id", sucId);
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    const moraPorFactura: Record<string, number> = {};
    for (const m of data || []) {
      if (String(m.estado || "").trim().toLowerCase() === "anulada") continue;
      const facId = String(m.factura_emitida_id ?? "")
        .trim()
        .toLowerCase();
      if (!facId) continue;

      const pendiente = Math.max(
        0,
        Number(
          (
            Number(m.valor_mora || 0) +
            Number(m.iva_mora || 0) -
            Number(m.valor_recaudado || 0)
          ).toFixed(2)
        )
      );

      moraPorFactura[facId] = Number(
        ((moraPorFactura[facId] || 0) + pendiente).toFixed(2)
      );
    }

    return {
      success: true,
      moraPorFactura,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      moraPorFactura: {},
      error: msg,
    };
  }
}
export interface EvaluacionCartera {
  saldoActual: number;
  limiteDeuda: number | null;
  porcentajeCumplido: number | null; // Ej: 85.5 significa 85.5% del límite
  cercaDelLimite: boolean;          // >= 90% del límite
  superaOIgualaLimite: boolean;     // >= 100% del límite
  debeBloquearse: boolean;          // >= 90% (cerca, igual o mayor)
}

export function evaluarCarteraTercero(params: {
  saldoActual: number | string | null | undefined;
  limiteDeuda: number | string | null | undefined;
  umbralAlertaPorcentaje?: number; // Por defecto 90%
}): EvaluacionCartera {
  const saldoActual = Math.max(0, Number(params.saldoActual ?? 0) || 0);
  const limiteRaw = Number(params.limiteDeuda);
  const tieneLimite =
    params.limiteDeuda !== null &&
    params.limiteDeuda !== undefined &&
    String(params.limiteDeuda).trim() !== "" &&
    Number.isFinite(limiteRaw) &&
    limiteRaw > 0;

  const limiteDeuda = tieneLimite ? limiteRaw : null;
  const umbral = params.umbralAlertaPorcentaje ?? 90;

  if (!limiteDeuda) {
    return {
      saldoActual,
      limiteDeuda: null,
      porcentajeCumplido: null,
      cercaDelLimite: false,
      superaOIgualaLimite: false,
      debeBloquearse: false,
    };
  }

  const porcentajeCumplido = Number(((saldoActual / limiteDeuda) * 100).toFixed(2));
  const cercaDelLimite = porcentajeCumplido >= umbral;
  const superaOIgualaLimite = saldoActual >= limiteDeuda;

  return {
    saldoActual,
    limiteDeuda,
    porcentajeCumplido,
    cercaDelLimite,
    superaOIgualaLimite,
    debeBloquearse: cercaDelLimite || superaOIgualaLimite,
  };
}