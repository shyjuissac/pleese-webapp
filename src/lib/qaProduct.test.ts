import { describe, it, expect } from 'vitest';
import { calculateNutrition, formatNutritionValue } from './nutrition';
import { generateDeclaration, generateAllergenAdvice } from './declaration';
import { assessProductAllergens } from './allergens';
import type {
  Recipe, RecipeIngredient, Ingredient, IngredientNutrition, IngredientAllergen,
} from '../types/database';
import { ALLERGENS } from '../types/database';

// ── QA Verification Product ──
// Recipe: 200g flour + 100g sugar + 50g butter = 350g raw, 300g finished, 50g portions, 6 portions
// All nutrition values are explicit and independently hand-calculated.

const FLOUR_ID = '00000000-0000-0000-0001-000000000001';
const SUGAR_ID = '00000000-0000-0000-0001-000000000002';
const BUTTER_ID = '00000000-0000-0000-0001-000000000003';

const baseIng: Omit<Ingredient, 'id' | 'name' | 'category' | 'price_per_base_unit'> = {
  business_id: '', supplier_id: null, supplier_product_code: null,
  pack_size: 1, pack_unit: 'kg', pack_price: 0, vat_status: 'standard',
  wastage_percentage: 0, base_unit: 'g', label_name: null,
  supplier_product_name: null, sku: null, spec_version: null,
  density: null, unit_weight: null, last_updated: '', notes: null,
  status: 'active', created_at: '', updated_at: '',
};

const ingredients: Ingredient[] = [
  { ...baseIng, id: FLOUR_ID, name: 'QA-V Flour', category: 'Dry Goods', price_per_base_unit: 0.005, label_name: 'QA-V Flour' },
  { ...baseIng, id: SUGAR_ID, name: 'QA-V Sugar', category: 'Dry Goods', price_per_base_unit: 0.008, label_name: 'QA-V Sugar' },
  { ...baseIng, id: BUTTER_ID, name: 'QA-V Butter', category: 'Dairy', price_per_base_unit: 0.012, label_name: 'QA-V Butter' },
];

const recipeIngredients: (RecipeIngredient & { ingredient: Ingredient })[] = [
  { id: 'ri1', recipe_id: '', ingredient_id: FLOUR_ID, quantity: 200, unit: 'g', wastage_percentage: 0, notes: null, created_at: '', ingredient: ingredients[0] },
  { id: 'ri2', recipe_id: '', ingredient_id: SUGAR_ID, quantity: 100, unit: 'g', wastage_percentage: 0, notes: null, created_at: '', ingredient: ingredients[1] },
  { id: 'ri3', recipe_id: '', ingredient_id: BUTTER_ID, quantity: 50, unit: 'g', wastage_percentage: 0, notes: null, created_at: '', ingredient: ingredients[2] },
];

const nutritionData = new Map<string, IngredientNutrition>([
  [FLOUR_ID, {
    id: 'n1', spec_id: 's1', basis: 'as_sold',
    energy_kj: 1450, energy_kcal: 340, fat: 1.5, saturates: 0.3,
    carbohydrate: 72, sugars: 1.2, fibre: 2.5, protein: 10,
    salt: 0.005, sodium: 0.002, density: null, source: 'supplier_declared',
    lab_reference: null, created_at: '', updated_at: '', source_evidence: null,
  }],
  [SUGAR_ID, {
    id: 'n2', spec_id: 's2', basis: 'as_sold',
    energy_kj: 1700, energy_kcal: 400, fat: 0, saturates: 0,
    carbohydrate: 100, sugars: 100, fibre: 0, protein: 0,
    salt: 0.01, sodium: 0.004, density: null, source: 'supplier_declared',
    lab_reference: null, created_at: '', updated_at: '', source_evidence: null,
  }],
  [BUTTER_ID, {
    id: 'n3', spec_id: 's3', basis: 'as_sold',
    energy_kj: 3000, energy_kcal: 720, fat: 82, saturates: 54,
    carbohydrate: 0.5, sugars: 0.5, fibre: 0, protein: 0.5,
    salt: 0.8, sodium: 0.315, density: null, source: 'supplier_declared',
    lab_reference: null, created_at: '', updated_at: '', source_evidence: null,
  }],
]);

