/**
 * Deterministic nutrition test with independently calculated expected outputs.
 *
 * Run: npx vitest run src/lib/nutrition.test.ts
 */
import { describe, it, expect } from 'vitest';
import { calculateNutrition } from './nutrition';
import type { Ingredient, RecipeIngredient, IngredientNutrition } from '../types/database';

function mkIng(id: string, name: string): Ingredient {
  return {
    id, business_id: 'biz', supplier_id: null, name, category: 'Test',
    supplier_product_code: null, pack_size: 1000, pack_unit: 'g', pack_price: 10,
    vat_status: 'standard', wastage_percentage: 0, price_per_base_unit: 0.01,
    base_unit: 'g', label_name: name, supplier_product_name: null, sku: null,
    spec_version: null, density: null, unit_weight: null,
    last_updated: '', notes: null, status: 'active', created_at: '', updated_at: '',
  };
}

function mkRI(ing: Ingredient, quantity: number, unit: any): RecipeIngredient & { ingredient: Ingredient } {
  return {
    id: 'ri-' + ing.id, recipe_id: 'r1', ingredient_id: ing.id, quantity, unit,
    wastage_percentage: 0, notes: null, created_at: '', ingredient: ing,
  };
}

function mkNut(specId: string, vals: Partial<IngredientNutrition>): IngredientNutrition {
  return {
    id: 'n-' + specId, spec_id: specId, basis: 'as_sold',
    energy_kj: null, energy_kcal: null, fat: null, saturates: null,
    carbohydrate: null, sugars: null, fibre: null, protein: null,
    salt: null, sodium: null, density: null, source: null,
    lab_reference: null, source_evidence: null, created_at: '', updated_at: '',
    ...vals,
  };
}

