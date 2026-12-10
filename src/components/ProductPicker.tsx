import { useState, useEffect, useMemo } from 'react';
import { Search, Plus, ChefHat, ChevronRight, AlertCircle, FileText } from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import type { Recipe, Ingredient, RecipeIngredient, RecipePackaging, Packaging } from '../types/database';
import { ingredientLinesWithSubrecipes, SUBRECIPE_LINKS_SELECT, type RecipeNode } from '../lib/subrecipes';
import { calcRecipeCosts, formatCurrency } from '../lib/calculations';
import type { RecipeCosts } from '../lib/calculations';

interface Props {
  title: string;
  subtitle: string;
  onSelect: (id: string) => void;
  onCreate?: () => void;
  icon?: typeof FileText;
  loadingRecipeId?: string;
}

export default function ProductPicker({ title, subtitle, onSelect, onCreate, icon: Icon, loadingRecipeId }: Props) {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [costsMap, setCostsMap] = useState<Record<string, RecipeCosts>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    load();
  }, []);

  async function load() {
    setLoading(true);
    setError(null);
    const { data, error } = await supabase
      .from('recipes')
      .select(`*, recipe_ingredients(*, ingredient:ingredients(*)), recipe_packaging(*, packaging:packaging(*)), ${SUBRECIPE_LINKS_SELECT}`)
      .eq('business_id', BUSINESS_ID)
      .order('name');
    if (error) {
      setError(error.message);
    } else {
      type Row = Recipe & {
        recipe_ingredients: (RecipeIngredient & { ingredient: Ingredient })[];
        recipe_packaging: (RecipePackaging & { packaging: Packaging })[];
      };
      const recipesData = (data ?? []) as unknown as Row[];
      setRecipes(recipesData);
      // Same cost basis as the Products page: ingredients (incl. subrecipes) + packaging
      const costs: Record<string, RecipeCosts> = {};
      for (const r of recipesData) {
        costs[r.id] = calcRecipeCosts(
          r,
          ingredientLinesWithSubrecipes(r as unknown as RecipeNode, recipesData as unknown as RecipeNode[]),
          r.recipe_packaging || [],
        );
      }
      setCostsMap(costs);
    }
    setLoading(false);
  }

  const filtered = useMemo(() => {
    if (!search.trim()) return recipes;
    const q = search.toLowerCase();
    return recipes.filter(
      r => r.name.toLowerCase().includes(q) || r.category?.toLowerCase().includes(q)
    );
  }, [recipes, search]);

  return (
    <div className="p-8 max-w-3xl mx-auto">
      <div className="page-header mb-6">
        <div>
          <h1 className="page-title">{title}</h1>
          <p className="page-subtitle">{subtitle}</p>
        </div>
        {onCreate && (
          <button className="btn-primary" onClick={onCreate}>
            <Plus size={15} /> Create product
          </button>
        )}
      </div>

      <div className="mb-4 relative max-w-sm">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        <input
          className="input pl-9"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search products by name or category…"
          aria-label="Search products"
        />
      </div>

      {loading && <div className="card p-8 text-center text-slate-400">Loading products…</div>}

      {error && (
        <div className="card p-6 border-rose-200">
          <div className="flex items-start gap-3">
            <AlertCircle size={18} className="text-rose-500 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-rose-800 mb-1">Could not load products</p>
              <p className="text-xs text-rose-600 font-mono mb-3">{error}</p>
              <button className="btn-secondary text-sm h-8" onClick={load}>
                Retry
              </button>
            </div>
          </div>
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div className="card p-12 text-center">
          <div className="w-14 h-14 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
            {Icon ? <Icon size={24} className="text-slate-400" /> : <ChefHat size={24} className="text-slate-400" />}
          </div>
          <h3 className="text-base font-semibold text-slate-700 mb-1">No products found</h3>
          <p className="text-sm text-slate-400 mb-4 max-w-xs mx-auto">
            {search ? 'Try a different search term.' : 'Create a product to get started with this workspace.'}
          </p>
          {onCreate && (
            <button className="btn-primary" onClick={onCreate}>
              <Plus size={15} /> Create product
            </button>
          )}
        </div>
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className="card overflow-hidden">
          <div className="divide-y divide-slate-100">
            {filtered.map(r => {
              const costs = costsMap[r.id];
              const hasIngredients = costs && costs.totalIngredientCost > 0;
              const costLabel = hasIngredients
                ? `${formatCurrency(costs.costPerUnit)}/unit`
                : 'Not calculated';
              return (
                <button
                  key={r.id}
                  onClick={() => onSelect(r.id)}
                  className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-slate-50/80 transition-colors text-left group"
                >
                  <div className="w-9 h-9 rounded-lg bg-rose-50 flex items-center justify-center shrink-0">
                    {Icon ? <Icon size={15} className="text-rose-400" /> : <ChefHat size={15} className="text-rose-400" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">{r.name}</div>
                    <div className="text-xs text-slate-400">
                      {r.category} · {r.batch_yield} units · <span className={!hasIngredients ? 'text-slate-300 italic' : ''}>{costLabel}</span>
                    </div>
                  </div>
                  {loadingRecipeId === r.id && (
                    <span className="text-xs text-rose-500 font-medium">Loading…</span>
                  )}
                  <ChevronRight size={16} className="text-slate-300 group-hover:text-slate-400 shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