// Build complete allergen lists: every ingredient must have data for all 14 allergens
function makeAllergens(specId: string, present: Record<string, string | null>): IngredientAllergen[] {
  return ALLERGENS.map((allergen, i) => ({
    id: `${specId}-a${i}`, spec_id: specId, allergen,
    status: allergen in present ? 'present' : 'reviewed_absent',
    specific_source: present[allergen] ?? null,
    notes: null, created_at: '', ai_status: null, ppm_limit: null,
    source_page: null, source_wording: null, is_cross_contact: false,
  }));
}

const allergenMap = new Map<string, IngredientAllergen[]>([
  [FLOUR_ID, makeAllergens('s1', { cereals_gluten: 'wheat' })],
  [SUGAR_ID, makeAllergens('s2', {})],
  [BUTTER_ID, makeAllergens('s3', { milk: 'milk' })],
]);

const recipe: Recipe = {
  id: '00000000-0000-0000-0005-000000000001',
  business_id: '00000000-0000-0000-0000-000000000002',
  name: 'QA Verification Cake',
  category: 'Cakes',
  batch_yield: 6,
  finished_unit_size: '50g',
  labour_time_minutes: 60,
  labour_rate: 12,
  overhead_percentage: 10,
  wastage_percentage: 0,
  target_margin: 65,
  selling_price: 3.50,
  wholesale_price: null,
  notes: 'QA verification product',
  status: 'draft',
  raw_batch_weight: 350,
  finished_batch_weight: 300,
  moisture_loss_pct: null,
  physical_waste_pct: null,
  finished_unit_weight: 50,
  portion_count: 6,
  product_format: null,
  legal_name: 'QA Verification Cake',
  marketing_name: null,
  product_descriptor: null,
  created_at: '',
  updated_at: '',
};

// ── Independently hand-calculated expected values ──
// yieldFactor = 300/350 = 0.857143
// Per 100g finished = sum(value × grams/100) / 300 × 100
//
// Energy_kj:   (1450×2 + 1700×1 + 3000×0.5) / 300 × 100 = 6100/300 × 100 = 2033.33
// Energy_kcal: (340×2 + 400×1 + 720×0.5) / 300 × 100   = 1440/300 × 100 = 480.00
// Fat:         (1.5×2 + 0×1 + 82×0.5) / 300 × 100       = 44/300 × 100    = 14.667
// Saturates:   (0.3×2 + 0×1 + 54×0.5) / 300 × 100       = 27.6/300 × 100  = 9.20
// Carbs:       (72×2 + 100×1 + 0.5×0.5) / 300 × 100     = 244.25/300 × 100 = 81.417
// Sugars:      (1.2×2 + 100×1 + 0.5×0.5) / 300 × 100    = 102.65/300 × 100 = 34.217
// Fibre:       (2.5×2 + 0×1 + 0×0.5) / 300 × 100        = 5/300 × 100     = 1.667
// Protein:     (10×2 + 0×1 + 0.5×0.5) / 300 × 100       = 20.25/300 × 100 = 6.75
// Salt:        (0.005×2 + 0.01×1 + 0.8×0.5) / 300 × 100 = 0.42/300 × 100  = 0.14
// Sodium:      (0.002×2 + 0.004×1 + 0.315×0.5) / 300 × 100 = 0.1655/300 × 100 = 0.0552

const EXPECTED_PER_100G = {
  energy_kj: 2033.33,
  energy_kcal: 480.0,
  fat: 14.667,
  saturates: 9.20,
  carbohydrate: 81.417,
  sugars: 34.217,
  fibre: 1.667,
  protein: 6.75,
  salt: 0.14,
  sodium: 0.0552,
};

