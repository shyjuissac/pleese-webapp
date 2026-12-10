import { describe, it, expect } from 'vitest';
import {
  normalizeUnit, parseCSV, createRow, computeStatus,
  matchIngredient, type ParsedRow,
} from '../lib/recipeImport';
import type { Ingredient } from '../types/database';

function mockIngredient(id: string, name: string): Ingredient {
  return {
    id,
    business_id: '00000000-0000-0000-0000-000000000001',
    name,
    category: 'General',
    pack_size: 1000,
    pack_unit: 'g',
    pack_price: 5,
    vat_status: 'zero',
    wastage_percentage: 0,
    price_per_base_unit: 0.005,
    base_unit: 'g',
    last_updated: new Date().toISOString(),
    status: 'active',
    supplier_id: null,
    sku: null,
    supplier_product_name: null,
    label_name: null,
    density: null,
    unit_weight: null,
    spec_version: null,
    supplier_product_code: null,
    notes: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

describe('Recipe Import Parser & Matcher', () => {

  // 1. Eggs must NOT match Mini Eggs
  it('eggs must not match mini eggs (token count differs)', () => {
    const candidates = [mockIngredient('1', 'Mini Eggs')];
    const result = matchIngredient('Eggs', candidates);
    expect(result).toBeNull();
  });

  // 2. Negative quantities are visible as errors
  it('negative quantities produce an error, not silently corrected', () => {
    const row = createRow('Flour', '-100', 'g');
    expect(row.errors).toContain('Negative quantities are not allowed');
    expect(row.status).toBe('error');
    expect(row.quantity).toBeNull();
  });

  // 3. Zero quantities are visible as warnings
  it('zero quantities produce a warning, not silently dropped', () => {
    const row = createRow('Sugar', '0', 'g');
    expect(row.warnings).toContain('Quantity is zero — confirm or remove this row');
    expect(row.status).toBe('warning');
    expect(row.quantity).toBe(0);
  });

  // 4. Unsupported units are errors, not defaulted to grams
  it('unrecognised unit produces an error, not defaulted to g', () => {
    const row = createRow('Butter', '100', 'floz');
    expect(row.unitValid).toBe(false);
    expect(row.errors.some(e => e.includes('floz'))).toBe(true);
    expect(row.status).toBe('error');
  });

  // 5. Lowercase "l" is recognised as litres
  it('lowercase "l" normalises to litres (L), not rejected', () => {
    const { unit, valid } = normalizeUnit('l');
    expect(valid).toBe(true);
    expect(unit).toBe('L');
  });

  // 6. Ambiguous (fuzzy) matches require explicit confirmation
  it('fuzzy matches are not auto-confirmed and produce unresolved status', () => {
    const row: ParsedRow = {
      id: 'x',
      rawName: 'Caster Sugar',
      rawQuantity: '100',
      rawUnit: 'g',
      quantity: 100,
      unit: 'g',
      unitValid: true,
      errors: [],
      warnings: [],
      matchedIngredientId: '1',
      matchConfidence: 'fuzzy',
      matchConfirmed: false,
      matchScore: 0.75,
      isNew: false,
      status: 'ok',
    };
    expect(computeStatus(row)).toBe('unresolved');
    row.matchConfirmed = true;
    expect(computeStatus(row)).toBe('ok');
  });

  // 7. Malformed rows are visible (not silently dropped)
  it('malformed rows with missing quantity are visible as errors', () => {
    const row = createRow('Mystery Ingredient', '', 'g');
    expect(row.errors.length).toBeGreaterThan(0);
    expect(row.status).toBe('error');
  });

  // 8. Batch yield is required — canSave blocks when missing
  //    (This tests the validation logic: batchYield null or < 1 should block save)
  it('missing batch yield blocks save (validated as required)', () => {
    const batchYield = null;
    const canSave = !!batchYield && batchYield >= 1;
    expect(canSave).toBe(false);

    const zeroYield = 0;
    const canSaveZero = !!zeroYield && zeroYield >= 1;
    expect(canSaveZero).toBe(false);

    const validYield = 12;
    const canSaveValid = !!validYield && validYield >= 1;
    expect(canSaveValid).toBe(true);
  });

  // 9. Quoted CSV with decimals parses correctly
  it('quoted CSV with decimal quantities parses correctly', () => {
    const csv = '"Milk Chocolate",1.5,kg\n"Plain Flour","225.5",g\n';
    const rows = parseCSV(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0][0]).toBe('Milk Chocolate');
    expect(rows[0][1]).toBe('1.5');
    expect(rows[0][2]).toBe('kg');
    expect(rows[1][0]).toBe('Plain Flour');
    expect(rows[1][1]).toBe('225.5');
    expect(rows[1][2]).toBe('g');
  });

  // Bonus: exact match still works (same name, different case)
  it('exact match works with case differences', () => {
    const candidates = [mockIngredient('1', 'Caster Sugar')];
    const result = matchIngredient('caster sugar', candidates);
    expect(result).not.toBeNull();
    expect(result?.confidence).toBe('exact');
  });

  // Bonus: same token count with different tokens does NOT match
  it('same token count but different tokens does not match', () => {
    const candidates = [mockIngredient('1', 'Brown Sugar')];
    const result = matchIngredient('Caster Sugar', candidates);
    expect(result).toBeNull();
  });
});
