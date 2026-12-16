'use client'

import React, { useState, useEffect, useMemo, ChangeEvent, FormEvent } from 'react'
import Link from 'next/link'
import {
  Search,
  Plus,
  Edit,
  Trash2,
  RefreshCw,
  CheckCircle,
  XCircle,
  X,
  ArrowLeft,
} from 'lucide-react'
import {
  obtenerTercerosAction,
  crearTerceroAction,
  actualizarTerceroAction,
  eliminarTerceroAction,
  obtenerConceptosRetencionTerceroAction,
  obtenerBancosNacionalesAction,
} from './actions'
import { createClient } from '@supabase/supabase-js'

interface Empresa {
  id: string | number;
  razon_social?: string;
  nombre_comercial?: string;
  nombre?: string;
}

interface BancoNacional {
  id: number | string;
  codigo?: string | null;
  nombre: string;
}

interface ConceptoRetencion {
  id: string | number;
  anio?: number;
  tipo_retencion?: string;
  tipo_normalizado?: string;
  concepto?: string;
  descripcion?: string;
  tarifa?: number | string;
  codigo?: string;
  codigo_municipio?: string;
  etiqueta?: string;
}

interface Tercero {
  id?: string | number;
  empresa_id?: string | number;
  created_at?: string;
  tipo_persona?: 'JURIDICA' | 'NATURAL';
  tipo_documento?: string;
  numero_identificacion?: string;
  dv?: string | number | null;
  primer_nombre?: string;
  segundo_nombre?: string;
  primer_apellido?: string;
  segundo_apellido?: string;
  razon_social?: string;
  nombre_comercial?: string;
  codigo_dane?: string;
  ciudad?: string;
  departamento_estado?: string;
  direccion?: string;
  email?: string;
  telefono?: string;
  telefono_principal?: string;
  departamento?: string;
  codigo_ciiu?: string;
  codigo_ciiu_2?: string;
  codigo_ciiu_3?: string;
  codigo_ciiu_4?: string;
  regimen_fiscal?: string;
  responsabilidad_tributaria?: string;
  retencion_renta_id?: string | number;
  retencion_iva_id?: string | number;
  retencion_ica_id?: string | number;
  es_cliente?: boolean;
  es_proveedor?: boolean;
  es_empleado?: boolean;
  es_arrendador?: boolean;
  limite_deuda?: number | string | null;
  banco_id?: number | string | null;
  numero_cuenta_pago?: string | null;
  estado?: 'ACTIVO' | 'INACTIVO';
}

function formatearMiles(valor: string | number | null | undefined): string {
  if (valor === null || valor === undefined) return ''
  const digitos = String(valor).replace(/\D/g, '')
  if (!digitos) return ''
  return Number(digitos).toLocaleString('es-CO')
}

function parsearNumeroSinFormato(valorFormateado: string | number | null | undefined): number | null {
  if (valorFormateado === null || valorFormateado === undefined) return null
  const digitos = String(valorFormateado).replace(/\D/g, '')
  if (!digitos) return null
  const num = Number(digitos)
  return Number.isFinite(num) ? num : null
}

function obtenerAnioCreacion(createdAt?: string): number {
  if (createdAt) {
    const fecha = new Date(createdAt)
    if (!Number.isNaN(fecha.getTime())) {
      return fecha.getFullYear()
    }
    const match = createdAt.match(/^(\d{4})/)
    if (match) return Number(match[1])
  }
  return new Date().getFullYear()
}

function formatearTarifa(tarifaRaw: number | string | undefined, esIca = false): string {
  const n = Number(tarifaRaw ?? 0)
  if (!Number.isFinite(n)) return esIca ? '0.00‰' : '0.00%'
  if (esIca) {
    const valorPermil = n > 0 && n < 0.1 ? n * 1000 : n
    return `${valorPermil.toFixed(2)}‰`
  }
  const valorPct = n > 0 && n < 1 ? n * 100 : n
  return `${valorPct.toFixed(2)}%`
}

