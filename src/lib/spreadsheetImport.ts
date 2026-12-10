import * as XLSX from 'xlsx';
import type { PackUnit, Ingredient } from '../types/database';
import {
  normalizeUnit, normalize,
  matchIngredient,
} from './recipeImport';

// ── Spreadsheet cell model ──

export interface CellRef {
  sheet: string;
  row: number; // 0-indexed
  col: number; // 0-indexed
}

export function cellRefStr(c: CellRef): string {
  return `${c.sheet}!${colLetter(c.col)}${c.row + 1}`;
}

function colLetter(col: number): string {
  let s = '';
  let n = col;
  while (n >= 0) {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

export interface RawCell {
  value: string;
  ref: CellRef;
}

export interface RawSheet {
  name: string;
  rows: RawCell[][]; // rows[col] → value (sparse → string)
  maxCol: number;
}

export interface RawWorkbook {
  sheets: RawSheet[];
  fileName: string;
}

// ── Workbook parsing ──

export function parseWorkbook(data: ArrayBuffer, fileName: string): RawWorkbook {
  const wb = XLSX.read(data, { type: 'array' });
  const sheets: RawSheet[] = [];
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const json: unknown[][] = XLSX.utils.sheet_to_json(ws, {
      header: 1,
      defval: '',
      blankrows: true,
      raw: false,
    });
    let maxCol = 0;
    const rows: RawCell[][] = json.map((row, rowIdx) => {
      const cells: RawCell[] = [];
      const arr = row as unknown[];
      for (let colIdx = 0; colIdx < arr.length; colIdx++) {
        const val = arr[colIdx];
        const str = val === null || val === undefined ? '' : String(val).trim();
        cells.push({ value: str, ref: { sheet: sheetName, row: rowIdx, col: colIdx } });
        if (str) maxCol = Math.max(maxCol, colIdx + 1);
      }
      return cells;
    });
    sheets.push({ name: sheetName, rows, maxCol });
  }
  return { sheets, fileName };
}

// ── CSV parsing (improved with delimiter detection) ──

export function parseCSVPages(text: string, fileName: string): RawWorkbook {
  const delimiter = detectDelimiter(text);
  const rows = parseCSVWithDelimiter(text, delimiter);
  let maxCol = 0;
  const rawRows: RawCell[][] = rows.map((row, rowIdx) => {
    const cells: RawCell[] = row.map((val, colIdx) => {
      const str = (val ?? '').trim();
      return { value: str, ref: { sheet: fileName, row: rowIdx, col: colIdx } };
    });
    maxCol = Math.max(maxCol, cells.length);
    return cells;
  });
  return {
    sheets: [{ name: fileName, rows: rawRows, maxCol }],
    fileName,
  };
}

function detectDelimiter(text: string): string {
  const firstLine = text.split('\n')[0] ?? '';
  const tabCount = (firstLine.match(/\t/g) ?? []).length;
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  const semiCount = (firstLine.match(/;/g) ?? []).length;
  if (tabCount >= 2 && tabCount >= commaCount) return '\t';
  if (semiCount > commaCount && semiCount >= 2) return ';';
  return ',';
}

function parseCSVWithDelimiter(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let i = 0;
  while (i < text.length) {
    const row: string[] = [];
    while (i < text.length && text[i] !== '\n' && text[i] !== '\r') {
      if (text[i] === '"') {
        i++;
        let cell = '';
        while (i < text.length) {
          if (text[i] === '"' && text[i + 1] === '"') { cell += '"'; i += 2; }
          else if (text[i] === '"') { i++; break; }
          else { cell += text[i]; i++; }
        }
        row.push(cell);
        if (text[i] === delim) i++;
      } else {
        let cell = '';
        while (i < text.length && text[i] !== delim && text[i] !== '\n' && text[i] !== '\r') {
          cell += text[i]; i++;
        }
        row.push(cell.trim());
        if (text[i] === delim) i++;
      }
    }
    if (text[i] === '\r') i++;
    if (text[i] === '\n') i++;
    if (row.length > 0 && !(row.length === 1 && row[0] === '')) rows.push(row);
  }
  return rows;
}

// ── Strict quantity parsing (replaces parseFloat-prefix bug) ──

/**
 * Parses a quantity string with strict validation.
 * Accepts: integers, decimals (123.45), fractions (1/2), comma decimals (1,5 → 1.5),
 * thousand-separated (1,000 → 1000), and mixed (1,000.5).
 * Rejects: Infinity, 12abc, 1/2/3, negative, NaN, empty, hex, etc.
 * Returns { value, isFraction, isLocaleDecimal, error }.
 */
export interface ParsedQuantity {
  value: number | null;
  isFraction: boolean;
  isLocaleDecimal: boolean; // comma used as decimal separator
  raw: string;
  error: string | null;
}

export function parseQuantityStrict(raw: string): ParsedQuantity {
  const trimmed = raw.trim();
  if (trimmed === '') return { value: null, isFraction: false, isLocaleDecimal: false, raw, error: 'Quantity is empty' };

  // Reject hex, Infinity, NaN, and trailing garbage
  if (/^Infinity$/i.test(trimmed) || /^NaN$/i.test(trimmed)) {
    return { value: null, isFraction: false, isLocaleDecimal: false, raw, error: `"${trimmed}" is not a valid quantity` };
  }

  // Check for trailing non-numeric chars (12abc, 100g, etc.)
  // We extract the numeric portion only if the entire string is numeric-ish
  // But we also want to handle "1,000" and "1.5" and "1/2"

  // Fraction: N/N (exactly one slash)
  const fracMatch = trimmed.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fracMatch) {
    const num = parseInt(fracMatch[1], 10);
    const den = parseInt(fracMatch[2], 10);
    if (den === 0) return { value: null, isFraction: true, isLocaleDecimal: false, raw, error: 'Division by zero in fraction' };
    const val = num / den;
    if (!isFinite(val) || val <= 0) return { value: null, isFraction: true, isLocaleDecimal: false, raw, error: 'Fraction must be positive and finite' };
    return { value: val, isFraction: true, isLocaleDecimal: false, raw, error: null };
  }

  // Multiple slashes (1/2/3) — invalid
  if ((trimmed.match(/\//g) ?? []).length > 1) {
    return { value: null, isFraction: false, isLocaleDecimal: false, raw, error: `"${trimmed}" is not a valid quantity` };
  }

  // Detect comma usage: could be decimal (1,5) or thousand (1,000)
  // If there's exactly one comma and no dot, and the part after comma is 1-2 digits → decimal
  // If comma is followed by exactly 3 digits and there's no dot after → thousand separator
  // If both comma and dot present: comma = thousands, dot = decimal (en-US)
  // If both comma and dot present with comma after dot → invalid mixed

  let cleaned: string;
  let isLocaleDecimal = false;

  const hasComma = trimmed.includes(',');
  const hasDot = trimmed.includes('.');

  if (hasComma && !hasDot) {
    const parts = trimmed.split(',');
    if (parts.length === 2) {
      const afterComma = parts[1];
      if (afterComma.length === 3 && /^\d{3}$/.test(afterComma) && parts[0].match(/^\d+$/)) {
        // Could be 1,000 (thousand) or 1,000 (decimal in some locales)
        // Ambiguous — flag for review, default to thousand separator
        cleaned = parts[0] + afterComma;
      } else if (afterComma.length > 0 && /^\d+$/.test(afterComma)) {
        // Comma as decimal separator (e.g. 1,5 → 1.5)
        cleaned = parts[0] + '.' + afterComma;
        isLocaleDecimal = true;
      } else {
        return { value: null, isFraction: false, isLocaleDecimal: false, raw, error: `"${trimmed}" is not a valid quantity` };
      }
    } else if (parts.length > 2) {
      // Multiple commas: could be thousand separators (1,000,000)
      const allPartsDigits = parts.every((p, idx) => idx === 0 ? /^\d+$/.test(p) : /^\d{3}$/.test(p));
      if (allPartsDigits) {
        cleaned = parts.join('');
      } else {
        return { value: null, isFraction: false, isLocaleDecimal: false, raw, error: `"${trimmed}" is not a valid quantity` };
      }
    } else {
      return { value: null, isFraction: false, isLocaleDecimal: false, raw, error: `"${trimmed}" is not a valid quantity` };
    }
  } else if (hasComma && hasDot) {
    // Both present: assume en-US (comma=thousands, dot=decimal)
    // But if comma comes after dot → mixed locale, reject
    const commaIdx = trimmed.indexOf(',');
    const dotIdx = trimmed.indexOf('.');
    if (commaIdx > dotIdx) {
      // Could be EU format: 1.000,50 → comma decimal
      // Check if pattern matches: digits . 3digits , digits
      const euMatch = trimmed.match(/^(\d)(?:\.(\d{3}))*,(\d+)$/);
      if (euMatch) {
        cleaned = trimmed.replace(/\./g, '').replace(',', '.');
        isLocaleDecimal = true;
      } else {
        return { value: null, isFraction: false, isLocaleDecimal: false, raw, error: `Ambiguous number format "${trimmed}" — needs review` };
      }
    } else {
      // en-US: remove commas, keep dot
      cleaned = trimmed.replace(/,/g, '');
    }
  } else {
    // No comma, just digits and maybe dot
    cleaned = trimmed;
  }

  // Now validate cleaned as a pure decimal number
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    return { value: null, isFraction: false, isLocaleDecimal: false, raw, error: `"${trimmed}" is not a valid quantity` };
  }

  const val = parseFloat(cleaned);
  if (!isFinite(val) || isNaN(val)) {
    return { value: null, isFraction: false, isLocaleDecimal: false, raw, error: `"${trimmed}" is not a valid quantity` };
  }
  if (val < 0) {
    return { value: null, isFraction: false, isLocaleDecimal: false, raw, error: 'Negative quantities are not allowed' };
  }
  return { value: val, isFraction: fracMatch !== null, isLocaleDecimal, raw, error: null };
}

// ── Free-text line parsing ("100g caster sugar", "90ml double cream") ──

export interface ParsedFreeText {
  name: string;
  quantity: string;
  unit: string;
  sourceCell?: CellRef;
  notes?: string;
}

export function parseFreeTextLine(text: string): ParsedFreeText | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // Pattern: <number><optional space><unit> <name>  OR  <name> <number><optional space><unit>
  // Try number-first: "100g caster sugar", "1.5 tspn vanilla"
  const numFirst = trimmed.match(/^(\d+(?:\.\d+)?(?:\/\d+)?)\s*([a-zA-Z]+)?\s+(.+)$/);
  if (numFirst) {
    const qty = numFirst[1];
    const unit = numFirst[2] ?? '';
    const name = numFirst[3].trim();
    if (name) return { name, quantity: qty, unit };
  }

  // Try "N x <weight>" format: "2 x 25g", "2 x 30g" (count × per-unit weight)
  const countWeight = trimmed.match(/^(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*([a-zA-Z]+)?$/i);
  if (countWeight) {
    const count = countWeight[1];
    const perWeight = countWeight[2];
    const unit = countWeight[3] ?? 'g';
    return { name: '', quantity: count, unit, notes: `${perWeight}${unit} per unit` };
  }

  // Try quantity+unit with no name: "0g", "500g", "100ml"
  // The name comes from the adjacent column in NPD layout
  const qtyOnly = trimmed.match(/^(\d+(?:\.\d+)?(?:\/\d+)?)\s*([a-zA-Z]+)$/);
  if (qtyOnly) {
    const qty = qtyOnly[1];
    const unit = qtyOnly[2];
    return { name: '', quantity: qty, unit };
  }

  // Try name-first: "caster sugar 100g", "vanilla 1.5 tspn"
  const nameFirst = trimmed.match(/^(.+?)\s+(\d+(?:\.\d+)?(?:\/\d+)?)\s*([a-zA-Z]+)?$/);
  if (nameFirst) {
    const name = nameFirst[1].trim();
    const qty = nameFirst[2];
    const unit = nameFirst[3] ?? '';
    if (name) return { name, quantity: qty, unit };
  }

  // No number at all — just a name
  return { name: trimmed, quantity: '', unit: '' };
}

// ── Section detection ──

export type SectionType = 'base_ingredients' | 'subrecipe' | 'build_assembly' | 'title_only' | 'unknown';

export interface DetectedSection {
  id: string;
  type: SectionType;
  name: string;       // detected name (from title row or sheet name)
  sheet: string;
  startRow: number;   // 0-indexed
  endRow: number;     // 0-indexed, inclusive
  startCol: number;
  endCol: number;
  colMapping: ColumnMapping;
  lines: SectionLine[];
  warnings: string[];
  sourceRef?: CellRef; // title cell if any
}

export interface SectionLine {
  name: string;
  rawQuantity: string;
  rawUnit: string;
  quantity: number | null;
  unit: PackUnit | null;
  unitValid: boolean;
  isFraction: boolean;
  isLocaleDecimal: boolean;
  quantityError: string | null;
  sourceCell: CellRef;
  isZero: boolean;
  notes: string | null; // free text like "2 ripe banana - pureed"
  matchCandidate?: string; // recipe name for subrecipe refs
}

export interface ColumnMapping {
  nameCol: number;
  quantityCol: number;
  unitCol: number;
  supplierCol: number | null;
}

const DEFAULT_MAPPING: ColumnMapping = {
  nameCol: 0,
  quantityCol: 1,
  unitCol: 2,
  supplierCol: null,
};

// ── Sheet classification ──

export type SheetLayout = 'npd_multi_block' | 'simple_one_column' | 'unknown';

export interface SheetAnalysis {
  sheet: RawSheet;
  layout: SheetLayout;
  sections: DetectedSection[];
  warnings: string[];
}

/**
 * Analyze a single sheet and detect its layout and sections.
 * NPD layout: columns A:C have base ingredients, E:G have named subrecipes,
 *             build-up sections appear below with occasional variant names in D.
 * Simple layout: single column of free-text lines like "100g caster sugar".
 */
export function analyzeSheet(sheet: RawSheet): SheetAnalysis {
  // Detect layout: if most non-empty cells in a single column (col 0 only),
  // it's a simple one-column sheet.
  const col0Count = sheet.rows.filter(r => r[0]?.value).length;
  const multiColCount = sheet.rows.filter(r => r[1]?.value || r[2]?.value).length;

  if (multiColCount === 0 && col0Count > 0) {
    // All content in column A — simple one-column layout
    return analyzeSimpleSheet(sheet);
  }

  // Multi-column → NPD layout detection
  return analyzeNPTSheet(sheet);
}

function analyzeSimpleSheet(sheet: RawSheet): SheetAnalysis {
  const lines: SectionLine[] = [];
  const warnings: string[] = [];

  // The recipe name is typically the sheet/tab name
  // Try to detect a title in the first row if it's not a data line
  let recipeName = sheet.name;
  let startRow = 0;

  // Check if first non-empty cell looks like a title (no number)
  const firstRow = sheet.rows.find(r => r[0]?.value);
  if (firstRow) {
    const firstVal = firstRow[0].value;
    if (!/\d/.test(firstVal) && !firstVal.includes(',')) {
      recipeName = firstVal;
      startRow = firstRow[0].ref.row + 1;
    }
  }

  for (let rowIdx = startRow; rowIdx < sheet.rows.length; rowIdx++) {
    const cell = sheet.rows[rowIdx][0];
    if (!cell || !cell.value.trim()) continue;

    const parsed = parseFreeTextLine(cell.value);
    if (!parsed || !parsed.name) {
      warnings.push(`${cellRefStr(cell.ref)}: could not parse line "${cell.value}"`);
      continue;
    }

    const qResult = parseQuantityStrict(parsed.quantity);
    const unitResult = normalizeUnit(parsed.unit);

    lines.push({
      name: parsed.name,
      rawQuantity: parsed.quantity,
      rawUnit: parsed.unit,
      quantity: qResult.value,
      unit: unitResult.valid ? (unitResult.unit as PackUnit) : null,
      unitValid: unitResult.valid,
      isFraction: qResult.isFraction,
      isLocaleDecimal: qResult.isLocaleDecimal,
      quantityError: qResult.error,
      sourceCell: cell.ref,
      isZero: qResult.value === 0,
      notes: null,
    });
  }

  const section: DetectedSection = {
    id: `${sheet.name}-simple`,
    type: lines.length > 0 ? 'subrecipe' : 'title_only',
    name: recipeName,
    sheet: sheet.name,
    startRow,
    endRow: sheet.rows.length - 1,
    startCol: 0,
    endCol: 0,
    colMapping: { nameCol: 0, quantityCol: 0, unitCol: 0, supplierCol: null },
    lines,
    warnings,
    sourceRef: sheet.rows[0]?.[0]?.ref,
  };

  return {
    sheet,
    layout: 'simple_one_column',
    sections: [section],
    warnings,
  };
}

/** Extract quantity and unit from a cell like "500g", "0g", "1.5 tspn", "300g", "2 x 25g" */
function extractQtyUnit(text: string): { quantity: string; unit: string } {
  const trimmed = text.trim();
  // "N x Nunit" pattern: "2 x 25g", "2 x 30g" → total weight = N × per-unit
  const countWeight = trimmed.match(/^(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*([a-zA-Z]+)?$/i);
  if (countWeight) {
    const count = parseFloat(countWeight[1]);
    const perWeight = parseFloat(countWeight[2]);
    const unit = countWeight[3] ?? 'g';
    const total = count * perWeight;
    return { quantity: String(total), unit };
  }
  // Match: number (optionally decimal or fraction) followed by optional unit (letters)
  const match = trimmed.match(/^(\d+(?:\.\d+)?(?:\/\d+)?)\s*([a-zA-Z]+)?$/);
  if (match) {
    return { quantity: match[1], unit: match[2] ?? '' };
  }
  return { quantity: '', unit: '' };
}

function analyzeNPTSheet(sheet: RawSheet): SheetAnalysis {
  const warnings: string[] = [];
  const sections: DetectedSection[] = [];
  const rows = sheet.rows;
  let sectionCounter = 0;

  function makeSection(type: SectionType, name: string, rowIdx: number, mapping: ColumnMapping, sourceRef?: CellRef): DetectedSection {
    return {
      id: `${sheet.name}-${sectionCounter++}`,
      type, name, sheet: sheet.name,
      startRow: rowIdx, endRow: rowIdx,
      startCol: mapping.nameCol, endCol: mapping.unitCol ?? mapping.nameCol,
      colMapping: mapping, lines: [], warnings: [], sourceRef,
    };
  }

  // Extract product name from B2 if present
  let productName = sheet.name.trim();
  for (const row of rows) {
    if (row[0]?.value === 'Name of product:' && row[1]?.value) {
      productName = row[1].value.trim();
      break;
    }
  }

  // ── Phase 1: Detect base ingredients section (A:C, rows after header) ──
  // The header row has "Weight" in A6, "Ingredints" in B6, "Supplier" in C6
  // Data starts at row 7 (0-indexed row 6)
  // We detect the header by looking for "Weight" in col A and "Ingredient" in col B

  let headerRowIdx = -1;
  for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
    const a = rows[rowIdx][0]?.value?.trim().toLowerCase() ?? '';
    const b = rows[rowIdx][1]?.value?.trim().toLowerCase() ?? '';
    if ((a.includes('weight') || a === 'weight') && b.includes('ingred')) {
      headerRowIdx = rowIdx;
      break;
    }
  }

  const baseMapping: ColumnMapping = { nameCol: 1, quantityCol: 0, unitCol: 2, supplierCol: 2 };

  if (headerRowIdx >= 0) {
    const baseSection = makeSection('base_ingredients', productName, headerRowIdx, baseMapping,
      { sheet: sheet.name, row: headerRowIdx, col: 1 });

    for (let rowIdx = headerRowIdx + 1; rowIdx < rows.length; rowIdx++) {
      const a = rows[rowIdx][0]?.value?.trim() ?? '';
      const b = rows[rowIdx][1]?.value?.trim() ?? '';

      // Stop if we hit a completely empty row in A AND B (end of base ingredient block)
      if (!a && !b) break;

      // Skip rows where A has text but no number (could be another header or metadata)
      // Base ingredient rows have a quantity in A and a name in B
      if (b && a) {
        // A column contains quantity+unit (e.g. "500g", "0g", "1.5 tspn")
        // B column contains the ingredient name
        const { quantity: qtyStr, unit: unitStr } = extractQtyUnit(a);
        const name = b;
        const qResult = parseQuantityStrict(qtyStr);
        const unitResult = normalizeUnit(unitStr);
        baseSection.lines.push({
          name, rawQuantity: qtyStr, rawUnit: unitStr,
          quantity: qResult.value,
          unit: unitResult.valid ? (unitResult.unit as PackUnit) : (unitStr ? null : null),
          unitValid: unitResult.valid,
          isFraction: qResult.isFraction,
          isLocaleDecimal: qResult.isLocaleDecimal,
          quantityError: qResult.error,
          sourceCell: { sheet: sheet.name, row: rowIdx, col: 1 },
          isZero: qResult.value === 0,
          notes: null,
        });
        baseSection.endRow = rowIdx;
      }
    }

    if (baseSection.lines.length > 0) {
      sections.push(baseSection);
    }
  }

  // ── Phase 2: Detect subrecipe sections (E:G columns) ──
  // Subrecipe titles appear in column E (e.g. "White chocolate ganache")
  // Ingredient lines have weight in E, name in F, supplier in G
  // A subrecipe section starts when E has text but F is empty (title row)
  // and continues while E has quantities and F has names

  const subMapping: ColumnMapping = { nameCol: 5, quantityCol: 4, unitCol: 6, supplierCol: 6 };

  let currentSub: DetectedSection | null = null;
  for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
    const e = rows[rowIdx][4]?.value?.trim() ?? '';
    const f = rows[rowIdx][5]?.value?.trim() ?? '';
    const g = rows[rowIdx][6]?.value?.trim() ?? '';

    if (!e && !f && !g) {
      // Empty row — finalize current subrecipe (but not build_assembly, which can have gaps)
      if (currentSub && currentSub.type !== 'build_assembly') {
        if (currentSub.lines.length > 0) {
          sections.push(currentSub);
        } else {
          currentSub.warnings.push('Subrecipe has no ingredient lines — quantities may be missing');
          sections.push(currentSub);
        }
        currentSub = null;
      }
      continue;
    }

    // Check if E has a title (text but not a parseable quantity or count×weight)
    const eQty = extractQtyUnit(e);
    const eIsQuantity = parseQuantityStrict(e).value !== null || (eQty.quantity !== '' && e !== '');
    const eIsTitle = e && !eIsQuantity;

    if (eIsTitle) {
      // Skip structural headers that are not recipe titles
      const lower = e.toLowerCase();
      const isStructural = /^(sub\s*recipes?|weight|ingredients?|supplier|sub\s*recipe)$/i.test(e.trim()) ||
        e.trim() === 'Weight' || e.trim() === 'Ingredients' || e.trim() === 'Supplier' ||
        /^sub\s*recipes?\s*$/i.test(e.trim());
      if (isStructural) {
        // Finalize previous subrecipe if any, then skip — don't create a phantom section
        if (currentSub && currentSub.lines.length > 0) {
          sections.push(currentSub);
        } else if (currentSub && currentSub.lines.length === 0) {
          currentSub.warnings.push('Subrecipe has no ingredient lines — quantities may be missing');
          sections.push(currentSub);
        }
        currentSub = null;
        continue;
      }

      // Finalize previous subrecipe
      if (currentSub && currentSub.lines.length > 0) {
        sections.push(currentSub);
      } else if (currentSub && currentSub.lines.length === 0) {
        currentSub.warnings.push('Subrecipe has no ingredient lines — quantities may be missing');
        sections.push(currentSub);
      }

      // Check if this is a build-up section title
      const isBuild = /build|assembly|per\s*unit|per\s*cookie|per\s*piece|make\s*up|finish/i.test(lower);

      if (isBuild) {
        currentSub = makeSection('build_assembly', e, rowIdx,
          { nameCol: 5, quantityCol: 4, unitCol: 4, supplierCol: null },
          { sheet: sheet.name, row: rowIdx, col: 4 });
      } else {
        currentSub = makeSection('subrecipe', e, rowIdx, subMapping,
          { sheet: sheet.name, row: rowIdx, col: 4 });
      }
      continue;
    }

    // Data row for current subrecipe: E has quantity, F has name
    // Also handle missing-quantity case: F has name but E is empty (Red Velvet ganache)
    if (currentSub) {
      if (f && !e) {
        // F has name but E is empty — missing quantity (Red Velvet pattern)
        currentSub.lines.push({
          name: f, rawQuantity: '', rawUnit: '',
          quantity: null,
          unit: null,
          unitValid: true, // no unit to validate
          isFraction: false,
          isLocaleDecimal: false,
          quantityError: 'Quantity is missing — enter the correct amount or remove this row',
          sourceCell: { sheet: sheet.name, row: rowIdx, col: 5 },
          isZero: false,
          notes: null,
        });
        currentSub.endRow = rowIdx;
      } else if (f || e) {
        // Parse quantity from E (may be "5800g", "1400", "0", "0.4g", "2 x 25g")
        const { quantity: qtyStr, unit: unitStr } = extractQtyUnit(e);
        const name = f || '';
        const qResult = parseQuantityStrict(qtyStr);
        const unitResult = normalizeUnit(unitStr);
        currentSub.lines.push({
          name, rawQuantity: qtyStr, rawUnit: unitStr,
          quantity: qResult.value,
          unit: unitResult.valid ? (unitResult.unit as PackUnit) : (unitStr ? null : null),
          unitValid: unitResult.valid,
          isFraction: qResult.isFraction,
          isLocaleDecimal: qResult.isLocaleDecimal,
          quantityError: qResult.error,
          sourceCell: { sheet: sheet.name, row: rowIdx, col: 5 },
          isZero: qResult.value === 0,
          notes: null,
        });
        currentSub.endRow = rowIdx;
      }
    }
  }
  // Finalize last subrecipe
  if (currentSub && currentSub.lines.length > 0) {
    sections.push(currentSub);
  } else if (currentSub && currentSub.lines.length === 0) {
    currentSub.warnings.push('Subrecipe has no ingredient lines — quantities may be missing');
    sections.push(currentSub);
  }

  // ── Phase 3: Split build_assembly sections by D-column variant labels ──
  // When a build_assembly section has variant labels in column D (e.g. "Large cookie",
  // "Small cookie"), split it into separate assembly sections — one per variant.
  // Each variant gets the lines between its D-label row and the next D-label (or end).
  // This prevents flattening multiple cookie sizes into one assembly and ensures
  // each variant is a distinct recipe with its own costing.

  {
    const splitSections: DetectedSection[] = [];
    for (const section of sections) {
      if (section.type !== 'build_assembly') {
        splitSections.push(section);
        continue;
      }
      const variantStarts: { row: number; label: string }[] = [];
      for (let rowIdx = section.startRow; rowIdx <= section.endRow; rowIdx++) {
        const d = rows[rowIdx]?.[3]?.value?.trim() ?? '';
        if (d) variantStarts.push({ row: rowIdx, label: d });
      }
      if (variantStarts.length <= 1) {
        if (variantStarts.length === 1) {
          section.warnings.push(
            `${cellRefStr({ sheet: sheet.name, row: variantStarts[0].row, col: 3 })}: variant label "${variantStarts[0].label}" — confirm assembly details`
          );
        }
        splitSections.push(section);
        continue;
      }
      for (let vi = 0; vi < variantStarts.length; vi++) {
        const vStart = variantStarts[vi];
        const vEnd = vi + 1 < variantStarts.length ? variantStarts[vi + 1].row - 1 : section.endRow;
        const vSection = makeSection('build_assembly', vStart.label, vStart.row, section.colMapping,
          { sheet: sheet.name, row: vStart.row, col: 3 });
        for (const line of section.lines) {
          if (line.sourceCell.row >= vStart.row && line.sourceCell.row <= vEnd) {
            vSection.lines.push(line);
            vSection.endRow = Math.max(vSection.endRow, line.sourceCell.row);
          }
        }
        vSection.warnings.push(`Variant "${vStart.label}" split from build assembly — confirm quantities and recipe refs`);
        splitSections.push(vSection);
      }
    }
    sections.length = 0;
    sections.push(...splitSections);
  }

  // ── Phase 4: Detect free-text variant lines in A:B (Cherry sheet pattern) ──
  // Lines like "135g dough ball (recipe above)" in A, "10g marshmallow per ball" in B
  // These appear after the base ingredient block
  const variantLines: SectionLine[] = [];
  for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
    const a = rows[rowIdx][0]?.value?.trim() ?? '';
    const b = rows[rowIdx][1]?.value?.trim() ?? '';
    // Skip rows already in base ingredient section
    if (headerRowIdx >= 0 && rowIdx > headerRowIdx && rowIdx <= (sections.find(s => s.type === 'base_ingredients')?.endRow ?? -1)) continue;
    // Look for free-text lines that mention "dough ball" or "recipe above" or "per ball"
    if (a && (a.toLowerCase().includes('dough ball') || a.toLowerCase().includes('recipe above') || a.toLowerCase().includes('per ball'))) {
      const parsed = parseFreeTextLine(a);
      const qtyStr = parsed?.quantity || '';
      const unitStr = parsed?.unit || '';
      const name = parsed?.name || a;
      const qResult = parseQuantityStrict(qtyStr);
      const unitResult = normalizeUnit(unitStr);
      variantLines.push({
        name, rawQuantity: qtyStr, rawUnit: unitStr,
        quantity: qResult.value,
        unit: unitResult.valid ? (unitResult.unit as PackUnit) : (unitStr ? null : null),
        unitValid: unitResult.valid,
        isFraction: qResult.isFraction,
        isLocaleDecimal: qResult.isLocaleDecimal,
        quantityError: qResult.error,
        sourceCell: { sheet: sheet.name, row: rowIdx, col: 0 },
        isZero: qResult.value === 0,
        notes: b || null, // B column text as notes (e.g. "10g marshmallow per ball")
      });
    }
    // Also check B column for marshmallow/per ball text
    if (b && (b.toLowerCase().includes('marshmallow') || b.toLowerCase().includes('per ball'))) {
      const parsed = parseFreeTextLine(b);
      const qtyStr = parsed?.quantity || '';
      const unitStr = parsed?.unit || '';
      const name = parsed?.name || b;
      const qResult = parseQuantityStrict(qtyStr);
      const unitResult = normalizeUnit(unitStr);
      // Only add if not already captured as a variant line from A
      if (!variantLines.some(vl => vl.sourceCell.row === rowIdx)) {
        variantLines.push({
          name, rawQuantity: qtyStr, rawUnit: unitStr,
          quantity: qResult.value,
          unit: unitResult.valid ? (unitResult.unit as PackUnit) : (unitStr ? null : null),
          unitValid: unitResult.valid,
          isFraction: qResult.isFraction,
          isLocaleDecimal: qResult.isLocaleDecimal,
          quantityError: qResult.error,
          sourceCell: { sheet: sheet.name, row: rowIdx, col: 1 },
          isZero: qResult.value === 0,
          notes: a || null,
        });
      }
    }
  }
  if (variantLines.length > 0) {
    const variantSection = makeSection('build_assembly', `${productName} (variants)`, variantLines[0].sourceCell.row,
      { nameCol: 0, quantityCol: 0, unitCol: 0, supplierCol: null },
      variantLines[0].sourceCell);
    variantSection.lines = variantLines;
    variantSection.warnings.push('Free-text variant lines detected — confirm quantities and ingredients manually');
    sections.push(variantSection);
  }

  // ── Phase 5: Handle empty subrecipe sections (e.g. Blood orange curd) ──
  // Already handled in Phase 2 — sections with 0 lines get a warning

  // ── Phase 6: Handle subrecipe lines with missing quantities (Red Velvet ganache) ──
  // In the Red Velvet sheet, the ganache subrecipe has names in F but no weights in E
  // We need to detect rows where F has a name but E is empty
  for (const section of sections) {
    if (section.type !== 'subrecipe') continue;
    // Check if any lines have quantityError or null quantity
    const missingQtyLines = section.lines.filter(l => l.quantity === null && !l.quantityError && l.name);
    if (missingQtyLines.length > 0) {
      // These lines were parsed with empty quantity — add error
      for (const line of missingQtyLines) {
        line.quantityError = 'Quantity is missing — enter the correct amount or remove this row';
      }
    }
  }

  // Post-process: detect title-only sheets
  if (sections.length === 0 && rows.length > 0 && rows[0][0]?.value) {
    sections.push({
      id: `${sheet.name}-title`,
      type: 'title_only',
      name: rows[0][0].value,
      sheet: sheet.name,
      startRow: 0, endRow: 0, startCol: 0, endCol: 0,
      colMapping: DEFAULT_MAPPING, lines: [],
      warnings: ['Sheet contains only a title — no ingredient data found'],
      sourceRef: rows[0][0].ref,
    });
  }

  if (sections.length === 0) {
    warnings.push(`Sheet "${sheet.name}" has no detectable sections`);
  }

  return {
    sheet,
    layout: 'npd_multi_block',
    sections,
    warnings,
  };
}

