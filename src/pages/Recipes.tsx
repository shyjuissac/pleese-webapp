import { useState, useEffect, useMemo } from 'react';
import { Plus, Pencil, Archive, RotateCcw, Copy, Download, ChevronRight, Trash2, ClipboardCheck, ScanSearch } from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import DataTable, { Column } from '../components/DataTable';
import ConfirmModal from '../components/ConfirmModal';
import { StatusBadge, MarginBadge, WarningTag } from '../components/Badges';
import { calcRecipeCosts, formatCurrency } from '../lib/calculations';
import { ingredientLinesWithSubrecipes, SUBRECIPE_LINKS_SELECT, type RecipeNode } from '../lib/subrecipes';
import type { RecipeCosts } from '../lib/calculations';
import { useToast } from '../components/Toast';
import type { Recipe, RecipeIngredient, RecipePackaging, Ingredient, Packaging, StatusType } from '../types/database';
import type { Page } from '../components/Layout';

interface RecipeRow extends Recipe {
  recipe_ingredients: (RecipeIngredient & { ingredient: Ingredient })[];
  recipe_packaging: (RecipePackaging & { packaging: Packaging })[];
}

type RecipeRowWithCosts = RecipeRow & { costs: RecipeCosts };

const DEFAULT_CATEGORIES = ['Cookies', 'Mini Cheesecakes', 'Chuffles', 'Cheesecakes', 'Sauces', 'Toppings', 'Event Products', 'Wholesale Products', 'Uncategorised'];

