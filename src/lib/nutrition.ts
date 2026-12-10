import type { Ingredient, RecipeIngredient, IngredientNutrition } from '../types/database';
import { convertToBaseUnit } from './calculations';

export interface NutritionResult {
  // Per 100g of finished product
  energy_kj: number | null;
  energy_kcal: number | null;
  fat: number | null;
  saturates: number | null;
  carbohydrate: number | null;
  sugars: number | null;
  fibre: number | null;
  protein: number | null;
  salt: number | null;
  sodium: number | null;
  // Metadata
  yieldFactor: number | null;
  totalWeightGrams: number;
  finishedWeightGrams: number | null;
  completenessPct: number;
  warnings: string[];
  missingIngredients: string[];
  perPortion: PerPortionData | null;
  perPack: PerPortionData | null;
  source: 'recipe_calculated';
  basis: 'as_sold' | 'as_prepared';
}

export interface PerPortionData {
  energy_kj: number | null;
  energy_kcal: number | null;
  fat: number | null;
  saturates: number | null;
  carbohydrate: number | null;
  sugars: number | null;
  fibre: number | null;
  protein: number | null;
  salt: number | null;
  portionSize: number;
}

interface IngredientNutritionMap {
  nutrition: IngredientNutrition | null;
  weightGrams: number;
  ingredientName: string;
  ingredientId: string;
}

// Sodium to salt conversion: salt = sodium * 2.54
const SODIUM_TO_SALT = 2.54;

