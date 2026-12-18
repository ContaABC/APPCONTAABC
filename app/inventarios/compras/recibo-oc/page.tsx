"use client";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import XmlUploader from "@/components/xml-uploader";
import {
  ArrowLeft,
  Building2,
  MapPin,
  UserCheck,
  ClipboardCheck,
  Receipt,
  CheckCircle2,
  AlertTriangle,
  Eye,
  EyeOff,
  FileCode2,
} from "lucide-react";
import {
  listarOcsParaRecibo,
  obtenerDetalleOcParaRecibo,
  registrarReciboOcYFactura,
  type OcPendienteRecibo,
  type DetalleOcRecibo,
  type ConceptoAuxiliarOption,
  type EmpresaOption,
  type SucursalOption,
  type ClaseDocumentoOption,
} from "./actions";

const SIN_FLECHAS_NUM =
  "[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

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

function getEmpresaActivaStorage(): string {
  if (typeof window === "undefined") return "";
  return (
    localStorage.getItem("empresa_activa") ||
    localStorage.getItem("empresa_id") ||
    getCookieValue("empresa_activa") ||
    ""
  );
}

function getSucursalActivaStorage(): string {
  if (typeof window === "undefined") return "";
  return (
    localStorage.getItem("sucursal_activa") ||
    getCookieValue("sucursal_activa") ||
    ""
  );
}

function limpiarNombreSinCorreo(valor?: string | null): string {
  const txt = String(valor || "").trim();
  if (!txt || txt.includes("@")) return "";
  return txt;
}

function formatoMoneda(val: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(Number(val || 0));
}

function normalizarTextoCruce(txt: string) {
  return String(txt || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface LineaCruceUi extends DetalleOcRecibo {
  cantidad_a_recibir: number;
  cuadra_cantidad: boolean;
  cuadra_costo: boolean;
  cuadra_iva: boolean;
  motivo_diferencia: string[];
}

function parsearLineasXmlParaCruce(xmlText: string) {
  const parser = new DOMParser();
  const outerDoc = parser.parseFromString(xmlText, "application/xml");

  const getAllByLocal = (parent: Element | Document, tag: string) =>
    Array.from(parent.getElementsByTagName("*")).filter(
      (el) => el.localName.toLowerCase() === tag.toLowerCase()
    );

  const getFirstText = (parent: Element | Document, tags: string[]) => {
    for (const tag of tags) {
      const found = getAllByLocal(parent, tag)[0];
      const txt = found?.textContent?.trim();
      if (txt) return txt;
    }
    return "";
  };

  let doc: Document = outerDoc;
  const externalRefs = getAllByLocal(outerDoc, "ExternalReference");
  for (const extRef of externalRefs) {
    const desc = getFirstText(extRef, ["Description"]);
    if (desc && (desc.includes("<Invoice") || desc.includes("<CreditNote"))) {
      const parsedInner = parser.parseFromString(desc, "application/xml");
      if (!parsedInner.getElementsByTagName("parsererror")[0]) {
        doc = parsedInner;
        break;
      }
    }
  }

  const numeroDoc =
    getFirstText(doc, ["ID", "NumeroFactura"]) ||
    getFirstText(outerDoc, ["ParentDocumentID"]);
  const cufe = getFirstText(doc, ["UUID", "CUFE"]);
  const fechaEmision =
    getFirstText(doc, ["IssueDate", "FechaEmision"]) ||
    getFirstText(outerDoc, ["IssueDate"]);

  const monetaryTotal = getAllByLocal(doc, "LegalMonetaryTotal")[0] || doc;
  const subtotalXml = Number(
    getFirstText(monetaryTotal, ["LineExtensionAmount", "Subtotal"]) || 0
  );
  const totalXml = Number(
    getFirstText(monetaryTotal, [
      "PayableAmount",
      "TaxInclusiveAmount",
      "Total",
    ]) || 0
  );

  let lineNodes = getAllByLocal(doc, "InvoiceLine");
  if (lineNodes.length === 0) {
    lineNodes = getAllByLocal(doc, "CreditNoteLine");
  }

  const itemsXml: {
    codigo: string;
    nombre: string;
    cantidad: number;
    costo_unitario: number;
    porcentaje_iva: number;
  }[] = [];

  for (const node of lineNodes) {
    const itemNode = getAllByLocal(node, "Item")[0] || node;

    const codigo =
      getFirstText(itemNode, [
        "SellersItemIdentification",
        "StandardItemIdentification",
        "ItemID",
      ]) ||
      getFirstText(node, ["ID"]) ||
      "";

    const nombre =
      getFirstText(itemNode, ["Description", "Name"]) ||
      getFirstText(node, ["Description", "Name"]) ||
      "";

    const cantidad = Number(
      getFirstText(node, [
        "InvoicedQuantity",
        "CreditedQuantity",
        "Quantity",
      ]) || 0
    );

    const lineExt = Number(getFirstText(node, ["LineExtensionAmount"]) || 0);
    const priceNode = getAllByLocal(node, "Price")[0];
    let costo = Number(
      (priceNode ? getFirstText(priceNode, ["PriceAmount"]) : "") ||
        getFirstText(node, ["PriceAmount"]) ||
        0
    );
    if ((!costo || costo <= 0) && cantidad > 0 && lineExt > 0) {
      costo = Number((lineExt / cantidad).toFixed(2));
    }

    let pctIva = 0;
    const taxSubtotals = getAllByLocal(node, "TaxSubtotal");
    for (const ts of taxSubtotals) {
      const pctStr = getFirstText(ts, ["Percent"]);
      if (pctStr !== "") {
        const pctNum = Number(pctStr);
        if (Number.isFinite(pctNum)) {
          pctIva = pctNum;
          break;
        }
      }
    }

    if (codigo || nombre || cantidad > 0 || costo > 0) {
      itemsXml.push({
        codigo: codigo.trim(),
        nombre: nombre.trim().replace(/\s+/g, " "),
        cantidad: Number.isFinite(cantidad) ? cantidad : 0,
        costo_unitario: Number.isFinite(costo) ? costo : 0,
        porcentaje_iva: Number.isFinite(pctIva) ? pctIva : 0,
      });
    }
  }

  return {
    numeroDoc,
    cufe,
    fechaEmision: /^\d{4}-\d{2}-\d{2}$/.test(fechaEmision) ? fechaEmision : "",
    subtotalXml: Number.isFinite(subtotalXml) ? subtotalXml : 0,
    totalXml: Number.isFinite(totalXml) ? totalXml : 0,
    itemsXml,
  };
}

function InputMonedaEditable({
  value,
  onChange,
  className = "",
}: {
  value: number;
  onChange: (nuevoValor: number) => void;
  className?: string;
}) {
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(String(value ?? 0));

  useEffect(() => {
    if (!editando) {
      setTexto(String(value ?? 0));
    }
  }, [value, editando]);

  if (editando) {
    return (
      <input
        type="number"
        step="any"
        autoFocus
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          const num = Number(e.target.value);
          if (Number.isFinite(num) && num >= 0) {
            onChange(num);
          }
        }}
        onBlur={() => {
          setEditando(false);
          const num = Math.max(0, Number(texto || 0));
          onChange(Number.isFinite(num) ? num : 0);
        }}
        className={`px-2 py-1 rounded-lg border border-indigo-400 bg-white dark:bg-zinc-900 font-mono text-right ${SIN_FLECHAS_NUM} ${className}`}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => setEditando(true)}
      title="Clic para editar valor"
      className={`px-2 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-indigo-300 bg-transparent font-mono text-right cursor-text ${className}`}
    >
      {formatoMoneda(value)}
    </button>
  );
}