describe('calculateNutrition — deterministic per-100g and per-portion', () => {
  // Recipe: 200g flour + 100g sugar + 50g butter = 350g raw
  // Finished batch weight: 300g (moisture loss: 300/350 = 85.714%)
  // Finished unit weight: 50g per portion → 6 portions
  //
  // Flour per 100g: 1450kJ, 344kcal, 1.0g fat, 0.3g saturates, 73g carbs, 1g sugars, 3.4g fibre, 12g protein, 0.01g salt
  // Sugar per 100g: 1700kJ, 400kcal, 0g fat, 0g saturates, 100g carbs, 100g sugars, 0g fibre, 0g protein, 0g salt
  // Butter per 100g: 3020kJ, 717kcal, 81g fat, 53g saturates, 0.1g carbs, 0.1g sugars, 0g fibre, 0.9g protein, 1.4g salt
  //
  // Weighted sums (value_per_100g * grams / 100):
  //   energy_kj = 1450*2 + 1700*1 + 3020*0.5 = 2900 + 1700 + 1510 = 6110 kJ
  //   energy_kcal = 344*2 + 400*1 + 717*0.5 = 688 + 400 + 358.5 = 1446.5 kcal
  //   fat = 1.0*2 + 0*1 + 81*0.5 = 2 + 0 + 40.5 = 42.5 g
  //   saturates = 0.3*2 + 0*1 + 53*0.5 = 0.6 + 0 + 26.5 = 27.1 g
  //   carbohydrate = 73*2 + 100*1 + 0.1*0.5 = 146 + 100 + 0.05 = 246.05 g
  //   sugars = 1*2 + 100*1 + 0.1*0.5 = 2 + 100 + 0.05 = 102.05 g
  //   fibre = 3.4*2 + 0*1 + 0*0.5 = 6.8 g
  //   protein = 12*2 + 0*1 + 0.9*0.5 = 24 + 0 + 0.45 = 24.45 g
  //   salt = 0.01*2 + 0*1 + 1.4*0.5 = 0.02 + 0 + 0.7 = 0.72 g
  //
  // Per 100g finished = sum / finishedWeight * 100 = sum / 300 * 100
  //   energy_kj = 6110 / 300 * 100 = 2036.667 kJ
  //   energy_kcal = 1446.5 / 300 * 100 = 482.167 kcal
  //   fat = 42.5 / 300 * 100 = 14.167 g
  //   saturates = 27.1 / 300 * 100 = 9.033 g
  //   carbohydrate = 246.05 / 300 * 100 = 82.017 g
  //   sugars = 102.05 / 300 * 100 = 34.017 g
  //   fibre = 6.8 / 300 * 100 = 2.267 g
  //   protein = 24.45 / 300 * 100 = 8.15 g
  //   salt = 0.72 / 300 * 100 = 0.24 g
  //   sodium = 0.24 / 2.54 = 0.0945 g
  //
  // Per portion (50g): per100 * 0.5
  //   energy_kj = 2036.667 * 0.5 = 1018.33 kJ
  //   energy_kcal = 482.167 * 0.5 = 241.08 kcal
  //   fat = 14.167 * 0.5 = 7.083 g
  //   salt = 0.24 * 0.5 = 0.12 g
  //
  // Per pack (6 * 50 = 300g): per100 * 3.0
  //   energy_kj = 2036.667 * 3 = 6110 kJ
  //   fat = 14.167 * 3 = 42.5 g

  const flour = mkIng('ing-flour', 'Plain Flour');
  const sugar = mkIng('ing-sugar', 'Caster Sugar');
  const butter = mkIng('ing-butter', 'Unsalted Butter');

  const recipeIngredients = [
    mkRI(flour, 200, 'g'),
    mkRI(sugar, 100, 'g'),
    mkRI(butter, 50, 'g'),
  ];

  const nutritionData = new Map<string, IngredientNutrition>();
  nutritionData.set('ing-flour', mkNut('spec-flour', {
    energy_kj: 1450, energy_kcal: 344, fat: 1.0, saturates: 0.3,
    carbohydrate: 73, sugars: 1, fibre: 3.4, protein: 12, salt: 0.01, sodium: 0.00394,
  }));
  nutritionData.set('ing-sugar', mkNut('spec-sugar', {
    energy_kj: 1700, energy_kcal: 400, fat: 0, saturates: 0,
    carbohydrate: 100, sugars: 100, fibre: 0, protein: 0, salt: 0, sodium: 0,
  }));
  nutritionData.set('ing-butter', mkNut('spec-butter', {
    energy_kj: 3020, energy_kcal: 717, fat: 81, saturates: 53,
    carbohydrate: 0.1, sugars: 0.1, fibre: 0, protein: 0.9, salt: 1.4, sodium: 0.55118,
  }));

  const result = calculateNutrition('r1', recipeIngredients, nutritionData, {
    rawBatchWeight: 350,
    finishedBatchWeight: 300,
    finishedUnitWeight: 50,
    portionCount: 6,
  });

  it('per-100g energy_kj = 6110/300*100', () => {
    expect(result.energy_kj).toBeCloseTo(6110 / 300 * 100, 1);
  });
  it('per-100g energy_kcal = 1446.5/300*100', () => {
    expect(result.energy_kcal).toBeCloseTo(1446.5 / 300 * 100, 1);
  });
  it('per-100g fat = 42.5/300*100', () => {
    expect(result.fat).toBeCloseTo(42.5 / 300 * 100, 1);
  });
  it('per-100g saturates = 27.1/300*100', () => {
    expect(result.saturates).toBeCloseTo(27.1 / 300 * 100, 1);
  });
  it('per-100g carbohydrate = 246.05/300*100', () => {
    expect(result.carbohydrate).toBeCloseTo(246.05 / 300 * 100, 1);
  });
  it('per-100g sugars = 102.05/300*100', () => {
    expect(result.sugars).toBeCloseTo(102.05 / 300 * 100, 1);
  });
  it('per-100g fibre = 6.8/300*100', () => {
    expect(result.fibre).toBeCloseTo(6.8 / 300 * 100, 1);
  });
  it('per-100g protein = 24.45/300*100', () => {
    expect(result.protein).toBeCloseTo(24.45 / 300 * 100, 1);
  });
  it('per-100g salt = 0.72/300*100', () => {
    expect(result.salt).toBeCloseTo(0.72 / 300 * 100, 2);
  });
  it('per-100g sodium derived from salt = salt/2.54', () => {
    expect(result.sodium).toBeCloseTo((0.72 / 300 * 100) / 2.54, 4);
  });

  it('per-portion (50g) energy_kj = per100 * 0.5', () => {
    expect(result.perPortion).not.toBeNull();
    expect(result.perPortion!.energy_kj).toBeCloseTo((6110 / 300 * 100) * 0.5, 1);
  });
  it('per-portion (50g) fat = per100 * 0.5', () => {
    expect(result.perPortion!.fat).toBeCloseTo((42.5 / 300 * 100) * 0.5, 1);
  });
  it('per-portion (50g) salt = per100 * 0.5', () => {
    expect(result.perPortion!.salt).toBeCloseTo((0.72 / 300 * 100) * 0.5, 3);
  });

  it('per-pack (300g) energy_kj = per100 * 3', () => {
    expect(result.perPack).not.toBeNull();
    expect(result.perPack!.energy_kj).toBeCloseTo((6110 / 300 * 100) * 3, 0);
  });
  it('per-pack (300g) fat = per100 * 3', () => {
    expect(result.perPack!.fat).toBeCloseTo((42.5 / 300 * 100) * 3, 1);
  });

  it('yield factor = 300/350', () => {
    expect(result.yieldFactor).toBeCloseTo(300 / 350, 4);
  });
  it('completeness = 100% (all ingredients have nutrition, all mandatory fields present)', () => {
    expect(result.completenessPct).toBe(100);
  });
  it('no missing ingredients', () => {
    expect(result.missingIngredients).toHaveLength(0);
  });
});

