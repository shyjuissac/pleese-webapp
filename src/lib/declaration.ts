import type { Ingredient, RecipeIngredient, IngredientSpec, IngredientCompoundItem, IngredientAllergen } from '../types/database';
import { ALLERGEN_LABELS } from '../types/database';
import { convertToBaseUnit } from './calculations';

// Allergen keyword mapping for bold emphasis - covers synonyms and derivatives
const ALLERGEN_KEYWORDS: Record<string, string[]> = {
  cereals_gluten: ['wheat', 'barley', 'rye', 'oat', 'spelt', 'kamut', 'flour', 'semolina', 'couscous', 'bulgur', 'durum', 'farro', 'freekeh', 'triticale', 'wheatflour', 'wheat flour', 'malt', 'maltodextrin'],
  crustaceans: ['crab', 'lobster', 'prawn', 'shrimp', 'crayfish', 'langoustine', 'crustacean'],
  eggs: ['egg', 'eggs', 'egg white', 'egg yolk', 'albumin', 'albumen', 'ovalbumin', 'egg powder', 'dried egg', 'egg liquid'],
  fish: ['fish', 'salmon', 'tuna', 'cod', 'haddock', 'anchovy', 'sardine', 'trout', 'mackerel', 'fish oil', 'fish sauce'],
  peanuts: ['peanut', 'peanuts', 'groundnut', 'groundnuts', 'peanut oil', 'arachis'],
  soya: ['soya', 'soy', 'soybean', 'soybeans', 'soya bean', 'soya flour', 'soy lecithin', 'soya lecithin', 'soya oil', 'soy protein', 'tofu', 'edamame', 'tamari'],
  milk: ['milk', 'milk powder', 'skimmed milk', 'skim milk', 'whole milk', 'cream', 'butter', 'butteroil', 'ghee', 'cheese', 'yoghurt', 'yogurt', 'casein', 'caseinates', 'lactose', 'whey', 'whey powder', 'milk chocolate', 'milkfat', 'milk protein', 'condensed milk', 'evaporated milk', 'mascarpone', 'double cream', 'single cream', 'cultured milk'],
  nuts: ['almond', 'almonds', 'hazelnut', 'hazelnuts', 'walnut', 'walnuts', 'cashew', 'cashews', 'pecan', 'pecans', 'brazil nut', 'brazil nuts', 'pistachio', 'pistachios', 'macadamia', 'macadamias', 'pine nut', 'pine nuts', 'pecan nut'],
  celery: ['celery', 'celeriac', 'celery seed', 'celery salt'],
  mustard: ['mustard', 'mustard seed', 'mustard seeds', 'mustard powder', 'mustard oil', 'dijon', 'wholegrain mustard', 'english mustard'],
  sesame: ['sesame', 'sesame seed', 'sesame seeds', 'sesame oil', 'sesame paste', 'tahini', 'tahina', 'gomasio'],
  sulphites: ['sulphite', 'sulphites', 'sulfite', 'sulfites', 'sulphur dioxide', 'sulfur dioxide', 'sulphited', 'sulfited', 'e220', 'e221', 'e222', 'e223', 'e224', 'e226', 'e227', 'e228'],
  lupin: ['lupin', 'lupine', 'lupin flour', 'lupin seed', 'lupin beans'],
  molluscs: ['mollusc', 'mollusk', 'molluscs', 'mollusks', 'mussel', 'mussels', 'oyster', 'oysters', 'clam', 'clams', 'cockle', 'cockles', 'scallop', 'scallops', 'snail', 'snails', 'octopus', 'squid', 'cuttlefish', 'abalone', 'whelk'],
};

export interface DeclarationLine {
  name: string;
  weightGrams: number;
  isCompound: boolean;
  subIngredients: string[] | null;
  allergens: string[];
  hasIncompleteData: boolean;
  quidPercentage: number | null;
  quidRule: string | null;
}

export interface DeclarationResult {
  lines: DeclarationLine[];
  text: string;
  html: string;
  warnings: string[];
  quidData: Array<{ name: string; percentage: number | null; rule: string }>;
}

// Determine which allergens a given ingredient name triggers
export function detectAllergensInText(text: string): string[] {
  const lower = text.toLowerCase();
  const found: string[] = [];
  for (const [allergen, keywords] of Object.entries(ALLERGEN_KEYWORDS)) {
    if (keywords.some(kw => {
      // word boundary match for safety
      const regex = new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      return regex.test(lower);
    })) {
      found.push(allergen);
    }
  }
  return found;
}

