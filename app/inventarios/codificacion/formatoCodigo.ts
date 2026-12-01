export function construirCodigoArticulo(params: {
  prefijo: string;
  separador: string;
  claseCodigo: string;
  codigoTipo?: string;
  incluirClase: boolean;
  consecutivo: number;
  longitud: number;
}): string {
  const sep = params.separador ?? "-";
  const clase = (params.claseCodigo || "").trim().toUpperCase();
  const tipo = (params.codigoTipo || "").trim().toUpperCase();
  const pref = (params.prefijo || "").trim().toUpperCase();
  const len = Math.max(1, Math.min(12, Number(params.longitud || 6)));
  const num = Math.max(1, Number(params.consecutivo || 1));
  const consecutivoStr = String(num).padStart(len, "0");

  const partes: string[] = [];

  if (clase) {
    partes.push(clase);
  }
  if (tipo && tipo !== clase) {
    partes.push(tipo);
  } else if (pref && pref !== clase) {
    partes.push(pref);
  } else if (!clase && pref) {
    partes.push(pref);
  }

  if (params.incluirClase && pref && !partes.includes(pref)) {
    partes.splice(1, 0, pref);
  }

  partes.push(consecutivoStr);

  return partes.join(sep);
}