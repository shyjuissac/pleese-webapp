/**
 * Subrecipe roll-up.
 *
 * A product can use other recipes as subrecipes (e.g. 120 g of ganache).
 * Allergens, nutrition, the ingredient declaration and ingredient cost all have
 * to include what is inside those subrecipes. This module expands every
 * subrecipe into its own ingredient lines, scaled by how much of it is used,
 * so the existing allergen / nutrition / declaration / cost code can treat the
 * result exactly like a normal list of recipe ingredients.
 *
 * Scaling for a subrecipe used at quantity Q:
 *   - weight/volume units (g, kg, ml, L): factor = Q (in g/ml) ÷ subrecipe yield weight,
 *     where yield weight = finished_batch_weight → raw_batch_weight → sum of its ingredient weights
 *   - 'each': factor = Q ÷ subrecipe batch_yield
 * (ml is treated as ≈ g, the same assumption the nutrition code already makes.)
 */
import type { Ingredient, PackUnit, RecipeIngredient } from '../types/database';
import { supabase } from './supabase';

export type IngredientLine = RecipeIngredient & { ingredient: Ingredient };

export interface SubrecipeLink {
  subrecipe_id: string;
  quantity: number;
  unit: PackUnit;
}

export interface RecipeNode {
  id: string;
  name: string;
  batch_yield: number | null;
  raw_batch_weight?: number | null;
  finished_batch_weight?: number | null;
  recipe_ingredients?: IngredientLine[] | null;
  recipe_subrecipes?: SubrecipeLink[] | null;
}

export interface FlattenResult {
  lines: IngredientLine[];
  warnings: string[];
  /** True when at least one subrecipe was expanded. */
  usedSubrecipes: boolean;
}

/** Select string that loads a recipe with its ingredients and subrecipe links. */
export const RECIPE_TREE_SELECT =
  'id, name, batch_yield, raw_batch_weight, finished_batch_weight, ' +
  'recipe_ingredients(*, ingredient:ingredients(*)), ' +
  'recipe_subrecipes!recipe_subrecipes_recipe_id_fkey(subrecipe_id, quantity, unit)';

const MAX_DEPTH = 8;

function toGrams(quantity: number, unit: PackUnit): number | null {
  if (unit === 'g' || unit === 'ml') return quantity;
  if (unit === 'kg' || unit === 'L') return quantity * 1000;
  return null; // 'each'
}

function ownLinesWeight(node: RecipeNode, byId: Map<string, RecipeNode>, path: Set<string>, depth: number): number {
  // Weight of the recipe's own batch, including nested subrecipes, used only
  // when no batch weight has been entered.
  const { lines } = expand(node.id, 1, byId, path, depth, [], '');
  return lines.reduce((sum, l) => sum + (toGrams(l.quantity, l.unit) ?? 0), 0);
}

function yieldGrams(node: RecipeNode, byId: Map<string, RecipeNode>, path: Set<string>, depth: number): number {
  if (node.finished_batch_weight && node.finished_batch_weight > 0) return node.finished_batch_weight;
  if (node.raw_batch_weight && node.raw_batch_weight > 0) return node.raw_batch_weight;
  return ownLinesWeight(node, byId, path, depth);
}

function expand(
  recipeId: string,
  factor: number,
  byId: Map<string, RecipeNode>,
  path: Set<string>,
  depth: number,
  warnings: string[],
  via: string,
): { lines: IngredientLine[]; expanded: boolean } {
  const node = byId.get(recipeId);
  if (!node) return { lines: [], expanded: false };

  const lines: IngredientLine[] = [];
  let expanded = false;

  for (const ri of node.recipe_ingredients ?? []) {
    if (!ri.ingredient) continue;
    lines.push({
      ...ri,
      id: via ? `${ri.id}~${via}` : ri.id,
      quantity: ri.quantity * factor,
      notes: via ? [ri.notes, `via ${via}`].filter(Boolean).join(' · ') : ri.notes,
    });
  }

  for (const link of node.recipe_subrecipes ?? []) {
    const sub = byId.get(link.subrecipe_id);
    const label = sub?.name ?? 'unknown subrecipe';
    if (!sub) {
      warnings.push(`Subrecipe used in "${node.name}" could not be loaded — its allergens, nutrition and cost are missing.`);
      continue;
    }
    if (path.has(sub.id)) {
      warnings.push(`Circular subrecipe: "${sub.name}" includes itself (via "${node.name}"). It was skipped.`);
      continue;
    }
    if (depth >= MAX_DEPTH) {
      warnings.push(`Subrecipes nested more than ${MAX_DEPTH} levels deep under "${node.name}" were skipped.`);
      continue;
    }

    const nextPath = new Set(path).add(sub.id);
    let subFactor: number | null = null;
    const usedGrams = toGrams(link.quantity, link.unit);
    if (usedGrams !== null) {
      const yGrams = yieldGrams(sub, byId, nextPath, depth + 1);
      if (yGrams > 0) subFactor = usedGrams / yGrams;
      else warnings.push(`"${sub.name}" has no batch weight or ingredient weights, so the ${link.quantity}${link.unit} used in "${node.name}" could not be scaled.`);
    } else if (sub.batch_yield && sub.batch_yield > 0) {
      subFactor = link.quantity / sub.batch_yield;
    } else {
      warnings.push(`"${sub.name}" is used by count in "${node.name}" but has no batch yield set.`);
    }
    if (subFactor === null) continue;

    const child = expand(sub.id, factor * subFactor, byId, nextPath, depth + 1, warnings, via ? `${via} › ${label}` : label);
    lines.push(...child.lines);
    expanded = true;
  }

  return { lines, expanded };
}