// ── Recipe hierarchy model ──

export type RecipeNodeType = 'base_recipe' | 'subrecipe' | 'assembly';

export interface RecipeNode {
  id: string;          // stable internal id (not DB id)
  sectionId: string;
  type: RecipeNodeType;
  name: string;
  sheet: string;
  sourceRef?: CellRef;
  lines: RecipeNodeLine[];
  warnings: string[];
  // For assemblies: references to other RecipeNodes
  subrecipeRefs: SubrecipeRef[];
  // Metadata
  batchYield: number | null;
  finishedUnitWeight: number | null;
  yieldBasis: 'units' | 'weight' | 'unconfirmed' | null;
  isVariant: boolean;
  variantOf: string | null; // id of parent variant
  selected: boolean;        // user inclusion toggle
  nameConflict: boolean;
}

export interface RecipeNodeLine {
  name: string;
  rawQuantity: string;
  rawUnit: string;
  quantity: number | null;
  unit: PackUnit | null;
  unitValid: boolean;
  isFraction: boolean;
  isLocaleDecimal: boolean;
  quantityError: string | null;
  sourceCell: CellRef;
  isZero: boolean;
  notes: string | null;
  // Ingredient matching (populated after matching)
  matchedIngredientId: string | null;
  matchedName?: string;
  matchConfidence: 'exact' | 'fuzzy' | 'none';
  matchConfirmed: boolean;
  matchScore: number;
  isNew: boolean;
  // For subrecipe references in assemblies
  isRecipeRef: boolean;
  recipeRefId: string | null; // resolved RecipeNode id
  recipeRefName: string | null;
  recipeRefConfirmed: boolean;
  conversionWarning: string | null;
}