describe('calculateNutrition — missing data blocks all values', () => {
  // Same recipe but sugar has no nutrition data
  const flour = mkIng('ing-flour', 'Plain Flour');
  const sugar = mkIng('ing-sugar', 'Caster Sugar');
  const butter = mkIng('ing-butter', 'Unsalted Butter');

  const recipeIngredients = [
    mkRI(flour, 200, 'g'),
    mkRI(sugar, 100, 'g'),
    mkRI(butter, 50, 'g'),
  ];

  const nutritionData = new Map<string, IngredientNutrition>();
  nutritionData.set('ing-flour', mkNut('spec-flour', {
    energy_kj: 1450, energy_kcal: 344, fat: 1.0, saturates: 0.3,
    carbohydrate: 73, sugars: 1, fibre: 3.4, protein: 12, salt: 0.01, sodium: 0.00394,
  }));
  // sugar: NO nutrition entry
  nutritionData.set('ing-butter', mkNut('spec-butter', {
    energy_kj: 3020, energy_kcal: 717, fat: 81, saturates: 53,
    carbohydrate: 0.1, sugars: 0.1, fibre: 0, protein: 0.9, salt: 1.4, sodium: 0.55118,
  }));

  const result = calculateNutrition('r1', recipeIngredients, nutritionData, {
    rawBatchWeight: 350,
    finishedBatchWeight: 300,
    finishedUnitWeight: 50,
    portionCount: 6,
  });

  it('all nutrient values are null (not zero)', () => {
    expect(result.energy_kj).toBeNull();
    expect(result.energy_kcal).toBeNull();
    expect(result.fat).toBeNull();
    expect(result.salt).toBeNull();
    expect(result.protein).toBeNull();
  });
  it('completeness = 0%', () => {
    expect(result.completenessPct).toBe(0);
  });
  it('missing ingredients includes Caster Sugar', () => {
    expect(result.missingIngredients).toContain('Caster Sugar');
  });
  it('per-portion values are null', () => {
    expect(result.perPortion).not.toBeNull();
    expect(result.perPortion!.energy_kj).toBeNull();
    expect(result.perPortion!.fat).toBeNull();
  });
});

describe('calculateNutrition — no yield loss (raw = finished)', () => {
  // 100g flour + 100g sugar = 200g raw, 200g finished (no moisture loss)
  // Flour: 1450kJ, 344kcal per 100g
  // Sugar: 1700kJ, 400kcal per 100g
  // Sums: energy_kj = 1450*1 + 1700*1 = 3150
  // Per 100g = 3150/200*100 = 1575 kJ

  const flour = mkIng('ing-flour', 'Flour');
  const sugar = mkIng('ing-sugar', 'Sugar');

  const recipeIngredients = [
    mkRI(flour, 100, 'g'),
    mkRI(sugar, 100, 'g'),
  ];

  const nutritionData = new Map<string, IngredientNutrition>();
  nutritionData.set('ing-flour', mkNut('spec-flour', {
    energy_kj: 1450, energy_kcal: 344, fat: 1, saturates: 0.3,
    carbohydrate: 73, sugars: 1, fibre: 3.4, protein: 12, salt: 0.01, sodium: 0.004,
  }));
  nutritionData.set('ing-sugar', mkNut('spec-sugar', {
    energy_kj: 1700, energy_kcal: 400, fat: 0, saturates: 0,
    carbohydrate: 100, sugars: 100, fibre: 0, protein: 0, salt: 0, sodium: 0,
  }));

  const result = calculateNutrition('r1', recipeIngredients, nutritionData, {
    rawBatchWeight: 200,
    finishedBatchWeight: 200,
    finishedUnitWeight: 100,
    portionCount: 2,
  });

  it('per-100g energy_kj = 3150/200*100 = 1575', () => {
    expect(result.energy_kj).toBeCloseTo(1575, 1);
  });
  it('per-100g energy_kcal = 744/200*100 = 372', () => {
    expect(result.energy_kcal).toBeCloseTo(744 / 200 * 100, 1);
  });
  it('yield factor = 1.0 (no loss)', () => {
    expect(result.yieldFactor).toBe(1.0);
  });
  it('per-portion (100g) = per-100g (factor = 1)', () => {
    expect(result.perPortion!.energy_kj).toBeCloseTo(1575, 1);
  });
  it('per-pack (200g) = per-100g * 2', () => {
    expect(result.perPack!.energy_kj).toBeCloseTo(3150, 1);
  });
});

describe('calculateNutrition — kg unit conversion', () => {
  // 1kg flour = 1000g
  // Flour: 1450kJ per 100g → sum = 1450 * 10 = 14500
  // Per 100g (no yield loss, 1000g total) = 14500/1000*100 = 1450 kJ

  const flour = mkIng('ing-flour', 'Flour');
  const recipeIngredients = [mkRI(flour, 1, 'kg')];

  const nutritionData = new Map<string, IngredientNutrition>();
  nutritionData.set('ing-flour', mkNut('spec-flour', {
    energy_kj: 1450, energy_kcal: 344, fat: 1, saturates: 0.3,
    carbohydrate: 73, sugars: 1, fibre: 3.4, protein: 12, salt: 0.01, sodium: 0.004,
  }));

  const result = calculateNutrition('r1', recipeIngredients, nutritionData, {
    finishedUnitWeight: 100,
    portionCount: 10,
  });

  it('1kg flour → 1000g → per-100g = 1450 kJ (same as ingredient spec)', () => {
    expect(result.energy_kj).toBeCloseTo(1450, 1);
  });
  it('total weight grams = 1000', () => {
    expect(result.totalWeightGrams).toBe(1000);
  });
});
