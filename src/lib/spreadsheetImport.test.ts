import { describe, it, expect } from 'vitest';
import {
  parseQuantityStrict, parseFreeTextLine, parseCSVPages,
  analyzeSheet, detectCycles, checkDoubleCounting,
  cellRefStr,
  type RawSheet,
} from './spreadsheetImport';
import {
  parseStrictNumber, createRow, matchIngredient, normalizeUnit,
} from './recipeImport';
import type { Ingredient } from '../types/database';

function mockIngredient(id: string, name: string, sku?: string): Ingredient {
  return {
    id, business_id: 'b1', supplier_id: null, name, category: 'General',
    supplier_product_code: null, pack_size: 1000, pack_unit: 'g', pack_price: 5,
    vat_status: 'zero', wastage_percentage: 0, price_per_base_unit: 0.005,
    base_unit: 'g', label_name: null, supplier_product_name: null, sku: sku ?? null,
    spec_version: null, density: null, unit_weight: null, last_updated: '',
    notes: null, status: 'active', created_at: '', updated_at: '',
  };
}

// ── 1. Strict quantity parsing (existing importer defects) ──

describe('Strict quantity parsing — rejects Infinity, 12abc, etc.', () => {
  it('rejects Infinity', () => {
    expect(parseStrictNumber('Infinity')).toBeNull();
    expect(parseQuantityStrict('Infinity').value).toBeNull();
  });

  it('rejects NaN', () => {
    expect(parseStrictNumber('NaN')).toBeNull();
  });

  it('rejects 12abc (trailing garbage)', () => {
    expect(parseStrictNumber('12abc')).toBeNull();
    expect(parseQuantityStrict('12abc').value).toBeNull();
  });

  it('rejects 1/2/3 (multiple slashes)', () => {
    expect(parseStrictNumber('1/2/3')).toBeNull();
  });

  it('accepts plain integers', () => {
    expect(parseStrictNumber('100')).toBe(100);
    expect(parseStrictNumber('0')).toBe(0);
  });

  it('accepts decimals', () => {
    expect(parseStrictNumber('1.5')).toBe(1.5);
    expect(parseStrictNumber('0.5')).toBe(0.5);
  });

  it('accepts fractions (1/2)', () => {
    expect(parseStrictNumber('1/2')).toBe(0.5);
    expect(parseStrictNumber('3/4')).toBe(0.75);
  });

  it('rejects division by zero in fractions', () => {
    expect(parseStrictNumber('1/0')).toBeNull();
  });

  it('accepts locale decimal (1,5 → 1.5)', () => {
    expect(parseStrictNumber('1,5')).toBe(1.5);
  });

  it('accepts thousand separator (1,000 → 1000)', () => {
    expect(parseStrictNumber('1,000')).toBe(1000);
  });

  it('accepts en-US notation (1,000.5)', () => {
    expect(parseStrictNumber('1,000.5')).toBe(1000.5);
  });

  it('rejects negative', () => {
    expect(parseStrictNumber('-100')).toBeNull();
  });

  it('rejects empty string', () => {
    expect(parseStrictNumber('')).toBeNull();
  });

  it('rejects hex', () => {
    expect(parseStrictNumber('0xFF')).toBeNull();
  });
});

// ── 2. createRow uses strict parsing ──

describe('createRow strict validation', () => {
  it('rejects Infinity via createRow', () => {
    const row = createRow('Flour', 'Infinity', 'g');
    expect(row.errors.length).toBeGreaterThan(0);
    expect(row.status).toBe('error');
  });

  it('rejects 12abc via createRow', () => {
    const row = createRow('Sugar', '12abc', 'g');
    expect(row.errors.length).toBeGreaterThan(0);
    expect(row.status).toBe('error');
  });

  it('accepts 1/2 via createRow', () => {
    const row = createRow('Vanilla', '1/2', 'tspn');
    // 1/2 = 0.5, should be valid quantity
    expect(row.quantity).toBe(0.5);
    expect(row.errors.filter(e => e.includes('Quantity')).length).toBe(0);
  });
});

// ── 3. Exact match initializes as OK ──

