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
  Receipt,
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
  procesarFacturaInventarioXmlAdmin,
  procesarFacturasInventarioXmlMasivoAdmin,
  type DatosXmlFacturaInventario,
  type ItemFacturaInventario,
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

interface ArticuloOption {
  id: number;
  codigo: string;
  nombre: string;
  presentacion: string;
  costo_unitario: number;
  porcentaje_iva: number;
}

interface OcOption {
  id: number;
  consecutivo: string;
  proveedor_id: number | null;
  proveedor_nit: string;
  proveedor_nombre: string;
  estado: string;
  total_orden: number;
}

interface FacturaRegistradaRow {
  id: string;
  numero_factura: string;
  fecha_emision: string;
  tercero_nit: string;
  tercero_nombre: string;
  tipo_documento: string;
  estado_pago: string;
  total_factura: number;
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

function extraerXmlFacturaInterno(xmlText: string): string {
  const unescaped = xmlText
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"');

  const buscarFacturaEnTexto = (txt: string): string | null => {
    const invoiceMatch = txt.match(
      /<(?:\w+:)?Invoice\b[\s\S]*?<\/(?:\w+:)?Invoice>/i
    );
    if (invoiceMatch) return invoiceMatch[0];
    const creditMatch = txt.match(
      /<(?:\w+:)?CreditNote\b[\s\S]*?<\/(?:\w+:)?CreditNote>/i
    );
    if (creditMatch) return creditMatch[0];
    return null;
  };

  const directo =
    buscarFacturaEnTexto(xmlText) || buscarFacturaEnTexto(unescaped);
  if (directo) return directo;

  const b64Match = xmlText.match(
    /<(?:\w+:)?EmbeddedDocumentBinaryObject[^>]*>([\s\S]*?)<\/(?:\w+:)?EmbeddedDocumentBinaryObject>/i
  );
  if (b64Match && b64Match[1]) {
    try {
      const cleanB64 = b64Match[1].replace(/\s+/g, "");
      const decoded = atob(cleanB64);
      const interna = buscarFacturaEnTexto(decoded);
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

function extraerObservacionLimpia(doc: Document): string {
  const rootEl = doc.documentElement;
  if (!rootEl) return "";

  const notas: string[] = [];
  for (let i = 0; i < rootEl.children.length; i++) {
    const child = rootEl.children[i];
    const localName = (child.localName || child.tagName || "").replace(
      /^.*:/,
      ""
    );
    if (localName === "Note" && child.textContent) {
      const txt = child.textContent.trim();
      if (txt && !esTextoLegalDian(txt)) {
        notas.push(txt);
      }
    }
  }

  return notas.join(" | ").slice(0, 250);
}

function parsearXmlFacturaBasico(
  xmlText: string,
  nitReceptorFallback: string
): DatosXmlFacturaInventario {
  const xmlObjetivo = extraerXmlFacturaInterno(xmlText);
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlObjetivo, "application/xml");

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

  const cufe = getTagText(["UUID", "CUFE", "CUDE"]);

  let numeroFactura = "";
  const rootEl = doc.documentElement;
  if (rootEl) {
    for (let i = 0; i < rootEl.children.length; i++) {
      const child = rootEl.children[i];
      const localName = (child.localName || child.tagName || "").replace(
        /^.*:/,
        ""
      );
      if (localName === "ID" && child.textContent) {
        const candidato = child.textContent.trim();
        if (candidato && candidato !== cufe && candidato.length <= 35) {
          numeroFactura = candidato;
          break;
        }
      }
    }
  }

  const fechaEmision = getTagText(["IssueDate", "FechaEmision"]);
  const fechaVenc = getTagText(["DueDate", "FechaVencimiento"]) || fechaEmision;
  const nota = extraerObservacionLimpia(doc);

  const subtotal = Number(
    getTagText(["LineExtensionAmount", "TaxExclusiveAmount", "Subtotal"]) || 0
  );
  const iva = Number(getTagText(["TaxAmount", "IVA"]) || 0);
  const total = Number(
    getTagText(["PayableAmount", "TaxInclusiveAmount", "Total"]) ||
      subtotal + iva
  );

  const supplierParty =
    doc.getElementsByTagNameNS("*", "AccountingSupplierParty")[0] || null;
  const customerParty =
    doc.getElementsByTagNameNS("*", "AccountingCustomerParty")[0] || null;

  const emisorNit = extraerNitDeParty(supplierParty);
  const emisorNombre = extraerNombreDeParty(supplierParty);
  const receptorNit =
    extraerNitDeParty(customerParty) || nitReceptorFallback;

  return {
    cufe: cufe || undefined,
    numero_factura: numeroFactura || undefined,
    fecha_emision: fechaEmision || undefined,
    fecha_vencimiento: fechaVenc || undefined,
    subtotal: Number.isFinite(subtotal) ? subtotal : 0,
    iva: Number.isFinite(iva) ? iva : 0,
    total: Number.isFinite(total) ? total : 0,
    emisor_nit: emisorNit || undefined,
    emisor_nombre: emisorNombre || undefined,
    receptor_nit: receptorNit || undefined,
    observaciones: nota || undefined,
    contenidoXml: xmlText,
  };
}

export default function FacturasComprasPage() {
  const router = useRouter();
  const buscadorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mounted, setMounted] = useState<boolean>(false);
  const [usuarioNombre, setUsuarioNombre] = useState<string>("USUARIO ACTIVO");
  const [tipoUsuario, setTipoUsuario] = useState<string>("OPERADOR");

  const [empresaId, setEmpresaId] = useState<string>("");
  const [sucursalId, setSucursalId] = useState<string>("");
  const [claseDocumentoId, setClaseDocumentoId] = useState<string>("");
  const [ordenCompraId, setOrdenCompraId] = useState<string>("");

  const [empresas, setEmpresas] = useState<EmpresaOption[]>([]);
  const [sucursales, setSucursales] = useState<SucursalOption[]>([]);
  const [clasesDoc, setClasesDoc] = useState<ClaseDocOption[]>([]);
  const [proveedores, setProveedores] = useState<ProveedorOption[]>([]);
  const [articulos, setArticulos] = useState<ArticuloOption[]>([]);
  const [ordenesCompra, setOrdenesCompra] = useState<OcOption[]>([]);
  const [facturas, setFacturas] = useState<FacturaRegistradaRow[]>([]);

  const [proveedorId, setProveedorId] = useState<string>("");
  const [numeroFactura, setNumeroFactura] = useState<string>("");
  const [prefijo, setPrefijo] = useState<string>("FC");
  const [cufe, setCufe] = useState<string>("");
  const [fechaEmision, setFechaEmision] = useState<string>("");
  const [fechaVencimiento, setFechaVencimiento] = useState<string>("");
  const [observaciones, setObservaciones] = useState<string>("");

  const [xmlParseado, setXmlParseado] =
    useState<DatosXmlFacturaInventario | null>(null);
  const [loteXml, setLoteXml] = useState<DatosXmlFacturaInventario[]>([]);
  const [nombreArchivoXml, setNombreArchivoXml] = useState<string>("");

  const [busquedaArticulo, setBusquedaArticulo] = useState<string>("");
  const [dropdownAbierto, setDropdownAbierto] = useState<boolean>(false);
  const [articuloSeleccionadoId, setArticuloSeleccionadoId] =
    useState<string>("");
  const [lineas, setLineas] = useState<
    (ItemFacturaInventario & { key: string })[]
  >([]);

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
    setFechaVencimiento(hoy);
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
    setXmlParseado(null);
    setLoteXml([]);
    setNombreArchivoXml("");
    setProveedorId("");
    setOrdenCompraId("");
    setNumeroFactura("");
    setCufe("");
    setObservaciones("");
    setFechaEmision(hoy);
    setFechaVencimiento(hoy);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, []);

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

        const [empRes, sucRes, clasesRes, tercRes, artRes, ocsRes, facRes] =
          await Promise.all([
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
            client
              .from("ordenes_compra")
              .select("*")
              .eq("empresa_id", empNum)
              .order("id", { ascending: false }),
            client
              .from("facturas_recibidas")
              .select("*")
              .eq("empresa_id", empNum)
              .order("creado_en", { ascending: false })
              .limit(50),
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
            codigo_clase: String(cd.codigo_clase || cd.sigla || "FC").trim(),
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

        const mapaProvPorId = new Map<number, ProveedorOption>();
        for (const p of provs) mapaProvPorId.set(p.id, p);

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

        const ocsList: OcOption[] = (ocsRes.data || [])
          .filter(
            (o: any) => String(o.estado || "").toUpperCase() !== "ANULADA"
          )
          .map((o: any) => {
            const prov = o.proveedor_id
              ? mapaProvPorId.get(Number(o.proveedor_id))
              : null;
            return {
              id: Number(o.id),
              consecutivo: String(o.consecutivo || `OC-${o.id}`).trim(),
              proveedor_id: o.proveedor_id ? Number(o.proveedor_id) : null,
              proveedor_nit: String(prov?.nit || "").trim(),
              proveedor_nombre: String(
                o.proveedor_nombre || prov?.nombre || "PROVEEDOR"
              ).trim(),
              estado: String(o.estado || "").trim(),
              total_orden: Number(o.total_orden || 0),
            };
          });
        setOrdenesCompra(ocsList);

        const facsList: FacturaRegistradaRow[] = (facRes.data || []).map(
          (f: any) => ({
            id: String(f.id),
            numero_factura: [f.prefijo, f.numero_factura]
              .filter(Boolean)
              .join("-")
              .trim(),
            fecha_emision: String(f.fecha_emision || "").slice(0, 10),
            tercero_nit: String(f.tercero_nit || "").trim(),
            tercero_nombre: String(f.tercero_nombre || "").trim(),
            tipo_documento: String(f.tipo_documento || "").trim(),
            estado_pago: String(f.estado_pago || "PENDIENTE").trim(),
            total_factura: Number(f.total_factura || 0),
          })
        );
        setFacturas(facsList);
      } finally {
        setCargando(false);
      }
    },
    []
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
    setOrdenCompraId("");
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

  const empresaActual = useMemo(
    () => empresas.find((e) => String(e.id) === String(empresaId)) || null,
    [empresas, empresaId]
  );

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

  const ocsDisponibles = useMemo(() => {
    if (proveedorActual) {
      return ordenesCompra.filter((oc) => {
        if (oc.proveedor_id && Number(oc.proveedor_id) === proveedorActual.id) {
          return true;
        }
        if (
          proveedorActual.nit &&
          oc.proveedor_nit &&
          nitsCoinciden(proveedorActual.nit, oc.proveedor_nit)
        ) {
          return true;
        }
        if (
          proveedorActual.nombre &&
          oc.proveedor_nombre
            .toUpperCase()
            .includes(proveedorActual.nombre.toUpperCase())
        ) {
          return true;
        }
        return false;
      });
    }

    return ordenesCompra.filter((oc) => {
      const est = String(oc.estado || "").toUpperCase();
      return est === "RECIBIDA" || est === "RECIBIDA_PARCIAL";
    });
  }, [ordenesCompra, proveedorActual]);

  const ocSeleccionada = useMemo(
    () => ocsDisponibles.find((o) => String(o.id) === ordenCompraId) || null,
    [ocsDisponibles, ordenCompraId]
  );

  const tieneOcAsociada = Boolean(ocSeleccionada);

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
    if (!mounted || articulos.length === 0) return;
    const art =
      articulos.find((a) => String(a.id) === articuloSeleccionadoId) ||
      articulosFiltrados[0];
    if (art) agregarArticuloObjeto(art);
  };