export function calculateNutrition(
  _recipeId: string,
  recipeIngredients: (RecipeIngredient & { ingredient: Ingredient })[],
  nutritionData: Map<string, IngredientNutrition>,
  options: {
    rawBatchWeight?: number | null;
    finishedBatchWeight?: number | null;
    finishedUnitWeight?: number | null;
    portionCount?: number | null;
    basis?: 'as_sold' | 'as_prepared';
  } = {}
): NutritionResult {
  const warnings: string[] = [];
  const missingIngredients: string[] = [];
  const basis = options.basis || 'as_sold';

  // Collect ingredient nutrition weighted by quantity
  const ingredientMaps: IngredientNutritionMap[] = [];
  let totalWeightGrams = 0;

  for (const ri of recipeIngredients) {
    const weightGrams = convertToBaseUnit(ri.quantity, ri.unit, 'g');
    if (weightGrams <= 0) continue;

    const nutrition = nutritionData.get(ri.ingredient.id) || null;
    ingredientMaps.push({
      nutrition,
      weightGrams,
      ingredientName: ri.ingredient.label_name || ri.ingredient.name,
      ingredientId: ri.ingredient.id,
    });
    totalWeightGrams += weightGrams;
  }

  if (totalWeightGrams === 0) {
    return {
      energy_kj: null, energy_kcal: null, fat: null, saturates: null,
      carbohydrate: null, sugars: null, fibre: null, protein: null,
      salt: null, sodium: null,
      yieldFactor: null, totalWeightGrams: 0, finishedWeightGrams: null,
      completenessPct: 0, warnings: ['No ingredients with weight data available.'],
      missingIngredients: [], perPortion: null, perPack: null,
      source: 'recipe_calculated', basis,
    };
  }

  // Calculate yield factor
  // If we have raw and finished batch weights, yield = finished / raw
  // This is used to convert per-100g-raw to per-100g-finished
  let yieldFactor: number | null = null;
  let finishedWeightGrams: number | null = null;

  if (options.rawBatchWeight && options.finishedBatchWeight && options.rawBatchWeight > 0) {
    yieldFactor = options.finishedBatchWeight / options.rawBatchWeight;
    finishedWeightGrams = options.finishedBatchWeight;
  } else if (options.finishedBatchWeight && totalWeightGrams > 0) {
    // If only finished weight given, assume raw = total of ingredients
    yieldFactor = options.finishedBatchWeight / totalWeightGrams;
    finishedWeightGrams = options.finishedBatchWeight;
  }

  // Sum nutrients across all ingredients (weighted by grams)
  // Each value is (ingredient_value_per_100g * weightGrams / 100)
  const sums = {
    energy_kj: 0, energy_kcal: 0, fat: 0, saturates: 0,
    carbohydrate: 0, sugars: 0, fibre: 0, protein: 0, salt: 0, sodium: 0,
  };
  const hasValue = {
    energy_kj: false, energy_kcal: false, fat: false, saturates: false,
    carbohydrate: false, sugars: false, fibre: false, protein: false, salt: false, sodium: false,
  };
  const allFields: (keyof typeof sums)[] = ['energy_kj', 'energy_kcal', 'fat', 'saturates', 'carbohydrate', 'sugars', 'fibre', 'protein', 'salt', 'sodium'];

  let ingredientsWithNutrition = 0;

  for (const map of ingredientMaps) {
    if (!map.nutrition) {
      missingIngredients.push(map.ingredientName);
      continue;
    }
    ingredientsWithNutrition++;
    const n = map.nutrition;
    const factor = map.weightGrams / 100;

    for (const field of allFields) {
      const val = n[field];
      if (val !== null && val !== undefined && !isNaN(val) && isFinite(val)) {
        sums[field] += val * factor;
        hasValue[field] = true;
      }
    }
  }

  if (ingredientsWithNutrition === 0) {
    warnings.push('No ingredients have nutrition data. Cannot calculate nutrition values.');
    missingIngredients.length = 0;
    ingredientMaps.forEach(m => missingIngredients.push(m.ingredientName));
  }

  // If any ingredient is missing nutrition, no nutrient can be considered fully known
  // because the missing ingredient may contribute values we can't see.
  const hasMissingData = missingIngredients.length > 0;

  // Convert raw batch totals to per-100g-finished
  // Total nutrients are for the raw batch.
  // Per 100g raw = sums / totalWeightGrams * 100
  // Per 100g finished = sums / finishedWeightGrams * 100 (if yield known)
  // OR: per 100g finished = (sums / totalWeightGrams * 100) / yieldFactor (if yieldFactor known)

  const denomWeight = finishedWeightGrams ?? totalWeightGrams;

  function per100(val: number): number {
    return (val / denomWeight) * 100;
  }

  // Build result - null where no data or incomplete data, never zero
  // If any ingredient is missing nutrition, all nutrient values are incomplete
  // because the missing ingredient could contribute unknown amounts.
  const fieldKnown = (field: keyof typeof hasValue) => hasValue[field] && !hasMissingData && isFinite(sums[field]);
  const result: NutritionResult = {
    energy_kj: fieldKnown('energy_kj') ? per100(sums.energy_kj) : null,
    energy_kcal: fieldKnown('energy_kcal') ? per100(sums.energy_kcal) : null,
    fat: fieldKnown('fat') ? per100(sums.fat) : null,
    saturates: fieldKnown('saturates') ? per100(sums.saturates) : null,
    carbohydrate: fieldKnown('carbohydrate') ? per100(sums.carbohydrate) : null,
    sugars: fieldKnown('sugars') ? per100(sums.sugars) : null,
    fibre: fieldKnown('fibre') ? per100(sums.fibre) : null,
    protein: fieldKnown('protein') ? per100(sums.protein) : null,
    salt: fieldKnown('salt') ? per100(sums.salt) : null,
    sodium: fieldKnown('sodium') ? per100(sums.sodium) : null,
    yieldFactor,
    totalWeightGrams,
    finishedWeightGrams,
    completenessPct: 0,
    warnings,
    missingIngredients,
    perPortion: null,
    perPack: null,
    source: 'recipe_calculated',
    basis,
  };

  // If salt is null but sodium is available, derive salt from sodium
  if (result.salt === null && result.sodium !== null) {
    result.salt = result.sodium * SODIUM_TO_SALT;
  }
  // If sodium is null but salt is available, derive sodium from salt
  if (result.sodium === null && result.salt !== null) {
    result.sodium = result.salt / SODIUM_TO_SALT;
  }

  // Completeness: 100% only when ALL ingredients have nutrition AND all mandatory fields are present.
  // If any ingredient is missing nutrition data, completeness is 0 — partial data is not complete.
  const mandatoryFields: (keyof NutritionResult)[] = ['energy_kj', 'energy_kcal', 'fat', 'saturates', 'carbohydrate', 'sugars', 'protein', 'salt'];
  if (hasMissingData) {
    result.completenessPct = 0;
  } else {
    const filledCount = mandatoryFields.filter(f => result[f] !== null).length;
    result.completenessPct = (filledCount / mandatoryFields.length) * 100;
  }

  if (missingIngredients.length > 0) {
    warnings.push(`${missingIngredients.length} ingredient(s) missing nutrition data: ${missingIngredients.slice(0, 5).join(', ')}${missingIngredients.length > 5 ? '…' : ''}`);
  }

  if (result.completenessPct < 100) {
    const missing = mandatoryFields.filter(f => result[f] === null);
    warnings.push(`Missing mandatory nutrient(s): ${missing.join(', ')}. These remain unknown — not zero.`);
  }

  // Per portion calculation
  if (options.finishedUnitWeight && options.finishedUnitWeight > 0) {
    const portionSize = options.finishedUnitWeight;
    const portionFactor = portionSize / 100; // per 100g → per portion
    result.perPortion = {
      energy_kj: result.energy_kj !== null ? result.energy_kj * portionFactor : null,
      energy_kcal: result.energy_kcal !== null ? result.energy_kcal * portionFactor : null,
      fat: result.fat !== null ? result.fat * portionFactor : null,
      saturates: result.saturates !== null ? result.saturates * portionFactor : null,
      carbohydrate: result.carbohydrate !== null ? result.carbohydrate * portionFactor : null,
      sugars: result.sugars !== null ? result.sugars * portionFactor : null,
      fibre: result.fibre !== null ? result.fibre * portionFactor : null,
      protein: result.protein !== null ? result.protein * portionFactor : null,
      salt: result.salt !== null ? result.salt * portionFactor : null,
      portionSize,
    };
  }

  // Per pack calculation: total pack weight = finished_unit_weight * batch_yield
  // (one pack contains batch_yield units)
  if (options.finishedUnitWeight && options.finishedUnitWeight > 0) {
    const yieldCount = options.portionCount && options.portionCount > 0 ? options.portionCount : null;
    const packSize = yieldCount ? options.finishedUnitWeight * yieldCount : options.finishedUnitWeight;
    const packFactor = packSize / 100;
    result.perPack = {
      energy_kj: result.energy_kj !== null ? result.energy_kj * packFactor : null,
      energy_kcal: result.energy_kcal !== null ? result.energy_kcal * packFactor : null,
      fat: result.fat !== null ? result.fat * packFactor : null,
      saturates: result.saturates !== null ? result.saturates * packFactor : null,
      carbohydrate: result.carbohydrate !== null ? result.carbohydrate * packFactor : null,
      sugars: result.sugars !== null ? result.sugars * packFactor : null,
      fibre: result.fibre !== null ? result.fibre * packFactor : null,
      protein: result.protein !== null ? result.protein * packFactor : null,
      salt: result.salt !== null ? result.salt * packFactor : null,
      portionSize: packSize,
    };
  }

  // Warn about moisture loss impact
  if (yieldFactor !== null && yieldFactor < 0.95) {
    warnings.push(`Yield factor ${(yieldFactor * 100).toFixed(1)}% — moisture loss significantly affects nutrition density. Values are per 100g finished product.`);
  }

  return result;
}

// Round nutrition values for display per EU regulations
export function roundNutritionValue(value: number | null | undefined, nutrient: string): number | null {
  if (value === null || value === undefined || !isFinite(value)) return null;
  switch (nutrient) {
    case 'energy_kj':
      return Math.round(value / 1) * 1;
    case 'energy_kcal':
      return Math.round(value);
    case 'fat':
    case 'saturates':
    case 'carbohydrate':
    case 'sugars':
    case 'protein':
      return value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
    case 'fibre':
      return Math.round(value * 10) / 10;
    case 'salt':
    case 'sodium':
      return value < 1 ? Math.round(value * 100) / 100 : Math.round(value * 10) / 10;
    default:
      return Math.round(value * 10) / 10;
  }
}

export function formatNutritionValue(value: number | null | undefined, nutrient: string): string {
  const rounded = roundNutritionValue(value, nutrient);
  if (rounded === null || !isFinite(rounded)) return '—';
  return rounded.toFixed(rounded < 10 && (nutrient !== 'energy_kj' && nutrient !== 'energy_kcal') ? 1 : 0);
}