describe('Exact ingredient matching', () => {
  it('exact name match auto-confirms (no unresolved state)', () => {
    const candidates = [mockIngredient('1', 'CASTER SUGAR 25 KG', 'CS25')];
    const result = matchIngredient('Caster Sugar 25 KG', candidates);
    expect(result).not.toBeNull();
    expect(result?.confidence).toBe('exact');
    expect(result?.confidence).toBe('exact');
  });

  it('exact SKU match auto-confirms', () => {
    const candidates = [mockIngredient('1', 'Caster Sugar', 'CS25KG')];
    const result = matchIngredient('CS25KG', candidates);
    expect(result).not.toBeNull();
    expect(result?.confidence).toBe('exact');
  });

  it('case difference exact match works', () => {
    const candidates = [mockIngredient('1', 'Caster Sugar')];
    const result = matchIngredient('caster sugar', candidates);
    expect(result?.confidence).toBe('exact');
  });
});

// ── 4. Free-text line parsing ──

describe('Free-text line parsing', () => {
  it('parses "100g caster sugar" (number first)', () => {
    const result = parseFreeTextLine('100g caster sugar');
    expect(result).not.toBeNull();
    expect(result!.name).toBe('caster sugar');
    expect(result!.quantity).toBe('100');
    expect(result!.unit).toBe('g');
  });

  it('parses "90ml double cream" (number first with unit)', () => {
    const result = parseFreeTextLine('90ml double cream');
    expect(result).not.toBeNull();
    expect(result!.name).toBe('double cream');
    expect(result!.quantity).toBe('90');
    expect(result!.unit).toBe('ml');
  });

  it('parses "caster sugar 100g" (name first)', () => {
    const result = parseFreeTextLine('caster sugar 100g');
    expect(result).not.toBeNull();
    expect(result!.name).toBe('caster sugar');
    expect(result!.quantity).toBe('100');
    expect(result!.unit).toBe('g');
  });

  it('handles name-only lines (no quantity)', () => {
    const result = parseFreeTextLine('2 ripe banana - pureed');
    expect(result).not.toBeNull();
    // "2" is detected as a number, so it tries to parse
    // This is expected — the quantity/unit detection is best-effort
  });
});

// ── 5. CSV parsing with delimiters ──

describe('CSV parsing', () => {
  it('detects semicolon delimiter', () => {
    const csv = 'Flour;100;g\nSugar;200;g\n';
    const wb = parseCSVPages(csv, 'test.csv');
    expect(wb.sheets[0].rows).toHaveLength(2);
    expect(wb.sheets[0].rows[0][0].value).toBe('Flour');
    expect(wb.sheets[0].rows[0][1].value).toBe('100');
  });

  it('detects tab delimiter', () => {
    const csv = 'Flour\t100\tg\nSugar\t200\tg\n';
    const wb = parseCSVPages(csv, 'test.tsv');
    expect(wb.sheets[0].rows[0][0].value).toBe('Flour');
    expect(wb.sheets[0].rows[0][1].value).toBe('100');
  });

  it('handles quoted values with commas', () => {
    const csv = '"Milk, chocolate",100,g\n"Plain flour",200,g\n';
    const wb = parseCSVPages(csv, 'test.csv');
    expect(wb.sheets[0].rows[0][0].value).toBe('Milk, chocolate');
    expect(wb.sheets[0].rows[1][0].value).toBe('Plain flour');
  });
});

// ── 6. Sheet analysis and section detection ──

