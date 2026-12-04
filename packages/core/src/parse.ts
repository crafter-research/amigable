import { parse } from "node-html-parser";
import { AmigableError } from "./errors.ts";
import type {
  MetaFisica,
  ParsedPage,
  RawBudgetRow,
  WarningItem,
} from "./types.ts";

const MONTHS_ES: Record<string, string> = {
  enero: "01",
  febrero: "02",
  marzo: "03",
  abril: "04",
  mayo: "05",
  junio: "06",
  julio: "07",
  agosto: "08",
  septiembre: "09",
  setiembre: "09",
  octubre: "10",
  noviembre: "11",
  diciembre: "12",
};

/**
 * Parses an exact decimal string into integer centavos without floating-point drift.
 * Empty string returns null (only valid for PIA/PIM on Trimestre/Mes dimensions).
 */
export function parseCentavos(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) {
    throw new AmigableError({
      code: "SCHEMA_DRIFT",
      message: `Monto numérico inválido en grp1: "${sanitizeText(trimmed)}".`,
      exitCode: 5,
      details: { raw: sanitizeText(trimmed) },
    });
  }
  const sign = match[1] === "-" ? -1 : 1;
  const whole = Number(match[2]);
  const fracRaw = match[3] ?? "";
  const frac =
    fracRaw.length === 0
      ? 0
      : fracRaw.length === 1
        ? Number(fracRaw) * 10
        : Number(fracRaw);
  const total = sign * (whole * 100 + frac);
  if (!Number.isSafeInteger(total)) {
    throw new AmigableError({
      code: "SCHEMA_DRIFT",
      message: `Monto excede entero seguro JS: "${sanitizeText(trimmed)}".`,
      exitCode: 5,
      details: { raw: sanitizeText(trimmed) },
    });
  }
  return total;
}

function parseRequiredCentavos(
  raw: string,
  fieldName: string,
  code: string,
): number {
  const parsed = parseCentavos(raw);
  if (parsed === null) {
    throw new AmigableError({
      code: "SCHEMA_DRIFT",
      message: `Campo obligatorio "${fieldName}" vacío en grp1 de fila "${code}".`,
      exitCode: 5,
      details: { code, field: fieldName },
    });
  }
  return parsed;
}

export function formatCentavos(centavos: number): string {
  if (!Number.isSafeInteger(centavos)) {
    throw new AmigableError({
      code: "INTERNAL_ERROR",
      message: `Valor de centavos no entero seguro: ${String(centavos)}`,
      exitCode: 1,
    });
  }
  const negative = centavos < 0;
  const abs = Math.abs(centavos);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return `${negative ? "-" : ""}${whole}.${String(frac).padStart(2, "0")}`;
}

