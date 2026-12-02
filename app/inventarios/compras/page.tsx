"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import {
  ArrowLeft,
  ArrowRight,
  ShoppingCart,
  ClipboardList,
  FileText,
  ClipboardCheck,
  Receipt,
  FileDiff,
  Building2,
  MapPin,
} from "lucide-react";

interface OpcionCompra {
  titulo: string;
  descripcion: string;
  href: string;
  badge: string;
  colorIcono: string;
  colorBadge: string;
  icono: React.ComponentType<{ className?: string }>;
}

const OPCIONES_COMPRAS: OpcionCompra[] = [
  {
    titulo: "Órdenes de Compra",
    descripcion:
      "Creación, aprobación, consulta y seguimiento de órdenes de compra a proveedores.",
    href: "/inventarios/compras/ordenes-compra",
    badge: "Abastecimiento",
    colorIcono: "bg-indigo-600 text-white",
    colorBadge:
      "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800",
    icono: FileText,
  },
  {
    titulo: "Órdenes de Pedido",
    descripcion:
      "Gestión de solicitudes internas, cotizaciones y pedidos previos a la orden de compra.",
    href: "/inventarios/compras/ordenes-pedidos",
    badge: "Solicitudes",
    colorIcono: "bg-blue-600 text-white",
    colorBadge:
      "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800",
    icono: ClipboardList,
  },
  {
    titulo: "Recibo Órdenes de Compra",
    descripcion:
      "Recepción física de mercancía, cruce automático contra XML DIAN y generación de factura.",
    href: "/inventarios/compras/recibo-oc",
    badge: "Recepción & XML",
    colorIcono: "bg-emerald-600 text-white",
    colorBadge:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
    icono: ClipboardCheck,
  },
  {
    titulo: "Facturas de Compras",
    descripcion:
      "Registro, consulta, causación contable NIIF y control de saldos de facturas recibidas.",
    href: "/inventarios/compras/facturas",
    badge: "Causación",
    colorIcono: "bg-amber-600 text-white",
    colorBadge:
      "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
    icono: Receipt,
  },
  {
    titulo: "Notas a Facturas",
    descripcion:
      "Notas crédito y débito por devoluciones, descuentos o ajustes sobre facturas de compra.",
    href: "/inventarios/compras/notas",
    badge: "Ajustes & Devoluciones",
    colorIcono: "bg-rose-600 text-white",
    colorBadge:
      "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800",
    icono: FileDiff,
  },
];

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

export default function SubmoduloComprasPage() {
  const router = useRouter();
  const [empresaNombre, setEmpresaNombre] = useState<string>("");
  const [sucursalNombre, setSucursalNombre] = useState<string>("");

  useEffect(() => {
  let cancelado = false;

  async function cargarNombres() {
    const empId =
      localStorage.getItem("empresa_activa") ||
      localStorage.getItem("empresa_id") ||
      getCookieValue("empresa_activa") ||
      "";
    const sucId =
      localStorage.getItem("sucursal_activa") ||
      localStorage.getItem("sucursal_id") ||
      getCookieValue("sucursal_activa") ||
      "";

    const empNomStorage = localStorage.getItem("empresa_nombre") || "";
    const sucNomStorage = localStorage.getItem("sucursal_nombre") || "";

    if (empNomStorage) setEmpresaNombre(empNomStorage);
    if (sucNomStorage) setSucursalNombre(sucNomStorage);

    const client = getBrowserSupabase();
    const empNum = Number(empId);

    if (empId && Number.isFinite(empNum) && empNum > 0) {
      const { data: empData } = await client
        .from("empresas")
        .select("razon_social, nombre_comercial")
        .eq("id", empNum)
        .maybeSingle();

      if (!cancelado && empData) {
        const nombreEmp =
          String(empData.razon_social || "").trim() ||
          String(empData.nombre_comercial || "").trim();
        if (nombreEmp) setEmpresaNombre(nombreEmp);
      }
    }

    const sucNum = Number(sucId);
    if (sucId && Number.isFinite(sucNum) && sucNum > 0) {
      const { data: sucData } = await client
        .from("sucursales")
        .select("*")
        .eq("id", sucNum)
        .maybeSingle();

      if (!cancelado && sucData) {
        const nombreSuc =
          String(
            sucData.nombre ||
              sucData.nombre_sucursal ||
              sucData.descripcion ||
              ""
          ).trim();
        if (nombreSuc) {
          setSucursalNombre(nombreSuc);
          return;
        }
      }
    }

    // Fallback: si no hay sucId o no devolvió fila, buscar la primera sucursal de la empresa
    if (empId && Number.isFinite(empNum) && empNum > 0) {
      const { data: listaSuc } = await client
        .from("sucursales")
        .select("*")
        .eq("empresa_id", empNum)
        .order("id", { ascending: true })
        .limit(1);

      if (!cancelado && listaSuc && listaSuc.length > 0) {
        const s = listaSuc[0];
        const nombreSuc = String(
          s.nombre || s.nombre_sucursal || s.descripcion || ""
        ).trim();
        if (nombreSuc) {
          setSucursalNombre(nombreSuc);
          return;
        }
      }
    }

    if (!cancelado && !sucNomStorage) {
      setSucursalNombre("Sucursal Principal");
    }
  }

  cargarNombres();
  return () => {
    cancelado = true;
  };
}, []);

  return (
    <div className="max-w-7xl mx-auto px-4 py-5 space-y-5">
      {/* ENCABEZADO */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-4 py-3 rounded-2xl shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => router.push("/inventarios")}
            title="Volver a Inventarios"
            className="inline-flex items-center justify-center p-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="p-2.5 rounded-xl bg-indigo-600 text-white shadow-sm shrink-0">
            <ShoppingCart className="w-5 h-5" />
          </div>

          <div className="min-w-0">
            <h1 className="text-base font-extrabold text-zinc-900 dark:text-zinc-100 truncate">
              Módulo de Compras y Abastecimiento
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              Flujo completo: pedidos, órdenes de compra, recepción con XML, facturas y notas.
            </p>
          </div>
        </div>

        {(empresaNombre || sucursalNombre) && (
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold shrink-0">
            {empresaNombre && (
              <span className="inline-flex items-center gap-1.5 text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 px-3 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800">
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                {empresaNombre.toUpperCase()}
              </span>
            )}
            {sucursalNombre && (
              <span className="inline-flex items-center gap-1.5 text-zinc-700 dark:text-zinc-200 bg-zinc-50 dark:bg-zinc-800 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700">
                <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                {sucursalNombre.toUpperCase()}
              </span>
            )}
          </div>
        )}
      </div>

      {/* GRID DE OPCIONES */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {OPCIONES_COMPRAS.map((op) => {
          const Icono = op.icono;
          return (
            <Link
              key={op.href}
              href={op.href}
              className="group bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-indigo-400 dark:hover:border-indigo-600 rounded-2xl p-4 shadow-sm hover:shadow-md transition-all flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className={`p-2.5 rounded-xl shadow-xs ${op.colorIcono}`}>
                    <Icono className="w-5 h-5" />
                  </div>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${op.colorBadge}`}
                  >
                    {op.badge}
                  </span>
                </div>

                <div>
                  <h2 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                    {op.titulo}
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                    {op.descripcion}
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-xs font-bold text-indigo-600 dark:text-indigo-400">
                <span>Ingresar</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}