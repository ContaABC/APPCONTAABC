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

      const vencIso = toFechaIso(f.fecha_vencimiento as string | null) || emisionIso;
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