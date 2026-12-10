import type { Ingredient, PackUnit } from '../types/database';

export const UNIT_ALIASES: Record<string, PackUnit> = {
  g: 'g', gr: 'g', gram: 'g', grams: 'g', gramme: 'g', grammes: 'g',
  kg: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg',
  ml: 'ml', milliliter: 'ml', milliliters: 'ml', millilitre: 'ml', millilitres: 'ml', mlm: 'ml',
  l: 'L', ltr: 'L', litre: 'L', litres: 'L', liter: 'L', liters: 'L',
  each: 'each', ea: 'each', unit: 'each', units: 'each', pc: 'each', pcs: 'each', piece: 'each', pieces: 'each',
};

export const VALID_UNITS: PackUnit[] = ['g', 'kg', 'ml', 'L', 'each'];

export function normalizeUnit(raw: string): { unit: string; valid: boolean } {
  const cleaned = raw.toLowerCase().trim().replace(/\./g, '');
  if (UNIT_ALIASES[cleaned]) return { unit: UNIT_ALIASES[cleaned], valid: true };
  return { unit: raw, valid: false };
}

export function normalize(s: string): string {
  return s.toLowerCase().trim().replace(/\s+/g, ' ').replace(/[^\w\s]/g, '').trim();
}

export function parseCSV(text: string): string[][] {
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
        if (text[i] === ',') i++;
      } else {
        let cell = '';
        while (i < text.length && text[i] !== ',' && text[i] !== '\n' && text[i] !== '\r') {
          cell += text[i]; i++;
        }
        row.push(cell.trim());
        if (text[i] === ',') i++;
      }
    }
    if (text[i] === '\r') i++;
    if (text[i] === '\n') i++;
    if (row.length > 0 && !(row.length === 1 && row[0] === '')) rows.push(row);
  }
  return rows;
}

export type RowStatus = 'ok' | 'error' | 'warning' | 'unresolved';

export interface ParsedRow {
  id: string;
  rawName: string;
  rawQuantity: string;
  rawUnit: string;
  quantity: number | null;
  unit: string;
  unitValid: boolean;
  errors: string[];
  warnings: string[];
  matchedIngredientId: string | null;
  matchConfidence: 'exact' | 'fuzzy' | 'none';
  matchConfirmed: boolean;
  matchedName?: string;
  matchedSupplier?: string;
  matchedSku?: string;
  matchScore: number;
  isNew: boolean;
  status: RowStatus;
}

/**
 * Strict numeric parser — replaces parseFloat which accepts Infinity, 12abc, etc.
 * Accepts: integers (100), decimals (1.5), fractions (1/2), locale decimals (1,5).
 * Rejects: Infinity, NaN, 12abc, 1/2/3, negative, empty, hex, trailing garbage.
 * Returns null for invalid input.
 */