export default function Recipes({
  onNewRecipe, onEditRecipe, onOpenProductDev, onNavigate,
}: { onNewRecipe: () => void; onEditRecipe: (id: string) => void; onOpenProductDev: (id: string) => void; onNavigate: (page: Page) => void }) {
  const toast = useToast();
  const [recipes, setRecipes] = useState<RecipeRow[]>([]);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | StatusType | 'draft'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [deleteConfirm, setDeleteConfirm] = useState<RecipeRowWithCosts | null>(null);

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    const [recRes, settingsRes] = await Promise.all([
      supabase.from('recipes').select(`*, recipe_ingredients(*, ingredient:ingredients(*)), recipe_packaging(*, packaging:packaging(*)), ${SUBRECIPE_LINKS_SELECT}`).eq('business_id', BUSINESS_ID).order('name'),
      supabase.from('settings').select('key, value').eq('business_id', BUSINESS_ID).eq('key', 'product_categories').maybeSingle(),
    ]);
    setRecipes((recRes.data ?? []) as RecipeRow[]);
    if (settingsRes.data?.value) {
      setCategories(settingsRes.data.value.split(',').map((c: string) => c.trim()).filter(Boolean));
    }
    setLoading(false);
  }

  // Pre-compute costs once per recipe load — avoids 3× recalculation per row in the table
  const recipesWithCosts = useMemo<RecipeRowWithCosts[]>(() =>
    recipes.map(r => ({
      ...r,
      costs: calcRecipeCosts(r, ingredientLinesWithSubrecipes(r as unknown as RecipeNode, recipes as unknown as RecipeNode[]), r.recipe_packaging || []),
    })),
    [recipes]
  );

  async function duplicate(r: RecipeRowWithCosts, e: React.MouseEvent) {
    e.stopPropagation();
    const { data: newRecipe } = await supabase.from('recipes').insert({
      business_id: r.business_id, name: `${r.name} (Copy)`, category: r.category,
      batch_yield: r.batch_yield, finished_unit_size: r.finished_unit_size,
      labour_time_minutes: r.labour_time_minutes, labour_rate: r.labour_rate,
      overhead_percentage: r.overhead_percentage, wastage_percentage: r.wastage_percentage,
      target_margin: r.target_margin, selling_price: r.selling_price,
      wholesale_price: r.wholesale_price, notes: r.notes, status: 'draft',
    }).select().maybeSingle();

    if (newRecipe) {
      if (r.recipe_ingredients?.length) {
        await supabase.from('recipe_ingredients').insert(
          r.recipe_ingredients.map(ri => ({ recipe_id: newRecipe.id, ingredient_id: ri.ingredient_id, quantity: ri.quantity, unit: ri.unit }))
        );
      }
      if (r.recipe_packaging?.length) {
        await supabase.from('recipe_packaging').insert(
          r.recipe_packaging.map(rp => ({ recipe_id: newRecipe.id, packaging_id: rp.packaging_id, quantity: rp.quantity }))
        );
      }
      toast.success('Recipe duplicated', `"${newRecipe.name}" created as draft`);
      onEditRecipe(newRecipe.id);
    }
    load();
  }

  async function toggleArchive(r: RecipeRowWithCosts, e: React.MouseEvent) {
    e.stopPropagation();
    const newStatus = r.status === 'archived' ? 'draft' : 'archived';
    await supabase.from('recipes').update({ status: newStatus, updated_at: new Date().toISOString() }).eq('id', r.id);
    toast.success(newStatus === 'archived' ? 'Recipe archived' : 'Recipe restored', r.name);
    load();
  }

  async function deleteRecipe() {
    if (!deleteConfirm) return;
    await supabase.from('recipe_ingredients').delete().eq('recipe_id', deleteConfirm.id);
    await supabase.from('recipe_packaging').delete().eq('recipe_id', deleteConfirm.id);
    await supabase.from('recipe_versions').delete().eq('recipe_id', deleteConfirm.id);
    const { error } = await supabase.from('recipes').delete().eq('id', deleteConfirm.id);
    if (error) { toast.error('Failed to delete', error.message); }
    else { toast.success('Recipe deleted', deleteConfirm.name); }
    setDeleteConfirm(null);
    load();
  }

  function exportCsv() {
    const rows = recipesWithCosts.map(r => [
      r.name, r.category, r.batch_yield, r.status,
      r.costs.costPerUnit.toFixed(4), r.costs.grossMarginPct.toFixed(1),
      r.selling_price ?? '', r.wholesale_price ?? '',
      r.costs.recommendedSellingPrice.toFixed(4),
    ]);
    const csv = [['name', 'category', 'batch_yield', 'status', 'cost_per_unit', 'gross_margin_pct', 'selling_price', 'wholesale_price', 'recommended_sell_price'], ...rows]
      .map(r => r.map(v => `"${v}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'recipes.csv';
    a.click();
  }

  const allCategories = ['all', ...Array.from(new Set([...categories, ...recipesWithCosts.map(r => r.category)])).sort()];
  const filtered = recipesWithCosts.filter(r => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
    return true;
  });

  const columns: Column<RecipeRowWithCosts>[] = [
    { key: 'name', header: 'Recipe', sortable: true, render: (r) => (
      <div>
        <div className="font-semibold text-slate-900 flex items-center gap-1.5">
          {r.name}
          {r.status === 'active' && <ChevronRight size={13} className="text-slate-300" />}
        </div>
        <div className="flex items-center gap-2 mt-0.5">
          <span className="text-xs text-slate-400">{r.category}</span>
          {!r.selling_price && r.status === 'active' && <WarningTag message="No sell price" />}
          {(!r.recipe_ingredients?.length) && <WarningTag message="No ingredients" />}
        </div>
      </div>
    )},
    { key: 'batch_yield', header: 'Yield', sortable: true, render: (r) => (
      <span className="text-sm text-slate-600">{r.batch_yield} <span className="text-slate-400">units</span></span>
    )},
    { key: 'cost_per_unit', header: 'Cost / Unit', render: (r) => (
      <span className="font-mono text-sm font-semibold text-slate-900">{formatCurrency(r.costs.costPerUnit)}</span>
    )},
    { key: 'selling_price', header: 'Sell Price', sortable: true, render: (r) => r.selling_price
      ? <span className="font-mono text-sm font-semibold">{formatCurrency(r.selling_price)}</span>
      : <span className="text-slate-300 text-sm">—</span>
    },
    { key: 'margin', header: 'Margin', render: (r) => {
      if (!r.selling_price) return <span className="text-slate-300 text-xs">—</span>;
      return <MarginBadge margin={r.costs.grossMarginPct} target={r.target_margin} />;
    }},
    { key: 'status', header: 'Status', render: (r) => (
      <div className="flex items-center gap-1.5">
        <StatusBadge status={r.status} />
        {(r as any).product_status && (r as any).product_status !== 'draft' && (
          <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
            (r as any).product_status === 'approved' ? 'bg-emerald-50 text-emerald-600' :
            (r as any).product_status === 'ready_for_review' ? 'bg-blue-50 text-blue-600' :
            (r as any).product_status === 'missing_info' ? 'bg-amber-50 text-amber-600' :
            'bg-slate-50 text-slate-500'
          }`}>{((r as any).product_status as string).replace(/_/g, ' ')}</span>
        )}
      </div>
    )},
    { key: 'actions', header: '', className: 'w-28', render: (r) => (
      <div className="flex items-center gap-0.5 justify-end" onClick={e => e.stopPropagation()}>
        <button onClick={e => { e.stopPropagation(); onOpenProductDev(r.id); }} title="Product Development" aria-label="Open product development" className="btn-icon"><ClipboardCheck size={13} /></button>
        <button onClick={e => duplicate(r, e)} title="Duplicate" aria-label="Duplicate recipe" className="btn-icon"><Copy size={13} /></button>
        <button onClick={e => { e.stopPropagation(); onEditRecipe(r.id); }} title="Edit" aria-label="Edit recipe" className="btn-icon"><Pencil size={13} /></button>
        <button onClick={e => toggleArchive(r, e)} title="Archive" aria-label={r.status === 'archived' ? 'Restore recipe' : 'Archive recipe'} className="btn-icon">{r.status === 'archived' ? <RotateCcw size={13} /> : <Archive size={13} />}</button>
        <button onClick={e => { e.stopPropagation(); setDeleteConfirm(r); }} title="Delete" aria-label="Delete recipe" className="btn-icon hover:text-rose-600 hover:bg-rose-50"><Trash2 size={13} /></button>
      </div>
    )},
  ];

  return (
    <div className="p-8">
      <div className="page-header">
        <div>
          <h1 className="page-title">Products</h1>
          <p className="page-subtitle">Build and cost your full product range — {recipesWithCosts.filter(r => r.status === 'active').length} active, {recipesWithCosts.filter(r => r.status === 'draft').length} draft</p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-secondary" onClick={() => onNavigate('recipe-import')}><ScanSearch size={14} /> Import Recipe</button>
          <button className="btn-secondary" onClick={exportCsv}><Download size={14} />Export CSV</button>
          <button className="btn-primary" onClick={onNewRecipe}><Plus size={15} />New Recipe</button>
        </div>
      </div>

      <div className="card p-6">
        {loading ? <div className="py-12 text-center text-slate-400">Loading…</div> :
          recipesWithCosts.length === 0 ? (
            <div className="py-16 text-center">
              <div className="w-14 h-14 bg-rose-50 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <ChefHat size={24} className="text-rose-400" />
              </div>
              <h3 className="text-base font-semibold text-slate-800 mb-1">No recipes yet</h3>
              <p className="text-sm text-slate-400 mb-5 max-w-xs mx-auto">Create your first recipe to start calculating costs and margins.</p>
              <button className="btn-primary" onClick={onNewRecipe}><Plus size={15} />New Recipe</button>
            </div>
          ) : (
            <DataTable
              data={filtered}
              columns={columns}
              searchKeys={['name', 'category']}
              searchPlaceholder="Search recipes…"
              emptyMessage="No recipes match your filters."
              onRowClick={(r) => onEditRecipe(r.id)}
              filters={
                <div className="flex items-center gap-2">
                  <select className="select w-36" value={statusFilter} onChange={e => setStatusFilter(e.target.value as 'all' | StatusType | 'draft')}>
                    <option value="all">All status</option>
                    <option value="active">Active</option>
                    <option value="draft">Draft</option>
                    <option value="archived">Archived</option>
                  </select>
                  <select className="select w-44" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
                    {allCategories.map(c => <option key={c} value={c}>{c === 'all' ? 'All categories' : c}</option>)}
                  </select>
                </div>
              }
            />
          )
        }
      </div>

      <ConfirmModal
        open={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={deleteRecipe}
        title="Delete recipe?"
        message={`"${deleteConfirm?.name}" and all its ingredients, packaging lines, and version history will be permanently deleted.`}
        confirmLabel="Delete Recipe"
        destructive
      />
    </div>
  );
}

function ChefHat({ size, className }: { size: number; className?: string }) {
  return <svg width={size} height={size} className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 13.87A4 4 0 0 1 7.41 6a5.11 5.11 0 0 1 1.05-1.54 5 5 0 0 1 7.08 0A5.11 5.11 0 0 1 16.59 6 4 4 0 0 1 18 13.87V21H6Z"/><line x1="6" x2="18" y1="17" y2="17"/></svg>;
}