export interface SubrecipeRef {
  name: string;
  quantity: number | null;
  unit: PackUnit | null;
  sourceCell: CellRef;
  recipeRefId: string | null;
  recipeRefConfirmed: boolean;
}

// ── Build recipe nodes from detected sections ──

export function buildRecipeNodes(analyses: SheetAnalysis[]): RecipeNode[] {
  const nodes: RecipeNode[] = [];
  let nodeCounter = 0;

  // First pass: create nodes from sections
  for (const analysis of analyses) {
    for (const section of analysis.sections) {
      if (section.type === 'title_only') continue;
      // Include sections with 0 lines (empty subrecipes like Blood orange curd)
      // so they show up for user review

      const nodeType: RecipeNodeType =
        section.type === 'build_assembly' ? 'assembly' :
        section.type === 'subrecipe' ? 'subrecipe' :
        'base_recipe';

      const lines: RecipeNodeLine[] = section.lines.map(sl => ({
        name: sl.name,
        rawQuantity: sl.rawQuantity,
        rawUnit: sl.rawUnit,
        quantity: sl.quantity,
        unit: sl.unit,
        unitValid: sl.unitValid,
        isFraction: sl.isFraction,
        isLocaleDecimal: sl.isLocaleDecimal,
        quantityError: sl.quantityError,
        sourceCell: sl.sourceCell,
        isZero: sl.isZero,
        notes: sl.notes,
        matchedIngredientId: null,
        matchConfidence: 'none',
        matchConfirmed: false,
        matchScore: 0,
        isNew: false,
        isRecipeRef: false,
        recipeRefId: null,
        recipeRefName: null,
        recipeRefConfirmed: false,
        conversionWarning: null,
      }));

      const node: RecipeNode = {
        id: `node-${nodeCounter++}`,
        sectionId: section.id,
        type: nodeType,
        name: section.name,
        sheet: section.sheet,
        sourceRef: section.sourceRef,
        lines,
        warnings: [...section.warnings],
        subrecipeRefs: [],
        batchYield: null,
        finishedUnitWeight: null,
        yieldBasis: null,
        isVariant: false,
        variantOf: null,
        selected: false,
        nameConflict: false,
      };

      if (nodeType === 'subrecipe') {
        node.warnings.push('Confirm cooked output weight before costing — raw input weight ≠ finished yield');
      }

      nodes.push(node);
    }
  }

  // Second pass: for assemblies, identify lines that reference other recipes by name
  const allRecipeNames = new Map<string, string>(); // normalized name → node id
  for (const node of nodes) {
    const norm = normalize(node.name);
    if (norm) allRecipeNames.set(norm, node.id);
  }

  for (const node of nodes) {
    if (node.type !== 'assembly') continue;

    const remainingLines: RecipeNodeLine[] = [];
    for (const line of node.lines) {
      const normLine = normalize(line.name);
      const refId = allRecipeNames.get(normLine);
      if (refId && refId !== node.id) {
        // This line is a recipe reference
        line.isRecipeRef = true;
        line.recipeRefId = refId;
        line.recipeRefName = nodes.find(n => n.id === refId)?.name ?? line.name;
        line.recipeRefConfirmed = false; // requires user confirmation
        node.subrecipeRefs.push({
          name: line.name,
          quantity: line.quantity,
          unit: line.unit,
          sourceCell: line.sourceCell,
          recipeRefId: refId,
          recipeRefConfirmed: false,
        });
        remainingLines.push(line); // keep in lines too for display
      } else {
        remainingLines.push(line);
      }
    }
    node.lines = remainingLines;
  }

  // Third pass: detect name conflicts (same normalized name, different sections)
  const nameGroups = new Map<string, RecipeNode[]>();
  for (const node of nodes) {
    const norm = normalize(node.name);
    if (!norm) continue;
    const group = nameGroups.get(norm) ?? [];
    group.push(node);
    nameGroups.set(norm, group);
  }
  for (const group of nameGroups.values()) {
    if (group.length > 1) {
      for (const node of group) {
        node.nameConflict = true;
        node.warnings.push(`Name "${node.name}" appears ${group.length} times — same-name recipes must not silently merge. Confirm each is distinct or resolve.`);
      }
    }
  }

  // Detect variants: names that share a base but differ by size/variant qualifier
  for (const node of nodes) {
    const sizeMatch = node.name.match(/^(.+?)\s+(large|small|mini|big|regular|standard)\b/i) ||
                      node.name.match(/^(.+?)\s+(\d+)\s*g\b/i);
    if (sizeMatch) {
      const baseName = normalize(sizeMatch[1]);
      for (const other of nodes) {
        if (other.id === node.id) continue;
        const otherBase = normalize(other.name.replace(/\s+(large|small|mini|big|regular|standard)\b/i, '').replace(/\s+\d+\s*g\b/i, ''));
        if (otherBase === baseName && normalize(other.name) !== normalize(node.name)) {
          node.isVariant = true;
          // Don't set variantOf yet — user must confirm
        }
      }
    }
  }

  return nodes;
}