// Per portion = per100g × 50/100 = per100g × 0.5
const EXPECTED_PER_PORTION = {
  energy_kj: 1016.67,
  energy_kcal: 240.0,
  fat: 7.333,
  saturates: 4.60,
  carbohydrate: 40.708,
  sugars: 17.108,
  fibre: 0.833,
  protein: 3.375,
  salt: 0.07,
};

// Per pack (300g) = per100g × 300/100 = per100g × 3
const EXPECTED_PER_PACK = {
  energy_kj: 6100.0,
  energy_kcal: 1440.0,
  fat: 44.0,
  saturates: 27.6,
  carbohydrate: 244.25,
  sugars: 102.65,
  fibre: 5.0,
  protein: 20.25,
  salt: 0.42,
};

const TOLERANCE = 0.02;

describe('QA Verification Cake — nutrition with yield loss', () => {
  const result = calculateNutrition(recipe.id, recipeIngredients, nutritionData, {
    rawBatchWeight: 350,
    finishedBatchWeight: 300,
    finishedUnitWeight: 50,
    portionCount: 6,
    basis: 'as_sold',
  });

  it('should have 100% completeness (all ingredients have nutrition)', () => {
    expect(result.completenessPct).toBe(100);
  });

  it('should have no missing ingredients', () => {
    expect(result.missingIngredients).toHaveLength(0);
  });

  it('should calculate yield factor = 300/350', () => {
    expect(result.yieldFactor).toBeCloseTo(0.8571, 3);
  });

  it('should have finishedWeightGrams = 300', () => {
    expect(result.finishedWeightGrams).toBe(300);
  });

  it('should have totalWeightGrams = 350', () => {
    expect(result.totalWeightGrams).toBe(350);
  });

  // Per 100g — all 10 nutrients
  for (const key of Object.keys(EXPECTED_PER_100G) as (keyof typeof EXPECTED_PER_100G)[]) {
    it(`per-100g ${key} should match hand-calculated value`, () => {
      const actual = result[key as keyof typeof result] as number | null;
      expect(actual).not.toBeNull();
      expect(actual!).toBeCloseTo(EXPECTED_PER_100G[key], TOLERANCE);
    });
  }

  // Per portion — all 9 nutrients
  it('should have perPortion data', () => {
    expect(result.perPortion).not.toBeNull();
  });

  if (result.perPortion) {
    for (const key of Object.keys(EXPECTED_PER_PORTION) as (keyof typeof EXPECTED_PER_PORTION)[]) {
      it(`per-portion ${key} should match hand-calculated value`, () => {
        const actual = result.perPortion![key as keyof typeof result.perPortion] as number | null;
        expect(actual).not.toBeNull();
        expect(actual!).toBeCloseTo(EXPECTED_PER_PORTION[key], TOLERANCE);
      });
    }
    it('per-portion size should be 50g', () => {
      expect(result.perPortion!.portionSize).toBe(50);
    });
  }

  // Per pack — all 9 nutrients
  it('should have perPack data', () => {
    expect(result.perPack).not.toBeNull();
  });

  if (result.perPack) {
    for (const key of Object.keys(EXPECTED_PER_PACK) as (keyof typeof EXPECTED_PER_PACK)[]) {
      it(`per-pack ${key} should match hand-calculated value`, () => {
        const actual = result.perPack![key as keyof typeof result.perPack] as number | null;
        expect(actual).not.toBeNull();
        expect(actual!).toBeCloseTo(EXPECTED_PER_PACK[key], TOLERANCE);
      });
    }
    it('per-pack size should be 300g', () => {
      expect(result.perPack!.portionSize).toBe(300);
    });
  }
});