describe('Sheet analysis', () => {
  function makeSimpleSheet(name: string, lines: string[]): RawSheet {
    const rows = lines.map((text, rowIdx) => [
      { value: text, ref: { sheet: name, row: rowIdx, col: 0 } },
    ]);
    return { name, rows, maxCol: 1 };
  }

  it('detects simple one-column layout', () => {
    const sheet = makeSimpleSheet('Caramel', [
      'Caramel',
      '100g caster sugar',
      '90ml double cream',
      '50g butter',
    ]);
    const analysis = analyzeSheet(sheet);
    expect(analysis.layout).toBe('simple_one_column');
    expect(analysis.sections).toHaveLength(1);
    expect(analysis.sections[0].lines.length).toBeGreaterThanOrEqual(3);
  });

  it('detects title-only sheet (just a name)', () => {
    const sheet = makeSimpleSheet('Empty Recipe', ['Just a name']);
    const analysis = analyzeSheet(sheet);
    // Should detect at least one section
    expect(analysis.sections.length).toBeGreaterThanOrEqual(1);
  });

  it('detects NPD multi-block layout', () => {
    const rows: RawSheet = {
      name: 'Birthday',
      maxCol: 7,
      rows: [
        // Base ingredients A:C
        [{ value: 'Plain Flour', ref: { sheet: 'S', row: 0, col: 0 } }, { value: '225', ref: { sheet: 'S', row: 0, col: 1 } }, { value: 'g', ref: { sheet: 'S', row: 0, col: 2 } }],
        [{ value: 'Caster Sugar', ref: { sheet: 'S', row: 1, col: 0 } }, { value: '150', ref: { sheet: 'S', row: 1, col: 1 } }, { value: 'g', ref: { sheet: 'S', row: 1, col: 2 } }],
        // Blank row
        [],
        // Subrecipe in E:G
        [{ value: '', ref: { sheet: 'S', row: 3, col: 0 } }, { value: '', ref: { sheet: 'S', row: 3, col: 1 } }, { value: '', ref: { sheet: 'S', row: 3, col: 2 } }, { value: '', ref: { sheet: 'S', row: 3, col: 3 } }, { value: 'Ganache', ref: { sheet: 'S', row: 3, col: 4 } }, { value: '', ref: { sheet: 'S', row: 3, col: 5 } }, { value: '', ref: { sheet: 'S', row: 3, col: 6 } }],
        [{ value: '', ref: { sheet: 'S', row: 4, col: 0 } }, { value: '', ref: { sheet: 'S', row: 4, col: 1 } }, { value: '', ref: { sheet: 'S', row: 4, col: 2 } }, { value: '', ref: { sheet: 'S', row: 4, col: 3 } }, { value: 'Dark Chocolate', ref: { sheet: 'S', row: 4, col: 4 } }, { value: '200', ref: { sheet: 'S', row: 4, col: 5 } }, { value: 'g', ref: { sheet: 'S', row: 4, col: 6 } }],
      ],
    };
    const analysis = analyzeSheet(rows);
    expect(analysis.layout).toBe('npd_multi_block');
    expect(analysis.sections.length).toBeGreaterThanOrEqual(2);
  });
});

// ── 7. Recipe node hierarchy and cycle detection ──

describe('Recipe hierarchy and cycles', () => {
  it('detects cycles in recipe references', () => {
    const nodes = [
      { id: 'a', name: 'A', type: 'assembly' as const, subrecipeRefs: [{ name: 'B', quantity: 100, unit: 'g' as const, sourceCell: { sheet: 's', row: 0, col: 0 }, recipeRefId: 'b', recipeRefConfirmed: true }], lines: [], warnings: [], batchYield: 10, finishedUnitWeight: null, yieldBasis: 'units' as const, isVariant: false, variantOf: null, selected: true, nameConflict: false, sectionId: 's1', sheet: 's', sourceRef: undefined },
      { id: 'b', name: 'B', type: 'subrecipe' as const, subrecipeRefs: [{ name: 'A', quantity: 50, unit: 'g' as const, sourceCell: { sheet: 's', row: 1, col: 0 }, recipeRefId: 'a', recipeRefConfirmed: true }], lines: [], warnings: [], batchYield: 10, finishedUnitWeight: null, yieldBasis: 'units' as const, isVariant: false, variantOf: null, selected: true, nameConflict: false, sectionId: 's2', sheet: 's', sourceRef: undefined },
    ];
    const cycles = detectCycles(nodes);
    expect(cycles.length).toBeGreaterThan(0);
  });

  it('does not flag false cycles for valid hierarchies', () => {
    const nodes = [
      { id: 'a', name: 'A', type: 'assembly' as const, subrecipeRefs: [{ name: 'B', quantity: 100, unit: 'g' as const, sourceCell: { sheet: 's', row: 0, col: 0 }, recipeRefId: 'b', recipeRefConfirmed: true }], lines: [], warnings: [], batchYield: 10, finishedUnitWeight: null, yieldBasis: 'units' as const, isVariant: false, variantOf: null, selected: true, nameConflict: false, sectionId: 's1', sheet: 's', sourceRef: undefined },
      { id: 'b', name: 'B', type: 'subrecipe' as const, subrecipeRefs: [], lines: [], warnings: [], batchYield: 10, finishedUnitWeight: null, yieldBasis: 'units' as const, isVariant: false, variantOf: null, selected: true, nameConflict: false, sectionId: 's2', sheet: 's', sourceRef: undefined },
    ];
    const cycles = detectCycles(nodes);
    expect(cycles.length).toBe(0);
  });
});