// ── Cycle detection ──

export function detectCycles(nodes: RecipeNode[]): string[][] {
  // Build adjacency: assembly → subrecipes it references
  const adj = new Map<string, string[]>();
  for (const node of nodes) {
    adj.set(node.id, []);
    for (const ref of node.subrecipeRefs) {
      if (ref.recipeRefId) adj.get(node.id)!.push(ref.recipeRefId);
    }
  }

  const cycles: string[][] = [];
  const visited = new Set<string>();
  const stack: string[] = [];

  function dfs(nodeId: string) {
    if (stack.includes(nodeId)) {
      // Found a cycle
      const cycleStart = stack.indexOf(nodeId);
      cycles.push([...stack.slice(cycleStart), nodeId]);
      return;
    }
    if (visited.has(nodeId)) return;
    visited.add(nodeId);
    stack.push(nodeId);
    for (const dep of adj.get(nodeId) ?? []) {
      dfs(dep);
    }
    stack.pop();
  }

  for (const node of nodes) {
    dfs(node.id);
  }

  return cycles;
}

// ── Double-counting check ──

export function checkDoubleCounting(nodes: RecipeNode[]): string[] {
  const warnings: string[] = [];
  // For each assembly, check if it both references a subrecipe AND includes
  // the subrecipe's ingredients as direct lines (which would double-count)
  for (const node of nodes) {
    if (node.type !== 'assembly') continue;
    for (const ref of node.subrecipeRefs) {
      if (!ref.recipeRefId) continue;
      const sub = nodes.find(n => n.id === ref.recipeRefId);
      if (!sub) continue;
      const subIngredientNames = new Set(sub.lines.map(l => normalize(l.name)));
      for (const line of node.lines) {
        if (line.isRecipeRef) continue;
        if (subIngredientNames.has(normalize(line.name))) {
          warnings.push(
            `Assembly "${node.name}" includes both subrecipe "${sub.name}" and its ingredient "${line.name}" directly — this may double-count. Source: ${cellRefStr(line.sourceCell)}`
          );
        }
      }
    }
  }
  return warnings;
}

