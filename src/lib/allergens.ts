import type { IngredientAllergen, RecipeIngredient, Ingredient } from '../types/database';
import { ALLERGENS, ALLERGEN_LABELS } from '../types/database';

export type ProductAllergenStatus = 'present' | 'precautionary' | 'cross_contact' | 'unknown' | 'reviewed_absent';

export interface ProductAllergenResult {
  allergen: string;
  status: ProductAllergenStatus;
  specificSource: string | null;
  evidence: string | null;
  sources: string[]; // Which ingredients contribute this allergen
  hasUnknown: boolean; // Any ingredient has unknown status for this allergen
  hasPrecautionary: boolean; // Any ingredient has precautionary
  hasPresent: boolean; // Any ingredient has present
}

export interface AllergenAssessmentResult {
  results: ProductAllergenResult[];
  presentCount: number;
  precautionaryCount: number;
  unknownCount: number;
  reviewedAbsentCount: number;
  crossContactCount: number;
  warnings: string[];
  consumerAdvice: string;
  precautionaryWording: string | null;
  isComplete: boolean;
}

export function assessProductAllergens(
  recipeIngredients: (RecipeIngredient & { ingredient: Ingredient })[],
  specAllergenData: Map<string, IngredientAllergen[]>,
  existingAssessments?: Map<string, { cross_contact_source?: string | null; cross_contact_controls?: string | null; precautionary_wording?: string | null }>,
): AllergenAssessmentResult {
  const warnings: string[] = [];

  // For each of the 14 allergens, check across all ingredients
  const results: ProductAllergenResult[] = ALLERGENS.map(allergen => {
    const sources: string[] = [];
    let hasPresent = false;
    let hasPrecautionary = false;
    let hasUnknown = false;
    let specificSource: string | null = null;

    for (const ri of recipeIngredients) {
      const ingAllergens = specAllergenData.get(ri.ingredient.id) ?? [];
      const found = ingAllergens.find(a => a.allergen === allergen);
      if (!found) {
        // No data for this ingredient/allergen - treat as unknown
        hasUnknown = true;
        continue;
      }
      if (found.status === 'present') {
        hasPresent = true;
        sources.push(ri.ingredient.label_name || ri.ingredient.name);
        if (found.specific_source) specificSource = found.specific_source;
      } else if (found.status === 'precautionary') {
        hasPrecautionary = true;
        sources.push(`${ri.ingredient.label_name || ri.ingredient.name} (precautionary)`);
      } else if (found.status === 'unknown') {
        hasUnknown = true;
      }
    }

    // Determine product-level status
    let status: ProductAllergenStatus;
    if (hasPresent) {
      status = 'present';
    } else if (hasPrecautionary) {
      status = 'precautionary';
    } else if (hasUnknown) {
      status = 'unknown';
    } else {
      status = 'reviewed_absent';
    }

    // Check for cross-contact assessment
    const existing = existingAssessments?.get(allergen);
    if (existing?.cross_contact_source && status !== 'present') {
      // Cross-contact risk assessed but not a deliberate ingredient
      status = 'cross_contact';
    }

    return {
      allergen,
      status,
      specificSource,
      evidence: sources.length > 0 ? sources.join('; ') : null,
      sources,
      hasUnknown,
      hasPrecautionary,
      hasPresent,
    };
  });

  const presentCount = results.filter(r => r.status === 'present').length;
  const precautionaryCount = results.filter(r => r.status === 'precautionary').length;
  const unknownCount = results.filter(r => r.status === 'unknown').length;
  const reviewedAbsentCount = results.filter(r => r.status === 'reviewed_absent').length;
  const crossContactCount = results.filter(r => r.status === 'cross_contact').length;

  // Generate warnings
  if (unknownCount > 0) {
    const unknownList = results.filter(r => r.status === 'unknown').map(r => ALLERGEN_LABELS[r.allergen]);
    warnings.push(`${unknownCount} allergen(s) with unknown status: ${unknownList.join(', ')}. These must be resolved before approval.`);
  }

  // Check for contradictory claims would happen at the dietary level
  // (e.g., vegan claim with milk present) - handled in dietary review

  // Generate consumer advice
  let consumerAdvice = '';
  const presentAllergens = results.filter(r => r.status === 'present');
  if (presentAllergens.length > 0) {
    const labels = presentAllergens.map(r => {
      if (r.specificSource && (r.allergen === 'cereals_gluten' || r.allergen === 'nuts')) {
        return `${ALLERGEN_LABELS[r.allergen]} (${r.specificSource})`;
      }
      return ALLERGEN_LABELS[r.allergen];
    });
    consumerAdvice = `For allergens, including ${labels.join(', ')}, see ingredients in bold.`;
  } else {
    consumerAdvice = 'For allergens, see ingredients in bold.';
  }

  // Generate precautionary wording ONLY from evidence
  let precautionaryWording: string | null = null;
  const precautionaryAllergens = results.filter(r => r.status === 'precautionary' || r.status === 'cross_contact');
  if (precautionaryAllergens.length > 0) {
    // Only generate if there's actual evidence
    const labels = precautionaryAllergens.map(r => ALLERGEN_LABELS[r.allergen]);
    precautionaryWording = `May contain ${labels.join(', ')}.`;
    warnings.push(`Precautionary wording generated from supplier declarations and/or cross-contact assessment. Review before approval.`);
  }

  const isComplete = unknownCount === 0;

  return {
    results,
    presentCount,
    precautionaryCount,
    unknownCount,
    reviewedAbsentCount,
    crossContactCount,
    warnings,
    consumerAdvice,
    precautionaryWording,
    isComplete,
  };
}

// Check dietary claim contradictions
export function checkDietaryContradictions(
  allergenResults: ProductAllergenResult[],
  claims: Array<{ claim: string; status: string }>,
): string[] {
  const contradictions: string[] = [];
  const presentAllergens = new Set(allergenResults.filter(r => r.status === 'present').map(r => r.allergen));

  for (const claim of claims) {
    if (claim.status !== 'approved' && claim.status !== 'pending') continue;
    const contradictionMap: Record<string, string[]> = {
      vegan: ['milk', 'eggs', 'fish', 'crustaceans', 'molluscs'],
      vegetarian: ['beef', 'pork', 'gelatine', 'rennet'],
      gluten_free: ['cereals_gluten'],
      dairy_free: ['milk'],
      nut_free: ['nuts', 'peanuts'],
    };
    const blocked = contradictionMap[claim.claim];
    if (blocked) {
      const conflicts = blocked.filter(a => presentAllergens.has(a));
      if (conflicts.length > 0) {
        const labels = conflicts.map(a => ALLERGEN_LABELS[a]);
        contradictions.push(`${claim.claim.replace('_', '-')} claim conflicts with present allergen(s): ${labels.join(', ')}`);
      }
    }
  }
  return contradictions;
}