  const handleArchivoXml = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setMensaje(null);

    const nitReceptor = empresaActual?.nit || "";

    if (files.length === 1) {
      const file = files[0];
      const text = await file.text();
      const parsed = parsearXmlFacturaBasico(text, nitReceptor);

      if (!parsed.emisor_nit) {
        reversarCargueXml();
        setMensaje({
          tipo: "err",
          texto:
            "El XML no contiene un NIT de proveedor válido. Se reversó el cargue del XML.",
        });
        return;
      }

      const existenteEnTerceros = proveedores.find((p) =>
        nitsCoinciden(p.nit, parsed.emisor_nit)
      );

      if (proveedorActual?.nit) {
        if (!nitsCoinciden(proveedorActual.nit, parsed.emisor_nit)) {
          reversarCargueXml();
          setMensaje({
            tipo: "err",
            texto: `El proveedor del XML (NIT ${parsed.emisor_nit}${
              parsed.emisor_nombre ? ` — ${parsed.emisor_nombre}` : ""
            }) no coincide con el proveedor seleccionado (${
              proveedorActual.nit
            } — ${
              proveedorActual.nombre
            }). Se reversó el cargue del XML.`,
          });
          return;
        }
      } else if (!existenteEnTerceros) {
        reversarCargueXml();
        setMensaje({
          tipo: "err",
          texto: `El proveedor del XML (NIT ${parsed.emisor_nit}${
            parsed.emisor_nombre ? ` — ${parsed.emisor_nombre}` : ""
          }) no existe en la tabla de terceros. Se reversó el cargue del XML.`,
        });
        return;
      } else {
        setProveedorId(String(existenteEnTerceros.id));
      }

      setNombreArchivoXml(file.name);
      setLoteXml([]);
      setXmlParseado(parsed);

      if (parsed.numero_factura) {
        setNumeroFactura(parsed.numero_factura);
      }
      if (parsed.cufe) setCufe(parsed.cufe);
      if (parsed.fecha_emision) setFechaEmision(parsed.fecha_emision);
      if (parsed.fecha_vencimiento)
        setFechaVencimiento(parsed.fecha_vencimiento);
      if (parsed.observaciones) {
        setObservaciones(parsed.observaciones);
      } else {
        setObservaciones("");
      }
    } else {
      const lista: DatosXmlFacturaInventario[] = [];
      for (let i = 0; i < files.length; i++) {
        const txt = await files[i].text();
        const parsedItem = parsearXmlFacturaBasico(txt, nitReceptor);
        const existe =
          parsedItem.emisor_nit &&
          proveedores.some((p) => nitsCoinciden(p.nit, parsedItem.emisor_nit));
        if (!existe) {
          reversarCargueXml();
          setMensaje({
            tipo: "err",
            texto: `El archivo XML #${i + 1} tiene proveedor con NIT ${
              parsedItem.emisor_nit || "sin NIT"
            } que no existe en la tabla de terceros. Se reversó el cargue del lote XML.`,
          });
          return;
        }
        lista.push(parsedItem);
      }
      setXmlParseado(null);
      setNombreArchivoXml(`${files.length} archivos XML seleccionados`);
      setLoteXml(lista);
    }
  };

  const totales = useMemo(() => {
    if (lineas.length > 0) {
      let subtotal = 0;
      let totalIva = 0;
      for (const l of lineas) {
        const cant = Math.max(0, Number(l.cantidad || 0));
        const costo = Math.max(0, Number(l.costo_unitario || 0));
        const iva = Math.max(0, Number(l.porcentaje_iva || 0));
        const base = cant * costo;
        subtotal += base;
        totalIva += base * (iva / 100);
      }
      return {
        subtotal,
        totalIva,
        total: subtotal + totalIva,
      };
    }

    if (xmlParseado) {
      const sub = Number(xmlParseado.subtotal || 0);
      const iva = Number(xmlParseado.iva || 0);
      const tot = Number(xmlParseado.total || sub + iva);
      return { subtotal: sub, totalIva: iva, total: tot };
    }

    return { subtotal: 0, totalIva: 0, total: 0 };
  }, [lineas, xmlParseado]);

  const handleProcesarLote = async () => {
    if (!mounted || guardando || loteXml.length === 0) return;
    setMensaje(null);
    setGuardando(true);
    try {
      const res = await procesarFacturasInventarioXmlMasivoAdmin(
        loteXml,
        empresaId,
        sucursalId,
        claseDocumentoId,
        fechaEmision,
        null,
        ordenCompraId || null
      );
      if (!res.success) {
        setMensaje({
          tipo: "err",
          texto: res.error || "No se pudo procesar el lote XML.",
        });
        return;
      }
      setMensaje({
        tipo: "ok",
        texto: `Lote procesado: ${res.resumen.exitosos} exitosas, ${res.resumen.fallidos} fallidas de ${res.resumen.total}.`,
      });
      setLoteXml([]);
      setNombreArchivoXml("");
      await cargarContextoEmpresa(Number(empresaId));
    } finally {
      setGuardando(false);
    }
  };

  const handleGuardarFactura = async () => {
    if (!mounted || guardando) return;
    setMensaje(null);

    if (loteXml.length > 0) {
      await handleProcesarLote();
      return;
    }

    const nitEmisor = xmlParseado?.emisor_nit || proveedorActual?.nit || "";
    const nombreEmisor =
      xmlParseado?.emisor_nombre || proveedorActual?.nombre || "";
    const nitReceptor = xmlParseado?.receptor_nit || empresaActual?.nit || "";

    if (!empresaId || !claseDocumentoId) {
      setMensaje({
        tipo: "err",
        texto: "Seleccione empresa y clase de documento.",
      });
      return;
    }
    if (!nitEmisor) {
      setMensaje({
        tipo: "err",
        texto:
          "Seleccione un proveedor con NIT o cargue un XML con NIT emisor.",
      });
      return;
    }
    if (!numeroFactura.trim() && !xmlParseado?.numero_factura) {
      setMensaje({
        tipo: "err",
        texto: "Ingrese el número de factura.",
      });
      return;
    }

    setGuardando(true);
    try {
      const payload: DatosXmlFacturaInventario = {
        cufe: cufe.trim() || xmlParseado?.cufe,
        numero_factura: numeroFactura.trim() || xmlParseado?.numero_factura,
        prefijo: prefijo.trim() || "FC",
        fecha_emision: fechaEmision,
        fecha_vencimiento: fechaVencimiento || fechaEmision,
        subtotal:
          lineas.length > 0 ? totales.subtotal : xmlParseado?.subtotal,
        iva: lineas.length > 0 ? totales.totalIva : xmlParseado?.iva,
        total: lineas.length > 0 ? totales.total : xmlParseado?.total,
        emisor_nit: nitEmisor,
        emisor_nombre: nombreEmisor,
        receptor_nit: nitReceptor,
        observaciones: observaciones.trim() || undefined,
        contenidoXml: xmlParseado?.contenidoXml,
        orden_compra_id: ordenCompraId ? Number(ordenCompraId) : null,
        consecutivo_oc: ocSeleccionada?.consecutivo || null,
      };

      const itemsLimpios: ItemFacturaInventario[] = lineas.map(
        ({ key: _k, ...rest }) => rest
      );

      const res = await procesarFacturaInventarioXmlAdmin(
        payload,
        empresaId,
        sucursalId,
        claseDocumentoId,
        xmlParseado?.contenidoXml,
        undefined,
        fechaEmision,
        undefined,
        itemsLimpios.length > 0 ? itemsLimpios : undefined,
        null,
        ordenCompraId || null
      );

      if (!res.success) {
        setMensaje({
          tipo: "err",
          texto: res.error || "No se pudo registrar la factura de compra.",
        });
        return;
      }

      setMensaje({
        tipo: "ok",
        texto: res.data?.actualizoInventario
          ? `Factura ${payload.numero_factura} registrada y se actualizó el inventario.`
          : `Factura ${payload.numero_factura} registrada como movimiento contable (OC asociada, sin duplicar inventario).`,
      });

      setNumeroFactura("");
      setCufe("");
      setObservaciones("");
      setXmlParseado(null);
      setNombreArchivoXml("");
      setLineas([]);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      await cargarContextoEmpresa(Number(empresaId));
    } finally {
      setGuardando(false);
    }
  };

  const bloqueaAgregar = !mounted || articulos.length === 0;
  const bloqueaGuardar =
    !mounted ||
    guardando ||
    (loteXml.length === 0 &&
      lineas.length === 0 &&
      !xmlParseado &&
      !numeroFactura.trim());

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
            <Receipt className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100 truncate">
              Facturas de Compras (Inventarios / Mercancías)
            </h1>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              {tieneOcAsociada
                ? "OC seleccionada: registra movimiento contable sin duplicar existencias ya recibidas."
                : "Sin OC previa: registra la factura y actualiza inventario y existencias."}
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

      {/* FORMULARIO DE FACTURA */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-zinc-100 dark:border-zinc-800">
          <div className="font-bold text-zinc-800 dark:text-zinc-200">
            Registrar Factura de Compra
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border text-[11px] font-bold whitespace-nowrap ${
                tieneOcAsociada
                  ? "bg-amber-50 text-amber-800 border-amber-200"
                  : "bg-emerald-50 text-emerald-800 border-emerald-200"
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              {tieneOcAsociada
                ? "Solo Contable (Con OC)"
                : "Actualiza Inventario"}
            </span>

            <label className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-bold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>{nombreArchivoXml || "Cargar XML (1 o Lote)"}</span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xml,text/xml,application/xml"
                multiple
                onChange={handleArchivoXml}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Clase de Documento *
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

          <div className="md:col-span-6">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              {proveedorActual
                ? "OC del Proveedor Seleccionado (opcional)"
                : "OC Recibidas (opcional)"}
            </label>
            <select
              value={ordenCompraId}
              onChange={(e) => setOrdenCompraId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-semibold cursor-pointer"
            >
              <option value="" className="dark:bg-zinc-900">
                Ninguna (Factura directa — Actualiza inventario)
              </option>
              {ocsDisponibles.map((oc) => (
                <option key={oc.id} value={oc.id} className="dark:bg-zinc-900">
                  {oc.consecutivo} — {oc.proveedor_nombre} (
                  {formatoMoneda(oc.total_orden)})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Proveedor *
            </label>
            <select
              value={proveedorId}
              onChange={(e) => {
                setProveedorId(e.target.value);
                setOrdenCompraId("");
              }}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-bold cursor-pointer"
            >
              <option value="" className="dark:bg-zinc-900">
                -- Seleccione o cargue desde XML --
              </option>
              {proveedores.map((p) => (
                <option key={p.id} value={p.id} className="dark:bg-zinc-900">
                  {unirNitYRazon(p.nit, p.nombre)}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Prefijo
            </label>
            <input
              type="text"
              value={prefijo}
              onChange={(e) => setPrefijo(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono uppercase"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              No. Factura *
            </label>
            <input
              type="text"
              value={numeroFactura}
              onChange={(e) => setNumeroFactura(e.target.value)}
              placeholder="Ej. FE-1045"
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono font-semibold"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Fecha Emisión *
            </label>
            <input
              type="date"
              value={fechaEmision}
              onChange={(e) => setFechaEmision(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Vencimiento
            </label>
            <input
              type="date"
              value={fechaVencimiento}
              onChange={(e) => setFechaVencimiento(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              CUFE / CUDE
            </label>
            <input
              type="text"
              value={cufe}
              onChange={(e) => setCufe(e.target.value)}
              placeholder="Opcional si no viene en XML"
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono"
            />
          </div>

          <div className="md:col-span-6">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Observaciones
            </label>
            <input
              type="text"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder="Notas o soporte de la factura..."
              className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent"
            />
          </div>
        </div>

        {/* BUSCADOR DE ARTÍCULOS */}
        <div className="flex flex-col sm:flex-row gap-2 items-end pt-1">
          <div ref={buscadorRef} className="relative flex-1 w-full">
            <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
              Buscar Artículo (código o nombre)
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

        {/* TABLA DE ÍTEMS */}
        <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                <th className="py-1.5 px-3">Código</th>
                <th className="py-1.5 px-3">Artículo</th>
                <th className="py-1.5 px-3 text-right">Cantidad</th>
                <th className="py-1.5 px-3 text-right">Costo Unit.</th>
                <th className="py-1.5 px-3 text-right">IVA ($ / %)</th>
                <th className="py-1.5 px-3 text-right">Subtotal</th>
                <th className="py-1.5 px-3 text-center">Quitar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {lineas.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-4 px-3 text-center text-zinc-400"
                  >
                    {xmlParseado
                      ? `XML cargado (${
                          xmlParseado.numero_factura || "Sin número"
                        }) — Total XML: ${formatoMoneda(
                          Number(xmlParseado.total || 0)
                        )}. Puedes agregar ítems o guardar directamente.`
                      : "Agrega artículos o carga un XML para registrar la factura."}
                  </td>
                </tr>
              ) : (
                lineas.map((l, idx) => {
                  const cant = Number(l.cantidad || 0);
                  const costo = Number(l.costo_unitario || 0);
                  const ivaPct = Number(l.porcentaje_iva || 0);
                  const sub = cant * costo;
                  const valIva = sub * (ivaPct / 100);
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
                            const val = Math.max(0, Number(e.target.value || 0));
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
                            const val = Math.max(0, Number(e.target.value || 0));
                            setLineas((prev) =>
                              prev.map((it, i) =>
                                i === idx ? { ...it, costo_unitario: val } : it
                              )
                            );
                          }}
                          className={`w-28 text-right px-2 py-0.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent font-mono font-bold ${SIN_FLECHAS_NUM}`}
                        />
                      </td>
                      <td className="py-1 px-3 text-right font-mono whitespace-nowrap">
                        {formatoMoneda(valIva)}{" "}
                        <span className="text-[11px] text-zinc-500">
                          ({ivaPct}%)
                        </span>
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
                })
              )}
            </tbody>
          </table>
        </div>

        {/* TOTALES Y GUARDAR */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-2 border-t border-zinc-100 dark:border-zinc-800">
          <div className="flex flex-wrap items-center gap-4 bg-zinc-50 dark:bg-zinc-800/50 px-4 py-2 rounded-xl">
            <div>
              <span className="text-zinc-500">Subtotal: </span>
              <strong className="font-mono">
                {formatoMoneda(totales.subtotal)}
              </strong>
            </div>
            <div>
              <span className="text-zinc-500">IVA: </span>
              <strong className="font-mono">
                {formatoMoneda(totales.totalIva)}
              </strong>
            </div>
            <div>
              <span className="text-zinc-500">Total: </span>
              <strong className="font-mono text-indigo-600 text-sm">
                {formatoMoneda(totales.total)}
              </strong>
            </div>
          </div>

          <button
            type="button"
            aria-disabled={bloqueaGuardar}
            onClick={handleGuardarFactura}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shrink-0 ${
              bloqueaGuardar
                ? "opacity-50 cursor-not-allowed"
                : "cursor-pointer"
            }`}
          >
            <Save className="w-4 h-4" />
            {loteXml.length > 0
              ? `Procesar Lote (${loteXml.length} XML)`
              : "Registrar Factura"}
          </button>
        </div>
      </div>

      {/* LISTADO DE FACTURAS RECIBIDAS */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 font-bold text-zinc-800 dark:text-zinc-200">
          Facturas Registradas ({cargando ? "..." : facturas.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-bold uppercase text-zinc-500 bg-zinc-50 dark:bg-zinc-800/50">
                <th className="py-1.5 px-3">Documento</th>
                <th className="py-1.5 px-3">Fecha</th>
                <th className="py-1.5 px-3">Proveedor</th>
                <th className="py-1.5 px-3">Tipo</th>
                <th className="py-1.5 px-3">Estado Pago</th>
                <th className="py-1.5 px-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {facturas.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-4 px-3 text-center text-zinc-400"
                  >
                    No hay facturas registradas para esta empresa.
                  </td>
                </tr>
              ) : (
                facturas.map((f) => (
                  <tr
                    key={f.id}
                    className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30"
                  >
                    <td className="py-1.5 px-3 font-mono font-bold text-indigo-600 whitespace-nowrap">
                      {f.numero_factura}
                    </td>
                    <td className="py-1.5 px-3 font-mono whitespace-nowrap">
                      {f.fecha_emision}
                    </td>
                    <td className="py-1.5 px-3 font-semibold">
                      {unirNitYRazon(f.tercero_nit, f.tercero_nombre)}
                    </td>
                    <td className="py-1.5 px-3 whitespace-nowrap text-[11px] text-zinc-600 dark:text-zinc-400">
                      {f.tipo_documento}
                    </td>
                    <td className="py-1.5 px-3 whitespace-nowrap">
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-md border bg-amber-50 text-amber-700 border-amber-200">
                        {f.estado_pago}
                      </span>
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                      {formatoMoneda(f.total_factura)}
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