"use client";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import {
  ArrowLeft,
  Building2,
  MapPin,
  UserCheck,
  FileSpreadsheet,
  Plus,
  Trash2,
  Save,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Search,
  Layers,
} from "lucide-react";
import {
  listarFacturasProveedorParaNota,
  registrarNotaRecibida,
  type ItemNotaInventario,
  type RegistrarNotaRecibidaPayload,
} from "./actions";

const SIN_FLECHAS_NUM =
  "[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

interface EmpresaOption {
  id: number;
  nombre: string;
  nit: string;
}

interface SucursalOption {
  id: number;
  empresa_id: number;
  nombre: string;
}

interface ClaseDocOption {
  id: number;
  empresa_id: number;
  codigo_clase: string;
  nombre_clase: string;
}

interface ProveedorOption {
  id: number;
  nit: string;
  nombre: string;
}

interface FacturaRefOption {
  id: string;
  numero_factura: string;
  prefijo: string;
  fecha_emision: string;
  tercero_nit: string;
  tercero_nombre: string;
  total_factura: number;
  saldo_pendiente: number;
  cufe: string;
}

interface ArticuloOption {
  id: number;
  codigo: string;
  nombre: string;
  presentacion: string;
  costo_unitario: number;
  porcentaje_iva: number;
}

interface LineaNotaItem extends ItemNotaInventario {
  key: string;
  codigo_articulo: string;
  nombre_articulo: string;
  porcentaje_iva: number;
}

interface DatosXmlNotaParsed {
  tipoNota: "CREDITO" | "DEBITO";
  numeroNota?: string;
  cude?: string;
  fechaEmision?: string;
  subtotal: number;
  impuestos: number;
  montoTotal: number;
  motivo?: string;
  emisorNit?: string;
  emisorNombre?: string;
  numeroFacturaRef?: string;
  cufeFacturaRef?: string;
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

function normalizarNit(nit?: string): string {
  return String(nit || "")
    .replace(/[^0-9]/g, "")
    .trim();
}

function nitsCoinciden(nitA?: string, nitB?: string): boolean {
  const a = normalizarNit(nitA);
  const b = normalizarNit(nitB);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 7 && b.length >= 7) {
    if (a.startsWith(b) || b.startsWith(a)) return true;
    const baseA = a.length > 8 ? a.slice(0, -1) : a;
    const baseB = b.length > 8 ? b.slice(0, -1) : b;
    if (baseA === baseB) return true;
  }
  return false;
}

function unirNitYRazon(nit: string, razon: string): string {
  const n = String(nit || "").trim();
  const r = String(razon || "").trim();
  if (!n) return r || "PROVEEDOR";
  if (!r) return n;
  if (r.includes(n)) return r;
  return `${n} — ${r}`;
}

function resolverNitTercero(t: any): string {
  const base = String(
    t?.nit ||
      t?.nit_identificacion ||
      t?.numero_documento ||
      t?.numero_identificacion ||
      t?.identificacion ||
      t?.documento ||
      ""
  ).trim();
  const dv = String(t?.dv || t?.digito_verificacion || "").trim();
  if (base && dv && !base.includes("-")) return `${base}-${dv}`;
  return base;
}

function resolverNombreTercero(t: any): string {
  return (
    String(t?.razon_social || "").trim() ||
    String(t?.nombre || "").trim() ||
    String(t?.nombre_comercial || "").trim() ||
    [t?.primer_nombre, t?.segundo_nombre, t?.primer_apellido, t?.segundo_apellido]
      .filter(Boolean)
      .join(" ")
      .trim() ||
    "PROVEEDOR"
  );
}

function extraerXmlNotaInterno(xmlText: string): string {
  const unescaped = xmlText
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"');

  const buscarNotaEnTexto = (txt: string): string | null => {
    const creditMatch = txt.match(
      /<(?:\w+:)?CreditNote\b[\s\S]*?<\/(?:\w+:)?CreditNote>/i
    );
    if (creditMatch) return creditMatch[0];
    const debitMatch = txt.match(
      /<(?:\w+:)?DebitNote\b[\s\S]*?<\/(?:\w+:)?DebitNote>/i
    );
    if (debitMatch) return debitMatch[0];
    return null;
  };

  const directo = buscarNotaEnTexto(xmlText) || buscarNotaEnTexto(unescaped);
  if (directo) return directo;

  const b64Match = xmlText.match(
    /<(?:\w+:)?EmbeddedDocumentBinaryObject[^>]*>([\s\S]*?)<\/(?:\w+:)?EmbeddedDocumentBinaryObject>/i
  );
  if (b64Match && b64Match[1]) {
    try {
      const cleanB64 = b64Match[1].replace(/\s+/g, "");
      const decoded = atob(cleanB64);
      const interna = buscarNotaEnTexto(decoded);
      if (interna) return interna;
    } catch {
      // No es base64 válido
    }
  }

  return xmlText;
}

function extraerNitDeParty(partyEl: Element | null): string {
  if (!partyEl) return "";

  const taxSchemeIds = Array.from(
    partyEl.getElementsByTagNameNS("*", "PartyTaxScheme")
  )
    .map((ts) => {
      const compId = ts.getElementsByTagNameNS("*", "CompanyID")[0];
      return (compId?.textContent || "").trim();
    })
    .filter(Boolean);

  for (const cand of taxSchemeIds) {
    const clean = cand.replace(/[^0-9-]/g, "");
    if (/^\d{6,12}(?:-\d)?$/.test(clean)) return clean;
  }

  const partyIds = Array.from(
    partyEl.getElementsByTagNameNS("*", "PartyIdentification")
  )
    .map((pi) => {
      const idEl = pi.getElementsByTagNameNS("*", "ID")[0];
      return (idEl?.textContent || "").trim();
    })
    .filter(Boolean);

  for (const cand of partyIds) {
    const clean = cand.replace(/[^0-9-]/g, "");
    if (/^\d{6,12}(?:-\d)?$/.test(clean)) return clean;
  }

  const fallbackMatch = (partyEl.textContent || "").match(
    /\b\d{7,12}(?:-\d)?\b/
  );
  return fallbackMatch ? fallbackMatch[0] : "";
}

