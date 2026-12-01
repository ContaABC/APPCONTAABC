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
  Settings,
  Warehouse,
  Hash,
  Tags,
  Package,
  ArrowLeftRight,
} from "lucide-react";

interface OpcionConfig {
  codigo: string;
  titulo: string;
  descripcion: string;
  ruta: string;
  disponible: boolean;
  icon: React.ComponentType<{ className?: string }>;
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

export default function ConfiguracionInventariosPage() {
  const router = useRouter();
  const [cargando, setCargando] = useState(true);
  const [usuarioNombre, setUsuarioNombre] = useState("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState("OPERADOR");
  const [empresaNombre, setEmpresaNombre] = useState("EMPRESA ACTIVA");
  const [sucursalNombre, setSucursalNombre] = useState("SUCURSAL ACTIVA");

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

    init();
  }, [router]);

  const opciones: OpcionConfig[] = [
    {
      codigo: "1.1",
      titulo: "Bodegas",
      descripcion: "Administración de bodegas por empresa y sucursal.",
      ruta: "/inventarios/bodegas",
      disponible: true,
      icon: Warehouse,
    },
    {
      codigo: "1.2",
      titulo: "Parámetros de Códigos",
      descripcion: "Reglas de codificación y consecutivos de 6 dígitos por empresa.",
      ruta: "/inventarios/codificacion",
      disponible: true,
      icon: Hash,
    },
    {
      codigo: "1.3",
      titulo: "Clases de Artículos",
      descripcion: "Clasificación y agrupación de artículos para informes y saldos.",
      ruta: "/inventarios/configuracion/clases",
      disponible: true,
      icon: Tags,
    },
    {
      codigo: "1.4",
      titulo: "Catálogo de Artículos",
      descripcion: "Maestro de artículos (Uso Interno, Venta o Ambos), costos y stock.",
      ruta: "/inventarios/configuracion/articulos",
      disponible: true,
      icon: Package,
    },
    {
      codigo: "1.5",
      titulo: "Traslados entre Bodegas",
      descripcion: "Movimientos internos de mercancía e insumos entre bodegas.",
      ruta: "/inventarios/movimientos/traslados",
      disponible: true,
      icon: ArrowLeftRight,
    },
  ];

  if (cargando) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-500 text-sm">
        Cargando Configuración de Inventarios...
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
            onClick={() => router.push("/inventarios")}
            title="Volver a Inventarios"
            aria-label="Volver a Inventarios"
            className="inline-flex items-center justify-center p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-indigo-600 text-white shadow-sm shrink-0">
              <Settings className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-100 leading-tight">
                  1. Configuración
                </h1>
                <span className="text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 px-2.5 py-0.5 rounded-full border border-indigo-200/80 dark:border-indigo-800 whitespace-nowrap">
                  Inventarios y Bodega
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Maestros, parametrización de códigos, clases, artículos y traslados.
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

      {/* OPCIONES DE CONFIGURACIÓN */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {opciones.map((op) => {
          const Icono = op.icon;
          return (
            <div
              key={op.codigo}
              onClick={() => {
                if (op.disponible) {
                  router.push(op.ruta);
                }
              }}
              className={`p-6 rounded-2xl border transition flex flex-col justify-between shadow-sm ${
                op.disponible
                  ? "bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:border-indigo-400 hover:shadow-md cursor-pointer"
                  : "bg-zinc-50/70 dark:bg-zinc-900/50 border-zinc-200/70 dark:border-zinc-800/70 opacity-75 cursor-not-allowed"
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600">
                    <Icono className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200/70 dark:border-zinc-700">
                    {op.codigo}
                  </span>
                </div>

                <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100 mb-1">
                  {op.titulo}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  {op.descripcion}
                </p>
              </div>

              <div className="mt-5 pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-xs font-semibold">
                <span className={op.disponible ? "text-indigo-600 dark:text-indigo-400" : "text-zinc-400"}>
                  {op.disponible ? "Abrir opción" : "En desarrollo"}
                </span>
                {op.disponible && <ArrowRight className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}