// ── Declaration verification ──
describe('QA Verification Cake — ingredient declaration', () => {
  const specMap = new Map<string, { spec?: any; compoundItems?: any[]; allergens?: IngredientAllergen[] }>();
  allergenMap.forEach((v, k) => {
    specMap.set(k, { allergens: v });
  });

  const decl = generateDeclaration('QA Verification Cake', recipeIngredients, specMap, {
    rawBatchWeight: 350,
    finishedBatchWeight: 300,
  });

  it('should order ingredients by weight (flour > sugar > butter)', () => {
    expect(decl.lines[0].name).toBe('QA-V Flour');
    expect(decl.lines[1].name).toBe('QA-V Sugar');
    expect(decl.lines[2].name).toBe('QA-V Butter');
  });

  it('should have 3 ingredient lines', () => {
    expect(decl.lines).toHaveLength(3);
  });

  it('should calculate QUID percentages', () => {
    // Flour: 200/350 = 57.1%
    expect(decl.lines[0].quidPercentage).toBeCloseTo(57.1, 0);
    // Sugar: 100/350 = 28.6%
    expect(decl.lines[1].quidPercentage).toBeCloseTo(28.6, 0);
    // Butter: 50/350 = 14.3%
    expect(decl.lines[2].quidPercentage).toBeCloseTo(14.3, 0);
  });

  it('should flag cereals (wheat) and milk as allergens', () => {
    const flourLine = decl.lines.find(l => l.name === 'QA-V Flour');
    expect(flourLine?.allergens).toContain('cereals_gluten');

    const butterLine = decl.lines.find(l => l.name === 'QA-V Butter');
    expect(butterLine?.allergens).toContain('milk');
  });

  it('should bold allergens in HTML', () => {
    expect(decl.html).toContain('<strong>');
    expect(decl.html).toContain('Flour');
  });

  it('should generate allergen advice mentioning cereals and milk', () => {
    const advice = generateAllergenAdvice(decl.lines);
    expect(advice.toLowerCase()).toContain('cereals');
    expect(advice.toLowerCase()).toContain('milk');
  });
});

// ── Allergen assessment verification ──
describe('QA Verification Cake — allergen matrix', () => {
  const assessment = assessProductAllergens(recipeIngredients, allergenMap);

  it('should be complete (no unknowns)', () => {
    expect(assessment.isComplete).toBe(true);
    expect(assessment.unknownCount).toBe(0);
  });

  it('should detect cereals_gluten as present (from flour/wheat)', () => {
    const cereals = assessment.results.find(r => r.allergen === 'cereals_gluten');
    expect(cereals?.status).toBe('present');
    expect(cereals?.specificSource).toBe('wheat');
  });

  it('should detect milk as present (from butter)', () => {
    const milk = assessment.results.find(r => r.allergen === 'milk');
    expect(milk?.status).toBe('present');
  });

  it('should have eggs as reviewed_absent', () => {
    const eggs = assessment.results.find(r => r.allergen === 'eggs');
    expect(eggs?.status).toBe('reviewed_absent');
  });

  it('should have 2 present allergens', () => {
    expect(assessment.presentCount).toBe(2);
  });
});

// ── NaN guard verification ──
describe('NaN guards — missing finished unit weight', () => {
  const resultNoUnitWeight = calculateNutrition(recipe.id, recipeIngredients, nutritionData, {
    rawBatchWeight: 350,
    finishedBatchWeight: 300,
    finishedUnitWeight: null,
    portionCount: 6,
    basis: 'as_sold',
  });

  it('perPortion should be null when finishedUnitWeight is missing', () => {
    expect(resultNoUnitWeight.perPortion).toBeNull();
  });

  it('perPack should be null when finishedUnitWeight is missing', () => {
    expect(resultNoUnitWeight.perPack).toBeNull();
  });

  it('per-100g values should still be calculated', () => {
    expect(resultNoUnitWeight.energy_kj).not.toBeNull();
    expect(resultNoUnitWeight.fat).not.toBeNull();
  });

  it('formatNutritionValue should return — for undefined', () => {
    expect(formatNutritionValue(undefined, 'fat')).toBe('—');
  });

  it('formatNutritionValue should return — for NaN', () => {
    expect(formatNutritionValue(NaN, 'fat')).toBe('—');
  });

  it('formatNutritionValue should return — for null', () => {
    expect(formatNutritionValue(null, 'fat')).toBe('—');
  });

  it('formatNutritionValue should return — for Infinity', () => {
    expect(formatNutritionValue(Infinity, 'fat')).toBe('—');
  });
});