function extraerNombreDeParty(partyEl: Element | null): string {
  if (!partyEl) return "";

  const legalEntity = partyEl.getElementsByTagNameNS(
    "*",
    "PartyLegalEntity"
  )[0];
  if (legalEntity) {
    const regName = legalEntity.getElementsByTagNameNS(
      "*",
      "RegistrationName"
    )[0];
    if (regName?.textContent?.trim()) return regName.textContent.trim();
  }

  const partyName = partyEl.getElementsByTagNameNS("*", "PartyName")[0];
  if (partyName) {
    const nameEl = partyName.getElementsByTagNameNS("*", "Name")[0];
    if (nameEl?.textContent?.trim()) return nameEl.textContent.trim();
  }

  const anyReg = partyEl.getElementsByTagNameNS("*", "RegistrationName")[0];
  if (anyReg?.textContent?.trim()) return anyReg.textContent.trim();

  const anyName = partyEl.getElementsByTagNameNS("*", "Name")[0];
  if (anyName?.textContent?.trim()) return anyName.textContent.trim();

  return "";
}

function esTextoLegalDian(texto: string): boolean {
  const t = texto.toUpperCase();
  return (
    t.includes("EJEMPLAR QUE RECIBA LA DIAN") ||
    t.includes("FINES DE CONTROL, VERIFICACIÓN Y FISCALIZACIÓN") ||
    t.includes("FINES DE CONTROL, VERIFICACION Y FISCALIZACION") ||
    t.includes("RESPONSABLE DE IVA") ||
    t.includes("NO RESPONSABLE") ||
    t.includes("AUTORIZACIÓN DE NUMERACIÓN") ||
    t.includes("AUTORIZACION DE NUMERACION") ||
    t.includes("RESOLUCIÓN DIAN") ||
    t.includes("RESOLUCION DIAN")
  );
}

function parsearXmlNotaBasico(xmlText: string): DatosXmlNotaParsed {
  const xmlObjetivo = extraerXmlNotaInterno(xmlText);
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlObjetivo, "application/xml");

  const rootEl = doc.documentElement;
  const rootLocalName = (rootEl?.localName || rootEl?.tagName || "")
    .replace(/^.*:/, "")
    .toUpperCase();

  let tipoNota: "CREDITO" | "DEBITO" = rootLocalName.includes("DEBIT")
    ? "DEBITO"
    : "CREDITO";

  const getTagText = (tagNames: string[]): string => {
    for (const name of tagNames) {
      const els = doc.getElementsByTagNameNS("*", name);
      if (els && els.length > 0 && els[0].textContent) {
        const val = els[0].textContent.trim();
        if (val) return val;
      }
      const plain = doc.getElementsByTagName(name);
      if (plain && plain.length > 0 && plain[0].textContent) {
        const val = plain[0].textContent.trim();
        if (val) return val;
      }
    }
    return "";
  };

  const cude = getTagText(["UUID", "CUDE", "CUFE"]);

  let numeroNota = "";
  if (rootEl) {
    for (let i = 0; i < rootEl.children.length; i++) {
      const child = rootEl.children[i];
      const localName = (child.localName || child.tagName || "").replace(
        /^.*:/,
        ""
      );
      if (localName === "ID" && child.textContent) {
        const candidato = child.textContent.trim();
        if (candidato && candidato !== cude && candidato.length <= 35) {
          numeroNota = candidato;
          break;
        }
      }
    }
  }

  let numeroFacturaRef = "";
  let cufeFacturaRef = "";

  const billingRefs = Array.from(
    doc.getElementsByTagNameNS("*", "BillingReference")
  );
  for (const br of billingRefs) {
    const invDocRef = br.getElementsByTagNameNS(
      "*",
      "InvoiceDocumentReference"
    )[0];
    if (invDocRef) {
      const idEl = invDocRef.getElementsByTagNameNS("*", "ID")[0];
      const uuidEl = invDocRef.getElementsByTagNameNS("*", "UUID")[0];
      if (idEl?.textContent?.trim() && !numeroFacturaRef) {
        numeroFacturaRef = idEl.textContent.trim();
      }
      if (uuidEl?.textContent?.trim() && !cufeFacturaRef) {
        cufeFacturaRef = uuidEl.textContent.trim();
      }
    }
  }

  if (!numeroFacturaRef) {
    const discrepancyRef = doc.getElementsByTagNameNS(
      "*",
      "DiscrepancyResponse"
    )[0];
    const refId = discrepancyRef?.getElementsByTagNameNS(
      "*",
      "ReferenceID"
    )[0];
    if (refId?.textContent?.trim()) {
      numeroFacturaRef = refId.textContent.trim();
    }
  }

  const motivos: string[] = [];
  const respCode = doc.getElementsByTagNameNS("*", "ResponseCode")[0];
  const descEl = doc.getElementsByTagNameNS("*", "Description")[0];
  if (
    rootEl &&
    Array.from(rootEl.children).some((c) =>
      (c.localName || c.tagName || "").endsWith("DiscrepancyResponse")
    )
  ) {
    const disc = Array.from(rootEl.children).find((c) =>
      (c.localName || c.tagName || "").endsWith("DiscrepancyResponse")
    );
    const dText = disc
      ?.getElementsByTagNameNS("*", "Description")[0]
      ?.textContent?.trim();
    if (dText && !esTextoLegalDian(dText)) {
      motivos.push(dText);
    }
    const codeTxt = respCode?.textContent?.trim();
    if (codeTxt === "2" || codeTxt === "3") {
      tipoNota = "DEBITO";
    }
  }

  if (rootEl) {
    for (let i = 0; i < rootEl.children.length; i++) {
      const child = rootEl.children[i];
      const localName = (child.localName || child.tagName || "").replace(
        /^.*:/,
        ""
      );
      if (localName === "Note" && child.textContent) {
        const txt = child.textContent.trim();
        if (txt && !esTextoLegalDian(txt) && !motivos.includes(txt)) {
          motivos.push(txt);
        }
      }
    }
  }

  const fechaEmision = getTagText(["IssueDate", "FechaEmision"]);
  const subtotal = Number(
    getTagText(["LineExtensionAmount", "TaxExclusiveAmount", "Subtotal"]) || 0
  );
  const impuestos = Number(getTagText(["TaxAmount", "IVA"]) || 0);
  const montoTotal = Number(
    getTagText(["PayableAmount", "TaxInclusiveAmount", "Total"]) ||
      subtotal + impuestos
  );

  const supplierParty =
    doc.getElementsByTagNameNS("*", "AccountingSupplierParty")[0] || null;
  const emisorNit = extraerNitDeParty(supplierParty);
  const emisorNombre = extraerNombreDeParty(supplierParty);

  const motivoFinal =
    motivos.join(" | ").slice(0, 250) ||
    descEl?.textContent?.trim()?.slice(0, 250) ||
    "";

  return {
    tipoNota,
    numeroNota: numeroNota || undefined,
    cude: cude || undefined,
    fechaEmision: fechaEmision || undefined,
    subtotal: Number.isFinite(subtotal) ? subtotal : 0,
    impuestos: Number.isFinite(impuestos) ? impuestos : 0,
    montoTotal: Number.isFinite(montoTotal) ? montoTotal : 0,
    motivo:
      motivoFinal && !esTextoLegalDian(motivoFinal) ? motivoFinal : undefined,
    emisorNit: emisorNit || undefined,
    emisorNombre: emisorNombre || undefined,
    numeroFacturaRef: numeroFacturaRef || undefined,
    cufeFacturaRef: cufeFacturaRef || undefined,
  };
}