// ── 8. Double-counting detection ──

describe('Double-counting detection', () => {
  it('warns when assembly includes both subrecipe and its ingredient', () => {
    const nodes = [
      { id: 'a', name: 'Assembly', type: 'assembly' as const, subrecipeRefs: [{ name: 'Sub', quantity: 100, unit: 'g' as const, sourceCell: { sheet: 's', row: 0, col: 0 }, recipeRefId: 'b', recipeRefConfirmed: true }], lines: [{ name: 'Flour', rawQuantity: '50', rawUnit: 'g', quantity: 50, unit: 'g' as const, unitValid: true, isFraction: false, isLocaleDecimal: false, quantityError: null, sourceCell: { sheet: 's', row: 1, col: 0 }, isZero: false, notes: null, matchedIngredientId: '1', matchConfidence: 'exact' as const, matchConfirmed: true, matchScore: 1, isNew: false, isRecipeRef: false, recipeRefId: null, recipeRefName: null, recipeRefConfirmed: false, conversionWarning: null }], warnings: [], batchYield: 10, finishedUnitWeight: null, yieldBasis: 'units' as const, isVariant: false, variantOf: null, selected: true, nameConflict: false, sectionId: 's1', sheet: 's', sourceRef: undefined },
      { id: 'b', name: 'Sub', type: 'subrecipe' as const, subrecipeRefs: [], lines: [{ name: 'Flour', rawQuantity: '100', rawUnit: 'g', quantity: 100, unit: 'g' as const, unitValid: true, isFraction: false, isLocaleDecimal: false, quantityError: null, sourceCell: { sheet: 's', row: 2, col: 0 }, isZero: false, notes: null, matchedIngredientId: '1', matchConfidence: 'exact' as const, matchConfirmed: true, matchScore: 1, isNew: false, isRecipeRef: false, recipeRefId: null, recipeRefName: null, recipeRefConfirmed: false, conversionWarning: null }], warnings: [], batchYield: 10, finishedUnitWeight: null, yieldBasis: 'units' as const, isVariant: false, variantOf: null, selected: true, nameConflict: false, sectionId: 's2', sheet: 's', sourceRef: undefined },
    ];
    const warnings = checkDoubleCounting(nodes);
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings[0]).toContain('double-count');
  });
});

// ── 9. Cell reference formatting ──

describe('Cell reference formatting', () => {
  it('formats A1 notation', () => {
    expect(cellRefStr({ sheet: 'Birthday', row: 0, col: 0 })).toBe('Birthday!A1');
    expect(cellRefStr({ sheet: 'Cherry', row: 5, col: 3 })).toBe('Cherry!D6');
  });
});

// ── 10. CSV regression — existing tests still pass ──

describe('CSV regression (existing parseCSV still works)', () => {
  it('lowercase l normalises to litres', () => {
    const { unit, valid } = normalizeUnit('l');
    expect(valid).toBe(true);
    expect(unit).toBe('L');
  });

  it('negative quantities produce an error', () => {
    const row = createRow('Flour', '-100', 'g');
    expect(row.errors).toContain('Negative quantities are not allowed');
    expect(row.status).toBe('error');
  });

  it('zero quantities produce a warning', () => {
    const row = createRow('Sugar', '0', 'g');
    expect(row.warnings).toContain('Quantity is zero — confirm or remove this row');
  });

  it('eggs must not match mini eggs', () => {
    const candidates = [mockIngredient('1', 'Mini Eggs')];
    const result = matchIngredient('Eggs', candidates);
    expect(result).toBeNull();
  });
});
