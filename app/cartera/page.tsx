"use client";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

import React, { useEffect, useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import {
  ArrowLeft,
  Wallet,
  Building2,
  MapPin,
  UserCheck,
  Layers,
  BarChart3,
  FileCheck2,
  Percent,
  ArrowRight,
} from "lucide-react";

interface EmpresaOption {
  id: number;
  nombre: string;
}

interface SucursalOption {
  id: number;
  empresa_id: number;
  nombre: string;
}

interface TarjetaTransaccion {
  codigo: string;
  titulo: string;
  descripcion: string;
  ruta: string;
  icono: React.ComponentType<{ className?: string }>;
  badgeBg: string;
  badgeText: string;
}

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

export default function CarteraHubPage() {
  const router = useRouter();

  const [cargando, setCargando] = useState<boolean>(true);
  const [empresaId, setEmpresaId] = useState<string>("1");
  const [sucursalId, setSucursalId] = useState<string>("");

  const [empresas, setEmpresas] = useState<EmpresaOption[]>([]);
  const [sucursales, setSucursales] = useState<SucursalOption[]>([]);

  const [usuarioNombre, setUsuarioNombre] = useState<string>("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState<string>("OPERADOR");
  const [tarjetaActiva, setTarjetaActiva] = useState<string>("TX-CRT-01");

  useEffect(() => {
    async function init() {
      try {
        const client = getBrowserSupabase();
        let uid: string | null = null;
        let emailRespaldo: string | null = null;

        try {
          const { data: authData } = await client.auth.getUser();
          if (authData?.user?.id) {
            uid = authData.user.id;
            emailRespaldo = authData.user.email || null;
          }
        } catch {
          // Respaldo local
        }

        if (!uid) uid = obtenerUsuarioIdLocal();

        let empActiva =
          (typeof window !== "undefined" &&
            (localStorage.getItem("empresa_activa") ||
              localStorage.getItem("empresa_id"))) ||
          getCookieValue("empresa_activa") ||
          "";
        let sucActiva =
          (typeof window !== "undefined" &&
            localStorage.getItem("sucursal_activa")) ||
          getCookieValue("sucursal_activa") ||
          "";

        if (uid) {
          const [perfilRes, permsRes] = await Promise.all([
            client
              .from("usuarios_perfiles")
              .select(
                "nombres, apellidos, email, tipo_usuario, empresa_activa, sucursal_activa"
              )
              .eq("id", uid)
              .maybeSingle(),
            client
              .from("usuario_permisos_tx")
              .select("empresa_id, es_activa")
              .eq("usuario_id", uid),
          ]);

          const perfil = perfilRes.data;
          if (perfil) {
            const nombreCompleto =
              [perfil.nombres, perfil.apellidos]
                .filter(Boolean)
                .join(" ")
                .trim() ||
              perfil.email ||
              emailRespaldo ||
              "USUARIO ACTIVO";
            setUsuarioNombre(nombreCompleto.toUpperCase());
            setTipoUsuario((perfil.tipo_usuario || "OPERADOR").toUpperCase());

            if (!empActiva && perfil.empresa_activa) {
              empActiva = String(perfil.empresa_activa);
            }
            if (!sucActiva && perfil.sucursal_activa) {
              sucActiva = String(perfil.sucursal_activa);
            }
          } else if (emailRespaldo) {
            setUsuarioNombre(emailRespaldo.toUpperCase());
          }

          const activaRow = (permsRes.data || []).find((p: any) => p.es_activa);
          if (activaRow?.empresa_id) {
            empActiva = String(activaRow.empresa_id);
          }
        }

        const [empRes, sucRes] = await Promise.all([
          client.from("empresas").select("*").order("id", { ascending: true }),
          client.from("sucursales").select("*").order("id", { ascending: true }),
        ]);

        const emps: EmpresaOption[] = (empRes.data || []).map((e: any) => ({
          id: Number(e.id),
          nombre:
            String(e.razon_social || "").trim() ||
            String(e.nombre_comercial || "").trim() ||
            String(e.nombre || "").trim() ||
            `Empresa #${e.id}`,
        }));

        const sucs: SucursalOption[] = (sucRes.data || []).map((s: any) => ({
          id: Number(s.id),
          empresa_id: Number(s.empresa_id),
          nombre: String(
            s.nombre || s.nombre_sucursal || s.descripcion || `Sucursal #${s.id}`
          ).trim(),
        }));

        const empResuelta =
          Number(empActiva) > 0
            ? String(Number(empActiva))
            : emps[0]
            ? String(emps[0].id)
            : "1";

        setEmpresas(emps);
        setSucursales(sucs);
        setEmpresaId(empResuelta);
        setSucursalId(sucActiva || "");
      } finally {
        setCargando(false);
      }
    }

    init();
  }, []);

  const empresaNombre = useMemo(() => {
    const found = empresas.find((e) => String(e.id) === String(empresaId));
    return found ? found.nombre.toUpperCase() : "EMPRESA ACTIVA";
  }, [empresas, empresaId]);

  const sucursalNombre = useMemo(() => {
    if (!sucursalId) return empresaNombre;
    const found = sucursales.find((s) => String(s.id) === String(sucursalId));
    return found ? found.nombre.toUpperCase() : empresaNombre;
  }, [sucursales, sucursalId, empresaNombre]);

  const construirRutaConContexto = (rutaBase: string) => {
    const params = new URLSearchParams();
    if (empresaId) params.set("empresaId", String(empresaId));
    if (sucursalId) params.set("sucursalId", String(sucursalId));
    const qs = params.toString();
    return qs ? `${rutaBase}?${qs}` : rutaBase;
  };

  const tarjetas: TarjetaTransaccion[] = [
    {
      codigo: "TX-CRT-01",
      titulo: "1. Saldos por Cliente",
      descripcion:
        "Saldos adeudados a una fecha de corte por cliente, análisis de vencimiento por factura y exportación a Excel.",
      ruta: "/cartera/saldos-cliente",
      icono: Layers,
      badgeBg: "bg-indigo-50 dark:bg-indigo-950/60",
      badgeText: "text-indigo-600 dark:text-indigo-400",
    },
    {
      codigo: "TX-CRT-02",
      titulo: "2. Informes y Flujos por Vigencias",
      descripcion:
        "Flujo de pagos por cliente o consolidado, flujo de ventas por cliente y análisis de facturación y cobro por años.",
      ruta: "/cartera/informes-vigencias",
      icono: BarChart3,
      badgeBg: "bg-emerald-50 dark:bg-emerald-950/60",
      badgeText: "text-emerald-600 dark:text-emerald-400",
    },
    {
      codigo: "TX-CRT-03",
      titulo: "3. Informes Entes de Control",
      descripcion:
        "TX configurable para definir y exportar la información de cartera requerida por los entes de control.",
      ruta: "/cartera/entes-control",
      icono: FileCheck2,
      badgeBg: "bg-amber-50 dark:bg-amber-950/60",
      badgeText: "text-amber-600 dark:text-amber-400",
    },
    {
      codigo: "TX-CRT-04",
      titulo: "4. Cálculo de Mora y Reconocimiento",
      descripcion:
        "Cálculo de intereses/sanciones de mora sobre saldos vencidos y contabilización de su reconocimiento.",
      ruta: "/cartera/mora",
      icono: Percent,
      badgeBg: "bg-rose-50 dark:bg-rose-950/60",
      badgeText: "text-rose-600 dark:text-rose-400",
    },
  ];

  return (
    <div className="min-h-screen bg-zinc-50/70 dark:bg-zinc-950 px-4 py-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* ENCABEZADO SUPERIOR */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-5 py-3.5 rounded-2xl shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => router.push("/")}
              title="Volver al inicio"
              aria-label="Volver al inicio"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <Wallet className="w-5 h-5" />
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-extrabold text-zinc-900 dark:text-zinc-100 leading-tight">
                  ContaABC
                </h1>
                <span className="text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 px-2.5 py-0.5 rounded-full border border-blue-200 dark:border-blue-800 whitespace-nowrap">
                  Módulo Cartera y Cobranza
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Saldos a fecha, vencimientos, flujos por vigencias, entes de control y mora.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-2 bg-zinc-50 dark:bg-zinc-800/70 px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs whitespace-nowrap">
              <span className="inline-flex items-center gap-1.5 font-bold text-indigo-600 dark:text-indigo-400">
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                {cargando ? "CARGANDO..." : empresaNombre}
              </span>
              <span className="text-zinc-300 dark:text-zinc-600">|</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-600 dark:text-zinc-300">
                <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                {cargando ? "CARGANDO..." : sucursalNombre}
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

        {/* GRILLA DE 4 TARJETAS DE TRANSACCIÓN */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {tarjetas.map((t) => {
            const Icono = t.icono;
            const seleccionada = tarjetaActiva === t.codigo;

            return (
              <div
                key={t.codigo}
                onClick={() => {
                  setTarjetaActiva(t.codigo);
                  router.push(construirRutaConContexto(t.ruta));
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setTarjetaActiva(t.codigo);
                    router.push(construirRutaConContexto(t.ruta));
                  }
                }}
                className={`group bg-white dark:bg-zinc-900 rounded-2xl p-6 shadow-sm transition-all cursor-pointer flex flex-col justify-between min-h-[195px] border ${
                  seleccionada
                    ? "border-blue-500 ring-1 ring-blue-500/30"
                    : "border-zinc-200 dark:border-zinc-800 hover:border-blue-400 dark:hover:border-blue-600"
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl ${t.badgeBg} ${t.badgeText} flex items-center justify-center shrink-0`}
                    >
                      <Icono className="w-5 h-5" />
                    </div>

                    <span className="text-[11px] font-mono font-semibold text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 px-2.5 py-1 rounded-full">
                      {t.codigo}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <h2 className="text-base font-extrabold text-zinc-900 dark:text-zinc-100">
                      {t.titulo}
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                      {t.descripcion}
                    </p>
                  </div>
                </div>

                <div className="pt-5 mt-4 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 dark:text-blue-400 group-hover:translate-x-0.5 transition-transform">
                    <span>Acceder a la transacción</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}