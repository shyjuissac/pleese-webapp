import type { PackUnit, Ingredient, RecipeIngredient, RecipePackaging, Packaging, Recipe } from '../types/database';

// Convert pack unit to base unit label
export function getBaseUnit(packUnit: PackUnit): string {
  if (packUnit === 'kg') return 'g';
  if (packUnit === 'L') return 'ml';
  return packUnit;
}

// Multiplier to convert pack unit to base unit
export function packUnitMultiplier(packUnit: PackUnit): number {
  if (packUnit === 'kg') return 1000;
  if (packUnit === 'L') return 1000;
  return 1;
}

// Calculate price per base unit from ingredient data
export function calcPricePerBaseUnit(ingredient: {
  pack_price: number;
  pack_size: number;
  pack_unit: PackUnit;
  wastage_percentage: number;
}): number {
  const { pack_price, pack_size, pack_unit, wastage_percentage } = ingredient;
  if (!pack_size || pack_size <= 0) return 0;
  const packSizeInBaseUnits = pack_size * packUnitMultiplier(pack_unit);
  const rawPricePerBase = pack_price / packSizeInBaseUnits;
  const wasteFactor = 1 - wastage_percentage / 100;
  if (wasteFactor <= 0) return 0;
  return rawPricePerBase / wasteFactor;
}

// Convert recipe usage quantity to ingredient's base unit
export function convertToBaseUnit(quantity: number, fromUnit: PackUnit, toBaseUnit: string): number {
  if (fromUnit === 'kg' && toBaseUnit === 'g') return quantity * 1000;
  if (fromUnit === 'g' && toBaseUnit === 'g') return quantity;
  if (fromUnit === 'L' && toBaseUnit === 'ml') return quantity * 1000;
  if (fromUnit === 'ml' && toBaseUnit === 'ml') return quantity;
  // same unit
  return quantity;
}

// Calculate cost of a single recipe ingredient line
export function calcIngredientLineCost(
  ri: RecipeIngredient & { ingredient: Ingredient }
): number {
  const { quantity, unit, ingredient } = ri;
  if (!ingredient || quantity <= 0) return 0;
  const pricePerBase = ingredient.price_per_base_unit;
  const baseUnit = ingredient.base_unit;
  const quantityInBase = convertToBaseUnit(quantity, unit, baseUnit);
  return quantityInBase * pricePerBase;
}

// Calculate cost of a single packaging line
export function calcPackagingLineCost(
  rp: RecipePackaging & { packaging: Packaging }
): number {
  const { quantity, packaging } = rp;
  if (!packaging || quantity <= 0) return 0;
  return quantity * packaging.cost_per_item;
}

export interface RecipeCosts {
  totalIngredientCost: number;
  totalPackagingCost: number;
  labourCost: number;
  overheadCost: number;
  totalBatchCost: number;
  costPerUnit: number;
  grossProfitPerUnit: number;
  grossMarginPct: number;
  wholesaleGrossProfit: number;
  wholesaleMarginPct: number;
  recommendedSellingPrice: number;
  recommendedWholesalePrice: number;
}

export function calcRecipeCosts(
  recipe: Recipe,
  recipeIngredients: (RecipeIngredient & { ingredient: Ingredient })[],
  recipePackaging: (RecipePackaging & { packaging: Packaging })[]
): RecipeCosts {
  const totalIngredientCost = recipeIngredients.reduce(
    (sum, ri) => sum + calcIngredientLineCost(ri),
    0
  );

  const totalPackagingCost = recipePackaging.reduce(
    (sum, rp) => sum + calcPackagingLineCost(rp),
    0
  );

  const labourCost = (recipe.labour_time_minutes / 60) * recipe.labour_rate;

  const subTotal = totalIngredientCost + totalPackagingCost + labourCost;
  const overheadCost = subTotal * (recipe.overhead_percentage / 100);

  const preBatchCost = subTotal + overheadCost;
  const totalBatchCost = preBatchCost * (1 + recipe.wastage_percentage / 100);

  const batchYield = recipe.batch_yield > 0 ? recipe.batch_yield : 1;
  const costPerUnit = totalBatchCost / batchYield;

  const sellingPrice = recipe.selling_price ?? 0;
  const grossProfitPerUnit = sellingPrice > 0 ? sellingPrice - costPerUnit : 0;
  const grossMarginPct = sellingPrice > 0 ? (grossProfitPerUnit / sellingPrice) * 100 : 0;

  const wholesalePrice = recipe.wholesale_price ?? 0;
  const wholesaleGrossProfit = wholesalePrice > 0 ? wholesalePrice - costPerUnit : 0;
  const wholesaleMarginPct = wholesalePrice > 0 ? (wholesaleGrossProfit / wholesalePrice) * 100 : 0;

  const targetMarginDecimal = recipe.target_margin / 100;
  const recommendedSellingPrice = targetMarginDecimal < 1
    ? costPerUnit / (1 - targetMarginDecimal)
    : 0;
  const recommendedWholesalePrice = recommendedSellingPrice * 0.6; // typical wholesale = 60% of RSP

  return {
    totalIngredientCost,
    totalPackagingCost,
    labourCost,
    overheadCost,
    totalBatchCost,
    costPerUnit,
    grossProfitPerUnit,
    grossMarginPct,
    wholesaleGrossProfit,
    wholesaleMarginPct,
    recommendedSellingPrice,
    recommendedWholesalePrice,
  };
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(value);
}

export function formatPct(value: number): string {
  return `${value.toFixed(1)}%`;
}

export function marginColor(margin: number, target: number): string {
  if (margin >= target) return 'text-emerald-600';
  if (margin >= target * 0.85) return 'text-amber-600';
  return 'text-rose-600';
}

export function marginBgColor(margin: number, target: number): string {
  if (margin >= target) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (margin >= target * 0.85) return 'bg-amber-50 text-amber-700 border-amber-200';
  return 'bg-rose-50 text-rose-700 border-rose-200';
}