export function formatCentavosHuman(
  centavos: number | null,
  exact = false,
): string {
  if (centavos === null) return "n/a";
  if (exact) {
    const neg = centavos < 0 ? "-" : "";
    const abs = Math.abs(centavos);
    const whole = Math.floor(abs / 100).toLocaleString("en-US");
    const frac = String(abs % 100).padStart(2, "0");
    return `${neg}${whole}.${frac}`;
  }
  const soles = centavos / 100;
  const abs = Math.abs(soles);
  const sign = soles < 0 ? "-" : "";
  if (abs >= 1_000_000_000)
    return `${sign}${(abs / 1_000_000_000).toFixed(2)} MM`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)} M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)} K`;
  return `${sign}${abs.toFixed(0)}`;
}

/**
 * Strips ASCII control characters and Unicode BiDi override/isolate controls
 * from untrusted upstream MEF strings.
 */
export function sanitizeText(raw: string): string {
  return (
    raw
      // biome-ignore lint/suspicious/noControlCharactersInRegex: deliberate sanitization of untrusted upstream text
      .replace(/[\x00-\x1f\x7f]/g, " ")
      .replace(/[\u202a-\u202e\u2066-\u2069]/g, "")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

export function sanitizeLabel(raw: string): string {
  // Also strips MEF's legacy Excel apostrophe in month names ("1: 'Enero" -> "1: Enero").
  return sanitizeText(raw).replace(/^(\d+:\s*)'/, "$1");
}

export function parseLastUpdate(text: string): string | null {
  const m = /(\d{1,2})\s+de\s+([a-záéíóúñ]+)\s+de\s+(\d{4})/i.exec(text.trim());
  if (!m || !m[1] || !m[2] || !m[3]) return null;
  const monthKey = m[2]
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
  const month = MONTHS_ES[monthKey];
  if (!month) return null;
  return `${m[3]}-${month}-${m[1].padStart(2, "0")}`;
}

function parseVisibleTdInteger(text: string): number | null {
  const cleaned = text
    .replace(/\u00a0/g, "")
    .replace(/\s+/g, "")
    .replace(/,/g, "");
  if (cleaned === "" || cleaned === "-") return null;
  if (!/^-?\d+$/.test(cleaned)) return null;
  const val = Number(cleaned);
  return Number.isSafeInteger(val) ? val : null;
}

function parseVisiblePercent(text: string): number | null {
  const cleaned = text.replace(/\u00a0/g, "").trim();
  if (cleaned === "" || cleaned === "-") return null;
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : null;
}

/**
 * Parses a Navegar_7.aspx HTML document into exact centavo rows, asserting:
 * - presence of table.Data and parseable LblLastUpdate
 * - every data row carries a valid 8-field grp1 radio payload (no skipped rows, no invented zeros)
 * - runtime parity between grp1 exact centavos and visible rounded <td> cells (abs < 1 sol)
 * - pager range consistency (LblFirstRecord..LblLastRecord..LblItemCount)
 */
export function parseNavegarHtml(html: string, sourceUrl?: string): ParsedPage {
  const hasDataTable = html.includes('class="Data"');
  const hasLastUpdateId = html.includes("ctl00_CPH1_LblLastUpdate");

  // 1. Detect Imperva block page (interstitial iframe / incident notice, NOT passive SWJIYLWA script beacon)
  if (
    !hasDataTable &&
    !hasLastUpdateId &&
    (/<iframe[^>]+_Incapsula_Resource/i.test(html) ||
      /incapsula\s+incident/i.test(html) ||
      /request\s+unsuccessful/i.test(html))
  ) {
    throw new AmigableError({
      code: "UPSTREAM_BLOCKED",
      message:
        "Imperva/Incapsula bloqueó temporalmente la solicitud en apps5.mineco.gob.pe. No se reintenta evasión automática.",
      exitCode: 4,
      retryable: true,
      details: { source_url: sourceUrl ?? null },
      nextSteps: [
        {
          why: "Esperar unos minutos y verificar conectividad con doctor",
          cli: "amigable doctor",
        },
      ],
    });
  }

  // 2. Detect MEF ASP.NET error page or soft-404 under HTTP 200 (without LblLastUpdate)
  if (!hasLastUpdateId) {
    const appErrMatch =
      /Ha surgido un error al realizar la operaci[oó]n[\s\S]{0,300}/i.exec(
        html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "),
      );
    const titleMatch = /<title>([^<]+)<\/title>/i.exec(html);
    const mefErr = appErrMatch?.[0] ? sanitizeText(appErrMatch[0]) : null;
    throw new AmigableError({
      code: "UPSTREAM_SOFT_404",
      message: mefErr
        ? `Error de aplicación MEF bajo HTTP 200: ${mefErr.slice(0, 180)}`
        : `Respuesta inesperada de MEF sin fecha de corte (posible soft-404: "${sanitizeText(titleMatch?.[1] ?? "sin título")}").`,
      exitCode: 4,
      retryable: false,
      details: {
        title: titleMatch?.[1] ? sanitizeText(titleMatch[1]) : null,
        mef_error: mefErr,
        source_url: sourceUrl ?? null,
      },
    });
  }

  const root = parse(html);
  const lastUpdateEl = root.querySelector("#ctl00_CPH1_LblLastUpdate");
  const asOfRaw = lastUpdateEl ? sanitizeLabel(lastUpdateEl.text) : "";
  const asOf = parseLastUpdate(asOfRaw);
  if (!asOf) {
    throw new AmigableError({
      code: "SCHEMA_DRIFT",
      message: `No se pudo interpretar la fecha de corte LblLastUpdate: "${asOfRaw}".`,
      exitCode: 5,
      details: { as_of_raw: asOfRaw, source_url: sourceUrl ?? null },
    });
  }

  const dataTable = root.querySelector("table.Data");
  if (!dataTable) {
    throw new AmigableError({
      code: "SCHEMA_DRIFT",
      message:
        "La página MEF contiene fecha de corte pero carece de tabla table.Data.",
      exitCode: 5,
      details: { as_of: asOf, source_url: sourceUrl ?? null },
    });
  }

  const allTrs = dataTable.querySelectorAll("tr");
  const rows: RawBudgetRow[] = [];
  const parseWarnings: WarningItem[] = [];
  const blankPiaCodes: string[] = [];
  const blankZeroPimCodes: string[] = [];
  const incompleteMetaCodes: string[] = [];

  for (let i = 0; i < allTrs.length; i++) {
    const tr = allTrs[i];
    if (!tr) continue;

    // Skip trailing SSI link rows (<tr class="More">), handled alongside their parent row
    if (tr.classList.contains("More")) continue;

    const tds = tr.querySelectorAll("td");
    const radio = tr.querySelector('input[name="grp1"]');
    if (!radio) {
      // Any non-More row inside table.Data with cells but missing grp1 indicates DOM drift
      if (tds.length > 0 && sanitizeText(tr.text) !== "") {
        throw new AmigableError({
          code: "SCHEMA_DRIFT",
          message: `Fila ${i} en table.Data carece de input[name="grp1"] (posible cambio de DOM).`,
          exitCode: 5,
          details: { row_index: i, td_count: tds.length },
        });
      }
      continue;
    }

    const radioValue = radio.getAttribute("value");
    if (radioValue === undefined) {
      throw new AmigableError({
        code: "SCHEMA_DRIFT",
        message: `Fila ${i} tiene input[name="grp1"] sin atributo value.`,
        exitCode: 5,
      });
    }

    // Verified MEF grp1 order:
    // [0:code, 1:pia, 2:pim, 3:comp_anual, 4:comp_mensual, 5:devengado, 6:girado, 7:certificacion]
    const parts = radioValue.split("/");
    if (parts.length !== 8) {
      throw new AmigableError({
        code: "SCHEMA_DRIFT",
        message: `Payload grp1 inválido: esperados 8 campos separados por '/', recibidos ${parts.length}.`,
        exitCode: 5,
        details: {
          field_count: parts.length,
          sample: sanitizeText(radioValue.slice(0, 120)),
        },
      });
    }

    if (tds.length < 10) {
      throw new AmigableError({
        code: "SCHEMA_DRIFT",
        message: `Estructura de tabla cambiada: esperadas >=10 celdas <td> en fila "${sanitizeText(parts[0] ?? "")}", encontradas ${tds.length}.`,
        exitCode: 5,
        details: { code: sanitizeText(parts[0] ?? ""), td_count: tds.length },
      });
    }

    const code = sanitizeText(parts[0] ?? "");
    let pia_c = parseCentavos(parts[1] ?? "");
    const pim_c = parseCentavos(parts[2] ?? "");
    const tdIsBlank = (idx: number) =>
      (tds[idx]?.text ?? "").replace(/\u00a0/g, " ").trim() === "";

    let piaWasBlankZero = false;
    if (pia_c === null && pim_c !== null) {
      // Legitimate MEF historical case (e.g. MIDIS 2020 Juntos/Pensión 65/Contigo):
      // PIA is empty in both grp1 and visible td[2] because PIA was budgeted under another UE and transferred mid-year.
      if (!tdIsBlank(2)) {
        throw new AmigableError({
          code: "SCHEMA_DRIFT",
          message: `Inconsistencia en fila "${code}": PIA vacío en grp1 pero celda visible no vacía ("${sanitizeText(tds[2]?.text ?? "")}").`,
          exitCode: 5,
          details: {
            code,
            pia_raw: parts[1],
            td_pia: sanitizeText(tds[2]?.text ?? ""),
          },
        });
      }
      pia_c = 0;
      piaWasBlankZero = true;
      blankPiaCodes.push(code);
    } else if (pia_c !== null && pim_c === null) {
      throw new AmigableError({
        code: "SCHEMA_DRIFT",
        message: `Inconsistencia en fila "${code}": PIM vacío en grp1 mientras PIA tiene valor.`,
        exitCode: 5,
        details: { code, pia_raw: parts[1], pim_raw: parts[2] },
      });
    }

    const blankZeroCols = new Set<string>();
    const parseExecField = (
      rawVal: string,
      fieldName: string,
      tdIdx: number,
    ): number => {
      if (rawVal.trim() === "" && tdIsBlank(tdIdx)) {
        // Legitimate MEF case (e.g. MIDIS 2020 UE 1690 Progresa, Mancomunidad 360002):
        // zero execution emitted as blank in BOTH grp1 and visible <td>.
        // If visible <td> has a number while grp1 is blank, parseRequiredCentavos still throws SCHEMA_DRIFT.
        blankZeroCols.add(fieldName);
        return 0;
      }
      return parseRequiredCentavos(rawVal, fieldName, code);
    };

    const comp_anual_c = parseExecField(parts[3] ?? "", "comp_anual", 5);
    const comp_mensual_c = parseExecField(parts[4] ?? "", "comp_mensual", 6);
    const devengado_c = parseExecField(parts[5] ?? "", "devengado", 7);
    const girado_c = parseExecField(parts[6] ?? "", "girado", 8);
    const certificacion_c = parseExecField(parts[7] ?? "", "certificacion", 4);
    if (blankZeroCols.size > 0) {
      blankZeroPimCodes.push(code);
    }

    let label = sanitizeLabel(tds[1]?.text ?? "");
    if (!label || /^\d+(?:-\d+)?:\s*$/.test(label)) {
      const aria = radio.getAttribute("aria-label") ?? "";
      const beforePia = aria.split(/,\s*PIA:/i)[0]?.trim() ?? "";
      if (beforePia) {
        const prefix = label ? `${label} ` : code ? `${code}: ` : "";
        label = sanitizeLabel(`${prefix}${beforePia}`);
      }
    }

    // Runtime integrity assertion (I3): verify EVERY non-null monetary column against visible rounded <td> (< 1 sol).
    // Visual table column order:
    // td[2]=PIA, td[3]=PIM, td[4]=Certificacion, td[5]=CompAnual, td[6]=CompMensual, td[7]=Devengado, td[8]=Girado, td[9]=Avance%
    const visualChecks: Array<{
      col: string;
      centavos: number | null;
      tdIdx: number;
      skipBlankZero?: boolean;
    }> = [
      { col: "pia", centavos: pia_c, tdIdx: 2, skipBlankZero: piaWasBlankZero },
      { col: "pim", centavos: pim_c, tdIdx: 3 },
      {
        col: "certificacion",
        centavos: certificacion_c,
        tdIdx: 4,
        skipBlankZero: blankZeroCols.has("certificacion"),
      },
      {
        col: "comp_anual",
        centavos: comp_anual_c,
        tdIdx: 5,
        skipBlankZero: blankZeroCols.has("comp_anual"),
      },
      {
        col: "comp_mensual",
        centavos: comp_mensual_c,
        tdIdx: 6,
        skipBlankZero: blankZeroCols.has("comp_mensual"),
      },
      {
        col: "devengado",
        centavos: devengado_c,
        tdIdx: 7,
        skipBlankZero: blankZeroCols.has("devengado"),
      },
      {
        col: "girado",
        centavos: girado_c,
        tdIdx: 8,
        skipBlankZero: blankZeroCols.has("girado"),
      },
    ];

    for (const check of visualChecks) {
      if (check.centavos === null || check.skipBlankZero) continue;
      const tdText = tds[check.tdIdx]?.text ?? "";
      const tdInt = parseVisibleTdInteger(tdText);
      if (tdInt === null) {
        throw new AmigableError({
          code: "PARSE_MISMATCH",
          message: `Celda visible ilegible en fila "${code}" columna "${check.col}": "${sanitizeText(tdText)}" (grp1=${formatCentavos(check.centavos)}).`,
          exitCode: 5,
          details: {
            code,
            column: check.col,
            grp1_soles: formatCentavos(check.centavos),
            td_raw: sanitizeText(tdText),
          },
        });
      }
      const diffC = Math.abs(check.centavos - tdInt * 100);
      if (diffC >= 100) {
        throw new AmigableError({
          code: "PARSE_MISMATCH",
          message: `Discrepancia de integridad en fila "${code}" columna "${check.col}": grp1=${formatCentavos(check.centavos)} vs td visible=${tdInt} (diferencia >= S/ 1.00). No se devuelven cifras.`,
          exitCode: 5,
          details: {
            code,
            column: check.col,
            grp1_soles: formatCentavos(check.centavos),
            td_visible: tdInt,
          },
        });
      }
    }

    const avance_visible = parseVisiblePercent(tds[9]?.text ?? "");

    // Check trailing tr.More for Invierte.pe SSI link (Producto/Proyecto rowspan="2")
    // OR physical goal metadata (Meta 13=: Cantidad / Unidad de Medida / Avance Físico)
    let cui: string | null = null;
    let ssi_url: string | null = null;
    let meta_fisica: MetaFisica | null = null;
    const nextTr = allTrs[i + 1];
    if (nextTr?.classList.contains("More")) {
      const link = nextTr.querySelector("a");
      const href = link?.getAttribute("href") ?? "";
      const cuiMatch = /ShowFichaProy\(['"](\d+)['"]\)/.exec(href);
      if (cuiMatch?.[1]) {
        if (code && cuiMatch[1] !== code) {
          throw new AmigableError({
            code: "PARSE_MISMATCH",
            message: `Fila "${code}" tiene enlace SSI inconsistente para CUI "${cuiMatch[1]}".`,
            exitCode: 5,
            details: { row_code: code, link_cui: cuiMatch[1] },
          });
        }
        cui = cuiMatch[1];
        ssi_url = `https://ofi5.mef.gob.pe/ssi/Ssi/Index?codigo=${cui}&tipo=2`;
      } else {
        const moreHtml = nextTr.querySelector("td")?.innerHTML ?? "";
        const moreLines = moreHtml
          .replace(/<br\s*\/?>/gi, "\n")
          .replace(/<[^>]+>/g, " ")
          .replace(/&nbsp;/gi, " ");
        const cantMatch = /Cantidad:[ \t]*([0-9.,-]+)/i.exec(moreLines);
        const umMatch = /Unidad\s+de\s+Medida:[ \t]*([^\r\n]+)/i.exec(
          moreLines,
        );
        const avMatch =
          /Avance\s+F[ií]sico:[ \t]*([0-9.,-]+)[ \t]*(?:\(([0-9.,-]+)[ \t]*%\))?/i.exec(
            moreLines,
          );
        if (cantMatch || umMatch || avMatch) {
          const toNum = (s?: string) => {
            if (!s) return null;
            const n = Number(s.replace(/,/g, ""));
            return Number.isFinite(n) ? n : null;
          };
          const rawUm = umMatch?.[1] ? sanitizeLabel(umMatch[1]) : "";
          const cleanUm =
            rawUm && !/^Avance\s+F[ií]sico/i.test(rawUm) ? rawUm : null;
          meta_fisica = {
            alcance: "meta_anual",
            cantidad: toNum(cantMatch?.[1]),
            unidad_medida: cleanUm,
            avance_fisico: toNum(avMatch?.[1]),
            avance_fisico_pct: toNum(avMatch?.[2]),
            nota: "Avance de la meta física anual del ejercicio; distinto del avance físico acumulado F12-B de la obra en Invierte.pe SSI.",
          };
          if (!cleanUm || !label || /^\d+(?:-\d+)?:\s*$/.test(label)) {
            incompleteMetaCodes.push(code);
          }
        }
      }
    }

    rows.push({
      code,
      label,
      pia_c,
      pim_c,
      certificacion_c,
      comp_anual_c,
      comp_mensual_c,
      devengado_c,
      girado_c,
      avance_visible,
      cui,
      ssi_url,
      ...(meta_fisica ? { meta_fisica } : {}),
    });
  }

  // Parse real MEF pager spans: LblFirstRecord, LblLastRecord, LblItemCount
  let totalRecords = rows.length;
  const firstRecEl = root.querySelector("#ctl00_CPH1_Pager1_LblFirstRecord");
  const lastRecEl = root.querySelector("#ctl00_CPH1_Pager1_LblLastRecord");
  const itemCountEl = root.querySelector("#ctl00_CPH1_Pager1_LblItemCount");

  if (itemCountEl) {
    const itemCount = parseVisibleTdInteger(itemCountEl.text);
    const firstRec = firstRecEl ? parseVisibleTdInteger(firstRecEl.text) : null;
    const lastRec = lastRecEl ? parseVisibleTdInteger(lastRecEl.text) : null;
    if (itemCount === null) {
      throw new AmigableError({
        code: "SCHEMA_DRIFT",
        message: `Paginador LblItemCount ilegible: "${sanitizeText(itemCountEl.text)}".`,
        exitCode: 5,
      });
    }
    totalRecords = itemCount;
    if (firstRec !== null && lastRec !== null && lastRec >= firstRec) {
      const expectedOnPage = lastRec - firstRec + 1;
      if (rows.length !== expectedOnPage) {
        throw new AmigableError({
          code: "INCOMPLETE_PAGINATION",
          message: `El paginador MEF declara filas ${firstRec}-${lastRec} (${expectedOnPage} filas) pero se leyeron ${rows.length}.`,
          exitCode: 5,
          details: {
            first_record: firstRec,
            last_record: lastRec,
            expected_on_page: expectedOnPage,
            parsed_rows: rows.length,
            total_records: itemCount,
          },
        });
      }
    }
  }

  // Extract exportUrl pagination parameters if present
  let pageSize: number | null = null;
  let currentPage: number | null = null;
  const expMatch = /exportUrl\s*=\s*"([^"]+)"/.exec(html);
  if (expMatch?.[1]) {
    const ps = /[?&]psize=(\d+)/.exec(expMatch[1]);
    const cp = /[?&]cpage=(\d+)/.exec(expMatch[1]);
    if (ps?.[1]) pageSize = Number(ps[1]);
    if (cp?.[1]) currentPage = Number(cp[1]);
  }

  if (blankPiaCodes.length > 0) {
    parseWarnings.push({
      code: "BLANK_FIELD_ZERO",
      message: `MEF dejó PIA vacío en ${blankPiaCodes.length} fila(s) con PIM asignado (${blankPiaCodes.slice(0, 6).join(", ")}); se interpreta como PIA = S/ 0.00 (transferencias recibidas durante el año).`,
      details: { field: "pia", codes: blankPiaCodes },
    });
  }
  if (blankZeroPimCodes.length > 0) {
    parseWarnings.push({
      code: "BLANK_FIELD_ZERO",
      message: `MEF dejó celdas de ejecución vacías en ${blankZeroPimCodes.length} fila(s) con PIM = S/ 0.00 (${blankZeroPimCodes.slice(0, 6).join(", ")}); se interpretan como S/ 0.00.`,
      details: { field: "execution_zero_pim", codes: blankZeroPimCodes },
    });
  }
  if (incompleteMetaCodes.length > 0) {
    parseWarnings.push({
      code: "META_FISICA_INCOMPLETA",
      message: `MEF devolvió meta física sin unidad de medida o sin descripción en ${incompleteMetaCodes.length} fila(s) (${incompleteMetaCodes.slice(0, 6).join(", ")}).`,
      details: {
        field: "meta_fisica",
        codes: incompleteMetaCodes.slice(0, 20),
      },
    });
  }

  return {
    as_of: asOf,
    as_of_raw: asOfRaw,
    rows,
    total_records: Math.max(totalRecords, rows.length),
    returned_count: rows.length,
    page_size: pageSize,
    current_page: currentPage,
    ...(parseWarnings.length > 0 ? { warnings: parseWarnings } : {}),
  };
}