// ── Ingredient matching for recipe node lines ──

export function matchNodeIngredients(nodes: RecipeNode[], ingredients: Ingredient[]): void {
  for (const node of nodes) {
    for (const line of node.lines) {
      if (line.isRecipeRef) continue;
      if (line.quantityError) continue;
      if (!line.name) continue;

      const match = matchIngredient(line.name, ingredients);
      if (match) {
        line.matchedIngredientId = match.ingredient.id;
        line.matchedName = match.ingredient.name;
        line.matchConfidence = match.confidence;
        line.matchScore = match.score;
        line.matchConfirmed = match.confidence === 'exact';

        const lineUnit = line.unit;
        const ingUnit = match.ingredient.pack_unit;
        const massUnits: PackUnit[] = ['g', 'kg'];
        const volUnits: PackUnit[] = ['ml', 'L'];
        if (lineUnit && ingUnit &&
            ((massUnits.includes(lineUnit) && volUnits.includes(ingUnit)) ||
             (volUnits.includes(lineUnit) && massUnits.includes(ingUnit)))) {
          line.conversionWarning = `Recipe uses ${lineUnit} but ingredient is in ${ingUnit} — approved conversion required (never assume 1g=1ml)`;
        }
      }
    }
  }
}

// ── Validation ──

export interface ValidationIssue {
  nodeId: string;
  nodeName: string;
  severity: 'error' | 'warning';
  message: string;
  sourceCell?: CellRef;
}