export function parseStrictNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;

  if (/^Infinity$/i.test(trimmed) || /^NaN$/i.test(trimmed)) return null;

  // Fraction: N/N (exactly one slash, both parts numeric)
  const fracMatch = trimmed.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fracMatch) {
    const den = parseInt(fracMatch[2], 10);
    if (den === 0) return null;
    const val = parseInt(fracMatch[1], 10) / den;
    return isFinite(val) ? val : null;
  }

  // Multiple slashes — invalid
  if ((trimmed.match(/\//g) ?? []).length > 1) return null;

  // Detect comma usage: decimal (1,5) or thousand (1,000)
  let cleaned: string;
  const hasComma = trimmed.includes(',');
  const hasDot = trimmed.includes('.');

  if (hasComma && !hasDot) {
    const parts = trimmed.split(',');
    if (parts.length === 2) {
      const after = parts[1];
      if (after.length === 3 && /^\d{3}$/.test(after) && /^\d+$/.test(parts[0])) {
        cleaned = parts[0] + after; // thousand separator
      } else if (/^\d+$/.test(after)) {
        cleaned = parts[0] + '.' + after; // comma decimal
      } else {
        return null;
      }
    } else if (parts.length > 2) {
      if (parts.every((p, idx) => idx === 0 ? /^\d+$/.test(p) : /^\d{3}$/.test(p))) {
        cleaned = parts.join('');
      } else {
        return null;
      }
    } else {
      return null;
    }
  } else if (hasComma && hasDot) {
    const commaIdx = trimmed.indexOf(',');
    const dotIdx = trimmed.indexOf('.');
    if (commaIdx > dotIdx) {
      const euMatch = trimmed.match(/^(\d)(?:\.(\d{3}))*,(\d+)$/);
      if (euMatch) {
        cleaned = trimmed.replace(/\./g, '').replace(',', '.');
      } else {
        return null;
      }
    } else {
      cleaned = trimmed.replace(/,/g, '');
    }
  } else {
    cleaned = trimmed;
  }

  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const val = parseFloat(cleaned);
  return isFinite(val) && !isNaN(val) ? val : null;
}

export function computeStatus(row: Partial<ParsedRow>): RowStatus {
  if (row.errors && row.errors.length > 0) return 'error';
  if (row.warnings && row.warnings.length > 0) return 'warning';
  if (!row.matchedIngredientId && !row.isNew) return 'unresolved';
  if (row.matchConfidence === 'fuzzy' && !row.matchConfirmed) return 'unresolved';
  return 'ok';
}

export function createRow(rawName: string, rawQuantity: string, rawUnit: string): ParsedRow {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Strict quantity validation — rejects Infinity, 12abc, 1/2/3, etc.
  // Accepts integers, decimals, fractions (1/2), and locale decimals (1,5).
  let quantity: number | null = null;
  const trimmedQty = rawQuantity.trim();

  if (trimmedQty === '') {
    errors.push('Quantity is missing or not a valid number');
  } else if (/^-\d/.test(trimmedQty) || trimmedQty.startsWith('−')) {
    // Explicitly catch negative values before strict parsing rejects them as invalid format
    errors.push('Negative quantities are not allowed');
  } else {
    const parsed = parseStrictNumber(trimmedQty);
    if (parsed === null) {
      errors.push(`Quantity "${trimmedQty}" is not a valid number`);
    } else if (parsed < 0) {
      errors.push('Negative quantities are not allowed');
    } else if (parsed === 0) {
      warnings.push('Quantity is zero — confirm or remove this row');
      quantity = 0;
    } else {
      quantity = parsed;
    }
  }

  const { unit, valid } = normalizeUnit(rawUnit);
  if (!valid) {
    errors.push(`Unrecognised unit "${rawUnit}" — must be g, kg, ml, L, or each (or aliases like litre, grams)`);
  }

  return {
    id: Math.random().toString(36).slice(2),
    rawName,
    rawQuantity,
    rawUnit,
    quantity,
    unit,
    unitValid: valid,
    errors,
    warnings,
    matchedIngredientId: null,
    matchConfidence: 'none',
    matchConfirmed: false,
    matchScore: 0,
    isNew: false,
    status: computeStatus({ errors, warnings }),
  };
}

export interface MatchCandidate {
  ingredient: Ingredient;
  score: number;
  confidence: 'exact' | 'fuzzy' | 'none';
}

export function matchIngredient(name: string, candidates: Ingredient[]): MatchCandidate | null {
  const norm = normalize(name);
  if (!norm) return null;

  // Exact normalized match — always trusted, auto-confirmed
  const exact = candidates.find(c => normalize(c.name) === norm);
  if (exact) return { ingredient: exact, score: 1.0, confidence: 'exact' };

  // Also try matching by SKU and supplier product code for exact matches
  const normSku = name.trim().toUpperCase();
  const skuMatch = candidates.find(c =>
    (c.sku && c.sku.toUpperCase() === normSku) ||
    (c.supplier_product_code && c.supplier_product_code.toUpperCase() === normSku)
  );
  if (skuMatch) return { ingredient: skuMatch, score: 1.0, confidence: 'exact' };

  const nameTokens = new Set(norm.split(' ').filter(w => w.length > 1));
  if (nameTokens.size === 0) return null;

  let best: MatchCandidate | null = null;
  for (const c of candidates) {
    const cn = normalize(c.name);
    const candTokens = new Set(cn.split(' ').filter(w => w.length > 1));
    if (candTokens.size === 0) continue;

    // STRICT matching: token sets must be EQUAL for a fuzzy match.
    // "eggs" (1 token) must NOT match "mini eggs" (2 tokens) even though
    // "eggs" is a subset of {"mini", "eggs"}, because the candidate has
    // an additional distinguishing token ("mini") that changes the ingredient.
    if (nameTokens.size !== candTokens.size) continue;

    let shared = 0;
    for (const t of nameTokens) { if (candTokens.has(t)) shared++; }
    if (shared < nameTokens.size) continue;

    const score = shared / nameTokens.size;
    if (score >= 0.5 && (!best || score > best.score)) {
      best = { ingredient: c, score, confidence: 'fuzzy' };
    }
  }
  return best;
}