export default function TercerosPage() {
  const [isMounted, setIsMounted] = useState<boolean>(false)
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [bancos, setBancos] = useState<BancoNacional[]>([])

  const [empresaId, setEmpresaId] = useState<string>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("empresa_activa") || ""
    }
    return ""
  })

  const [todosLosTerceros, setTodosLosTerceros] = useState<Tercero[]>([])
  const [cargando, setCargando] = useState<boolean>(false)
  const [hasBuscado, setHasBuscado] = useState<boolean>(false)
  const [conceptosRetencion, setConceptosRetencion] = useState<ConceptoRetencion[]>([])

  const [busqueda, setBusqueda] = useState<string>('')
  const [filtroTipo, setFiltroTipo] = useState<string>('TODOS')
  const [filtroEstado, setFiltroEstado] = useState<string>('TODOS')

  const [paginaActual, setPaginaActual] = useState<number>(1)
  const registrosPorPagina = 10

  const [modalAbierto, setModalAbierto] = useState<boolean>(false)
  const [guardando, setGuardando] = useState<boolean>(false)
  const [mensajeForm, setMensajeForm] = useState<{ tipo: string; texto: string }>({ tipo: '', texto: '' })

  const [formulario, setFormulario] = useState<Tercero>({
    id: undefined,
    tipo_persona: 'JURIDICA',
    tipo_documento: '31',
    numero_identificacion: '',
    dv: '',
    primer_nombre: '',
    segundo_nombre: '',
    primer_apellido: '',
    segundo_apellido: '',
    razon_social: '',
    nombre_comercial: '',
    codigo_dane: '68001',
    ciudad: 'Bucaramanga',
    departamento_estado: 'Santander',
    direccion: '',
    email: '',
    telefono: '',
    codigo_ciiu: '',
    codigo_ciiu_2: '',
    codigo_ciiu_3: '',
    codigo_ciiu_4: '',
    regimen_fiscal: '48',
    responsabilidad_tributaria: 'O-13',
    retencion_renta_id: '',
    retencion_iva_id: '',
    retencion_ica_id: '',
    es_cliente: false,
    es_proveedor: false,
    es_empleado: false,
    es_arrendador: false,
    limite_deuda: '',
    banco_id: '',
    numero_cuenta_pago: '',
    estado: 'ACTIVO',
  })

  useEffect(() => {
    setIsMounted(true)

    async function cargarBancos() {
      const resBancos = await obtenerBancosNacionalesAction()
      if (resBancos?.exito) {
        setBancos(resBancos.bancos || [])
      }
    }
    cargarBancos()

    async function sincronizarEmpresas() {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || ""
      const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""
      if (!supabaseUrl || !supabaseAnonKey) return

      const supabase = createClient(supabaseUrl, supabaseAnonKey)

      try {
        const { data: authData } = await supabase.auth.getSession()
        const userId = authData?.session?.user?.id
        if (!userId) return

        const { data: permisosTx } = await supabase
          .from("usuario_permisos_tx")
          .select("empresa_id")
          .eq("usuario_id", userId)

        if (!permisosTx || permisosTx.length === 0) return

        const empresaIds = Array.from(new Set(permisosTx.map((p: any) => p.empresa_id).filter(Boolean)))
        if (empresaIds.length === 0) return

        const { data: listaEmpresas } = await supabase
          .from("empresas")
          .select("id, razon_social, nombre_comercial")
          .in("id", empresaIds)
          .order("razon_social", { ascending: true })

        if (listaEmpresas && listaEmpresas.length > 0) {
          setEmpresas(listaEmpresas)

          const empresaActualVal = localStorage.getItem("empresa_activa")
          if (!empresaActualVal || !listaEmpresas.some(e => String(e.id) === empresaActualVal)) {
            const primeraId = String(listaEmpresas[0].id)
            setEmpresaId(primeraId)
            localStorage.setItem("empresa_activa", primeraId)
          } else {
            setEmpresaId(empresaActualVal)
          }
        }
      } catch (err) {
        console.error("Error al sincronizar empresas en terceros:", err)
      }
    }

    sincronizarEmpresas()
  }, [])

  const cargarConceptosRetencion = async (idEmpresa: string | number, anioCreacion?: number) => {
    try {
      const anioObjetivo = anioCreacion || new Date().getFullYear()
      const res = await obtenerConceptosRetencionTerceroAction({
        empresaId: idEmpresa,
        anio: anioObjetivo,
      })
      if (res && res.exito) {
        setConceptosRetencion(res.retenciones || [])
      } else {
        setConceptosRetencion([])
      }
    } catch (err) {
      console.error('Error al cargar conceptos de retención:', err)
      setConceptosRetencion([])
    }
  }

  useEffect(() => {
    if (isMounted && empresaId) {
      setTodosLosTerceros([])
      setHasBuscado(false)
      setPaginaActual(1)
      cargarConceptosRetencion(empresaId, new Date().getFullYear())
    }
  }, [empresaId, isMounted])

  const handleCambiarEmpresa = async (nuevaEmpresaId: string) => {
    setEmpresaId(nuevaEmpresaId)
    localStorage.setItem("empresa_activa", nuevaEmpresaId)

    const empresaObj = empresas.find(e => String(e.id) === String(nuevaEmpresaId))
    if (empresaObj) {
      localStorage.setItem("empresa_activa_nombre", empresaObj.razon_social || empresaObj.nombre_comercial || "")
    }
    document.cookie = `empresa_activa=${nuevaEmpresaId}; path=/; max-age=86400; SameSite=Lax`

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || ""
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""
    if (supabaseUrl && supabaseAnonKey) {
      const supabase = createClient(supabaseUrl, supabaseAnonKey)
      const { data: authData } = await supabase.auth.getSession()
      const userId = authData?.session?.user?.id
      if (userId) {
        supabase.from("usuarios_perfiles").update({ empresa_activa: nuevaEmpresaId }).eq("id", userId).then()
      }
    }
  }

  const conceptosRenta = useMemo(() => {
    return conceptosRetencion.filter(
      (c) => (c.tipo_normalizado || c.tipo_retencion || '').toUpperCase().includes('RENTA')
    )
  }, [conceptosRetencion])

  const conceptosIva = useMemo(() => {
    return conceptosRetencion.filter(
      (c) => (c.tipo_normalizado || c.tipo_retencion || '').toUpperCase().includes('IVA')
    )
  }, [conceptosRetencion])

  const conceptosIca = useMemo(() => {
    return conceptosRetencion.filter(
      (c) => (c.tipo_normalizado || c.tipo_retencion || '').toUpperCase().includes('ICA')
    )
  }, [conceptosRetencion])

  const buscarTerceros = async () => {
    if (!empresaId) return
    setCargando(true)
    setHasBuscado(true)
    try {
      const res = await obtenerTercerosAction({ empresaId: String(empresaId) })
      if (res && res.exito) {
        setTodosLosTerceros(res.terceros || [])
      } else {
        setTodosLosTerceros([])
      }
    } catch (err) {
      console.error('Error al cargar terceros:', err)
      setTodosLosTerceros([])
    } finally {
      setCargando(false)
    }
  }

  const tercerosFiltrados = useMemo(() => {
    return todosLosTerceros.filter((item) => {
      const termino = busqueda.toLowerCase().trim()
      const coincideTexto =
        !termino ||
        (item.numero_identificacion && item.numero_identificacion.toLowerCase().includes(termino)) ||
        (item.razon_social && item.razon_social.toLowerCase().includes(termino)) ||
        (item.nombre_comercial && item.nombre_comercial.toLowerCase().includes(termino))

      let coincideTipo = true
      if (filtroTipo === 'CLIENTE') coincideTipo = !!item.es_cliente
      if (filtroTipo === 'PROVEEDOR') coincideTipo = !!item.es_proveedor
      if (filtroTipo === 'EMPLEADO') coincideTipo = !!item.es_empleado
      if (filtroTipo === 'ARRENDADOR') coincideTipo = !!item.es_arrendador

      let coincideEstado = true
      if (filtroEstado !== 'TODOS') {
        coincideEstado = item.estado === filtroEstado
      }

      return coincideTexto && coincideTipo && coincideEstado
    })
  }, [todosLosTerceros, busqueda, filtroTipo, filtroEstado])

  useEffect(() => {
    setPaginaActual(1)
  }, [busqueda, filtroTipo, filtroEstado])

  const calcularDV = (nit: string | undefined): string => {
    if (!nit || isNaN(Number(nit))) return ''
    const vpri = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]
    const z = nit.toString().length
    let x = 0
    let y = 0

    for (let i = 0; i < z; i++) {
      y = parseInt(nit.substr(i, 1), 10)
      x += y * vpri[z - (i + 1)]
    }

    y = x % 11
    return y > 1 ? (11 - y).toString() : y.toString()
  }

  const handleTipoPersonaChange = (nuevoTipo: 'JURIDICA' | 'NATURAL') => {
    setFormulario((prev) => {
      const esJuridica = nuevoTipo === 'JURIDICA'

      return {
        ...prev,
        tipo_persona: nuevoTipo,
        tipo_documento: esJuridica ? '31' : '13',
        dv: esJuridica ? calcularDV(prev.numero_identificacion) : '',
        primer_nombre: '',
        segundo_nombre: '',
        primer_apellido: '',
        segundo_apellido: '',
        razon_social: '',
        nombre_comercial: '',
        codigo_ciiu_2: '',
        codigo_ciiu_3: '',
        codigo_ciiu_4: '',
        responsabilidad_tributaria: esJuridica ? 'O-13' : 'R-99-PN',
        es_empleado: !esJuridica,
        es_cliente: false,
        es_proveedor: false,
        es_arrendador: false,
        limite_deuda: '',
        banco_id: '',
        numero_cuenta_pago: '',
      }
    })
  }

  const handleInputChange = (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const target = e.target as HTMLInputElement
    const { name, value, type } = target
    const checked = target.checked

    let valorFinal: any = type === 'checkbox' ? checked : value

    if (name === 'numero_identificacion') {
      valorFinal = value.replace(/\D/g, '').slice(0, 12)
    }

    if (name === 'dv') {
      valorFinal = value.replace(/\D/g, '').slice(0, 1)
    }

    if (name === 'limite_deuda') {
      valorFinal = formatearMiles(value)
    }

    if (name === 'numero_cuenta_pago') {
      valorFinal = value.replace(/[^0-9-]/g, '').slice(0, 30)
    }

    if (['codigo_ciiu', 'codigo_ciiu_2', 'codigo_ciiu_3', 'codigo_ciiu_4'].includes(name)) {
      valorFinal = value.replace(/\D/g, '').slice(0, 4)
    }

    if (
      [
        'primer_nombre',
        'segundo_nombre',
        'primer_apellido',
        'segundo_apellido',
        'razon_social',
        'nombre_comercial',
      ].includes(name) &&
      typeof valorFinal === 'string'
    ) {
      valorFinal = valorFinal.toUpperCase()
    }

    let nuevoEstado: Tercero = { ...formulario, [name]: valorFinal }

    if (name === 'es_cliente' && !checked) {
      nuevoEstado.limite_deuda = ''
    }

    const soloCliente =
      !!nuevoEstado.es_cliente &&
      !nuevoEstado.es_proveedor &&
      !nuevoEstado.es_empleado &&
      !nuevoEstado.es_arrendador

    if (soloCliente) {
      nuevoEstado.banco_id = ''
      nuevoEstado.numero_cuenta_pago = ''
    }

    if (name === 'numero_identificacion') {
      if (formulario.tipo_persona === 'JURIDICA' || nuevoEstado.tipo_documento === '31') {
        nuevoEstado.dv = calcularDV(valorFinal)
      } else {
        nuevoEstado.dv = ''
      }
    }

    if (
      formulario.tipo_persona === 'NATURAL' &&
      ['primer_nombre', 'segundo_nombre', 'primer_apellido', 'segundo_apellido'].includes(name)
    ) {
      const pNombre = name === 'primer_nombre' ? valorFinal : formulario.primer_nombre || ''
      const sNombre = name === 'segundo_nombre' ? valorFinal : formulario.segundo_nombre || ''
      const pApellido = name === 'primer_apellido' ? valorFinal : formulario.primer_apellido || ''
      const sApellido = name === 'segundo_apellido' ? valorFinal : formulario.segundo_apellido || ''

      nuevoEstado.razon_social = `${pNombre} ${sNombre} ${pApellido} ${sApellido}`
        .replace(/\s+/g, ' ')
        .trim()
        .toUpperCase()
    }

    setFormulario(nuevoEstado)
  }

  const handleCodigoDaneChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const codigo = e.target.value.replace(/\D/g, '').slice(0, 5)
    setFormulario((prev) => ({ ...prev, codigo_dane: codigo }))

    if (codigo.trim().length === 5) {
      try {
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || ""
        const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""
        if (!supabaseUrl || !supabaseAnonKey) return
        const supabase = createClient(supabaseUrl, supabaseAnonKey)

        const { data, error } = await supabase
          .from('municipios_dane')
          .select('municipio, departamento')
          .eq('codigo_dane', codigo.trim())
          .maybeSingle()

        if (!error && data) {
          setFormulario((prev) => ({
            ...prev,
            ciudad: data.municipio || '',
            departamento_estado: data.departamento || '',
          }))
        } else {
          setFormulario((prev) => ({
            ...prev,
            ciudad: '',
            departamento_estado: '',
          }))
        }
      } catch (err) {
        console.error('Error consultando ubicación:', err)
      }
    }
  }

  const abrirModalNuevo = () => {
    setMensajeForm({ tipo: '', texto: '' })
    if (empresaId) cargarConceptosRetencion(empresaId, new Date().getFullYear())
    setFormulario({
      id: undefined,
      tipo_persona: 'JURIDICA',
      tipo_documento: '31',
      numero_identificacion: '',
      dv: '',
      primer_nombre: '',
      segundo_nombre: '',
      primer_apellido: '',
      segundo_apellido: '',
      razon_social: '',
      nombre_comercial: '',
      codigo_dane: '68001',
      ciudad: 'Bucaramanga',
      departamento_estado: 'Santander',
      direccion: '',
      email: '',
      telefono: '',
      codigo_ciiu: '',
      codigo_ciiu_2: '',
      codigo_ciiu_3: '',
      codigo_ciiu_4: '',
      regimen_fiscal: '48',
      responsabilidad_tributaria: 'O-13',
      retencion_renta_id: '',
      retencion_iva_id: '',
      retencion_ica_id: '',
      es_cliente: false,
      es_proveedor: false,
      es_empleado: false,
      es_arrendador: false,
      limite_deuda: '',
      banco_id: '',
      numero_cuenta_pago: '',
      estado: 'ACTIVO',
    })
    setModalAbierto(true)
  }

  const abrirModalEditar = (item: Tercero) => {
    setMensajeForm({ tipo: '', texto: '' })
    const anioCreacion = obtenerAnioCreacion(item.created_at)
    if (empresaId) cargarConceptosRetencion(empresaId, anioCreacion)

    const esJuridica =
      String(item.tipo_documento) === '31' ||
      item.tipo_persona === 'JURIDICA' ||
      (item.dv !== null && item.dv !== undefined && item.dv !== '')

    setFormulario({
      ...item,
      id: item.id,
      tipo_persona: esJuridica ? 'JURIDICA' : 'NATURAL',
      tipo_documento: item.tipo_documento ? String(item.tipo_documento) : esJuridica ? '31' : '13',
      primer_nombre: (item.primer_nombre || '').toUpperCase(),
      segundo_nombre: (item.segundo_nombre || '').toUpperCase(),
      primer_apellido: (item.primer_apellido || '').toUpperCase(),
      segundo_apellido: (item.segundo_apellido || '').toUpperCase(),
      razon_social: (item.razon_social || '').toUpperCase(),
      nombre_comercial: (item.nombre_comercial || '').toUpperCase(),
      telefono: item.telefono || item.telefono_principal || '',
      departamento_estado: item.departamento_estado || item.departamento || '',
      codigo_ciiu: item.codigo_ciiu || '',
      codigo_ciiu_2: item.codigo_ciiu_2 || '',
      codigo_ciiu_3: item.codigo_ciiu_3 || '',
      codigo_ciiu_4: item.codigo_ciiu_4 || '',
      regimen_fiscal: item.regimen_fiscal || '48',
      responsabilidad_tributaria: item.responsabilidad_tributaria || (esJuridica ? 'O-13' : 'R-99-PN'),
      retencion_renta_id: item.retencion_renta_id || '',
      retencion_iva_id: item.retencion_iva_id || '',
      retencion_ica_id: item.retencion_ica_id || '',
      limite_deuda: formatearMiles(item.limite_deuda),
      banco_id: item.banco_id !== null && item.banco_id !== undefined ? String(item.banco_id) : '',
      numero_cuenta_pago: item.numero_cuenta_pago || '',
    })
    setModalAbierto(true)
  }

  const handleSubmitFormulario = async (e: FormEvent) => {
    e.preventDefault()
    setGuardando(true)
    setMensajeForm({ tipo: '', texto: '' })

    try {
      const limiteNumerico = formulario.es_cliente
        ? parsearNumeroSinFormato(formulario.limite_deuda)
        : null

      const soloCliente =
        !!formulario.es_cliente &&
        !formulario.es_proveedor &&
        !formulario.es_empleado &&
        !formulario.es_arrendador

      const payload = {
        ...formulario,
        empresa_id: empresaId,
        dv: formulario.tipo_persona === 'JURIDICA' ? formulario.dv : null,
        limite_deuda: limiteNumerico,
        banco_id: soloCliente ? null : formulario.banco_id || null,
        numero_cuenta_pago: soloCliente ? null : formulario.numero_cuenta_pago || null,
      }

      let data
      if (formulario.id) {
        data = await actualizarTerceroAction(payload)
      } else {
        data = await crearTerceroAction(payload)
      }

      if (data && data.exito) {
        setMensajeForm({
          tipo: 'exito',
          texto: formulario.id ? 'Tercero actualizado con éxito.' : 'Tercero creado con éxito.',
        })
        if (hasBuscado) buscarTerceros()
        setTimeout(() => setModalAbierto(false), 700)
      } else {
        setMensajeForm({
          tipo: 'error',
          texto: data?.mensaje || data?.error || 'No se pudo insertar o actualizar el tercero en la BD.',
        })
      }
    } catch (err) {
      setMensajeForm({ tipo: 'error', texto: 'Error de conexión con el servidor.' })
    } finally {
      setGuardando(false)
    }
  }

  const toggleEstadoTercero = async (item: Tercero) => {
    const nuevoEstado = item.estado === 'ACTIVO' ? 'INACTIVO' : 'ACTIVO'
    try {
      const res = await actualizarTerceroAction({ id: item.id, estado: nuevoEstado })
      if (res && res.exito) buscarTerceros()
    } catch (err) {
      console.error('Error al cambiar estado:', err)
    }
  }

  const eliminarTercero = async (id: string | number | undefined, razonSocial: string | undefined) => {
    if (!id) return
    if (!confirm(`¿Está seguro de eliminar a "${razonSocial || 'este tercero'}"?`)) return
    try {
      const res = await eliminarTerceroAction(id)
      if (res && res.exito) {
        buscarTerceros()
      } else {
        alert(res?.mensaje || 'No se pudo eliminar.')
        if (hasBuscado) buscarTerceros()
      }
    } catch (err) {
      console.error('Error al eliminar:', err)
    }
  }

  const totalPaginas = Math.ceil(tercerosFiltrados.length / registrosPorPagina) || 1
  const indicePrimer = (paginaActual - 1) * registrosPorPagina
  const indiceUltimo = indicePrimer + registrosPorPagina
  const tercerosPaginados = tercerosFiltrados.slice(indicePrimer, indiceUltimo)

  if (!isMounted) return null

  const isNatural = formulario.tipo_persona === 'NATURAL'
  const esSoloClientePagoDeshabilitado =
    !!formulario.es_cliente &&
    !formulario.es_proveedor &&
    !formulario.es_empleado &&
    !formulario.es_arrendador

  return (
    <div className="min-h-screen bg-gray-100 p-3 md:p-6 text-gray-800">
      {/* BARRA SUPERIOR DE FILTROS */}
      <div className="max-w-7xl mx-auto mb-4 bg-white p-3 md:p-4 rounded-lg shadow-sm border border-gray-200">
        <div className="flex flex-col lg:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 w-full lg:w-auto">
            <Link
              href="/modulos/contabilidad/configuracion"
              className="inline-flex items-center justify-center p-2.5 bg-gray-50 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-100 shadow-sm transition-colors shrink-0"
              title="Volver al Menú de Configuración"
            >
              <ArrowLeft className="w-4 h-4 text-blue-600" />
            </Link>

            <div className="w-full sm:w-72">
              <select
                value={empresaId}
                disabled={empresas.length <= 1}
                onChange={(e) => handleCambiarEmpresa(e.target.value)}
                className="w-full border-2 border-blue-500 rounded-md p-2 text-sm bg-blue-50 font-semibold text-blue-900 focus:outline-none disabled:bg-gray-100 disabled:cursor-not-allowed cursor-pointer"
              >
                <option value="">-- Seleccione una Empresa --</option>
                {empresas.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.razon_social || emp.nombre_comercial}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            <div className="relative w-full sm:w-56">
              <input
                type="text"
                disabled={!empresaId}
                placeholder="Buscar por NIT o Nombre..."
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="w-full pl-3 pr-3 py-2 border rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none disabled:bg-gray-100"
              />
            </div>

            <select
              disabled={!empresaId}
              value={filtroTipo}
              onChange={(e) => setFiltroTipo(e.target.value)}
              className="border rounded-md p-2 text-sm bg-white focus:outline-none disabled:bg-gray-100 cursor-pointer"
            >
              <option value="TODOS">Todos los Tipos</option>
              <option value="CLIENTE">Clientes</option>
              <option value="PROVEEDOR">Proveedores</option>
              <option value="EMPLEADO">Empleados</option>
              <option value="ARRENDADOR">Arrendadores</option>
            </select>

            <select
              disabled={!empresaId}
              value={filtroEstado}
              onChange={(e) => setFiltroEstado(e.target.value)}
              className="border rounded-md p-2 text-sm bg-white focus:outline-none disabled:bg-gray-100 cursor-pointer"
            >
              <option value="TODOS">Todos los Estados</option>
              <option value="ACTIVO">Activos</option>
              <option value="INACTIVO">Inactivos</option>
            </select>

            <button
              disabled={!empresaId || cargando}
              onClick={buscarTerceros}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-gray-800 text-white rounded-md text-sm font-medium hover:bg-gray-900 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Search className="w-4 h-4" />
              Buscar
            </button>

            <button
              disabled={!empresaId}
              onClick={abrirModalNuevo}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 text-white rounded-md text-sm font-medium hover:bg-blue-700 shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nuevo Tercero
            </button>
          </div>
        </div>
      </div>

      {/* TABLA DE RESULTADOS */}
      <div className="max-w-7xl mx-auto bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
        {!empresaId ? (
          <div className="p-8 text-center text-amber-600 font-medium text-sm">
            ⚠️ Seleccione una empresa para poder buscar y administrar sus terceros.
          </div>
        ) : !hasBuscado ? (
          <div className="p-8 text-center text-gray-500 text-sm">
            🔍 Haga clic en <strong>"Buscar"</strong> para visualizar los terceros de esta empresa.
          </div>
        ) : cargando ? (
          <div className="p-8 text-center text-gray-500 text-sm">
            <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-blue-600" />
            Cargando registros...
          </div>
        ) : tercerosPaginados.length === 0 ? (
          <div className="p-8 text-center text-gray-500 text-sm">
            No se encontraron terceros que coincidan con la búsqueda.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 border-b text-[11px] font-semibold text-gray-600 uppercase">
                  <th className="p-3">Identificación</th>
                  <th className="p-3">Razón Social / Nombre</th>
                  <th className="p-3">Ubicación</th>
                  <th className="p-3">Contacto</th>
                  <th className="p-3">Clasificación</th>
                  <th className="p-3 text-right">Monto Máx. Deuda</th>
                  <th className="p-3 text-center">Estado</th>
                  <th className="p-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 text-xs">
                {tercerosPaginados.map((item) => (
                  <tr key={item.id} className="hover:bg-gray-50 transition-colors">
                    <td className="p-3 font-mono font-medium text-gray-900">
                      {item.numero_identificacion}
                      {item.dv !== null && item.dv !== undefined && item.dv !== '' && (
                        <span className="text-gray-400">-{item.dv}</span>
                      )}
                    </td>
                    <td className="p-3">
                      <div className="font-semibold text-gray-800 uppercase">{item.razon_social}</div>
                      {item.nombre_comercial && (
                        <div className="text-[10px] text-gray-500 uppercase">{item.nombre_comercial}</div>
                      )}
                    </td>
                    <td className="p-3 text-gray-600">
                      <div>{item.ciudad || '-'}</div>
                      <div className="text-[10px] text-gray-400">{item.departamento_estado || ''}</div>
                    </td>
                    <td className="p-3 text-gray-600">
                      <div>{item.email || '-'}</div>
                      <div className="text-[10px] text-gray-400">{item.telefono || '-'}</div>
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-1">
                        {item.es_cliente && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-blue-100 text-blue-800 font-medium">
                            Cliente
                          </span>
                        )}
                        {item.es_proveedor && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-purple-100 text-purple-800 font-medium">
                            Proveedor
                          </span>
                        )}
                        {item.es_empleado && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-100 text-amber-800 font-medium">
                            Empleado
                          </span>
                        )}
                        {item.es_arrendador && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-emerald-100 text-emerald-800 font-medium">
                            Arrendador
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-right font-mono text-gray-700">
                      {item.es_cliente && item.limite_deuda !== null && item.limite_deuda !== undefined && item.limite_deuda !== ''
                        ? `$ ${formatearMiles(item.limite_deuda)}`
                        : '—'}
                    </td>
                    <td className="p-3 text-center">
                      <button
                        onClick={() => toggleEstadoTercero(item)}
                        type="button"
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors cursor-pointer ${
                          item.estado === 'ACTIVO'
                            ? 'bg-green-100 text-green-700 hover:bg-green-200'
                            : 'bg-red-100 text-red-700 hover:bg-red-200'
                        }`}
                      >
                        {item.estado === 'ACTIVO' ? (
                          <CheckCircle className="w-3 h-3" />
                        ) : (
                          <XCircle className="w-3 h-3" />
                        )}
                        {item.estado}
                      </button>
                    </td>
                    <td className="p-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => abrirModalEditar(item)}
                          type="button"
                          className="p-1 hover:bg-gray-100 rounded text-blue-600 cursor-pointer"
                          title="Editar"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => eliminarTercero(item.id, item.razon_social)}
                          type="button"
                          className="p-1 hover:bg-gray-100 rounded text-red-600 cursor-pointer"
                          title="Eliminar"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* PAGINACIÓN */}
        {empresaId && hasBuscado && totalPaginas > 1 && (
          <div className="p-3 border-t flex items-center justify-between text-xs text-gray-600">
            <div>
              Mostrando {indicePrimer + 1} a {Math.min(indiceUltimo, tercerosFiltrados.length)} de{' '}
              {tercerosFiltrados.length} registros
            </div>
            <div className="flex gap-2">
              <button
                disabled={paginaActual === 1}
                onClick={() => setPaginaActual((prev) => prev - 1)}
                className="px-2 py-1 border rounded disabled:opacity-50 cursor-pointer"
              >
                Anterior
              </button>
              <span className="px-2 py-1 font-semibold text-gray-800">
                Página {paginaActual} de {totalPaginas}
              </span>
              <button
                disabled={paginaActual === totalPaginas}
                onClick={() => setPaginaActual((prev) => prev + 1)}
                className="px-2 py-1 border rounded disabled:opacity-50 cursor-pointer"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}
      </div>

      {/* MODAL FORMULARIO NUEVO / EDITAR (COMPACTO SIN SCROLL) */}
      {modalAbierto && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-2 md:p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-6xl w-full max-h-[96vh] flex flex-col">
            <div className="px-4 py-2 border-b flex justify-between items-center bg-gray-50 rounded-t-xl">
              <h3 className="text-xs font-bold text-gray-800">
                {formulario.id ? 'Editar Tercero' : 'Nuevo Tercero'}
              </h3>
              <button onClick={() => setModalAbierto(false)} type="button" className="text-gray-400 hover:text-gray-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitFormulario} className="p-3.5 space-y-2 text-[11px]">
              {mensajeForm.texto && (
                <div
                  className={`p-1.5 rounded text-[11px] font-medium ${
                    mensajeForm.tipo === 'exito' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                  }`}
                >
                  {mensajeForm.texto}
                </div>
              )}

              {/* FILA 1: TIPO PERSONA (IZQ) Y CLASIFICACIÓN (DER) */}
              <div className="bg-blue-50/60 border border-blue-200 px-3 py-1 rounded-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="font-bold text-blue-900 uppercase text-[10px]">Tipo:</span>
                  <div className="flex gap-3.5">
                    <label className="flex items-center gap-1 cursor-pointer font-semibold text-gray-700">
                      <input
                        type="radio"
                        name="tipo_persona"
                        value="JURIDICA"
                        disabled={!!formulario.id}
                        checked={formulario.tipo_persona === 'JURIDICA'}
                        onChange={() => handleTipoPersonaChange('JURIDICA')}
                        className="text-blue-600"
                      />
                      Jurídica
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer font-semibold text-gray-700">
                      <input
                        type="radio"
                        name="tipo_persona"
                        value="NATURAL"
                        disabled={!!formulario.id}
                        checked={formulario.tipo_persona === 'NATURAL'}
                        onChange={() => handleTipoPersonaChange('NATURAL')}
                        className="text-blue-600"
                      />
                      Natural
                    </label>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className="font-bold text-blue-900 uppercase text-[10px] hidden md:inline">Clasif:</span>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        name="es_cliente"
                        disabled={isNatural}
                        checked={!!formulario.es_cliente}
                        onChange={handleInputChange}
                        className="rounded text-blue-600"
                      />
                      <span>Cliente</span>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        name="es_proveedor"
                        disabled={isNatural}
                        checked={!!formulario.es_proveedor}
                        onChange={handleInputChange}
                        className="rounded text-blue-600"
                      />
                      <span>Proveedor</span>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        name="es_empleado"
                        disabled={!isNatural}
                        checked={!!formulario.es_empleado}
                        onChange={handleInputChange}
                        className="rounded text-blue-600"
                      />
                      <span className="font-bold text-blue-900">Empleado</span>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        name="es_arrendador"
                        disabled={isNatural}
                        checked={!!formulario.es_arrendador}
                        onChange={handleInputChange}
                        className="rounded text-blue-600"
                      />
                      <span>Arrendador</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* FILA 2: DOCUMENTO, NÚMERO, DV Y RESPONSABILIDAD TRIBUTARIA */}
              <div className="grid grid-cols-12 gap-2 items-end">
                <div className="col-span-6 sm:col-span-2">
                  <label className="block text-[10px] font-bold text-gray-600 uppercase mb-0.5">
                    Tipo Doc *
                  </label>
                  <select
                    name="tipo_documento"
                    value={formulario.tipo_documento}
                    onChange={handleInputChange}
                    disabled={!!formulario.id}
                    className="w-full border rounded h-7 px-1.5 bg-white text-[11px] disabled:bg-gray-100 cursor-pointer"
                  >
                    {formulario.tipo_persona === 'JURIDICA' ? (
                      <option value="31">31 - NIT</option>
                    ) : (
                      <>
                        <option value="13">13 - Cédula</option>
                        <option value="22">22 - Extranjería</option>
                        <option value="41">41 - Pasaporte</option>
                        <option value="11">11 - Reg. Civil</option>
                        <option value="12">12 - T. Identidad</option>
                      </>
                    )}
                  </select>
                </div>

                <div className="col-span-6 sm:col-span-3">
                  <label className="block text-[10px] font-bold text-gray-600 uppercase mb-0.5">
                    Número ID * (máx 12)
                  </label>
                  <input
                    type="text"
                    name="numero_identificacion"
                    maxLength={12}
                    value={formulario.numero_identificacion || ''}
                    onChange={handleInputChange}
                    disabled={!!formulario.id}
                    required
                    className="w-full border rounded h-7 px-2 font-mono text-[11px] disabled:bg-gray-100"
                    placeholder="Máx 12"
                  />
                </div>

                <div className="col-span-3 sm:col-span-1">
                  <label className="block text-[10px] font-bold text-gray-600 uppercase mb-0.5">DV</label>
                  <input
                    type="text"
                    name="dv"
                    maxLength={1}
                    value={formulario.dv !== null && formulario.dv !== undefined ? String(formulario.dv) : ''}
                    onChange={handleInputChange}
                    disabled={!isNatural}
                    className="w-full border rounded h-7 px-1 bg-gray-50 font-mono text-center font-bold text-gray-700 text-[11px]"
                  />
                </div>

                <div className="col-span-9 sm:col-span-6">
                  <label className="block text-[10px] font-bold text-gray-600 uppercase mb-0.5">
                    Responsabilidad Tributaria
                  </label>
                  <select
                    name="responsabilidad_tributaria"
                    value={formulario.responsabilidad_tributaria || (isNatural ? 'R-99-PN' : 'O-13')}
                    onChange={handleInputChange}
                    disabled={isNatural}
                    className="w-full border rounded h-7 px-2 bg-white text-[11px] disabled:bg-gray-100 disabled:text-gray-400 truncate cursor-pointer"
                  >
                    <option value="O-13">O-13 Gran Contribuyente</option>
                    <option value="O-15">O-15 Autorretenedor</option>
                    <option value="O-23">O-23 Agente de Retención IVA</option>
                    <option value="R-99-PN">R-99-PN No Aplica / Persona Natural</option>
                  </select>
                </div>
              </div>

              {/* FILA 3: NOMBRES PERSONA NATURAL */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
                <div>
                  <label className="block text-[10px] font-bold text-gray-600 uppercase mb-0.5">
                    1er Nombre
                  </label>
                  <input
                    type="text"
                    name="primer_nombre"
                    disabled={!isNatural}
                    value={formulario.primer_nombre || ''}
                    onChange={handleInputChange}
                    className="w-full border rounded h-7 px-2 uppercase text-[11px] disabled:bg-gray-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-600 uppercase mb-0.5">
                    2do Nombre
                  </label>
                  <input
                    type="text"
                    name="segundo_nombre"
                    disabled={!isNatural}
                    value={formulario.segundo_nombre || ''}
                    onChange={handleInputChange}
                    className="w-full border rounded h-7 px-2 uppercase text-[11px] disabled:bg-gray-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-600 uppercase mb-0.5">
                    1er Apellido
                  </label>
                  <input
                    type="text"
                    name="primer_apellido"
                    disabled={!isNatural}
                    value={formulario.primer_apellido || ''}
                    onChange={handleInputChange}
                    className="w-full border rounded h-7 px-2 uppercase text-[11px] disabled:bg-gray-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-600 uppercase mb-0.5">
                    2do Apellido
                  </label>
                  <input
                    type="text"
                    name="segundo_apellido"
                    disabled={!isNatural}
                    value={formulario.segundo_apellido || ''}
                    onChange={handleInputChange}
                    className="w-full border rounded h-7 px-2 uppercase text-[11px] disabled:bg-gray-100"
                  />
                </div>
              </div>

              {/* FILA 4: RAZÓN SOCIAL / NOMBRE COMERCIAL */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-end">
                <div>
                  <label className="block text-[10px] font-bold text-gray-600 uppercase mb-0.5">
                    Razón Social / Nombre Completo *
                  </label>
                  <input
                    type="text"
                    name="razon_social"
                    disabled={isNatural}
                    value={formulario.razon_social || ''}
                    onChange={handleInputChange}
                    required
                    className="w-full border rounded h-7 px-2 font-medium uppercase text-[11px] disabled:bg-gray-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-600 uppercase mb-0.5">
                    Nombre Comercial
                  </label>
                  <input
                    type="text"
                    name="nombre_comercial"
                    disabled={isNatural}
                    value={formulario.nombre_comercial || ''}
                    onChange={handleInputChange}
                    className="w-full border rounded h-7 px-2 uppercase text-[11px] disabled:bg-gray-100"
                  />
                </div>
              </div>

              {/* FILA 5: CIIU 1, CIIU 2 Y MONTO MÁXIMO DE DEUDA (CLIENTE) */}
              <div className="grid grid-cols-12 gap-2 bg-amber-50/40 p-2 rounded-md border border-amber-200 items-end">
                <div className="col-span-6 sm:col-span-3">
                  <label className="block text-[10px] font-bold text-amber-900 uppercase mb-0.5">
                    CIIU 1 (Principal)
                  </label>
                  <input
                    type="text"
                    name="codigo_ciiu"
                    placeholder="4 díg"
                    maxLength={4}
                    value={formulario.codigo_ciiu || ''}
                    onChange={handleInputChange}
                    className="w-full border border-amber-300 rounded h-7 px-2 bg-white font-mono text-[11px]"
                  />
                </div>

                <div className="col-span-6 sm:col-span-3">
                  <label className="block text-[10px] font-bold text-amber-900 uppercase mb-0.5">
                    CIIU 2
                  </label>
                  <input
                    type="text"
                    name="codigo_ciiu_2"
                    placeholder="4 díg"
                    maxLength={4}
                    disabled={isNatural}
                    value={formulario.codigo_ciiu_2 || ''}
                    onChange={handleInputChange}
                    className="w-full border border-amber-300 rounded h-7 px-2 bg-white font-mono text-[11px] disabled:bg-gray-100 disabled:text-gray-400"
                  />
                </div>

                <div className="col-span-12 sm:col-span-6">
                  <label
                    htmlFor="limite_deuda"
                    className="block text-[10px] font-bold text-emerald-900 uppercase mb-0.5"
                  >
                    Monto Máximo de Deuda (Cliente)
                  </label>
                  <div className="relative">
                    <span className="absolute left-2 top-1/2 -translate-y-1/2 font-mono font-bold text-emerald-800 text-[11px]">
                      $
                    </span>
                    <input
                      id="limite_deuda"
                      type="text"
                      inputMode="numeric"
                      name="limite_deuda"
                      disabled={!formulario.es_cliente}
                      value={formulario.es_cliente ? (formulario.limite_deuda ?? '') : ''}
                      onChange={handleInputChange}
                      placeholder={formulario.es_cliente ? '0' : 'Aplica solo para clientes'}
                      className="w-full border border-emerald-300 rounded h-7 pl-5 pr-2 bg-white font-mono text-right font-semibold text-emerald-950 text-[11px] disabled:bg-gray-100 disabled:text-gray-400 disabled:border-gray-200 disabled:text-left"
                    />
                  </div>
                </div>
              </div>

              {/* FILA 6: RETENCIONES SEGÚN AÑO DE CREACIÓN */}
              <div className="bg-blue-50/40 p-2 rounded-md border border-blue-200">
                <span className="block text-[10px] font-bold text-blue-900 uppercase mb-1">
                  Retenciones Aplicables (Año {obtenerAnioCreacion(formulario.created_at)})
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                  <div>
                    <label className="block text-[10px] font-bold text-blue-900 uppercase mb-0.5">
                      Ret. Renta
                    </label>
                    <select
                      name="retencion_renta_id"
                      value={formulario.retencion_renta_id || ''}
                      onChange={handleInputChange}
                      className="w-full border border-blue-300 rounded h-7 px-1.5 bg-white text-[11px] truncate cursor-pointer"
                    >
                      <option value="">-- Seleccione --</option>
                      {conceptosRenta.map((c) => {
                        const tarifaStr = formatearTarifa(c.tarifa, false)
                        const conceptoLargo = c.concepto || c.descripcion || ''
                        const codigoStr = c.codigo ? `${c.codigo} ` : ''
                        return (
                          <option key={c.id} value={c.id} title={`${conceptoLargo} (${tarifaStr})`}>
                            {`${codigoStr}${conceptoLargo} (${tarifaStr})`}
                          </option>
                        )
                      })}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-blue-900 uppercase mb-0.5">
                      Ret. IVA
                    </label>
                    <select
                      name="retencion_iva_id"
                      value={formulario.retencion_iva_id || ''}
                      onChange={handleInputChange}
                      className="w-full border border-blue-300 rounded h-7 px-1.5 bg-white text-[11px] truncate cursor-pointer"
                    >
                      <option value="">-- Seleccione --</option>
                      {conceptosIva.map((c) => {
                        const tarifaStr = formatearTarifa(c.tarifa, false)
                        const conceptoLargo = c.concepto || c.descripcion || ''
                        const codigoStr = c.codigo ? `${c.codigo} ` : ''
                        return (
                          <option key={c.id} value={c.id} title={`${conceptoLargo} (${tarifaStr})`}>
                            {`${codigoStr}${conceptoLargo} (${tarifaStr})`}
                          </option>
                        )
                      })}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-blue-900 uppercase mb-0.5">
                      Ret. ICA
                    </label>
                    <select
                      name="retencion_ica_id"
                      value={formulario.retencion_ica_id || ''}
                      onChange={handleInputChange}
                      className="w-full border border-blue-300 rounded h-7 px-1.5 bg-white text-[11px] truncate cursor-pointer"
                    >
                      <option value="">-- Seleccione --</option>
                      {conceptosIca.map((c) => {
                        const tarifaStr = formatearTarifa(c.tarifa, true)
                        const conceptoLargo = c.concepto || c.descripcion || ''
                        const muniStr = c.codigo_municipio ? ` [${c.codigo_municipio}]` : ''
                        const codigoStr = c.codigo ? `${c.codigo} ` : ''
                        return (
                          <option key={c.id} value={c.id} title={`${conceptoLargo}${muniStr} (${tarifaStr})`}>
                            {`${codigoStr}${conceptoLargo}${muniStr} (${tarifaStr})`}
                          </option>
                        )
                      })}
                    </select>
                  </div>
                </div>
              </div>

              {/* FILA 7: BANCO NACIONAL Y NÚMERO DE CUENTA PARA PAGOS */}
              <div className="grid grid-cols-12 gap-2 bg-slate-50 p-2 rounded-md border border-slate-200 items-end">
                <div className="col-span-12 sm:col-span-7">
                  <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                    Banco (Pagos)
                  </label>
                  <select
                    name="banco_id"
                    disabled={esSoloClientePagoDeshabilitado}
                    value={esSoloClientePagoDeshabilitado ? '' : (formulario.banco_id || '')}
                    onChange={handleInputChange}
                    className="w-full border border-slate-300 rounded h-7 px-2 bg-white text-[11px] disabled:bg-gray-100 disabled:text-gray-400 cursor-pointer"
                  >
                    <option value="">
                      {esSoloClientePagoDeshabilitado ? '-- No aplica para cliente --' : '-- Seleccione Banco --'}
                    </option>
                    {bancos.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.codigo ? `${b.codigo} - ${b.nombre}` : b.nombre}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="col-span-12 sm:col-span-5">
                  <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                    Número de Cuenta Pago
                  </label>
                  <input
                    type="text"
                    name="numero_cuenta_pago"
                    disabled={esSoloClientePagoDeshabilitado}
                    value={esSoloClientePagoDeshabilitado ? '' : (formulario.numero_cuenta_pago || '')}
                    onChange={handleInputChange}
                    placeholder={esSoloClientePagoDeshabilitado ? 'Opcional / deshabilitado' : 'Número de cuenta'}
                    className="w-full border border-slate-300 rounded h-7 px-2 bg-white font-mono text-[11px] disabled:bg-gray-100 disabled:text-gray-400"
                  />
                </div>
              </div>

              {/* FILA 8: UBICACIÓN CON DANE */}
              <div className="grid grid-cols-12 gap-2 bg-gray-50 p-2 rounded-md border items-end">
                <div className="col-span-4 sm:col-span-2">
                  <label className="block text-[10px] font-bold text-blue-900 uppercase mb-0.5">
                    DANE *
                  </label>
                  <input
                    type="text"
                    name="codigo_dane"
                    maxLength={5}
                    value={formulario.codigo_dane || ''}
                    onChange={handleCodigoDaneChange}
                    className="w-full border border-blue-400 rounded h-7 px-2 font-mono font-bold text-blue-900 bg-white text-[11px]"
                    placeholder="5 díg"
                  />
                </div>
                <div className="col-span-8 sm:col-span-5">
                  <label className="block text-[10px] font-bold text-gray-600 uppercase mb-0.5">
                    Ciudad / Municipio
                  </label>
                  <input
                    type="text"
                    name="ciudad"
                    readOnly
                    value={formulario.ciudad || ''}
                    className="w-full border rounded h-7 px-2 bg-gray-100 font-medium text-gray-700 text-[11px]"
                  />
                </div>
                <div className="col-span-12 sm:col-span-5">
                  <label className="block text-[10px] font-bold text-gray-600 uppercase mb-0.5">
                    Departamento
                  </label>
                  <input
                    type="text"
                    name="departamento_estado"
                    readOnly
                    value={formulario.departamento_estado || ''}
                    className="w-full border rounded h-7 px-2 bg-gray-100 font-medium text-gray-700 text-[11px]"
                  />
                </div>
              </div>

              {/* FILA 9: CONTACTO */}
              <div className="grid grid-cols-12 gap-2 items-end">
                <div className="col-span-12 sm:col-span-4">
                  <label className="block text-[10px] font-bold text-gray-600 uppercase mb-0.5">Email</label>
                  <input
                    type="email"
                    name="email"
                    value={formulario.email || ''}
                    onChange={handleInputChange}
                    className="w-full border rounded h-7 px-2 text-[11px]"
                  />
                </div>
                <div className="col-span-12 sm:col-span-3">
                  <label className="block text-[10px] font-bold text-gray-600 uppercase mb-0.5">Teléfono</label>
                  <input
                    type="text"
                    name="telefono"
                    value={formulario.telefono || ''}
                    onChange={handleInputChange}
                    className="w-full border rounded h-7 px-2 text-[11px]"
                  />
                </div>
                <div className="col-span-12 sm:col-span-5">
                  <label className="block text-[10px] font-bold text-gray-600 uppercase mb-0.5">Dirección</label>
                  <input
                    type="text"
                    name="direccion"
                    value={formulario.direccion || ''}
                    onChange={handleInputChange}
                    className="w-full border rounded h-7 px-2 text-[11px]"
                  />
                </div>
              </div>

              {/* BOTONES */}
              <div className="flex justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setModalAbierto(false)}
                  className="px-3.5 py-1.5 border rounded-md text-[11px] font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardando}
                  className="px-4 py-1.5 bg-blue-600 text-white rounded-md text-[11px] font-medium hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                >
                  {guardando ? 'Guardando...' : formulario.id ? 'Actualizar' : 'Guardar Tercero'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}