export function validateImportGraph(nodes: RecipeNode[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  for (const node of nodes) {
    if (!node.selected) continue;

    // Check for unresolved quantity errors
    for (const line of node.lines) {
      if (line.isRecipeRef) {
        if (!line.recipeRefConfirmed) {
          issues.push({
            nodeId: node.id,
            nodeName: node.name,
            severity: 'error',
            message: `Recipe reference "${line.name}" must be confirmed before import`,
            sourceCell: line.sourceCell,
          });
        }
        continue;
      }

      if (line.quantityError) {
        issues.push({
          nodeId: node.id,
          nodeName: node.name,
          severity: 'error',
          message: `${line.name}: ${line.quantityError}`,
          sourceCell: line.sourceCell,
        });
      }

      if (!line.unitValid && line.unit) {
        issues.push({
          nodeId: node.id,
          nodeName: node.name,
          severity: 'error',
          message: `${line.name}: unrecognised unit "${line.rawUnit ?? line.unit}"`,
          sourceCell: line.sourceCell,
        });
      }

      if (line.isZero) {
        issues.push({
          nodeId: node.id,
          nodeName: node.name,
          severity: 'warning',
          message: `${line.name}: quantity is zero — confirm or exclude`,
          sourceCell: line.sourceCell,
        });
      }

      if (!line.matchedIngredientId && !line.isNew && !line.quantityError) {
        issues.push({
          nodeId: node.id,
          nodeName: node.name,
          severity: 'error',
          message: `${line.name}: not matched to an existing ingredient and not marked as new`,
          sourceCell: line.sourceCell,
        });
      }

      if (line.matchConfidence === 'fuzzy' && !line.matchConfirmed) {
        issues.push({
          nodeId: node.id,
          nodeName: node.name,
          severity: 'error',
          message: `${line.name}: fuzzy match "${line.matchedName}" requires confirmation`,
          sourceCell: line.sourceCell,
        });
      }

      if (line.conversionWarning) {
        issues.push({
          nodeId: node.id,
          nodeName: node.name,
          severity: 'error',
          message: `${line.name}: ${line.conversionWarning}`,
          sourceCell: line.sourceCell,
        });
      }
    }

    // Assembly yield-basis confirmation
    if (node.type === 'assembly' && node.yieldBasis === null) {
      issues.push({
        nodeId: node.id,
        nodeName: node.name,
        severity: 'error',
        message: 'Assembly yield basis must be confirmed (dough balls vs assembled products)',
      });
    }

    // Batch yield required
    if (!node.batchYield || node.batchYield < 1) {
      issues.push({
        nodeId: node.id,
        nodeName: node.name,
        severity: 'error',
        message: 'Batch yield is required (number of finished units)',
      });
    }

    // Name conflicts
    if (node.nameConflict) {
      issues.push({
        nodeId: node.id,
        nodeName: node.name,
        severity: 'warning',
        message: `Name "${node.name}" conflicts with another recipe — resolve before import`,
      });
    }
  }

  // Cycle detection
  const cycles = detectCycles(nodes.filter(n => n.selected));
  for (const cycle of cycles) {
    const names = cycle.map(id => nodes.find(n => n.id === id)?.name ?? id).join(' → ');
    issues.push({
      nodeId: cycle[0],
      nodeName: names,
      severity: 'error',
      message: `Circular dependency detected: ${names}`,
    });
  }

  // Double-counting
  const dcWarnings = checkDoubleCounting(nodes.filter(n => n.selected));
  for (const w of dcWarnings) {
    const parts = w.split('"');
    issues.push({
      nodeId: parts[1] ?? 'unknown',
      nodeName: parts[1] ?? 'unknown',
      severity: 'warning',
      message: w,
    });
  }

  return issues;
}

// ── Import draft persistence ──

export interface ImportDraft {
  fileName: string;
  nodes: RecipeNode[];
  createdAt: string;
  updatedAt: string;
}

const DRAFT_KEY = 'pleese_recipe_import_draft_v2';

export function saveImportDraft(draft: ImportDraft): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch { /* storage full */ }
}

export function loadImportDraft(): ImportDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ImportDraft;
  } catch { return null; }
}

export function clearImportDraft(): void {
  localStorage.removeItem(DRAFT_KEY);
}

// ── Column mapping presets ──

export const COLUMN_PRESETS: Record<string, ColumnMapping> = {
  npd_base: { nameCol: 0, quantityCol: 1, unitCol: 2, supplierCol: 2 },
  npd_subrecipe: { nameCol: 4, quantityCol: 5, unitCol: 6, supplierCol: null },
  simple_csv: { nameCol: 0, quantityCol: 1, unitCol: 2, supplierCol: null },
  free_text: { nameCol: 0, quantityCol: 0, unitCol: 0, supplierCol: null },
};
