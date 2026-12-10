import { describe, it, expect, vi } from 'vitest';
vi.mock('./supabase', () => ({ supabase: {} }));
import { flattenRecipeLines, wouldCreateCycle, subrecipeIngredientLines, type RecipeNode } from './subrecipes';

const ing = (id: string) => ({ id, name: id } as any);
const line = (id: string, ingId: string, q: number, unit: any = 'g') => ({
  id, recipe_id: 'x', ingredient_id: ingId, quantity: q, unit,
  wastage_percentage: 0, notes: null, created_at: '', ingredient: ing(ingId),
});
const qty = (lines: { ingredient_id: string; quantity: number }[]) =>
  Object.fromEntries(lines.map(l => [l.ingredient_id, Math.round(l.quantity * 1000) / 1000]));

const ganache: RecipeNode = { id: 'G', name: 'Ganache', batch_yield: 1, finished_batch_weight: 300,
  recipe_ingredients: [line('g1', 'cream', 200), line('g2', 'choc', 100)], recipe_subrecipes: [] };
const praline: RecipeNode = { id: 'P', name: 'Praline', batch_yield: 1,
  recipe_ingredients: [line('p1', 'hazelnut', 50), line('p2', 'sugar', 50)], recipe_subrecipes: [] };
const cake: RecipeNode = { id: 'C', name: 'Cake', batch_yield: 10,
  recipe_ingredients: [line('c1', 'flour', 500), line('c2', 'sugar', 100)],
  recipe_subrecipes: [{ subrecipe_id: 'G', quantity: 150, unit: 'g' }, { subrecipe_id: 'P', quantity: 0.1, unit: 'kg' }] };

describe('subrecipe roll-up', () => {
  it('scales subrecipe ingredients by weight used and merges duplicates', () => {
    const r = flattenRecipeLines('C', [cake, ganache, praline]);
    expect(qty(r.lines)).toEqual({ flour: 500, sugar: 150, cream: 100, choc: 50, hazelnut: 50 });
    expect(r.warnings).toEqual([]);
    // nut allergen source is traceable to the subrecipe
    expect(r.lines.find(l => l.ingredient_id === 'hazelnut')!.notes).toContain('via Praline');
  });

  it('handles nested subrecipes used by count', () => {
    const tart: RecipeNode = { id: 'T', name: 'Tart', batch_yield: 1, recipe_ingredients: [],
      recipe_subrecipes: [{ subrecipe_id: 'C', quantity: 2, unit: 'each' }] };
    const r = flattenRecipeLines('T', [tart, cake, ganache, praline]);
    expect(qty(r.lines)).toEqual({ flour: 100, sugar: 30, cream: 20, choc: 10, hazelnut: 10 });
  });

  it('detects circular subrecipes', () => {
    const a: RecipeNode = { id: 'A', name: 'A', batch_yield: 1, recipe_ingredients: [line('a1', 'x', 10)],
      recipe_subrecipes: [{ subrecipe_id: 'B', quantity: 5, unit: 'g' }] };
    const b: RecipeNode = { id: 'B', name: 'B', batch_yield: 1, recipe_ingredients: [line('b1', 'y', 10)],
      recipe_subrecipes: [{ subrecipe_id: 'A', quantity: 5, unit: 'g' }] };
    expect(flattenRecipeLines('A', [a, b]).warnings.some(w => w.startsWith('Circular'))).toBe(true);
    expect(wouldCreateCycle('A', 'B', [a, b])).toBe(true);
    expect(wouldCreateCycle('C', 'G', [cake, ganache, praline])).toBe(false);
    expect(wouldCreateCycle('G', 'C', [cake, ganache, praline])).toBe(true);
  });

  it('warns instead of guessing when a subrecipe has no weight', () => {
    const empty: RecipeNode = { id: 'E', name: 'Empty', batch_yield: 0, recipe_ingredients: [], recipe_subrecipes: [] };
    const r = subrecipeIngredientLines(null, [{ subrecipe_id: 'E', quantity: 50, unit: 'g' }], [empty]);
    expect(r.lines).toHaveLength(0);
    expect(r.warnings).toHaveLength(1);
  });

  it('leaves recipes without subrecipes untouched', () => {
    const plain: RecipeNode = { id: 'N', name: 'N', batch_yield: 1, recipe_ingredients: [line('n1', 'flour', 1, 'kg')], recipe_subrecipes: [] };
    const r = flattenRecipeLines('N', [plain]);
    expect(r.lines[0].unit).toBe('kg');
    expect(r.usedSubrecipes).toBe(false);
  });
});