export default function NotasComprasInventarioPage() {
  const router = useRouter();
  const buscadorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mounted, setMounted] = useState<boolean>(false);
  const [usuarioNombre, setUsuarioNombre] = useState<string>("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState<string>("OPERADOR");

  const [empresaId, setEmpresaId] = useState<string>("");
  const [sucursalId, setSucursalId] = useState<string>("");
  const [claseDocumentoId, setClaseDocumentoId] = useState<string>("");
  const [usuarioId, setUsuarioId] = useState<string | null>(null);

  const [empresas, setEmpresas] = useState<EmpresaOption[]>([]);
  const [sucursales, setSucursales] = useState<SucursalOption[]>([]);
  const [clasesDoc, setClasesDoc] = useState<ClaseDocOption[]>([]);
  const [proveedores, setProveedores] = useState<ProveedorOption[]>([]);
  const [facturasRef, setFacturasRef] = useState<FacturaRefOption[]>([]);
  const [articulos, setArticulos] = useState<ArticuloOption[]>([]);

  const [proveedorId, setProveedorId] = useState<string>("");
  const [facturaRecibidaId, setFacturaRecibidaId] = useState<string>("");
  const [tipoNota, setTipoNota] = useState<"CREDITO" | "DEBITO">("CREDITO");
  const [numeroNota, setNumeroNota] = useState<string>("");
  const [cude, setCude] = useState<string>("");
  const [fechaEmision, setFechaEmision] = useState<string>("");
  const [fechaContable, setFechaContable] = useState<string>("");
  const [subtotalInput, setSubtotalInput] = useState<string>("0");
  const [impuestosInput, setImpuestosInput] = useState<string>("0");
  const [montoTotalInput, setMontoTotalInput] = useState<string>("0");
  const [motivo, setMotivo] = useState<string>("");
  const [afectaInventario, setAfectaInventario] = useState<boolean>(true);
  const [nombreArchivoXml, setNombreArchivoXml] = useState<string>("");

  const [busquedaArticulo, setBusquedaArticulo] = useState<string>("");
  const [dropdownAbierto, setDropdownAbierto] = useState<boolean>(false);
  const [articuloSeleccionadoId, setArticuloSeleccionadoId] =
    useState<string>("");
  const [lineas, setLineas] = useState<LineaNotaItem[]>([]);

  const [cargando, setCargando] = useState<boolean>(true);
  const [guardando, setGuardando] = useState<boolean>(false);
  const [mensaje, setMensaje] = useState<{
    tipo: "ok" | "err";
    texto: string;
  } | null>(null);

  useEffect(() => {
    setMounted(true);
    const hoy = new Date().toISOString().slice(0, 10);
    setFechaEmision(hoy);
    setFechaContable(hoy);
  }, []);

  useEffect(() => {
    function handleClickFuera(ev: MouseEvent) {
      if (
        buscadorRef.current &&
        !buscadorRef.current.contains(ev.target as Node)
      ) {
        setDropdownAbierto(false);
      }
    }
    document.addEventListener("mousedown", handleClickFuera);
    return () => document.removeEventListener("mousedown", handleClickFuera);
  }, []);

  const reversarCargueXml = useCallback(() => {
    const hoy = new Date().toISOString().slice(0, 10);
    setNombreArchivoXml("");
    setProveedorId("");
    setFacturaRecibidaId("");
    setTipoNota("CREDITO");
    setNumeroNota("");
    setCude("");
    setFechaEmision(hoy);
    setFechaContable(hoy);
    setSubtotalInput("0");
    setImpuestosInput("0");
    setMontoTotalInput("0");
    setMotivo("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, []);

  const cargarFacturasRef = useCallback(
    async (empNum: number, nitFiltro?: string) => {
      const res = await listarFacturasProveedorParaNota(
        empNum,
        nitFiltro || null
      );
      if (res.success && Array.isArray(res.facturas)) {
        const mapeadas: FacturaRefOption[] = res.facturas.map((f: any) => ({
          id: String(f.id),
          numero_factura:
            [f.prefijo, f.numero_factura].filter(Boolean).join("-").trim() ||
            String(f.numero_factura || f.id),
          prefijo: String(f.prefijo || "").trim(),
          fecha_emision: String(f.fecha_emision || "").slice(0, 10),
          tercero_nit: String(f.tercero_nit || "").trim(),
          tercero_nombre: String(f.tercero_nombre || "").trim(),
          total_factura: Number(f.total_factura || 0),
          saldo_pendiente: Number(f.saldo_pendiente ?? f.total_factura ?? 0),
          cufe: String(f.cufe_cude || f.cufe || "").trim(),
        }));
        setFacturasRef(mapeadas);
        return mapeadas;
      }
      setFacturasRef([]);
      return [];
    },
    []
  );

  const cargarContextoEmpresa = useCallback(
    async (empNum: number, uid?: string | null) => {
      setCargando(true);
      try {
        const client = getBrowserSupabase();

        let idsPermitidos: number[] | null = null;
        if (uid) {
          const { data: perms } = await client
            .from("usuario_permisos_tx")
            .select("empresa_id")
            .eq("usuario_id", uid);
          if (perms && perms.length > 0) {
            idsPermitidos = Array.from(
              new Set(
                perms
                  .map((p: any) => Number(p.empresa_id))
                  .filter((n: number) => Number.isFinite(n) && n > 0)
              )
            );
          }
        }

        let empQuery = client
          .from("empresas")
          .select("*")
          .order("id", { ascending: true });
        if (idsPermitidos && idsPermitidos.length > 0) {
          empQuery = empQuery.in("id", idsPermitidos);
        }

        const [empRes, sucRes, clasesRes, tercRes, artRes] = await Promise.all([
          empQuery,
          client.from("sucursales").select("*").order("id", { ascending: true }),
          client
            .from("clases_documento")
            .select("*")
            .eq("empresa_id", empNum)
            .order("id", { ascending: true }),
          client.from("terceros").select("*").eq("empresa_id", empNum),
          client
            .from("articulos_inventario")
            .select("*")
            .eq("empresa_id", empNum)
            .eq("activo", true)
            .order("nombre", { ascending: true }),
        ]);

        const emps: EmpresaOption[] = (empRes.data || [])
          .map((e: any) => ({
            id: Number(e.id),
            nombre:
              String(e.razon_social || "").trim() ||
              String(e.nombre_comercial || "").trim() ||
              String(e.nombre || "").trim() ||
              `Empresa #${e.id}`,
            nit: String(
              e.nit_identificacion || e.nit || e.numero_identificacion || ""
            ).trim(),
          }))
          .sort((a, b) =>
            a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" })
          );
        setEmpresas(emps);

        const sucs: SucursalOption[] = (sucRes.data || []).map((s: any) => ({
          id: Number(s.id),
          empresa_id: Number(s.empresa_id),
          nombre: String(
            s.nombre || s.nombre_sucursal || s.descripcion || `Sucursal #${s.id}`
          ).trim(),
        }));
        setSucursales(sucs);
        const sucsEmp = sucs.filter((s) => s.empresa_id === empNum);
        setSucursalId((prev) =>
          prev && sucsEmp.some((s) => String(s.id) === prev) ? prev : ""
        );

        const clases: ClaseDocOption[] = (clasesRes.data || []).map(
          (cd: any) => ({
            id: Number(cd.id),
            empresa_id: Number(cd.empresa_id),
            codigo_clase: String(cd.codigo_clase || cd.sigla || "NC").trim(),
            nombre_clase: String(
              cd.nombre_clase || cd.descripcion || `Clase #${cd.id}`
            ).trim(),
          })
        );
        setClasesDoc(clases);
        if (clases.length > 0) {
          setClaseDocumentoId((prev) =>
            clases.some((c) => String(c.id) === prev)
              ? prev
              : String(clases[0].id)
          );
        }

        const provs: ProveedorOption[] = (tercRes.data || [])
          .filter(
            (t: any) => String(t.estado || "ACTIVO").toUpperCase() !== "INACTIVO"
          )
          .map((t: any) => ({
            id: Number(t.id),
            nit: resolverNitTercero(t),
            nombre: resolverNombreTercero(t),
          }));
        setProveedores(provs);

        const arts: ArticuloOption[] = (artRes.data || []).map((a: any) => ({
          id: Number(a.id),
          codigo: String(a.codigo || a.codigo_barras || `ART-${a.id}`).trim(),
          nombre: String(a.nombre || `Artículo #${a.id}`).trim(),
          presentacion: String(
            a.presentacion || a.unidad_medida || "UNIDAD"
          ).trim(),
          costo_unitario: Number(a.costo_unitario ?? 0),
          porcentaje_iva: a.maneja_iva ? Number(a.porcentaje_iva ?? 0) : 0,
        }));
        setArticulos(arts);
        if (arts.length > 0) {
          setArticuloSeleccionadoId((prev) =>
            arts.some((a) => String(a.id) === prev) ? prev : String(arts[0].id)
          );
        } else {
          setArticuloSeleccionadoId("");
        }

        await cargarFacturasRef(empNum);
      } finally {
        setCargando(false);
      }
    },
    [cargarFacturasRef]
  );

  useEffect(() => {
    async function init() {
      const client = getBrowserSupabase();
      let empActiva =
        localStorage.getItem("empresa_activa") ||
        localStorage.getItem("empresa_id") ||
        getCookieValue("empresa_activa") ||
        "";
      const sucActiva =
        localStorage.getItem("sucursal_activa") ||
        getCookieValue("sucursal_activa") ||
        "";

      let uid: string | null = null;
      let nombreUsr = "USUARIO ACTIVO";
      let rolUsr = "OPERADOR";

      try {
        const { data: authData } = await client.auth.getUser();
        uid = authData?.user?.id || null;
        setUsuarioId(uid);

        if (authData?.user) {
          nombreUsr =
            limpiarNombreSinCorreo(authData.user.user_metadata?.full_name) ||
            limpiarNombreSinCorreo(authData.user.user_metadata?.name) ||
            limpiarNombreSinCorreo(
              [
                authData.user.user_metadata?.nombres,
                authData.user.user_metadata?.apellidos,
              ]
                .filter(Boolean)
                .join(" ")
            ) ||
            limpiarNombreSinCorreo(authData.user.user_metadata?.nombre) ||
            "USUARIO ACTIVO";
        }

        if (uid) {
          const { data: perfil } = await client
            .from("usuarios")
            .select("nombres, apellidos, nombre, tipo_usuario")
            .eq("id", uid)
            .maybeSingle();

          if (perfil) {
            const fullPerfil =
              limpiarNombreSinCorreo(
                [perfil.nombres, perfil.apellidos].filter(Boolean).join(" ")
              ) || limpiarNombreSinCorreo((perfil as any).nombre);
            if (fullPerfil) nombreUsr = fullPerfil;
            if (perfil.tipo_usuario) {
              rolUsr = String(perfil.tipo_usuario).trim().toUpperCase();
            }
          }

          const { data: perms } = await client
            .from("usuario_permisos_tx")
            .select("empresa_id, es_activa")
            .eq("usuario_id", uid);
          const activaRow = (perms || []).find((p: any) => p.es_activa);
          if (activaRow?.empresa_id) empActiva = String(activaRow.empresa_id);
        }
      } catch {
        // Fallback
      }

      setUsuarioNombre(nombreUsr.toUpperCase());
      setTipoUsuario(rolUsr);

      const empNum = Number(empActiva) > 0 ? Number(empActiva) : 1;
      setEmpresaId(String(empNum));
      if (sucActiva) setSucursalId(sucActiva);
      await cargarContextoEmpresa(empNum, uid);
    }
    init();
  }, [cargarContextoEmpresa]);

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
    setProveedorId("");
    setFacturaRecibidaId("");
    setLineas([]);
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
    await cargarContextoEmpresa(Number(val));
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

  const sucursalesFiltradas = useMemo(
    () =>
      sucursales.filter(
        (s) => !empresaId || String(s.empresa_id) === String(empresaId)
      ),
    [sucursales, empresaId]
  );

  const proveedorActual = useMemo(
    () => proveedores.find((p) => String(p.id) === proveedorId) || null,
    [proveedores, proveedorId]
  );

  const facturasFiltradas = useMemo(() => {
    if (!proveedorActual) return facturasRef;
    return facturasRef.filter(
      (f) =>
        (proveedorActual.nit &&
          f.tercero_nit &&
          nitsCoinciden(proveedorActual.nit, f.tercero_nit)) ||
        (proveedorActual.nombre &&
          f.tercero_nombre
            .toUpperCase()
            .includes(proveedorActual.nombre.toUpperCase()))
    );
  }, [facturasRef, proveedorActual]);

  const facturaSeleccionada = useMemo(
    () =>
      facturasFiltradas.find((f) => String(f.id) === facturaRecibidaId) ||
      facturasRef.find((f) => String(f.id) === facturaRecibidaId) ||
      null,
    [facturasFiltradas, facturasRef, facturaRecibidaId]
  );

  const articulosFiltrados = useMemo(() => {
    const q = busquedaArticulo.trim().toLowerCase();
    if (!q) return articulos.slice(0, 40);
    return articulos
      .filter(
        (a) =>
          a.codigo.toLowerCase().includes(q) ||
          a.nombre.toLowerCase().includes(q) ||
          a.presentacion.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [articulos, busquedaArticulo]);

  const agregarArticuloObjeto = (art: ArticuloOption) => {
    setArticuloSeleccionadoId(String(art.id));
    setBusquedaArticulo(`${art.codigo} — ${art.nombre}`);
    setDropdownAbierto(false);

    setLineas((prev) => {
      const idx = prev.findIndex((l) => l.articulo_id === art.id);
      if (idx >= 0) {
        return prev.map((l, i) =>
          i === idx ? { ...l, cantidad: Number(l.cantidad || 0) + 1 } : l
        );
      }
      return [
        ...prev,
        {
          key: `${art.id}-${Date.now()}`,
          articulo_id: art.id,
          codigo_articulo: art.codigo,
          nombre_articulo: art.nombre,
          cantidad: 1,
          costo_unitario: art.costo_unitario,
          porcentaje_iva: art.porcentaje_iva,
        },
      ];
    });
  };

  const handleAgregarArticulo = () => {
    if (!mounted || !afectaInventario || articulos.length === 0) return;
    const art =
      articulos.find((a) => String(a.id) === articuloSeleccionadoId) ||
      articulosFiltrados[0];
    if (art) agregarArticuloObjeto(art);
  };

  const handleArchivoXml = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setMensaje(null);

    const file = files[0];
    const text = await file.text();
    const parsed = parsearXmlNotaBasico(text);

    if (!parsed.emisorNit) {
      reversarCargueXml();
      setMensaje({
        tipo: "err",
        texto:
          "El XML de la nota no contiene un NIT de proveedor válido. Se reversó el cargue del XML.",
      });
      return;
    }

    const existenteEnTerceros = proveedores.find((p) =>
      nitsCoinciden(p.nit, parsed.emisorNit)
    );

    if (proveedorActual?.nit) {
      if (!nitsCoinciden(proveedorActual.nit, parsed.emisorNit)) {
        reversarCargueXml();
        setMensaje({
          tipo: "err",
          texto: `El proveedor de la nota XML (NIT ${parsed.emisorNit}${
            parsed.emisorNombre ? ` — ${parsed.emisorNombre}` : ""
          }) no coincide con el proveedor seleccionado (${
            proveedorActual.nit
          } — ${proveedorActual.nombre}). Se reversó el cargue del XML.`,
        });
        return;
      }
    } else if (!existenteEnTerceros) {
      reversarCargueXml();
      setMensaje({
        tipo: "err",
        texto: `El proveedor de la nota XML (NIT ${parsed.emisorNit}${
          parsed.emisorNombre ? ` — ${parsed.emisorNombre}` : ""
        }) no existe en la tabla de terceros. Se reversó el cargue del XML.`,
      });
      return;
    } else {
      setProveedorId(String(existenteEnTerceros.id));
    }

    setNombreArchivoXml(file.name);
    setTipoNota(parsed.tipoNota);
    if (parsed.numeroNota) setNumeroNota(parsed.numeroNota);
    if (parsed.cude) setCude(parsed.cude);
    if (parsed.fechaEmision) {
      setFechaEmision(parsed.fechaEmision);
      setFechaContable(parsed.fechaEmision);
    }
    setSubtotalInput(String(parsed.subtotal || 0));
    setImpuestosInput(String(parsed.impuestos || 0));
    setMontoTotalInput(
      String(
        parsed.montoTotal || (parsed.subtotal || 0) + (parsed.impuestos || 0)
      )
    );
    if (parsed.motivo) setMotivo(parsed.motivo);

    const listaFact = await cargarFacturasRef(Number(empresaId));
    if (parsed.numeroFacturaRef || parsed.cufeFacturaRef) {
      const refNumNorm = String(parsed.numeroFacturaRef || "")
        .replace(/[^A-Za-z0-9]/g, "")
        .toUpperCase();
      const match = listaFact.find((f) => {
        const fNumNorm = String(f.numero_factura || "")
          .replace(/[^A-Za-z0-9]/g, "")
          .toUpperCase();
        return (
          (refNumNorm &&
            (fNumNorm === refNumNorm || fNumNorm.endsWith(refNumNorm))) ||
          (parsed.cufeFacturaRef &&
            f.cufe &&
            f.cufe.toLowerCase() === parsed.cufeFacturaRef.toLowerCase())
        );
      });
      if (match) {
        setFacturaRecibidaId(String(match.id));
      } else {
        setFacturaRecibidaId("");
      }
    }
  };

  const totalesItems = useMemo(() => {
    let sub = 0;
    let iva = 0;
    for (const l of lineas) {
      const cant = Math.max(0, Number(l.cantidad || 0));
      const costo = Math.max(0, Number(l.costo_unitario || 0));
      const pct = Math.max(0, Number(l.porcentaje_iva || 0));
      const base = cant * costo;
      sub += base;
      iva += base * (pct / 100);
    }
    return {
      subtotal: Number(sub.toFixed(2)),
      impuestos: Number(iva.toFixed(2)),
      total: Number((sub + iva).toFixed(2)),
    };
  }, [lineas]);

  const valoresFinales = useMemo(() => {
    if (afectaInventario && lineas.length > 0) {
      return totalesItems;
    }
    const sub = Math.max(0, Number(subtotalInput || 0));
    const iva = Math.max(0, Number(impuestosInput || 0));
    const totInput = Math.max(0, Number(montoTotalInput || 0));
    return {
      subtotal: sub,
      impuestos: iva,
      total: totInput > 0 ? totInput : Number((sub + iva).toFixed(2)),
    };
  }, [
    afectaInventario,
    lineas,
    totalesItems,
    subtotalInput,
    impuestosInput,
    montoTotalInput,
  ]);

  const handleRegistrarNota = async () => {
    if (!mounted || guardando) return;
    setMensaje(null);

    if (!empresaId) {
      setMensaje({ tipo: "err", texto: "Seleccione una empresa válida." });
      return;
    }
    if (!facturaRecibidaId) {
      setMensaje({
        tipo: "err",
        texto: "Seleccione la factura de compra recibida de referencia.",
      });
      return;
    }
    if (!numeroNota.trim()) {
      setMensaje({
        tipo: "err",
        texto: "Ingrese el número de la nota.",
      });
      return;
    }
    if (valoresFinales.total <= 0) {
      setMensaje({
        tipo: "err",
        texto: "El monto total de la nota debe ser mayor a cero.",
      });
      return;
    }

    setGuardando(true);
    try {
      const itemsLimpios: ItemNotaInventario[] = lineas.map(
        ({
          key: _k,
          codigo_articulo: _c,
          nombre_articulo: _n,
          porcentaje_iva: _p,
          ...rest
        }) => rest
      );

      const payload: RegistrarNotaRecibidaPayload = {
        empresaId: Number(empresaId),
        sucursalId: sucursalId ? Number(sucursalId) : null,
        usuarioId,
        claseDocumentoId: claseDocumentoId ? Number(claseDocumentoId) : null,
        facturaRecibidaId,
        tipoNota,
        numeroNota: numeroNota.trim(),
        cude: cude.trim() || undefined,
        fechaEmision,
        fechaContable: fechaContable || fechaEmision,
        subtotal: valoresFinales.subtotal,
        impuestos: valoresFinales.impuestos,
        montoTotal: valoresFinales.total,
        motivo: motivo.trim() || undefined,
        afectaInventario,
        items: afectaInventario ? itemsLimpios : undefined,
      };

      const res = await registrarNotaRecibida(payload);
      if (!res.success) {
        setMensaje({
          tipo: "err",
          texto: res.error || "No se pudo registrar la nota recibida.",
        });
        return;
      }

      setMensaje({
        tipo: "ok",
        texto: `Nota ${tipoNota} N° ${numeroNota.trim()} registrada (Doc. Contable: ${
          res.numeroDocumentoContable || "—"
        }). Nuevo saldo factura: ${formatoMoneda(
          Number(res.nuevoSaldo || 0)
        )}${res.actualizoInventario ? " — Inventario actualizado." : "."}`,
      });

      reversarCargueXml();
      setLineas([]);
      await cargarFacturasRef(Number(empresaId));
    } finally {
      setGuardando(false);
    }
  };

  const bloqueaAgregar = !mounted || !afectaInventario || articulos.length === 0;
  const bloqueaGuardar =
    !mounted || guardando || !facturaRecibidaId || !numeroNota.trim();

  const empresaBloqueada = mounted && empresas.length <= 1;
  const sucursalBloqueada = mounted && !empresaId;

  return (
    <div className="max-w-7xl mx-auto px-4 py-4 space-y-4 text-xs">
      {/* ENCABEZADO */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-4 py-3 rounded-2xl shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => router.push("/inventarios/compras")}
            className="inline-flex items-center justify-center p-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="p-2 rounded-xl bg-indigo-600 text-white shadow-sm shrink-0">
            <FileSpreadsheet className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100 truncate">
              Notas Recibidas de Compras (Inventarios / Mercancías)
            </h1>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              {afectaInventario
                ? "Afecta inventario activo: ajusta saldo de factura, asiento contable y existencias de mercancía."
                : "Solo ajuste contable/financiero: ajusta saldo de factura y asiento contable sin modificar existencias."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-2 bg-zinc-50 dark:bg-zinc-800/70 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs">
            <div className="flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <select
                aria-label="Empresa activa"
                aria-disabled={empresaBloqueada}
                value={empresaId}
                onChange={(e) => {
                  if (empresaBloqueada) return;
                  handleSeleccionEmpresa(e.target.value);
                }}
                className={`bg-transparent font-bold text-indigo-600 dark:text-indigo-400 focus:outline-none max-w-[180px] truncate ${
                  empresaBloqueada
                    ? "pointer-events-none opacity-80"
                    : "cursor-pointer"
                }`}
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
                aria-disabled={sucursalBloqueada}
                value={sucursalId}
                onChange={(e) => {
                  if (sucursalBloqueada) return;
                  handleSeleccionSucursal(e.target.value);
                }}
                className={`bg-transparent font-medium text-zinc-600 dark:text-zinc-300 focus:outline-none max-w-[180px] truncate ${
                  sucursalBloqueada
                    ? "pointer-events-none opacity-60"
                    : "cursor-pointer"
                }`}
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
          className={`px-4 py-2.5 rounded-xl font-semibold flex items-center gap-2 border ${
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

      {/* FORMULARIO DE NOTA RECIBIDA */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-zinc-100 dark:border-zinc-800">
          <span className="font-bold text-zinc-800 dark:text-zinc-200">
            Registrar Nota Crédito / Débito de Proveedor
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/60 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={afectaInventario}
                onChange={(e) => setAfectaInventario(e.target.checked)}
                className="rounded cursor-pointer"
              />
              <span>Afecta inventario</span>
            </label>

            <span
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl border text-[11px] font-bold whitespace-nowrap ${
                afectaInventario
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : "bg-amber-50 text-amber-800 border-amber-200"
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              {afectaInventario ? "Afecta Inventario" : "Solo Contable"}
            </span>

            <label className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-bold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>{nombreArchivoXml || "Cargar XML Nota"}</span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xml,text/xml,application/xml"
                onChange={handleArchivoXml}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Clase Documento Contable
            </label>
            <select
              value={claseDocumentoId}
              onChange={(e) => setClaseDocumentoId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-semibold cursor-pointer"
            >
              {clasesDoc.map((cd) => (
                <option key={cd.id} value={cd.id} className="dark:bg-zinc-900">
                  {cd.codigo_clase} — {cd.nombre_clase}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-7">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Proveedor (Tercero)
            </label>
            <select
              value={proveedorId}
              onChange={(e) => {
                setProveedorId(e.target.value);
                setFacturaRecibidaId("");
              }}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-bold cursor-pointer"
            >
              <option value="" className="dark:bg-zinc-900">
                -- Todos los proveedores o cargue XML --
              </option>
              {proveedores.map((p) => (
                <option key={p.id} value={p.id} className="dark:bg-zinc-900">
                  {unirNitYRazon(p.nit, p.nombre)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Factura de Compra Referencia *
            </label>
            <select
              value={facturaRecibidaId}
              onChange={(e) => setFacturaRecibidaId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-bold cursor-pointer"
            >
              <option value="" className="dark:bg-zinc-900">
                {cargando
                  ? "Cargando facturas..."
                  : "-- Seleccione factura de referencia --"}
              </option>
              {facturasFiltradas.map((f) => (
                <option key={f.id} value={f.id} className="dark:bg-zinc-900">
                  {f.numero_factura} —{" "}
                  {unirNitYRazon(f.tercero_nit, f.tercero_nombre)} (Saldo:{" "}
                  {formatoMoneda(f.saldo_pendiente)})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Tipo Nota *
            </label>
            <select
              value={tipoNota}
              onChange={(e) =>
                setTipoNota(e.target.value === "DEBITO" ? "DEBITO" : "CREDITO")
              }
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-bold cursor-pointer"
            >
              <option value="CREDITO" className="dark:bg-zinc-900">
                NOTA CRÉDITO
              </option>
              <option value="DEBITO" className="dark:bg-zinc-900">
                NOTA DÉBITO
              </option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              No. Nota *
            </label>
            <input
              type="text"
              value={numeroNota}
              onChange={(e) => setNumeroNota(e.target.value)}
              placeholder="Ej. NC-450"
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono font-semibold"
            />
          </div>

          <div className="md:col-span-1">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Emisión
            </label>
            <input
              type="date"
              value={fechaEmision}
              onChange={(e) => setFechaEmision(e.target.value)}
              className="w-full px-2 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono text-[11px]"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Fecha Contable *
            </label>
            <input
              type="date"
              value={fechaContable}
              onChange={(e) => setFechaContable(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Subtotal
            </label>
            <input
              type="number"
              step="any"
              value={
                afectaInventario && lineas.length > 0
                  ? totalesItems.subtotal
                  : subtotalInput
              }
              disabled={afectaInventario && lineas.length > 0}
              onChange={(e) => setSubtotalInput(e.target.value)}
              className={`w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono font-bold text-right ${SIN_FLECHAS_NUM}`}
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Impuestos (IVA)
            </label>
            <input
              type="number"
              step="any"
              value={
                afectaInventario && lineas.length > 0
                  ? totalesItems.impuestos
                  : impuestosInput
              }
              disabled={afectaInventario && lineas.length > 0}
              onChange={(e) => setImpuestosInput(e.target.value)}
              className={`w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono font-bold text-right ${SIN_FLECHAS_NUM}`}
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Monto Total *
            </label>
            <input
              type="number"
              step="any"
              value={
                afectaInventario && lineas.length > 0
                  ? totalesItems.total
                  : montoTotalInput
              }
              disabled={afectaInventario && lineas.length > 0}
              onChange={(e) => setMontoTotalInput(e.target.value)}
              className={`w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono font-bold text-right text-indigo-600 ${SIN_FLECHAS_NUM}`}
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              CUDE / UUID
            </label>
            <input
              type="text"
              value={cude}
              onChange={(e) => setCude(e.target.value)}
              placeholder="Opcional si no viene en XML"
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Motivo / Concepto
            </label>
            <input
              type="text"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Devolución, descuento o ajuste..."
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent"
            />
          </div>
        </div>

        {facturaSeleccionada && (
          <div className="px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div>
              <span className="text-zinc-500">Factura Ref: </span>
              <strong className="font-mono text-indigo-600">
                {facturaSeleccionada.numero_factura}
              </strong>
              <span className="text-zinc-500 ml-3">Emisión: </span>
              <strong className="font-mono">
                {facturaSeleccionada.fecha_emision}
              </strong>
            </div>
            <div>
              <span className="text-zinc-500">Total Factura: </span>
              <strong className="font-mono">
                {formatoMoneda(facturaSeleccionada.total_factura)}
              </strong>
              <span className="text-zinc-500 ml-3">Saldo Actual: </span>
              <strong className="font-mono text-emerald-700">
                {formatoMoneda(facturaSeleccionada.saldo_pendiente)}
              </strong>
            </div>
          </div>
        )}

        {/* SELECTOR DE ARTÍCULOS CUANDO AFECTA INVENTARIO ESTÁ ACTIVO */}
        {afectaInventario && (
          <div className="space-y-2 pt-1">
            <div className="flex flex-col sm:flex-row gap-2 items-end">
              <div ref={buscadorRef} className="relative flex-1 w-full">
                <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                  Artículo a ajustar en inventario (código o nombre)
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={busquedaArticulo}
                    onFocus={() => setDropdownAbierto(true)}
                    onChange={(e) => {
                      setBusquedaArticulo(e.target.value);
                      setDropdownAbierto(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAgregarArticulo();
                      }
                    }}
                    placeholder={
                      articulos.length === 0
                        ? "Sin artículos activos"
                        : "Escribe código o nombre del artículo..."
                    }
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-semibold"
                  />
                </div>

                {dropdownAbierto && articulosFiltrados.length > 0 && (
                  <div className="absolute z-30 mt-1 w-full max-h-60 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-lg divide-y divide-zinc-100 dark:divide-zinc-800">
                    {articulosFiltrados.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => agregarArticuloObjeto(a)}
                        className="w-full text-left px-3 py-2 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-indigo-600 mr-2">
                            {a.codigo}
                          </span>
                          <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                            {a.nombre}
                          </span>
                        </div>
                        <span className="font-mono font-bold text-zinc-700 dark:text-zinc-300 shrink-0">
                          {formatoMoneda(a.costo_unitario)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleAgregarArticulo}
                aria-disabled={bloqueaAgregar}
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold shrink-0 ${
                  bloqueaAgregar
                    ? "opacity-50 cursor-not-allowed"
                    : "cursor-pointer"
                }`}
              >
                <Plus className="w-4 h-4" />
                Agregar Ítem
              </button>
            </div>

            {lineas.length > 0 && (
              <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-xl">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                      <th className="py-1.5 px-3">Código</th>
                      <th className="py-1.5 px-3">Artículo</th>
                      <th className="py-1.5 px-3 text-right">Cantidad</th>
                      <th className="py-1.5 px-3 text-right">Costo Unit.</th>
                      <th className="py-1.5 px-3 text-right">IVA %</th>
                      <th className="py-1.5 px-3 text-right">Subtotal</th>
                      <th className="py-1.5 px-3 text-center">Quitar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {lineas.map((l, idx) => {
                      const cant = Number(l.cantidad || 0);
                      const costo = Number(l.costo_unitario || 0);
                      const sub = cant * costo;
                      return (
                        <tr key={l.key}>
                          <td className="py-1 px-3 font-mono font-bold text-indigo-600 whitespace-nowrap">
                            {l.codigo_articulo}
                          </td>
                          <td className="py-1 px-3 font-semibold">
                            {l.nombre_articulo}
                          </td>
                          <td className="py-1 px-3 text-right whitespace-nowrap">
                            <input
                              type="number"
                              step="any"
                              value={l.cantidad}
                              onChange={(e) => {
                                const val = Math.max(
                                  0,
                                  Number(e.target.value || 0)
                                );
                                setLineas((prev) =>
                                  prev.map((it, i) =>
                                    i === idx ? { ...it, cantidad: val } : it
                                  )
                                );
                              }}
                              className={`w-20 text-right px-2 py-0.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono font-bold ${SIN_FLECHAS_NUM}`}
                            />
                          </td>
                          <td className="py-1 px-3 text-right whitespace-nowrap">
                            <input
                              type="number"
                              step="any"
                              value={l.costo_unitario}
                              onChange={(e) => {
                                const val = Math.max(
                                  0,
                                  Number(e.target.value || 0)
                                );
                                setLineas((prev) =>
                                  prev.map((it, i) =>
                                    i === idx
                                      ? { ...it, costo_unitario: val }
                                      : it
                                  )
                                );
                              }}
                              className={`w-28 text-right px-2 py-0.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono font-bold ${SIN_FLECHAS_NUM}`}
                            />
                          </td>
                          <td className="py-1 px-3 text-right font-mono whitespace-nowrap">
                            {l.porcentaje_iva}%
                          </td>
                          <td className="py-1 px-3 text-right font-mono font-bold whitespace-nowrap">
                            {formatoMoneda(sub)}
                          </td>
                          <td className="py-1 px-3 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setLineas((prev) =>
                                  prev.filter((_, i) => i !== idx)
                                )
                              }
                              className="p-1 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* RESUMEN Y GUARDAR */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-2 border-t border-zinc-100 dark:border-zinc-800">
          <div className="flex flex-wrap items-center gap-4 bg-zinc-50 dark:bg-zinc-800/50 px-4 py-2 rounded-xl">
            <div>
              <span className="text-zinc-500">Subtotal: </span>
              <strong className="font-mono">
                {formatoMoneda(valoresFinales.subtotal)}
              </strong>
            </div>
            <div>
              <span className="text-zinc-500">IVA: </span>
              <strong className="font-mono">
                {formatoMoneda(valoresFinales.impuestos)}
              </strong>
            </div>
            <div>
              <span className="text-zinc-500">Total Nota: </span>
              <strong className="font-mono text-indigo-600 text-sm">
                {formatoMoneda(valoresFinales.total)}
              </strong>
            </div>
          </div>

          <button
            type="button"
            aria-disabled={bloqueaGuardar}
            onClick={handleRegistrarNota}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shrink-0 ${
              bloqueaGuardar
                ? "opacity-50 cursor-not-allowed"
                : "cursor-pointer"
            }`}
          >
            <Save className="w-4 h-4" />
            Registrar Nota
          </button>
        </div>
      </div>
    </div>
  );
}