// Bold the allergen keywords within a text string for HTML output
function boldAllergens(text: string): string {
  let result = text;
  for (const keywords of Object.values(ALLERGEN_KEYWORDS)) {
    for (const kw of keywords) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      result = result.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), (match) => `<strong>${match}</strong>`);
    }
  }
  return result;
}

interface EnrichedIngredient {
  ingredient: Ingredient;
  quantity: number;
  unit: string;
  spec?: IngredientSpec;
  compoundItems?: IngredientCompoundItem[];
  allergens?: IngredientAllergen[];
}

export function generateDeclaration(
  recipeName: string,
  recipeIngredients: (RecipeIngredient & { ingredient: Ingredient })[],
  specData: Map<string, { spec?: IngredientSpec; compoundItems?: IngredientCompoundItem[]; allergens?: IngredientAllergen[] }>,
  options: { finishedBatchWeight?: number | null; rawBatchWeight?: number | null } = {}
): DeclarationResult {
  const warnings: string[] = [];

  // Sort by weight descending (heaviest first)
  const enriched: EnrichedIngredient[] = recipeIngredients
    .map(ri => {
      const ing = ri.ingredient;
      const specInfo = specData.get(ing.id);
      const weightGrams = convertToBaseUnit(ri.quantity, ri.unit, 'g');
      return {
        ingredient: ing,
        quantity: ri.quantity,
        unit: ri.unit,
        spec: specInfo?.spec,
        compoundItems: specInfo?.compoundItems,
        allergens: specInfo?.allergens,
        weightGrams,
      } as EnrichedIngredient & { weightGrams: number };
    })
    .sort((a, b) => b.weightGrams - a.weightGrams);

  // Calculate total weight for QUID
  const totalWeight = enriched.reduce((sum, e) => sum + (e as any).weightGrams, 0);

  // QUID: check if product name highlights a characterising ingredient
  const nameLower = recipeName.toLowerCase();
  const quidData: Array<{ name: string; percentage: number | null; rule: string }> = [];

  const lines: DeclarationLine[] = enriched.map(e => {
    const ing = e.ingredient;
    const specInfo = specData.get(ing.id);
    const weightGrams = (e as any).weightGrams;

    // Use label_name if available, else internal name
    // Flag fallback: internal supplier names are not legal ingredient declarations
    const hasLegalName = !!(specInfo?.spec?.label_name || ing.label_name);
    const displayName = specInfo?.spec?.label_name || ing.label_name || ing.name;

    // Check for compound ingredient
    const compoundItems = specInfo?.compoundItems ?? [];
    const isCompound = compoundItems.length > 0;

    let subIngredients: string[] | null = null;
    let hasIncompleteData = false;

    if (isCompound) {
      subIngredients = compoundItems
        .sort((a, b) => a.display_order - b.display_order)
        .map(item => {
          let name = item.sub_ingredient_name;
          if (item.additive_e_number) name += ` (E${item.additive_e_number})`;
          else if (item.additive_class) name += ` (${item.additive_class})`;
          return name;
        });
      // Check if any percentage is missing
      if (compoundItems.some(c => c.percentage === null)) {
        hasIncompleteData = true;
      }
    }

    // Detect allergens from ingredient name, spec allergens, and compound items
    const allergens: string[] = [];
    // From spec allergens
    const specAllergens = specInfo?.allergens ?? [];
    specAllergens.forEach(a => {
      if (a.status === 'present') allergens.push(a.allergen);
    });
    // Also detect from text
    detectAllergensInText(displayName).forEach(a => {
      if (!allergens.includes(a)) allergens.push(a);
    });
    if (subIngredients) {
      subIngredients.forEach(si => {
        detectAllergensInText(si).forEach(a => {
          if (!allergens.includes(a)) allergens.push(a);
        });
      });
    }

    // QUID calculation
    let quidPercentage: number | null = null;
    let quidRule: string | null = null;

    if (totalWeight > 0) {
      // Rule 1: ingredient name or descriptor highlights it
      const ingLower = displayName.toLowerCase();
      if (nameLower.includes(ingLower) || ingLower.includes(nameLower.split(' ')[0])) {
        quidPercentage = (weightGrams / totalWeight) * 100;
        quidRule = 'QUIND: Characterising ingredient in product name';
      }
      // Rule 2: emphasised on label (we can't detect this - manual review needed)
      // Rule 3: primary ingredient
      if (quidPercentage === null && enriched[0] === e) {
        quidPercentage = (weightGrams / totalWeight) * 100;
        quidRule = 'QUIND: Primary ingredient by weight';
      }
    }

    if (quidPercentage !== null) {
      quidData.push({ name: displayName, percentage: quidPercentage, rule: quidRule! });
    }

    if (hasIncompleteData) {
      warnings.push(`Compound ingredient "${displayName}" has missing sub-ingredient percentages — declaration may be incomplete.`);
    }

    // Check for missing spec
    if (!specInfo?.spec) {
      warnings.push(`Ingredient "${displayName}" has no supplier specification — allergen and declaration data unverified.`);
    }

    // Flag internal name fallback — not suitable for legal declaration
    if (!hasLegalName) {
      warnings.push(`Ingredient "${displayName}" uses an internal inventory name, not a legal ingredient declaration. Replace with the correct legal name before final packaging.`);
    }

    // Flag compound ingredients without sub-ingredient breakdown
    if (isCompound && compoundItems.length === 0) {
      warnings.push(`Compound ingredient "${displayName}" has no declared sub-ingredients — legal declaration incomplete.`);
    }

    // Check for unknown allergens
    const unknownAllergens = specAllergens.filter(a => a.status === 'unknown');
    if (unknownAllergens.length > 0) {
      warnings.push(`Ingredient "${displayName}" has ${unknownAllergens.length} allergen(s) with unknown status.`);
    }

    return {
      name: displayName,
      weightGrams,
      isCompound,
      subIngredients,
      allergens,
      hasIncompleteData,
      quidPercentage,
      quidRule,
    };
  });

  // Check for added water
  const hasWater = lines.some(l => l.name.toLowerCase().includes('water'));
  if (hasWater) {
    const waterLine = lines.find(l => l.name.toLowerCase().includes('water'));
    if (waterLine && waterLine.weightGrams > 0 && totalWeight > 0) {
      const waterPct = (waterLine.weightGrams / totalWeight) * 100;
      if (waterPct > 5) {
        warnings.push(`Added water detected (${waterPct.toFixed(1)}%) — ensure it is declared correctly in QUID context.`);
      }
    }
  }

  // Check for moisture loss
  if (options.rawBatchWeight && options.finishedBatchWeight && options.rawBatchWeight > options.finishedBatchWeight) {
    const lossPct = ((options.rawBatchWeight - options.finishedBatchWeight) / options.rawBatchWeight) * 100;
    if (lossPct > 5) {
      warnings.push(`Moisture loss of ${lossPct.toFixed(1)}% detected — QUID percentages may need adjustment for finished product basis.`);
    }
  }

  // Generate text declaration
  const textParts = lines.map(l => {
    let part = l.name;
    if (l.isCompound && l.subIngredients) {
      part += ` (${l.subIngredients.join(', ')})`;
    }
    if (l.quidPercentage !== null) {
      part += ` ${l.quidPercentage.toFixed(1)}%`;
    }
    return part;
  });
  const text = `Ingredients: ${textParts.join(', ')}.`;

  // Generate HTML with bold allergens
  const htmlParts = lines.map(l => {
    let part = boldAllergens(l.name);
    if (l.isCompound && l.subIngredients) {
      part += ` (${l.subIngredients.map(si => boldAllergens(si)).join(', ')})`;
    }
    if (l.quidPercentage !== null) {
      part += ` ${l.quidPercentage.toFixed(1)}%`;
    }
    return part;
  });
  const html = `Ingredients: ${htmlParts.join(', ')}.`;

  return { lines, text, html, warnings, quidData };
}

// Generate the "For allergens, see ingredients in bold" advice
export function generateAllergenAdvice(lines: DeclarationLine[]): string {
  const presentAllergens = new Set<string>();
  lines.forEach(l => {
    l.allergens.forEach(a => presentAllergens.add(a));
  });
  if (presentAllergens.size === 0) return 'For allergens, see ingredients in bold.';
  const labels = [...presentAllergens].map(a => ALLERGEN_LABELS[a] || a);
  return `For allergens, including ${labels.join(', ')}, see ingredients in bold.`;
}