export default function ReciboOcFacturaPage() {
  const router = useRouter();
  const cruceXmlInputRef = useRef<HTMLInputElement | null>(null);
  const hoyIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [isMounted, setIsMounted] = useState(false);
  const [usuarioNombre, setUsuarioNombre] = useState("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState("OPERADOR");

  const [empresaId, setEmpresaId] = useState<string>("");
  const [sucursalId, setSucursalId] = useState<string>("");
  const [empresas, setEmpresas] = useState<EmpresaOption[]>([]);
  const [sucursales, setSucursales] = useState<SucursalOption[]>([]);
  const [clasesDocumento, setClasesDocumento] = useState<ClaseDocumentoOption[]>([]);
  const [claseDocumentoId, setClaseDocumentoId] = useState<string>("");

  const [ocs, setOcs] = useState<OcPendienteRecibo[]>([]);
  const [conceptosAux, setConceptosAux] = useState<ConceptoAuxiliarOption[]>([]);
  const [ocSeleccionadaId, setOcSeleccionadaId] = useState<string>("");

  const [lineasRecibo, setLineasRecibo] = useState<LineaCruceUi[]>([]);
  const [mostrarSoloDiferencias, setMostrarSoloDiferencias] = useState<boolean>(true);
  const [cruceXmlAplicado, setCruceXmlAplicado] = useState<boolean>(false);

  const [prefijo, setPrefijo] = useState("");
  const [numeroFactura, setNumeroFactura] = useState("");
  const [cufeCude, setCufeCude] = useState("");
  const [fechaEmision, setFechaEmision] = useState(hoyIso);
  const [fechaVencimiento, setFechaVencimiento] = useState("");
  const [fechaRecepcion, setFechaRecepcion] = useState(hoyIso);
  const [conceptoAuxId, setConceptoAuxId] = useState("");
  const [descuentos, setDescuentos] = useState("0");
  const [retenciones, setRetenciones] = useState("0");
  const [observaciones, setObservaciones] = useState("");

  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<{
    tipo: "ok" | "err";
    texto: string;
  } | null>(null);

  const construirLineaBase = (d: DetalleOcRecibo): LineaCruceUi => {
    const cantSugerida =
      d.cantidad_pendiente > 0 ? d.cantidad_pendiente : d.cantidad;
    return {
      ...d,
      cantidad_a_recibir: cantSugerida,
      cuadra_cantidad: true,
      cuadra_costo: true,
      cuadra_iva: true,
      motivo_diferencia: [],
    };
  };

  const cargarDetalle = useCallback(async (ocIdNum: number) => {
    const res = await obtenerDetalleOcParaRecibo(ocIdNum);
    if (res.ok) {
      setLineasRecibo(res.detalles.map(construirLineaBase));
      setCruceXmlAplicado(false);
    }
  }, []);

  const cargarEmpresasPermitidasCliente = useCallback(async (): Promise<{
    empresasPermitidas: EmpresaOption[];
    empresaActivaUsuario: string;
    nombreUsr: string;
    rolUsr: string;
  }> => {
    const client = getBrowserSupabase();
    let empresaActivaUsuario = "";
    let nombreUsr = "USUARIO ACTIVO";
    let rolUsr = "OPERADOR";

    try {
      const { data: authData } = await client.auth.getUser();
      const user = authData?.user;

      if (user?.id) {
        const metaNombre =
          limpiarNombreSinCorreo(user.user_metadata?.full_name) ||
          limpiarNombreSinCorreo(user.user_metadata?.name) ||
          limpiarNombreSinCorreo(
            [user.user_metadata?.nombres, user.user_metadata?.apellidos]
              .filter(Boolean)
              .join(" ")
          ) ||
          limpiarNombreSinCorreo(user.user_metadata?.nombre);

        if (metaNombre) {
          nombreUsr = metaNombre;
        }

        const { data: perfil } = await client
          .from("usuarios")
          .select("nombres, apellidos, nombre, tipo_usuario")
          .eq("id", user.id)
          .maybeSingle();

        if (perfil) {
          const fullPerfil =
            limpiarNombreSinCorreo(
              [perfil.nombres, perfil.apellidos].filter(Boolean).join(" ")
            ) || limpiarNombreSinCorreo((perfil as any).nombre);

          if (fullPerfil) {
            nombreUsr = fullPerfil;
          }
          if (perfil.tipo_usuario) {
            rolUsr = String(perfil.tipo_usuario).trim().toUpperCase();
          }
        }

        const { data: permisos } = await client
          .from("usuario_permisos_tx")
          .select("empresa_id, es_activa")
          .eq("usuario_id", user.id);

        if (permisos && permisos.length > 0) {
          const activaRow = permisos.find((p: any) => p.es_activa);
          if (activaRow?.empresa_id) {
            empresaActivaUsuario = String(activaRow.empresa_id);
          }

          const idsPermitidos = Array.from(
            new Set(
              permisos
                .map((p: any) => Number(p.empresa_id))
                .filter((n: number) => Number.isFinite(n) && n > 0)
            )
          );

          if (idsPermitidos.length > 0) {
            const { data: empRows } = await client
              .from("empresas")
              .select("id, nit_identificacion, razon_social, nombre_comercial")
              .in("id", idsPermitidos)
              .order("id", { ascending: true });

            if (empRows && empRows.length > 0) {
              return {
                empresasPermitidas: empRows.map((e: any) => ({
                  id: Number(e.id),
                  nombre:
                    String(e.razon_social || "").trim() ||
                    String(e.nombre_comercial || "").trim() ||
                    `Empresa #${e.id}`,
                  razon_social: String(e.razon_social || "").trim(),
                  nombre_comercial: String(e.nombre_comercial || "").trim(),
                  nit_identificacion: String(e.nit_identificacion || "").trim(),
                })),
                empresaActivaUsuario,
                nombreUsr: nombreUsr.toUpperCase(),
                rolUsr,
              };
            }
          }
        }
      }
    } catch {
      // Fallback
    }

    return {
      empresasPermitidas: [],
      empresaActivaUsuario,
      nombreUsr: nombreUsr.toUpperCase(),
      rolUsr,
    };
  }, []);

  const cargarDatosEmpresa = useCallback(
    async (empNum: number, uid?: string | null, preferidaId?: number | null) => {
      const res = await listarOcsParaRecibo(empNum, uid);
      if (!res.ok) {
        setMensaje({ tipo: "err", texto: res.error || "Error cargando OCs." });
        return;
      }

      setOcs(res.ocs);
      setConceptosAux(res.conceptosAuxiliares);
      setSucursales(res.sucursales || []);
      setClasesDocumento(res.clasesDocumento || []);
      if ((res.clasesDocumento || []).length > 0) {
        setClaseDocumentoId((prev) => prev || String(res.clasesDocumento![0].id));
      }

      const pendientes = res.ocs.filter((o) => o.estado !== "RECIBIDA");
      const target =
        (preferidaId
          ? pendientes.find((o) => o.id === preferidaId) ||
            res.ocs.find((o) => o.id === preferidaId)
          : null) ||
        pendientes[0] ||
        res.ocs[0] ||
        null;

      if (target) {
        setOcSeleccionadaId(String(target.id));
        await cargarDetalle(target.id);
      } else {
        setOcSeleccionadaId("");
        setLineasRecibo([]);
      }
    },
    [cargarDetalle]
  );

  useEffect(() => {
    setIsMounted(true);
    let cancelado = false;

    async function init() {
      setCargando(true);
      try {
        const client = getBrowserSupabase();
        const { data: authData } = await client.auth.getUser();
        const uid = authData?.user?.id || null;

        const {
          empresasPermitidas,
          empresaActivaUsuario,
          nombreUsr,
          rolUsr,
        } = await cargarEmpresasPermitidasCliente();

        const storageEmp = getEmpresaActivaStorage();
        const storageSuc = getSucursalActivaStorage();

        let listaEmp = [...empresasPermitidas];
        let empInicial =
          empresaActivaUsuario ||
          storageEmp ||
          (listaEmp[0] ? String(listaEmp[0].id) : "");

        if (listaEmp.length === 0) {
          const probe = await listarOcsParaRecibo(Number(empInicial || 1), uid);
          if (probe.empresas && probe.empresas.length > 0) {
            listaEmp = [...probe.empresas];
          }
        }

        listaEmp.sort((a, b) =>
          a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" })
        );

        if (
          listaEmp.length > 0 &&
          !listaEmp.some((e) => String(e.id) === String(empInicial))
        ) {
          empInicial = String(listaEmp[0].id);
        }

        const datosIniciales = empInicial
          ? await listarOcsParaRecibo(Number(empInicial), uid)
          : null;
        const sucsDisponibles = datosIniciales?.sucursales || [];
        const sucValida = sucsDisponibles.find(
          (s) =>
            String(s.id) === String(storageSuc) &&
            (!empInicial || String(s.empresa_id) === String(empInicial))
        );
        const sucInicial = sucValida ? String(sucValida.id) : "";

        if (cancelado) return;
        setUsuarioNombre(nombreUsr);
        setTipoUsuario(rolUsr);
        setEmpresas(listaEmp);
        setEmpresaId(empInicial);
        setSucursalId(sucInicial);

        if (empInicial) {
          await cargarDatosEmpresa(Number(empInicial), uid);
        }
      } finally {
        if (!cancelado) setCargando(false);
      }
    }

    init();
    return () => {
      cancelado = true;
    };
  }, [cargarEmpresasPermitidasCliente, cargarDatosEmpresa]);

  const handleSeleccionEmpresa = async (val: string) => {
    if (!val) return;
    if (empresas.length > 0 && !empresas.some((e) => String(e.id) === String(val))) {
      setMensaje({
        tipo: "err",
        texto: "No tiene permisos para la empresa seleccionada.",
      });
      return;
    }
    setMensaje(null);
    setEmpresaId(val);
    setSucursalId("");
    if (typeof window !== "undefined") {
      const empObj = empresas.find((e) => String(e.id) === String(val));
      localStorage.setItem("empresa_activa", val);
      localStorage.setItem("empresa_id", val);
      if (empObj) {
        localStorage.setItem("empresa_activa_nombre", empObj.nombre);
      }
      document.cookie = `empresa_activa=${encodeURIComponent(
        val
      )}; path=/; max-age=86400; SameSite=Lax`;
      localStorage.removeItem("sucursal_activa");
      localStorage.removeItem("sucursal_activa_nombre");
      document.cookie = "sucursal_activa=; path=/; max-age=0; SameSite=Lax";
      document.cookie = "sucursal_activa_nombre=; path=/; max-age=0; SameSite=Lax";
    }
    await cargarDatosEmpresa(Number(val));
  };

  const handleSeleccionSucursal = (val: string) => {
    if (
      val &&
      !sucursales.some(
        (s) =>
          String(s.id) === String(val) &&
          (!empresaId || String(s.empresa_id) === String(empresaId))
      )
    ) {
      setMensaje({
        tipo: "err",
        texto: "La sucursal seleccionada no pertenece a la empresa.",
      });
      return;
    }
    setMensaje(null);
    setSucursalId(val);
    if (typeof window !== "undefined") {
      if (val) {
        const sucObj = sucursales.find((s) => String(s.id) === String(val));
        localStorage.setItem("sucursal_activa", val);
        if (sucObj) {
          localStorage.setItem("sucursal_activa_nombre", sucObj.nombre);
        }
        document.cookie = `sucursal_activa=${encodeURIComponent(
          val
        )}; path=/; max-age=86400; SameSite=Lax`;
      } else {
        localStorage.removeItem("sucursal_activa");
        localStorage.removeItem("sucursal_activa_nombre");
        document.cookie = "sucursal_activa=; path=/; max-age=0; SameSite=Lax";
        document.cookie = "sucursal_activa_nombre=; path=/; max-age=0; SameSite=Lax";
      }
    }
  };

  const handleCruzarXmlConOc = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMensaje(null);

    try {
      const xmlText = await file.text();
      const parsed = parsearLineasXmlParaCruce(xmlText);

      if (parsed.numeroDoc && !numeroFactura) {
        setNumeroFactura(parsed.numeroDoc);
      }
      if (parsed.cufe) {
        setCufeCude(parsed.cufe);
      }
      if (parsed.fechaEmision) {
        setFechaEmision(parsed.fechaEmision);
      }

      const itemsXmlPrep = parsed.itemsXml.map((it) => ({
        ...it,
        codNorm: normalizarTextoCruce(it.codigo),
        nomNorm: normalizarTextoCruce(it.nombre),
      }));

      const buscarMatchXml = (linea: LineaCruceUi) => {
        const codOc = normalizarTextoCruce(linea.codigo_articulo);
        const nomOc = normalizarTextoCruce(linea.nombre_articulo);

        if (codOc) {
          const porCod = itemsXmlPrep.find((x) => x.codNorm === codOc);
          if (porCod) return porCod;
        }
        if (nomOc) {
          const porNom = itemsXmlPrep.find((x) => x.nomNorm === nomOc);
          if (porNom) return porNom;
        }
        if (nomOc && nomOc.length >= 4) {
          const porParcial = itemsXmlPrep.find(
            (x) =>
              x.nomNorm.length >= 4 &&
              (x.nomNorm.includes(nomOc) || nomOc.includes(x.nomNorm))
          );
          if (porParcial) return porParcial;
        }
        return null;
      };

      let totalDiferencias = 0;
      let sinMatchCount = 0;

      const cruzadas = lineasRecibo.map((linea) => {
        const matchXml = buscarMatchXml(linea);

        if (!matchXml) {
          sinMatchCount += 1;
          totalDiferencias += 1;
          return {
            ...linea,
            cuadra_cantidad: false,
            cuadra_costo: false,
            cuadra_iva: false,
            motivo_diferencia: [
              itemsXmlPrep.length === 0
                ? "XML sin líneas de detalle"
                : `Sin match en XML (${itemsXmlPrep
                    .map((x) => x.nombre || x.codigo)
                    .join(", ")})`,
            ],
          };
        }

        const esperadoCant =
          linea.cantidad_pendiente > 0
            ? linea.cantidad_pendiente
            : linea.cantidad;

        const cuadraCant =
          Math.abs(Number(matchXml.cantidad) - Number(esperadoCant)) < 0.0001;
        const cuadraCosto =
          Math.abs(Number(matchXml.costo_unitario) - Number(linea.costo_unitario)) <
          0.5;
        const cuadraIva =
          Math.abs(Number(matchXml.porcentaje_iva) - Number(linea.porcentaje_iva)) <
          0.5;

        const motivos: string[] = [];
        if (!cuadraCant) {
          motivos.push(`Cant XML ${matchXml.cantidad} vs OC ${esperadoCant}`);
        }
        if (!cuadraCosto) {
          motivos.push(
            `Costo XML ${formatoMoneda(matchXml.costo_unitario)} vs OC ${formatoMoneda(
              linea.costo_unitario
            )}`
          );
        }
        if (!cuadraIva) {
          motivos.push(
            `IVA XML ${matchXml.porcentaje_iva}% vs OC ${linea.porcentaje_iva}%`
          );
        }

        if (motivos.length > 0) totalDiferencias += 1;

        return {
          ...linea,
          cantidad_a_recibir:
            matchXml.cantidad > 0 ? matchXml.cantidad : esperadoCant,
          costo_unitario:
            matchXml.costo_unitario > 0
              ? matchXml.costo_unitario
              : linea.costo_unitario,
          porcentaje_iva: matchXml.porcentaje_iva,
          cuadra_cantidad: cuadraCant,
          cuadra_costo: cuadraCosto,
          cuadra_iva: cuadraIva,
          motivo_diferencia: motivos,
        };
      });

      setLineasRecibo(cruzadas);
      setCruceXmlAplicado(true);
      setMostrarSoloDiferencias(true);

      const diffTotalFactura =
        ocActual && parsed.totalXml > 0
          ? Math.abs(parsed.totalXml - Number(ocActual.total_orden || 0)) >= 1
          : false;

      const avisoTotal =
        diffTotalFactura && ocActual
          ? ` · Total XML ${formatoMoneda(parsed.totalXml)} vs OC ${formatoMoneda(
              ocActual.total_orden
            )}`
          : "";

      setMensaje({
        tipo: totalDiferencias === 0 && !diffTotalFactura ? "ok" : "err",
        texto:
          totalDiferencias === 0 && !diffTotalFactura
            ? `XML "${file.name}" cruzado con la OC: todos los artículos y totales cuadran.`
            : `XML "${file.name}" (${parsed.numeroDoc || "S/N"}): ${totalDiferencias} línea(s) con diferencia (${sinMatchCount} sin match de ${itemsXmlPrep.length} ítem(s) en XML)${avisoTotal}.`,
      });
    } catch {
      setMensaje({
        tipo: "err",
        texto: "No se pudo leer el XML para cruzar contra la OC.",
      });
    } finally {
      if (cruceXmlInputRef.current) cruceXmlInputRef.current.value = "";
    }
  };

  const ocActual = useMemo(
    () => ocs.find((o) => String(o.id) === ocSeleccionadaId) || null,
    [ocs, ocSeleccionadaId]
  );

  const sucursalesFiltradas = useMemo(
    () =>
      sucursales.filter(
        (s) => !empresaId || String(s.empresa_id) === String(empresaId)
      ),
    [sucursales, empresaId]
  );

  const lineasVisibles = useMemo(() => {
    if (!cruceXmlAplicado || !mostrarSoloDiferencias) {
      return lineasRecibo.map((item, idx) => ({ item, originalIndex: idx }));
    }
    return lineasRecibo
      .map((item, idx) => ({ item, originalIndex: idx }))
      .filter(({ item }) => item.motivo_diferencia.length > 0);
  }, [lineasRecibo, cruceXmlAplicado, mostrarSoloDiferencias]);

  const resumenFactura = useMemo(() => {
    let subtotal = 0;
    let impuestos = 0;
    for (const l of lineasRecibo) {
      const cant = Math.max(0, Number(l.cantidad_a_recibir || 0));
      const costo = Math.max(0, Number(l.costo_unitario || 0));
      const iva = Math.max(0, Number(l.porcentaje_iva || 0));
      const base = cant * costo;
      subtotal += base;
      impuestos += base * (iva / 100);
    }
    const desc = Math.max(0, Number(descuentos || 0));
    const ret = Math.max(0, Number(retenciones || 0));
    const baseNeta = Math.max(0, subtotal - desc);
    const totalFactura = baseNeta + impuestos;
    const saldoPendiente = Math.max(0, totalFactura - ret);
    return {
      subtotal,
      descuentos: desc,
      impuestos,
      retenciones: ret,
      totalFactura,
      saldoPendiente,
    };
  }, [lineasRecibo, descuentos, retenciones]);

  const handleConfirmarReciboYFactura = async (e: React.FormEvent) => {
    e.preventDefault();
    setMensaje(null);

    if (!empresaId) {
      setMensaje({ tipo: "err", texto: "Seleccione una empresa." });
      return;
    }
    if (!ocActual) {
      setMensaje({ tipo: "err", texto: "Seleccione una Orden de Compra." });
      return;
    }
    if (!numeroFactura.trim()) {
      setMensaje({ tipo: "err", texto: "Ingrese el número de factura." });
      return;
    }
    if (!fechaEmision) {
      setMensaje({ tipo: "err", texto: "Ingrese la fecha de emisión." });
      return;
    }

    setGuardando(true);

    const claseObj = clasesDocumento.find(
      (cd) => String(cd.id) === claseDocumentoId
    );
    const obsConClase = [
      claseObj
        ? `Clase Doc: ${claseObj.codigo_clase ? `${claseObj.codigo_clase} - ` : ""}${claseObj.nombre_clase}`
        : "",
      observaciones.trim(),
    ]
      .filter(Boolean)
      .join(" | ");

    const res = await registrarReciboOcYFactura({
      empresa_id: Number(empresaId),
      sucursal_id: sucursalId ? Number(sucursalId) : ocActual.sucursal_id,
      orden_compra_id: ocActual.id,
      consecutivo_oc: ocActual.consecutivo,
      proveedor_id: ocActual.proveedor_id,
      tercero_nit: ocActual.tercero_nit,
      tercero_nombre: ocActual.tercero_nombre,
      prefijo,
      numero_factura: numeroFactura.trim(),
      cufe_cude: cufeCude.trim(),
      fecha_emision: fechaEmision,
      fecha_vencimiento: fechaVencimiento,
      fecha_recepcion: fechaRecepcion,
      concepto_auxiliar_id: conceptoAuxId || null,
      moneda: "COP",
      descuentos: Number(descuentos || 0),
      retenciones: Number(retenciones || 0),
      observaciones: obsConClase,
      itemsRecibidos: lineasRecibo.map((l) => ({
        detalle_id: l.id,
        articulo_id: l.articulo_id,
        cantidad_a_recibir: Number(l.cantidad_a_recibir || 0),
        cantidad_total_oc: Number(l.cantidad || 0),
        cantidad_ya_recibida: Number(l.cantidad_recibida || 0),
        costo_unitario: Number(l.costo_unitario || 0),
        porcentaje_iva: Number(l.porcentaje_iva || 0),
      })),
    });

    setGuardando(false);

    if (!res.ok) {
      setMensaje({
        tipo: "err",
        texto: res.error || "No se pudo registrar el recibo y la factura.",
      });
      return;
    }

    setNumeroFactura("");
    setCufeCude("");
    setObservaciones("");
    await cargarDatosEmpresa(Number(empresaId), null, ocActual.id);

    setMensaje({
      tipo: "ok",
      texto: `Recibo registrado (${res.estadoOc}) y Factura ${res.numeroFactura} guardada en contabilidad por ${formatoMoneda(res.totalFactura || 0)} (Saldo pendiente: ${formatoMoneda(res.saldoPendiente || 0)}).`,
    });
  };

  if (!isMounted || cargando) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-500 text-sm">
        Cargando recibo de orden de compra...
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-4 space-y-3">
      {/* ENCABEZADO */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-4 py-2.5 rounded-2xl shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => router.push("/inventarios/compras")}
            title="Volver a Compras"
            aria-label="Volver a Compras"
            className="inline-flex items-center justify-center p-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="p-2 rounded-xl bg-indigo-600 text-white shadow-sm shrink-0">
            <ClipboardCheck className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100 truncate">
              Recibo de Orden de Compra y Factura
            </h1>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              Recepción de mercancía y registro contable de factura.
            </p>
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
                onChange={(e) => handleSeleccionEmpresa(e.target.value)}
                className="bg-transparent font-bold text-indigo-600 dark:text-indigo-400 focus:outline-none cursor-pointer disabled:cursor-default max-w-[180px] truncate"
              >
                {empresas.length === 0 ? (
                  <option value="" className="dark:bg-zinc-900">
                    Sin empresas
                  </option>
                ) : (
                  empresas.map((emp) => (
                    <option
                      key={emp.id}
                      value={emp.id}
                      className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                    >
                      {emp.nombre}
                    </option>
                  ))
                )}
              </select>
            </div>

            <span className="text-zinc-300 dark:text-zinc-600">|</span>

            <div className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <select
                aria-label="Sucursal activa"
                value={sucursalId}
                disabled={!empresaId}
                onChange={(e) => handleSeleccionSucursal(e.target.value)}
                className="bg-transparent font-medium text-zinc-600 dark:text-zinc-300 focus:outline-none cursor-pointer disabled:opacity-60 max-w-[180px] truncate"
              >
                <option
                  value=""
                  className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                >
                  Todas las sucursales
                </option>
                {sucursalesFiltradas.map((suc) => (
                  <option
                    key={suc.id}
                    value={suc.id}
                    className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                  >
                    {suc.nombre}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 bg-zinc-50 dark:bg-zinc-800/70 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs whitespace-nowrap">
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

      {mensaje && (
        <div
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
            mensaje.tipo === "ok"
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : "bg-red-50 text-red-600 border-red-200"
          }`}
        >
          {mensaje.tipo === "ok" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{mensaje.texto}</span>
        </div>
      )}

      {/* 1. FILA SUPERIOR: OC Y CLASE DE DOCUMENTO */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-4 py-3 rounded-2xl shadow-sm text-xs">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-7">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Orden de Compra *
            </label>
            <select
              value={ocSeleccionadaId}
              onChange={async (e) => {
                const val = e.target.value;
                setOcSeleccionadaId(val);
                if (val) await cargarDetalle(Number(val));
              }}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-bold cursor-pointer truncate"
            >
              {ocs.length === 0 ? (
                <option value="">Sin OCs registradas</option>
              ) : (
                ocs.map((o) => (
                  <option key={o.id} value={o.id} className="dark:bg-zinc-900">
                    {o.consecutivo} — {o.proveedor_nombre} ({o.estado})
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="lg:col-span-5">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Clase de Documento
            </label>
            <select
              value={claseDocumentoId}
              onChange={(e) => setClaseDocumentoId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-700 bg-transparent font-bold text-indigo-700 dark:text-indigo-300 cursor-pointer truncate"
            >
              {clasesDocumento.length === 0 ? (
                <option value="">Sin clases registradas</option>
              ) : (
                clasesDocumento.map((cd) => (
                  <option key={cd.id} value={cd.id} className="dark:bg-zinc-900">
                    {cd.codigo_clase ? `${cd.codigo_clase} — ` : ""}
                    {cd.nombre_clase}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      </div>

      {/* 2. FILA DEBAJO: CARGUE XML Y CRUCE CONTRA OC */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-4 py-2.5 rounded-2xl shadow-sm space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-2">
            <Receipt className="w-4 h-4 text-blue-600 shrink-0" />
            <span>Cargue XML de Factura</span>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={cruceXmlInputRef}
              type="file"
              accept=".xml,text/xml,application/xml"
              onChange={handleCruzarXmlConOc}
              className="hidden"
            />
            <button
              type="button"
              disabled={!ocActual}
              onClick={() => cruceXmlInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold text-[11px] disabled:opacity-50 cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              Cruzar XML contra OC
            </button>
          </div>
        </div>

        <XmlUploader
          selectedCompanyId={empresaId || undefined}
          selectedBranchId={sucursalId || undefined}
          selectedDocumentClassId={claseDocumentoId || undefined}
          fechaContabilizacion={fechaEmision || undefined}
          onSuccess={() => {
            if (empresaId && ocActual) {
              cargarDatosEmpresa(Number(empresaId), null, ocActual.id);
            }
          }}
        />
      </div>

      {/* 3. FORMULARIO FACTURA Y DETALLE OC */}
      <form
        onSubmit={handleConfirmarReciboYFactura}
        className="space-y-3 text-xs"
      >
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-sm space-y-3">
          <div className="font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-2 pb-1.5 border-b border-zinc-100 dark:border-zinc-800">
            <Receipt className="w-4 h-4 text-blue-600" />
            Datos de Factura (facturas_recibidas)
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                Prefijo
              </label>
              <input
                type="text"
                value={prefijo}
                onChange={(e) => setPrefijo(e.target.value.toUpperCase())}
                placeholder="FE / FV"
                className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                Número de Factura *
              </label>
              <input
                type="text"
                required
                value={numeroFactura}
                onChange={(e) => setNumeroFactura(e.target.value)}
                placeholder="Ej. 001245"
                className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono font-bold"
              />
            </div>

            <div className="md:col-span-7">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                CUFE / CUDE
              </label>
              <input
                type="text"
                value={cufeCude}
                onChange={(e) => setCufeCude(e.target.value)}
                placeholder="Código único de factura electrónica..."
                className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                Fecha Emisión *
              </label>
              <input
                type="date"
                required
                value={fechaEmision}
                onChange={(e) => setFechaEmision(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                Fecha Vencimiento
              </label>
              <input
                type="date"
                value={fechaVencimiento}
                onChange={(e) => setFechaVencimiento(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                Fecha Recepción
              </label>
              <input
                type="date"
                value={fechaRecepcion}
                onChange={(e) => setFechaRecepcion(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                Concepto Auxiliar Contable
              </label>
              <select
                value={conceptoAuxId}
                onChange={(e) => setConceptoAuxId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent cursor-pointer"
              >
                <option value="">Sin concepto auxiliar</option>
                {conceptosAux.map((c) => (
                  <option key={c.id} value={c.id} className="dark:bg-zinc-900">
                    {c.codigo ? `${c.codigo} — ` : ""}
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                Descuentos
              </label>
              <input
                type="number"
                step="any"
                value={descuentos}
                onChange={(e) => setDescuentos(e.target.value)}
                className={`w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono ${SIN_FLECHAS_NUM}`}
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                Retenciones
              </label>
              <input
                type="number"
                step="any"
                value={retenciones}
                onChange={(e) => setRetenciones(e.target.value)}
                className={`w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono ${SIN_FLECHAS_NUM}`}
              />
            </div>

            <div className="md:col-span-8">
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                Observaciones
              </label>
              <input
                type="text"
                value={observaciones}
                onChange={(e) => setObservaciones(e.target.value)}
                placeholder="Notas de la factura o del recibo..."
                className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent"
              />
            </div>
          </div>

          <div className="pt-2.5 border-t border-zinc-100 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap gap-4 bg-zinc-50 dark:bg-zinc-800/50 px-4 py-2 rounded-xl">
              <div>
                <span className="text-zinc-500">Subtotal: </span>
                <strong className="font-mono">
                  {formatoMoneda(resumenFactura.subtotal)}
                </strong>
              </div>
              <div>
                <span className="text-zinc-500">IVA: </span>
                <strong className="font-mono">
                  {formatoMoneda(resumenFactura.impuestos)}
                </strong>
              </div>
              <div>
                <span className="text-zinc-500">Retenciones: </span>
                <strong className="font-mono text-amber-700">
                  {formatoMoneda(resumenFactura.retenciones)}
                </strong>
              </div>
              <div>
                <span className="text-zinc-500">Total Factura: </span>
                <strong className="font-mono text-indigo-600 text-sm">
                  {formatoMoneda(resumenFactura.totalFactura)}
                </strong>
              </div>
              <div>
                <span className="text-zinc-500">Saldo Pendiente: </span>
                <strong className="font-mono text-emerald-700 text-sm">
                  {formatoMoneda(resumenFactura.saldoPendiente)}
                </strong>
              </div>
            </div>

            <button
              type="submit"
              disabled={guardando || !ocActual}
              className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs disabled:opacity-50 cursor-pointer"
            >
              <Receipt className="w-4 h-4" />
              {guardando ? "Registrando..." : "Registrar Recibo y Factura"}
            </button>
          </div>
        </div>

        {/* DETALLE DE LA OC */}
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-4 py-2 border-b border-zinc-100 dark:border-zinc-800 font-bold text-zinc-800 dark:text-zinc-200 flex items-center justify-between gap-2">
            <span>
              {ocActual
                ? `Orden de Compra ${ocActual.consecutivo} (${ocActual.estado}) — ${
                    cruceXmlAplicado && mostrarSoloDiferencias
                      ? "Artículos que no cuadran (Cantidad / Valor / IVA)"
                      : "Detalle de Cantidades a Recibir"
                  }`
                : "Detalle de Orden de Compra"}
            </span>

            {cruceXmlAplicado && (
              <button
                type="button"
                onClick={() => setMostrarSoloDiferencias((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
              >
                {mostrarSoloDiferencias ? (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    Ver todos ({lineasRecibo.length})
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    Solo diferencias
                  </>
                )}
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                  <th className="py-1.5 px-3">Código</th>
                  <th className="py-1.5 px-3">Artículo</th>
                  <th className="py-1.5 px-3 text-right">Pedida OC</th>
                  <th className="py-1.5 px-3 text-right">A Recibir</th>
                  <th className="py-1.5 px-3 text-right">Costo Unit.</th>
                  <th className="py-1.5 px-3 text-right">IVA</th>
                  <th className="py-1.5 px-3">Diferencia / Estado</th>
                  <th className="py-1.5 px-3 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {lineasVisibles.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="py-3 px-3 text-center text-emerald-700 font-semibold"
                    >
                      {cruceXmlAplicado
                        ? "Todos los artículos de la factura XML cuadran con la OC."
                        : "Seleccione una Orden de Compra para cargar sus ítems."}
                    </td>
                  </tr>
                ) : (
                  lineasVisibles.map(({ item: l, originalIndex: idx }) => {
                    const cantRec = Number(l.cantidad_a_recibir || 0);
                    const costoUnit = Number(l.costo_unitario || 0);
                    const pctIva = Number(l.porcentaje_iva || 0);
                    const base = cantRec * costoUnit;
                    const valorIva = base * (pctIva / 100);

                    return (
                      <tr
                        key={l.id}
                        className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30"
                      >
                        <td className="py-1 px-3 font-mono font-bold text-indigo-600 whitespace-nowrap">
                          {l.codigo_articulo}
                        </td>
                        <td className="py-1 px-3 font-semibold">
                          {l.nombre_articulo}
                        </td>
                        <td className="py-1 px-3 text-right font-mono whitespace-nowrap">
                          {l.cantidad} {l.presentacion}
                        </td>
                        <td className="py-1 px-3 text-right whitespace-nowrap">
                          <input
                            type="number"
                            step="any"
                            value={l.cantidad_a_recibir}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value || 0));
                              setLineasRecibo((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, cantidad_a_recibir: val } : it
                                )
                              );
                            }}
                            className={`w-24 text-right px-2 py-0.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono font-bold ${SIN_FLECHAS_NUM}`}
                          />
                        </td>
                        <td className="py-1 px-3 text-right whitespace-nowrap">
                          <InputMonedaEditable
                            value={l.costo_unitario}
                            onChange={(val) => {
                              setLineasRecibo((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, costo_unitario: val } : it
                                )
                              );
                            }}
                            className="w-28 !py-0.5"
                          />
                        </td>
                        <td className="py-1 px-3 text-right font-mono whitespace-nowrap">
                          <span className="font-semibold">
                            {formatoMoneda(valorIva)}
                          </span>{" "}
                          <span className="text-[11px] text-zinc-500">
                            ({pctIva}%)
                          </span>
                        </td>
                        <td className="py-1 px-3 whitespace-nowrap">
                          {l.motivo_diferencia.length > 0 ? (
                            <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                              {l.motivo_diferencia.join(" · ")}
                            </span>
                          ) : (
                            <span className="text-[11px] text-emerald-700 font-semibold">
                              Cuadra
                            </span>
                          )}
                        </td>
                        <td className="py-1 px-3 text-right font-mono font-bold whitespace-nowrap">
                          {formatoMoneda(base)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </form>
    </div>
  );
}