/** Combine lines for the same ingredient (e.g. sugar in the base and in a subrecipe). */
function mergeDuplicates(lines: IngredientLine[]): IngredientLine[] {
  const merged = new Map<string, IngredientLine>();
  const out: IngredientLine[] = [];
  for (const line of lines) {
    const grams = toGrams(line.quantity, line.unit);
    const key = grams === null ? `${line.ingredient_id}|each` : `${line.ingredient_id}|${line.unit === 'ml' || line.unit === 'L' ? 'ml' : 'g'}`;
    const existing = merged.get(key);
    if (!existing) {
      const copy: IngredientLine = grams === null
        ? { ...line }
        : { ...line, quantity: grams, unit: (line.unit === 'ml' || line.unit === 'L') ? 'ml' : 'g' };
      merged.set(key, copy);
      out.push(copy);
    } else {
      existing.quantity += grams === null ? line.quantity : grams;
      const notes = [existing.notes, line.notes].filter(Boolean);
      existing.notes = notes.length ? Array.from(new Set(notes)).join(' · ') : null;
    }
  }
  return out;
}

/**
 * Expand a recipe's subrecipes into scaled ingredient lines.
 * `recipes` must contain the root recipe and every recipe it uses (directly or nested).
 */
export function flattenRecipeLines(rootId: string, recipes: RecipeNode[]): FlattenResult {
  const byId = new Map(recipes.map(r => [r.id, r]));
  const warnings: string[] = [];
  const { lines, expanded } = expand(rootId, 1, byId, new Set([rootId]), 0, warnings, '');
  return {
    lines: expanded ? mergeDuplicates(lines) : lines,
    warnings: Array.from(new Set(warnings)),
    usedSubrecipes: expanded,
  };
}

/** Load every recipe in the workspace with ingredients and subrecipe links. */
export async function loadRecipeTree(businessId: string): Promise<RecipeNode[]> {
  const { data, error } = await supabase
    .from('recipes')
    .select(RECIPE_TREE_SELECT)
    .eq('business_id', businessId);
  if (error) throw error;
  return (data ?? []) as unknown as RecipeNode[];
}

/**
 * Ingredient lines for costing a recipe that was loaded with RECIPE_TREE_SELECT
 * (or `*` plus the same nested relations). Falls back to the recipe's own lines
 * when it has no subrecipes.
 */
export function ingredientLinesWithSubrecipes(recipe: RecipeNode, all: RecipeNode[]): IngredientLine[] {
  if (!(recipe.recipe_subrecipes ?? []).length) return (recipe.recipe_ingredients ?? []) as IngredientLine[];
  return flattenRecipeLines(recipe.id, all).lines;
}

/** Nested relation to add to an existing recipes select to load subrecipe links. */
export const SUBRECIPE_LINKS_SELECT = 'recipe_subrecipes!recipe_subrecipes_recipe_id_fkey(subrecipe_id, quantity, unit)';

/**
 * Expand only the subrecipe links of a recipe that is being edited (and may not
 * be saved yet). `tree` should hold every recipe in the workspace.
 */
export function subrecipeIngredientLines(currentId: string | null, links: SubrecipeLink[], tree: RecipeNode[]): FlattenResult {
  const rootId = currentId ?? '__unsaved__';
  const root: RecipeNode = { id: rootId, name: 'This recipe', batch_yield: 1, recipe_ingredients: [], recipe_subrecipes: links };
  return flattenRecipeLines(rootId, [...tree.filter(r => r.id !== rootId), root]);
}

/** True if adding `candidateId` as a subrecipe of `currentId` would create a loop. */
export function wouldCreateCycle(currentId: string, candidateId: string, tree: RecipeNode[]): boolean {
  if (currentId === candidateId) return true;
  const byId = new Map(tree.map(r => [r.id, r]));
  const seen = new Set<string>();
  const stack = [candidateId];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === currentId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const link of byId.get(id)?.recipe_subrecipes ?? []) stack.push(link.subrecipe_id);
  }
  return false;
}
