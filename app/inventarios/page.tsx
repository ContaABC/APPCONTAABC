"use client";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  MapPin,
  UserCheck,
  Boxes,
  Settings,
  ShoppingBag,
  BadgeDollarSign,
  Search,
  ClipboardCheck,
} from "lucide-react";

interface SubmoduloInv {
  id: string;
  titulo: string;
  descripcion: string;
  etiqueta: string;
  ruta: string;
  disponible: boolean;
  icon: React.ComponentType<{ className?: string }>;
  colorBg: string;
  colorText: string;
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

export default function InventariosPrincipalPage() {
  const router = useRouter();
  const [cargando, setCargando] = useState(true);
  const [usuarioNombre, setUsuarioNombre] = useState("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState("OPERADOR");
  const [empresaNombre, setEmpresaNombre] = useState("EMPRESA ACTIVA");
  const [sucursalNombre, setSucursalNombre] = useState("SUCURSAL ACTIVA");

  useEffect(() => {
    async function cargarContextoActual() {
      let uid: string | null = null;
      let emailRespaldo: string | null = null;

      try {
        const { data } = await supabase.auth.getUser();
        if (data?.user?.id) {
          uid = data.user.id;
          emailRespaldo = data.user.email || null;
        }
      } catch {
        // Continuar con respaldo local
      }

      if (!uid) {
        uid = obtenerUsuarioIdLocal();
      }

      if (!uid) {
        router.replace("/login");
        return;
      }

      const { data: perfil } = await supabase
        .from("usuarios_perfiles")
        .select("nombres, apellidos, email, tipo_usuario, empresa_activa, sucursal_activa")
        .eq("id", uid)
        .maybeSingle();

      const nombreCompleto =
        [perfil?.nombres, perfil?.apellidos].filter(Boolean).join(" ").trim() ||
        perfil?.email ||
        emailRespaldo ||
        "USUARIO ACTIVO";

      setUsuarioNombre(nombreCompleto.toUpperCase());
      setTipoUsuario((perfil?.tipo_usuario || "OPERADOR").toUpperCase());

      let empNombre =
        typeof window !== "undefined"
          ? window.localStorage.getItem("empresa_activa_nombre")
          : null;
      let sucNombre =
        typeof window !== "undefined"
          ? window.localStorage.getItem("sucursal_activa_nombre")
          : null;

      const empId =
        perfil?.empresa_activa ||
        (typeof window !== "undefined" ? window.localStorage.getItem("empresa_activa") : null);

      const sucId =
        perfil?.sucursal_activa ||
        (typeof window !== "undefined" ? window.localStorage.getItem("sucursal_activa") : null);

      if (!empNombre && empId) {
        const { data: empData } = await supabase
          .from("empresas")
          .select("razon_social, nombre_comercial")
          .eq("id", empId)
          .maybeSingle();
        empNombre = empData?.razon_social || empData?.nombre_comercial || null;
      }

      if (!sucNombre && sucId) {
        const { data: sucData } = await supabase
          .from("sucursales")
          .select("nombre")
          .eq("id", sucId)
          .maybeSingle();
        sucNombre = sucData?.nombre || null;
      }

      setEmpresaNombre((empNombre || "EMPRESA PRINCIPAL").toUpperCase());
      setSucursalNombre((sucNombre || "SUCURSAL PRINCIPAL").toUpperCase());
      setCargando(false);
    }

    cargarContextoActual();
  }, [router]);

  const submodulos: SubmoduloInv[] = [
    {
      id: "configuracion",
      titulo: "Configuración",
      descripcion:
        "Bodegas, parámetros de códigos, clases, catálogo de artículos y traslados.",
      etiqueta: "Maestros",
      ruta: "/inventarios/configuracion",
      disponible: true,
      icon: Settings,
      colorBg: "bg-indigo-50 dark:bg-indigo-950/50",
      colorText: "text-indigo-600 dark:text-indigo-400",
    },
    {
      id: "compras",
      titulo: "Compras",
      descripcion:
        "Pedidos internos/externos, órdenes de compra, recepciones, pagos y notas.",
      etiqueta: "Abastecimiento",
      ruta: "/inventarios/compras/ordenes-pedidos",
      disponible: true,
      icon: ShoppingBag,
      colorBg: "bg-amber-50 dark:bg-amber-950/50",
      colorText: "text-amber-600 dark:text-amber-400",
    },
    {
      id: "ventas",
      titulo: "Ventas",
      descripcion:
        "Pedidos internos/externos, facturación de ventas, notas DB/CR y análisis.",
      etiqueta: "Comercial",
      ruta: "/inventarios/ventas",
      disponible: false,
      icon: BadgeDollarSign,
      colorBg: "bg-emerald-50 dark:bg-emerald-950/50",
      colorText: "text-emerald-600 dark:text-emerald-400",
    },
    {
      id: "consultas",
      titulo: "Consultas",
      descripcion:
        "Movimientos por clases/artículos, compras, ventas y análisis de rotación/reposición.",
      etiqueta: "Reportes",
      ruta: "/inventarios/consultas",
      disponible: false,
      icon: Search,
      colorBg: "bg-cyan-50 dark:bg-cyan-950/50",
      colorText: "text-cyan-600 dark:text-cyan-400",
    },
    {
      id: "procesos",
      titulo: "Reportes y Procesos",
      descripcion:
        "Toma física de inventarios, ajustes por faltantes/sobrantes y conciliaciones.",
      etiqueta: "Control",
      ruta: "/inventarios/procesos",
      disponible: false,
      icon: ClipboardCheck,
      colorBg: "bg-violet-50 dark:bg-violet-950/50",
      colorText: "text-violet-600 dark:text-violet-400",
    },
  ];

  if (cargando) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-500 text-sm">
        Cargando Módulo de Inventarios y Bodega...
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6">
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-5 py-3.5 rounded-2xl shadow-sm flex flex-col xl:flex-row justify-between items-start xl:items-center gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => router.push("/")}
            title="Volver al Menú Principal"
            aria-label="Volver al Menú Principal"
            className="inline-flex items-center justify-center p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-blue-600 text-white shadow-sm shrink-0">
              <Boxes className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-100 leading-tight">
                  ContaABC
                </h1>
                <span className="text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 px-2.5 py-0.5 rounded-full border border-blue-200/80 dark:border-blue-800 whitespace-nowrap">
                  Módulo Inventarios y Bodega
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Configuración, compras, ventas, consultas y control de inventarios.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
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
              <p className="font-bold text-zinc-800 dark:text-zinc-200">{usuarioNombre}</p>
              <span className="text-[10px] font-bold uppercase text-blue-600 dark:text-blue-400">
                {tipoUsuario}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {submodulos.map((sub) => {
          const Icono = sub.icon;
          return (
            <div
              key={sub.id}
              onClick={() => {
                if (sub.disponible) {
                  router.push(sub.ruta);
                }
              }}
              className={`p-6 rounded-2xl border transition flex flex-col justify-between shadow-sm ${
                sub.disponible
                  ? "bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:border-blue-400 hover:shadow-md cursor-pointer"
                  : "bg-zinc-50/70 dark:bg-zinc-900/50 border-zinc-200/70 dark:border-zinc-800/70 opacity-75 cursor-not-allowed"
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className={`p-2.5 rounded-xl ${sub.colorBg} ${sub.colorText}`}>
                    <Icono className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-200/70 dark:border-zinc-700">
                    {sub.disponible ? sub.etiqueta : "Próximamente"}
                  </span>
                </div>

                <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100 mb-1">
                  {sub.titulo}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  {sub.descripcion}
                </p>
              </div>

              <div className="mt-5 pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-xs font-semibold">
                <span className={sub.disponible ? "text-blue-600 dark:text-blue-400" : "text-zinc-400"}>
                  {sub.disponible ? "Acceder al submódulo" : "En desarrollo"}
                </span>
                {sub.disponible && <ArrowRight className="w-4 h-4 text-blue-600 dark:text-blue-400" />}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}