import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  FileText, AlertTriangle, CheckCircle, ClipboardCheck,
  FlaskConical, Tag, Download, ChevronRight,
  Copy, RefreshCw, ShieldCheck, AlertCircle, Info, Wand
} from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import { calcRecipeCosts, formatCurrency } from '../lib/calculations';
import { generateDeclaration, generateAllergenAdvice } from '../lib/declaration';
import { calculateNutrition, formatNutritionValue } from '../lib/nutrition';
import { assessProductAllergens } from '../lib/allergens';
import { flattenRecipeLines, loadRecipeTree } from '../lib/subrecipes';
import { useToast } from '../components/Toast';
import ProductWorkflowHeader from '../components/ProductWorkflowHeader';
import { ALLERGEN_LABELS } from '../types/database';
import type {
  Recipe, RecipeIngredient, Ingredient, RecipePackaging, Packaging, IngredientSpec, IngredientAllergen,
  IngredientNutrition, IngredientCompoundItem, IngredientDietary,
  ProductDeclaration, ProductAllergenAssessment, ProductNutrition, ProductApproval,
  ProductStatus, AllergenStatus,
} from '../types/database';
import type { Page } from '../components/Layout';

interface Props {
  recipeId: string;
  onBack: () => void;
  onOpenRecipeBuilder: (id: string) => void;
  onOpenPackagingInfo: (id: string) => void;
  onOpenPackAssistant: (id: string) => void;
  onNavigate: (page: Page) => void;
}

type Tab = 'overview' | 'declaration' | 'allergens' | 'nutrition' | 'approvals';

interface SpecData {
  spec: IngredientSpec | null;
  allergens: IngredientAllergen[];
  nutrition: IngredientNutrition | null;
  compoundItems: IngredientCompoundItem[];
  dietary: IngredientDietary[];
}

export default function ProductDev({ recipeId, onBack, onOpenRecipeBuilder, onOpenPackagingInfo, onOpenPackAssistant, onNavigate }: Props) {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('overview');
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [riLines, setRiLines] = useState<(RecipeIngredient & { ingredient: Ingredient })[]>([]);
  const [rpLines, setRpLines] = useState<(RecipePackaging & { packaging: Packaging })[]>([]);
  const [subrecipeWarnings, setSubrecipeWarnings] = useState<string[]>([]);
  const [specDataMap, setSpecDataMap] = useState<Map<string, SpecData>>(new Map());
  const [declaration, setDeclaration] = useState<ProductDeclaration | null>(null);
  const [allergenAssessments, setAllergenAssessments] = useState<ProductAllergenAssessment[]>([]);
  const [nutrition, setNutrition] = useState<ProductNutrition | null>(null);
  const [approvals, setApprovals] = useState<ProductApproval[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [reviewerName, setReviewerName] = useState('');

  useEffect(() => { load(); }, [recipeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    setLoading(true);
    const { data: rec } = await supabase
      .from('recipes')
      .select(`*, recipe_ingredients(*, ingredient:ingredients(*)), recipe_packaging(*, packaging:packaging(*)), recipe_subrecipes!recipe_subrecipes_recipe_id_fkey(subrecipe_id, quantity, unit)`)
      .eq('id', recipeId).maybeSingle();
    if (!rec) { setLoading(false); return; }
    setRecipe(rec as Recipe);
    setRpLines((rec.recipe_packaging ?? []) as (RecipePackaging & { packaging: Packaging })[]);
    // Include ingredients from subrecipes (scaled) so allergens, nutrition,
    // the declaration and cost cover everything in the product.
    let lines = (rec.recipe_ingredients ?? []) as (RecipeIngredient & { ingredient: Ingredient })[];
    let rollupWarnings: string[] = [];
    if ((rec.recipe_subrecipes ?? []).length > 0) {
      try {
        const tree = await loadRecipeTree(BUSINESS_ID);
        const flat = flattenRecipeLines(recipeId, tree);
        lines = flat.lines;
        rollupWarnings = flat.warnings;
      } catch (e) {
        rollupWarnings = ['Subrecipes could not be loaded — allergens, nutrition and cost may be incomplete. Reload to try again.'];
        console.error(e);
      }
    }
    setSubrecipeWarnings(rollupWarnings);
    setRiLines(lines);

    // Load spec data for each ingredient
    const ingIds = lines.map(l => l.ingredient_id);
    if (ingIds.length > 0) {
      const specRes = await supabase.from('ingredient_specs').select('*').in('ingredient_id', Array.from(new Set(ingIds)));
      const specs = (specRes.data ?? []) as IngredientSpec[];
      const specIds = specs.map(s => s.id);
      // These tables are linked by spec_id (they have no business_id column);
      // workspace access is enforced by the database's security rules.
      const specIdFilter = specIds.length > 0 ? specIds : ['00000000-0000-0000-0000-000000000000'];

      const [allergenRes, nutritionRes, compoundRes, dietaryRes] = await Promise.all([
        supabase.from('ingredient_allergens').select('*').in('spec_id', specIdFilter),
        supabase.from('ingredient_nutrition').select('*').in('spec_id', specIdFilter),
        supabase.from('ingredient_compound_ingredients').select('*').in('spec_id', specIdFilter),
        supabase.from('ingredient_dietary').select('*').in('spec_id', specIdFilter),
      ]);

      const specMap = new Map<string, SpecData>();
      const allAllergens = (allergenRes.data ?? []) as IngredientAllergen[];
      const allNutrition = (nutritionRes.data ?? []) as IngredientNutrition[];
      const allCompound = (compoundRes.data ?? []) as IngredientCompoundItem[];
      const allDietary = (dietaryRes.data ?? []) as IngredientDietary[];

      for (const ingId of ingIds) {
        const spec = specs.find(s => s.ingredient_id === ingId) ?? null;
        const specId = spec?.id ?? '';
        specMap.set(ingId, {
          spec,
          allergens: allAllergens.filter(a => a.spec_id === specId),
          nutrition: allNutrition.find(n => n.spec_id === specId) ?? null,
          compoundItems: allCompound.filter(c => c.spec_id === specId),
          dietary: allDietary.filter(d => d.spec_id === specId),
        });
      }
      setSpecDataMap(specMap);
    }

    // Load existing declaration, allergen assessments, nutrition, approvals
    const [declRes, aaRes, nutRes, apprRes] = await Promise.all([
      supabase.from('product_declarations').select('*').eq('business_id', BUSINESS_ID).eq('recipe_id', recipeId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('product_allergen_assessments').select('*').eq('business_id', BUSINESS_ID).eq('recipe_id', recipeId),
      supabase.from('product_nutrition').select('*').eq('business_id', BUSINESS_ID).eq('recipe_id', recipeId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('product_approvals').select('*').eq('business_id', BUSINESS_ID).eq('recipe_id', recipeId).order('created_at', { ascending: false }),
    ]);
    setDeclaration((declRes.data ?? null) as ProductDeclaration | null);
    setAllergenAssessments((aaRes.data ?? []) as ProductAllergenAssessment[]);
    setNutrition((nutRes.data ?? null) as ProductNutrition | null);
    setApprovals((apprRes.data ?? []) as ProductApproval[]);

    setLoading(false);
  }, [recipeId]);

  // Compute declaration on demand
  const declarationResult = useMemo(() => {
    if (riLines.length === 0 || specDataMap.size === 0) return null;
    const specMap = new Map<string, { spec?: IngredientSpec; compoundItems?: IngredientCompoundItem[]; allergens?: IngredientAllergen[] }>();
    specDataMap.forEach((v, k) => {
      specMap.set(k, { spec: v.spec ?? undefined, compoundItems: v.compoundItems, allergens: v.allergens });
    });
    return generateDeclaration(recipe?.name ?? '', riLines, specMap, {
      rawBatchWeight: recipe?.raw_batch_weight ?? null,
      finishedBatchWeight: recipe?.finished_batch_weight ?? null,
    });
  }, [riLines, specDataMap, recipe]);

  // Compute allergen assessment on demand
  const allergenResult = useMemo(() => {
    if (riLines.length === 0) return null;
    const allergenMap = new Map<string, IngredientAllergen[]>();
    specDataMap.forEach((v, k) => allergenMap.set(k, v.allergens));
    return assessProductAllergens(riLines, allergenMap);
  }, [riLines, specDataMap]);

  // Compute nutrition on demand
  const nutritionResult = useMemo(() => {
    if (riLines.length === 0) return null;
    const nutMap = new Map<string, IngredientNutrition>();
    specDataMap.forEach((v, k) => { if (v.nutrition) nutMap.set(k, v.nutrition); });
    return calculateNutrition(recipeId, riLines, nutMap, {
      rawBatchWeight: recipe?.raw_batch_weight ?? null,
      finishedBatchWeight: recipe?.finished_batch_weight ?? null,
      finishedUnitWeight: recipe?.finished_unit_weight ?? null,
      portionCount: recipe?.portion_count ?? null,
      basis: 'as_sold',
    });
  }, [riLines, specDataMap, recipe, recipeId]);

  const costs = useMemo(() => {
    if (!recipe) return null;
    return calcRecipeCosts(recipe, riLines, rpLines);
  }, [recipe, riLines, rpLines]);

  // Completion check
  const completionChecks = useMemo(() => {
    const checks: Array<{ label: string; done: boolean; link?: Tab }> = [];
    checks.push({ label: 'Recipe has ingredients', done: riLines.length > 0, link: 'overview' });
    checks.push({ label: 'All ingredients have specifications', done: riLines.length > 0 && riLines.every(l => specDataMap.get(l.ingredient_id)?.spec), link: 'declaration' });
    checks.push({ label: 'Declaration generated', done: declaration?.generation_status === 'generated' || declaration?.generation_status === 'approved', link: 'declaration' });
    checks.push({ label: 'Allergen review complete (no unknowns)', done: allergenResult?.isComplete ?? false, link: 'allergens' });
    checks.push({ label: 'Nutrition calculated', done: nutritionResult !== null && nutritionResult.completenessPct >= 100, link: 'nutrition' });
    checks.push({ label: 'Production data filled', done: !!(recipe?.raw_batch_weight && recipe?.finished_batch_weight), link: 'overview' });
    checks.push({ label: 'Packaging info started', done: false, link: 'overview' });
    checks.push({ label: 'All approvals granted', done: approvals.length >= 5 && approvals.every(a => a.status === 'approved'), link: 'approvals' });
    const doneCount = checks.filter(c => c.done).length;
    return { checks, doneCount, total: checks.length };
  }, [riLines, specDataMap, declaration, allergenResult, nutritionResult, recipe, approvals]);

  async function generateDeclarationAction() {
    if (!declarationResult) return;
    setGenerating(true);
    const payload = {
      business_id: BUSINESS_ID,
      recipe_id: recipeId,
      declaration_text: declarationResult.text,
      declaration_html: declarationResult.html,
      quid_data: declarationResult.quidData,
      generation_status: 'generated',
      warnings: declarationResult.warnings,
      generated_at: new Date().toISOString(),
    };
    if (declaration?.id) {
      await supabase.from('product_declarations').update(payload).eq('id', declaration.id);
    } else {
      const { data } = await supabase.from('product_declarations').insert(payload).select().maybeSingle();
      if (data) setDeclaration(data as ProductDeclaration);
    }
    setGenerating(false);
    toast.success('Declaration generated', `${declarationResult.lines.length} ingredients ordered by weight`);
    load();
  }

  async function copyToClipboard(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Copied', label);
    } catch {
      toast.error('Copy failed', 'Could not access clipboard');
    }
  }

  async function saveAllergenAssessment(allergen: string, status: AllergenStatus | 'cross_contact', fields: Partial<ProductAllergenAssessment>) {
    const existing = allergenAssessments.find(a => a.allergen === allergen);
    if (existing) {
      await supabase.from('product_allergen_assessments').update({
        status, ...fields, updated_at: new Date().toISOString(),
      }).eq('id', existing.id);
    } else {
      await supabase.from('product_allergen_assessments').insert({
        business_id: BUSINESS_ID,
        recipe_id: recipeId,
        allergen,
        status,
        ...fields,
      });
    }
    toast.success('Allergen saved', ALLERGEN_LABELS[allergen]);
    load();
  }

  async function saveNutrition() {
    if (!nutritionResult) return;
    const payload = {
      business_id: BUSINESS_ID,
      recipe_id: recipeId,
      basis: 'as_sold',
      energy_kj: nutritionResult.energy_kj,
      energy_kcal: nutritionResult.energy_kcal,
      fat: nutritionResult.fat,
      saturates: nutritionResult.saturates,
      carbohydrate: nutritionResult.carbohydrate,
      sugars: nutritionResult.sugars,
      fibre: nutritionResult.fibre,
      protein: nutritionResult.protein,
      salt: nutritionResult.salt,
      sodium: nutritionResult.sodium,
      source: 'recipe_calculated',
      yield_factor: nutritionResult.yieldFactor,
      calculation_notes: nutritionResult.warnings.join('; '),
      completeness_pct: nutritionResult.completenessPct,
      calculated_at: new Date().toISOString(),
    };
    if (nutrition?.id) {
      await supabase.from('product_nutrition').update(payload).eq('id', nutrition.id);
    } else {
      const { data } = await supabase.from('product_nutrition').insert(payload).select().maybeSingle();
      if (data) setNutrition(data as ProductNutrition);
    }
    toast.success('Nutrition saved', `${nutritionResult.completenessPct.toFixed(0)}% complete`);
    load();
  }

  async function setApproval(type: ProductApproval['approval_type'], status: 'approved' | 'rejected') {
    if (!reviewerName.trim()) {
      toast.error('Reviewer name required', 'Enter your name in the reviewer field');
      return;
    }
    const existing = approvals.find(a => a.approval_type === type);
    const payload = {
      business_id: BUSINESS_ID,
      recipe_id: recipeId,
      approval_type: type,
      status,
      approver: reviewerName.trim(),
      approved_at: status === 'approved' ? new Date().toISOString() : null,
    };
    if (existing) {
      await supabase.from('product_approvals').update(payload).eq('id', existing.id);
    } else {
      await supabase.from('product_approvals').insert(payload);
    }
    toast.success(status === 'approved' ? 'Approved' : 'Rejected', `${type} ${status}`);
    load();
  }

  async function updateProductStatus(newStatus: ProductStatus) {
    await supabase.from('recipes').update({ product_status: newStatus, updated_at: new Date().toISOString() }).eq('id', recipeId);
    setRecipe(r => r ? { ...r, product_status: newStatus } : r);
    toast.success('Status updated', newStatus.replace(/_/g, ' '));
  }

  if (loading) return <div className="p-8 text-slate-400">Loading…</div>;
  if (!recipe) return <div className="p-8 text-slate-400">Recipe not found</div>;

  const productStatus = (recipe as any).product_status as ProductStatus ?? 'draft';

  const STATUS_COLORS: Record<ProductStatus, string> = {
    draft: 'bg-slate-100 text-slate-600',
    missing_info: 'bg-amber-100 text-amber-700',
    ready_for_review: 'bg-blue-100 text-blue-700',
    approved: 'bg-emerald-100 text-emerald-700',
    superseded: 'bg-slate-100 text-slate-400',
  };

  return (
    <div className="flex flex-col h-full overflow-hidden bg-slate-50">
      <ProductWorkflowHeader
        productName={recipe.name}
        productCategory={recipe.category}
        productStatus={productStatus}
        breadcrumbLabel="Product Development"
        onBack={onBack}
        steps={[
          { id: 'recipe', label: 'Recipe', icon: ClipboardCheck, onClick: () => onOpenRecipeBuilder(recipeId), done: riLines.length > 0 },
          { id: 'specs', label: 'Specifications', icon: FileText, onClick: () => onNavigate('specifications'), done: riLines.length > 0 && riLines.every(l => specDataMap.get(l.ingredient_id)?.spec) },
          { id: 'dev', label: 'Dev', icon: ClipboardCheck, onClick: () => setTab('overview'), active: true },
          { id: 'packaging', label: 'Packaging', icon: Tag, onClick: () => onOpenPackagingInfo(recipeId) },
          { id: 'pack-copy', label: 'Pack Copy', icon: Wand, onClick: () => onOpenPackAssistant(recipeId) },
        ]}
        actions={
          <>
            <button className="btn-primary h-8 px-3 text-sm" onClick={() => updateProductStatus('ready_for_review')}>
              <ShieldCheck size={13} />Submit for Review
            </button>
          </>
        }
      />

      {/* Tab bar */}
      <div className="bg-white border-b border-slate-200 px-4 flex items-center gap-1 shrink-0">
        {([
          { id: 'overview' as Tab, label: 'Overview', icon: ClipboardCheck },
          { id: 'declaration' as Tab, label: 'Declaration', icon: FileText },
          { id: 'allergens' as Tab, label: 'Allergens', icon: AlertTriangle },
          { id: 'nutrition' as Tab, label: 'Nutrition', icon: FlaskConical },
          { id: 'approvals' as Tab, label: 'Approvals', icon: ShieldCheck },
        ]).map(t => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                tab === t.id ? 'border-rose-500 text-rose-600' : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              <Icon size={14} />{t.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        <div className="max-w-4xl mx-auto p-6 space-y-4">
          {/* ── Overview tab ── */}
          {tab === 'overview' && (
            <>
              {/* Completion checklist */}
              <div className="card p-5">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <ClipboardCheck size={16} className="text-rose-500" />
                    <span className="font-semibold text-slate-800">Product Completion</span>
                  </div>
                  <span className="text-sm font-bold text-slate-700">{completionChecks.doneCount} of {completionChecks.total}</span>
                </div>
                <div className="space-y-2">
                  {completionChecks.checks.map((c, i) => (
                    <div key={i} className="flex items-center gap-3 py-1.5">
                      {c.done ? (
                        <CheckCircle size={16} className="text-emerald-500 shrink-0" />
                      ) : (
                        <div className="w-4 h-4 rounded-full border-2 border-slate-300 shrink-0" />
                      )}
                      <span className={`text-sm flex-1 ${c.done ? 'text-slate-600' : 'text-slate-700'}`}>{c.label}</span>
                      {!c.done && c.link && (
                        <button onClick={() => setTab(c.link!)} className="text-xs text-rose-500 font-medium hover:text-rose-600">
                          Resolve →
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="mt-4 h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-rose-400 to-rose-500 rounded-full transition-all"
                    style={{ width: `${(completionChecks.doneCount / completionChecks.total) * 100}%` }} />
                </div>
              </div>

              {/* Production data summary */}
              <div className="card p-5">
                <div className="flex items-center gap-2 mb-4">
                  <Info size={16} className="text-slate-400" />
                  <span className="font-semibold text-slate-800">Production Data</span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <DataField label="Raw batch weight" value={recipe.raw_batch_weight ? `${recipe.raw_batch_weight}g` : '—'} />
                  <DataField label="Finished batch weight" value={recipe.finished_batch_weight ? `${recipe.finished_batch_weight}g` : '—'} />
                  <DataField label="Moisture loss" value={recipe.moisture_loss_pct != null ? `${recipe.moisture_loss_pct}%` : '—'} />
                  <DataField label="Physical waste" value={recipe.physical_waste_pct != null ? `${recipe.physical_waste_pct}%` : '—'} />
                  <DataField label="Finished unit weight" value={recipe.finished_unit_weight ? `${recipe.finished_unit_weight}g` : '—'} />
                  <DataField label="Portion count" value={recipe.portion_count ?? '—'} />
                  <DataField label="Product format" value={recipe.product_format ? recipe.product_format.replace(/_/g, ' ') : '—'} />
                  <DataField label="Legal name" value={recipe.legal_name ?? '—'} />
                </div>
                {recipe.raw_batch_weight && recipe.finished_batch_weight && (
                  <div className="mt-3 text-xs text-slate-500 bg-slate-50 rounded-lg p-3">
                    Yield: {((recipe.finished_batch_weight / recipe.raw_batch_weight) * 100).toFixed(1)}% of raw weight
                  </div>
                )}
              </div>

              {/* Cost summary */}
              {costs && (
                <div className="card p-5">
                  <div className="flex items-center gap-2 mb-4">
                    <span className="font-semibold text-slate-800">Cost Summary</span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <DataField label="Cost per unit" value={formatCurrency(costs.costPerUnit)} />
                    <DataField label="Batch cost" value={formatCurrency(costs.totalBatchCost)} />
                    <DataField label="Selling price" value={recipe.selling_price ? formatCurrency(recipe.selling_price) : '—'} />
                    <DataField label="Gross margin" value={recipe.selling_price ? `${costs.grossMarginPct.toFixed(1)}%` : 'Not calculated'} />
                  </div>
                </div>
              )}

              {/* Subrecipe roll-up problems — these mean allergen/nutrition data may be incomplete */}
              {subrecipeWarnings.length > 0 && (
                <div className="card p-5 border-rose-200">
                  <div className="flex items-center gap-2 mb-3">
                    <AlertCircle size={16} className="text-rose-500" />
                    <span className="font-semibold text-slate-800">Subrecipe problems</span>
                  </div>
                  <div className="space-y-2">
                    {subrecipeWarnings.map((w, i) => (
                      <div key={i} className="text-sm text-rose-800 bg-rose-50 rounded-lg p-3">{w}</div>
                    ))}
                  </div>
                </div>
              )}

              {/* Warnings */}
              {(declarationResult?.warnings.length ?? 0) > 0 && (
                <div className="card p-5 border-amber-200">
                  <div className="flex items-center gap-2 mb-3">
                    <AlertCircle size={16} className="text-amber-500" />
                    <span className="font-semibold text-slate-800">Warnings</span>
                  </div>
                  <div className="space-y-2">
                    {declarationResult!.warnings.map((w, i) => (
                      <div key={i} className="text-sm text-amber-800 bg-amber-50 rounded-lg p-3">{w}</div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* ── Declaration tab ── */}
          {tab === 'declaration' && declarationResult && (
            <>
              <div className="card p-5">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <FileText size={16} className="text-rose-500" />
                    <span className="font-semibold text-slate-800">Ingredient Declaration</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button className="btn-secondary h-8 px-3 text-sm" onClick={() => copyToClipboard(declarationResult.text, 'Plain text declaration')}>
                      <Copy size={13} />Copy Text
                    </button>
                    <button className="btn-primary h-8 px-3 text-sm" onClick={generateDeclarationAction} disabled={generating}>
                      <RefreshCw size={13} className={generating ? 'animate-spin' : ''} />
                      {generating ? 'Generating…' : declaration ? 'Regenerate' : 'Generate'}
                    </button>
                  </div>
                </div>

                {/* HTML preview with bold allergens */}
                <div className="bg-slate-50 rounded-xl p-4 mb-4">
                  <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Preview (bold allergens)</div>
                  <div className="text-sm text-slate-800 leading-relaxed" dangerouslySetInnerHTML={{ __html: declarationResult.html }} />
                </div>

                {/* Plain text */}
                <div className="bg-slate-50 rounded-xl p-4 mb-4">
                  <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Plain text</div>
                  <div className="text-sm text-slate-700 font-mono">{declarationResult.text}</div>
                  <p className="text-xs text-amber-600 mt-2">Note: Bold formatting is lost in plain text. Use HTML or copy buttons for formatted output.</p>
                </div>

                {/* Allergen advice */}
                <div className="bg-blue-50 rounded-xl p-4 mb-4">
                  <div className="text-xs font-bold text-blue-400 uppercase tracking-wider mb-1">Allergen Advice</div>
                  <div className="text-sm text-blue-800">{generateAllergenAdvice(declarationResult.lines)}</div>
                </div>

                {/* Ingredient order table */}
                <div className="mb-4">
                  <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Ingredient Order (by weight at incorporation)</div>
                  <div className="overflow-hidden rounded-xl border border-slate-100">
                    <div className="grid grid-cols-12 gap-2 px-4 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider bg-slate-50 border-b border-slate-100">
                      <div className="col-span-5">Ingredient</div>
                      <div className="col-span-2 text-right">Weight (g)</div>
                      <div className="col-span-2 text-right">QUID %</div>
                      <div className="col-span-3">Allergens</div>
                    </div>
                    {declarationResult.lines.map((line, i) => (
                      <div key={i} className="grid grid-cols-12 gap-2 px-4 py-2.5 border-b border-slate-50 last:border-0 text-sm">
                        <div className="col-span-5">
                          <span className="text-slate-800 font-medium">{line.name}</span>
                          {line.isCompound && <span className="text-xs text-slate-400 ml-1">(compound)</span>}
                          {line.hasIncompleteData && <span className="text-xs text-amber-600 ml-1">⚠ incomplete</span>}
                        </div>
                        <div className="col-span-2 text-right font-mono text-slate-600">{line.weightGrams.toFixed(1)}</div>
                        <div className="col-span-2 text-right font-mono text-slate-600">
                          {line.quidPercentage !== null ? (
                            <span title={line.quidRule ?? ''}>{line.quidPercentage.toFixed(1)}%</span>
                          ) : '—'}
                        </div>
                        <div className="col-span-3 text-xs">
                          {line.allergens.length > 0 ? (
                            <span className="text-rose-600">{line.allergens.map(a => ALLERGEN_LABELS[a] || a).join(', ')}</span>
                          ) : <span className="text-slate-300">—</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* QUID data */}
                {declarationResult.quidData.length > 0 && (
                  <div className="mb-4">
                    <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">QUID Calculations</div>
                    <div className="space-y-2">
                      {declarationResult.quidData.map((q, i) => (
                        <div key={i} className="bg-slate-50 rounded-lg p-3 text-sm">
                          <div className="flex justify-between items-center mb-1">
                            <span className="font-medium text-slate-800">{q.name}</span>
                            <span className="font-mono font-bold text-slate-700">{q.percentage?.toFixed(1)}%</span>
                          </div>
                          <div className="text-xs text-slate-500">{q.rule}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Warnings */}
                {declarationResult.warnings.length > 0 && (
                  <div className="space-y-2">
                    {declarationResult.warnings.map((w, i) => (
                      <div key={i} className="text-sm text-amber-800 bg-amber-50 rounded-lg p-3 flex items-start gap-2">
                        <AlertTriangle size={14} className="text-amber-500 shrink-0 mt-0.5" />{w}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* ── Allergens tab ── */}
          {tab === 'allergens' && allergenResult && (
            <>
              <div className="card p-5">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={16} className="text-rose-500" />
                    <span className="font-semibold text-slate-800">Product Allergen Matrix</span>
                  </div>
                  <div className="flex gap-2">
                    <span className="text-xs px-2 py-1 rounded-full bg-rose-50 text-rose-600 font-bold">{allergenResult.presentCount} present</span>
                    <span className="text-xs px-2 py-1 rounded-full bg-amber-50 text-amber-600 font-bold">{allergenResult.precautionaryCount + allergenResult.crossContactCount} precautionary</span>
                    <span className="text-xs px-2 py-1 rounded-full bg-slate-50 text-slate-500 font-bold">{allergenResult.unknownCount} unknown</span>
                  </div>
                </div>

                {!allergenResult.isComplete && (
                  <div className="mb-4 bg-amber-50 border border-amber-200 rounded-lg p-3 flex items-start gap-2">
                    <AlertCircle size={16} className="text-amber-500 shrink-0 mt-0.5" />
                    <div className="text-sm text-amber-800">
                      {allergenResult.unknownCount} allergen(s) have unknown status. All ingredient specifications must be completed before this product can be approved.
                    </div>
                  </div>
                )}

                {/* Allergen matrix */}
                <div className="overflow-hidden rounded-xl border border-slate-100">
                  <div className="grid grid-cols-12 gap-2 px-4 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider bg-slate-50 border-b border-slate-100">
                    <div className="col-span-3">Allergen</div>
                    <div className="col-span-3">Status</div>
                    <div className="col-span-4">Evidence / Source</div>
                    <div className="col-span-2">Specific</div>
                  </div>
                  {allergenResult.results.map(r => {
                    const existing = allergenAssessments.find(a => a.allergen === r.allergen);
                    const status = existing?.status ?? r.status;
                    const statusColor: Record<string, string> = {
                      present: 'bg-rose-50 text-rose-700 border-rose-200',
                      precautionary: 'bg-amber-50 text-amber-700 border-amber-200',
                      cross_contact: 'bg-orange-50 text-orange-700 border-orange-200',
                      unknown: 'bg-slate-50 text-slate-500 border-slate-200',
                      reviewed_absent: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                    };
                    return (
                      <div key={r.allergen} className="grid grid-cols-12 gap-2 px-4 py-3 border-b border-slate-50 last:border-0 items-center text-sm">
                        <div className="col-span-3 font-medium text-slate-800">{ALLERGEN_LABELS[r.allergen]}</div>
                        <div className="col-span-3">
                          <select
                            className={`select text-xs ${statusColor[status] ?? ''}`}
                            value={status}
                            onChange={e => saveAllergenAssessment(r.allergen, e.target.value as any, {
                              evidence: r.sources.join('; ') || null,
                              specific_source: r.specificSource,
                            })}
                          >
                            <option value="present">Present</option>
                            <option value="precautionary">Precautionary</option>
                            <option value="cross_contact">Cross-contact</option>
                            <option value="unknown">Unknown</option>
                            <option value="reviewed_absent">Reviewed absent</option>
                          </select>
                        </div>
                        <div className="col-span-4 text-xs text-slate-500">
                          {r.sources.length > 0 ? r.sources.join('; ') : r.status === 'reviewed_absent' ? 'No ingredients contain this allergen' : 'No data'}
                        </div>
                        <div className="col-span-2 text-xs text-slate-500">{r.specificSource ?? '—'}</div>
                      </div>
                    );
                  })}
                </div>

                {/* Precautionary wording */}
                {allergenResult.precautionaryWording && (
                  <div className="mt-4 bg-orange-50 border border-orange-200 rounded-lg p-4">
                    <div className="text-xs font-bold text-orange-500 uppercase tracking-wider mb-1">Proposed Precautionary Wording</div>
                    <div className="text-sm text-orange-800">{allergenResult.precautionaryWording}</div>
                    <p className="text-xs text-orange-600 mt-2">
                      Generated from supplier declarations and cross-contact assessment only. Do not use as blanket "may contain" without evidence.
                    </p>
                  </div>
                )}

                {/* Consumer advice */}
                <div className="mt-4 bg-blue-50 border border-blue-200 rounded-lg p-4">
                  <div className="text-xs font-bold text-blue-500 uppercase tracking-wider mb-1">Consumer Allergen Advice</div>
                  <div className="text-sm text-blue-800">{allergenResult.consumerAdvice}</div>
                </div>
              </div>
            </>
          )}

          {/* ── Nutrition tab ── */}
          {tab === 'nutrition' && nutritionResult && (
            <>
              <div className="card p-5">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <FlaskConical size={16} className="text-rose-500" />
                    <span className="font-semibold text-slate-800">Nutrition Declaration</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`text-xs px-2 py-1 rounded-full font-bold ${
                      nutritionResult.completenessPct >= 100 ? 'bg-emerald-50 text-emerald-600' :
                      nutritionResult.completenessPct >= 50 ? 'bg-amber-50 text-amber-600' : 'bg-rose-50 text-rose-600'
                    }`}>{nutritionResult.completenessPct.toFixed(0)}% complete</span>
                    <button className="btn-primary h-8 px-3 text-sm" onClick={saveNutrition}>
                      <CheckCircle size={13} />Save Calculation
                    </button>
                  </div>
                </div>

                {/* Yield info */}
                {nutritionResult.yieldFactor !== null && (
                  <div className="mb-4 bg-slate-50 rounded-lg p-3 text-sm text-slate-600">
                    Yield factor: {(nutritionResult.yieldFactor * 100).toFixed(1)}%
                    {nutritionResult.finishedWeightGrams && ` · Finished weight: ${nutritionResult.finishedWeightGrams.toFixed(0)}g`}
                    <span className="ml-2 text-xs text-slate-400">Values are per 100g finished product (as sold)</span>
                  </div>
                )}

                {/* Nutrition table per 100g */}
                <div className="overflow-hidden rounded-xl border border-slate-100 mb-4">
                  <div className="grid grid-cols-3 gap-2 px-4 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider bg-slate-50 border-b border-slate-100">
                    <div>Nutrient</div>
                    <div className="text-right">Per 100g</div>
                    <div className="text-right">Per portion</div>
                  </div>
                  {([
                    { key: 'energy_kj', label: 'Energy', unit: 'kJ' },
                    { key: 'energy_kcal', label: '', unit: 'kcal' },
                    { key: 'fat', label: 'Fat', unit: 'g' },
                    { key: 'saturates', label: 'of which saturates', unit: 'g' },
                    { key: 'carbohydrate', label: 'Carbohydrate', unit: 'g' },
                    { key: 'sugars', label: 'of which sugars', unit: 'g' },
                    { key: 'fibre', label: 'Fibre', unit: 'g' },
                    { key: 'protein', label: 'Protein', unit: 'g' },
                    { key: 'salt', label: 'Salt', unit: 'g' },
                  ]).map(n => {
                    const val100 = nutritionResult[n.key as keyof typeof nutritionResult] as number | null;
                    const valPortion = nutritionResult.perPortion?.[n.key as keyof typeof nutritionResult.perPortion] as number | null;
                    return (
                      <div key={n.key} className="grid grid-cols-3 gap-2 px-4 py-2.5 border-b border-slate-50 last:border-0 text-sm">
                        <div className={n.label.startsWith('of which') ? 'text-slate-500 pl-3' : 'text-slate-800 font-medium'}>
                          {n.label || 'Energy'} {n.unit && <span className="text-xs text-slate-400">({n.unit})</span>}
                        </div>
                        <div className="text-right font-mono text-slate-700">
                          {val100 !== null ? formatNutritionValue(val100, n.key) : <span className="text-amber-500">unknown</span>}
                        </div>
                        <div className="text-right font-mono text-slate-500">
                          {valPortion !== null && valPortion !== undefined && isFinite(valPortion) ? formatNutritionValue(valPortion, n.key) : <span className="text-amber-500">unknown</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Per-portion unavailable warning */}
                {nutritionResult.perPortion === null && (
                  <div className="mb-4 bg-amber-50 border border-amber-200 rounded-lg p-4">
                    <div className="text-xs font-bold text-amber-500 uppercase tracking-wider mb-1">Per-portion values unavailable</div>
                    <div className="text-sm text-amber-800">
                      Finished unit weight is not set. Enter it in the Recipe Builder under Production Data to calculate per-portion nutrition.
                    </div>
                  </div>
                )}

                {/* Missing data warnings */}
                {nutritionResult.missingIngredients.length > 0 && (
                  <div className="mb-4 bg-amber-50 border border-amber-200 rounded-lg p-4">
                    <div className="text-xs font-bold text-amber-500 uppercase tracking-wider mb-2">Missing Nutrition Data</div>
                    <div className="text-sm text-amber-800">
                      {nutritionResult.missingIngredients.length} ingredient(s) have no nutrition data. Their nutrients remain unknown — not zero.
                    </div>
                    <div className="mt-2 text-xs text-amber-700">{nutritionResult.missingIngredients.join(', ')}</div>
                  </div>
                )}

                {/* Calculation notes */}
                {nutritionResult.warnings.length > 0 && (
                  <div className="bg-slate-50 rounded-lg p-4">
                    <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Calculation Notes</div>
                    <div className="space-y-1">
                      {nutritionResult.warnings.map((w, i) => (
                        <div key={i} className="text-xs text-slate-600">{w}</div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Source */}
                <div className="mt-4 flex items-center gap-2 text-xs text-slate-500">
                  <Info size={13} />
                  Source: Recipe-calculated from verified ingredient data. Laboratory results can override declared values while retaining this calculation for comparison.
                </div>
              </div>
            </>
          )}

          {/* ── Approvals tab ── */}
          {tab === 'approvals' && (
            <>
              <div className="card p-5">
                <div className="flex items-center gap-2 mb-4">
                  <ShieldCheck size={16} className="text-rose-500" />
                  <span className="font-semibold text-slate-800">Technical Approvals</span>
                </div>

                {/* Reviewer name */}
                <div className="mb-4">
                  <label className="label">Reviewer / Approver name</label>
                  <input className="input" value={reviewerName} onChange={e => setReviewerName(e.target.value)} placeholder="Enter your name" />
                </div>

                {/* Approval types */}
                <div className="space-y-3">
                  {(([
                    { type: 'spec' as const, label: 'Ingredient Specifications', desc: 'All supplier specifications verified and current' },
                    { type: 'recipe' as const, label: 'Recipe', desc: 'Recipe quantities, yield and production data confirmed' },
                    { type: 'nutrition' as const, label: 'Nutrition', desc: 'Nutrition calculation reviewed and validated' },
                    { type: 'allergen' as const, label: 'Allergen Assessment', desc: 'Allergen matrix and precautionary wording reviewed' },
                    { type: 'packaging_copy' as const, label: 'Packaging Copy', desc: 'All packaging text reviewed and approved' },
                  ]) as Array<{ type: ProductApproval['approval_type']; label: string; desc: string }>).map(a => {
                    const existing = approvals.find(ap => ap.approval_type === a.type);
                    const status = existing?.status ?? 'pending';

                    const blockers: string[] = [];
                    if (a.type === 'spec') {
                      const missingSpecs = riLines.filter(l => !specDataMap.get(l.ingredient_id)?.spec);
                      if (missingSpecs.length > 0) blockers.push(`${missingSpecs.length} ingredient(s) missing specifications`);
                    }
                    if (a.type === 'nutrition') {
                      if (!nutritionResult || nutritionResult.completenessPct < 100) blockers.push(`Nutrition ${nutritionResult?.completenessPct.toFixed(0) ?? 0}% complete — missing data`);
                      if (!recipe?.finished_unit_weight) blockers.push('Finished unit weight not set — per-portion values unavailable');
                    }
                    if (a.type === 'allergen') {
                      if (allergenResult && !allergenResult.isComplete) blockers.push(`${allergenResult.unknownCount} allergen(s) with unknown status`);
                    }
                    if (a.type === 'recipe') {
                      if (riLines.length === 0) blockers.push('Recipe has no ingredients');
                      if (!recipe?.raw_batch_weight || !recipe?.finished_batch_weight) blockers.push('Batch weights not set');
                    }
                    const isBlocked = blockers.length > 0 && status !== 'approved';

                    return (
                      <div key={a.type} className={`rounded-xl border p-4 ${
                        status === 'approved' ? 'border-emerald-200 bg-emerald-50' :
                        status === 'rejected' ? 'border-rose-200 bg-rose-50' : 'border-slate-200 bg-white'
                      }`}>
                        <div className="flex items-center justify-between">
                          <div className="flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-slate-800">{a.label}</span>
                              {status === 'approved' && <CheckCircle size={14} className="text-emerald-500" />}
                              {status === 'rejected' && <AlertCircle size={14} className="text-rose-500" />}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">{a.desc}</div>
                            {isBlocked && (
                              <div className="text-xs text-rose-500 mt-1.5 space-y-0.5">
                                {blockers.map((b, i) => <div key={i}>• {b}</div>)}
                              </div>
                            )}
                            {existing?.approver && (
                              <div className="text-xs text-slate-400 mt-1">By {existing.approver} on {existing.approved_at ? new Date(existing.approved_at).toLocaleDateString('en-GB') : '—'}</div>
                            )}
                          </div>
                          {status !== 'approved' && (
                            <div className="flex gap-2">
                              <button className="btn-secondary h-8 px-3 text-xs" onClick={() => setApproval(a.type, 'rejected')} disabled={isBlocked}>Reject</button>
                              <button className="btn-primary h-8 px-3 text-xs" onClick={() => setApproval(a.type, 'approved')} disabled={isBlocked} title={isBlocked ? 'Resolve blockers first' : ''}>Approve</button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Product status workflow */}
                <div className="mt-6 border-t border-slate-100 pt-4">
                  <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Product Status</div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {(['draft', 'missing_info', 'ready_for_review', 'approved', 'superseded'] as ProductStatus[]).map((s, i, arr) => (
                      <div key={s} className="flex items-center">
                        <button
                          onClick={() => updateProductStatus(s)}
                          className={`text-xs px-3 py-1.5 rounded-lg font-medium transition-colors ${
                            productStatus === s ? STATUS_COLORS[s] : 'bg-slate-50 text-slate-400 hover:bg-slate-100'
                          }`}
                        >
                          {s.replace(/_/g, ' ')}
                        </button>
                        {i < arr.length - 1 && <ChevronRight size={12} className="text-slate-300 mx-0.5" />}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Export section */}
              <div className="card p-5">
                <div className="flex items-center gap-2 mb-4">
                  <Download size={16} className="text-slate-400" />
                  <span className="font-semibold text-slate-800">Exports</span>
                </div>
                <p className="text-sm text-slate-500 mb-4">
                  Export an immutable snapshot of all approved product data. Approved exports remain reproducible after later recipe changes.
                </p>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  <ExportButton label="Ingredient Declaration (HTML)" onClick={() => exportHtml(declaration, recipe, productStatus === 'approved')} />
                  <ExportButton label="Nutrition Table (CSV)" onClick={() => exportNutritionCsv(nutritionResult, recipe, productStatus === 'approved')} />
                  <ExportButton label="Allergen Matrix (CSV)" onClick={() => exportAllergenCsv(allergenResult, recipe, productStatus === 'approved')} />
                  <ExportButton label="Technical Specification (HTML)" onClick={() => exportTechSpec(recipe, declaration, nutritionResult, allergenResult, costs, productStatus === 'approved')} />
                  <ExportButton label="Packaging Brief (HTML)" onClick={() => onOpenPackagingInfo(recipeId)} />
                  <ExportButton label="Full Product Pack (HTML)" onClick={() => exportFullPack(recipe, declaration, nutritionResult, allergenResult, costs)} disabled={productStatus !== 'approved'} />
                </div>
                {productStatus !== 'approved' && (
                  <p className="text-xs text-amber-600 mt-3">Full product pack export requires approved status.</p>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function DataField({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">{label}</div>
      <div className="text-sm font-semibold text-slate-800">{value}</div>
    </div>
  );
}

function ExportButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      className={`btn-secondary text-xs h-9 px-3 ${disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
      onClick={onClick}
      disabled={disabled}
    >
      <Download size={12} />{label}
    </button>
  );
}

async function saveExport(recipeId: string, type: string, snapshot: Record<string, unknown>, status: 'draft' | 'approved') {
  if (status === 'approved') {
    // Approved exports are recorded by the server, which re-checks that all
    // five approvals are in place. If any are missing, record a draft instead.
    const { error } = await supabase.rpc('create_product_export', {
      p_business_id: BUSINESS_ID,
      p_recipe_id: recipeId,
      p_export_type: type,
      p_snapshot: snapshot,
      p_exported_by: 'user',
    });
    if (!error) return;
    console.warn('Approved export not recorded, saving as draft:', error.message);
  }
  await supabase.from('product_exports').insert({
    business_id: BUSINESS_ID,
    recipe_id: recipeId,
    export_type: type,
    snapshot,
    status: 'draft',
    exported_by: 'user',
  });
}

function downloadHtml(filename: string, html: string) {
  const full = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${filename}</title><style>body{font-family:Arial,sans-serif;max-width:800px;margin:40px auto;padding:20px;color:#333}strong{font-weight:bold}table{width:100%;border-collapse:collapse}td,th{padding:8px;border:1px solid #ddd;text-align:left}</style></head><body>${html}</body></html>`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([full], { type: 'text/html' }));
  a.download = filename;
  a.click();
}

function draftBanner(): string {
  return `<div style="border:2px solid #f59e0b;background:#fffbeb;padding:12px;margin-bottom:20px;border-radius:8px"><strong style="color:#b45309">DRAFT — NOT APPROVED FOR PACKAGING</strong><br><span style="font-size:12px;color:#92400e">This export is unapproved. Do not use for packaging production. Data may be incomplete or unverified.</span></div>`;
}

function exportHtml(declaration: ProductDeclaration | null, recipe: Recipe, isApproved: boolean) {
  if (!declaration?.declaration_html) return;
  const banner = isApproved ? '' : draftBanner();
  const dateStr = new Date().toLocaleDateString('en-GB');
  const statusLine = `<p style="font-size:11px;color:#94a3b8">Export ${isApproved ? 'approved' : 'draft'} · ${dateStr} · ${recipe.name}</p>`;
  downloadHtml(`declaration_${recipe.name}.html`, `${banner}${statusLine}<h1>${recipe.name}</h1><p>${declaration.declaration_html}</p>`);
  saveExport(recipe.id, 'html', { declaration }, isApproved ? 'approved' : 'draft');
}

function exportNutritionCsv(nutrition: any, recipe: Recipe, isApproved: boolean) {
  if (!nutrition) return;
  const statusLabel = isApproved ? 'APPROVED' : 'DRAFT — NOT APPROVED FOR PACKAGING';
  const rows = [
    [`Export status: ${statusLabel}`, '', `Date: ${new Date().toLocaleDateString('en-GB')}`],
    ['Nutrient', 'Per 100g', 'Per portion'],
    ['Energy (kJ)', nutrition.energy_kj ?? 'unknown', nutrition.perPortion?.energy_kj ?? 'unknown'],
    ['Energy (kcal)', nutrition.energy_kcal ?? 'unknown', nutrition.perPortion?.energy_kcal ?? 'unknown'],
    ['Fat (g)', nutrition.fat ?? 'unknown', nutrition.perPortion?.fat ?? 'unknown'],
    ['of which saturates (g)', nutrition.saturates ?? 'unknown', nutrition.perPortion?.saturates ?? 'unknown'],
    ['Carbohydrate (g)', nutrition.carbohydrate ?? 'unknown', nutrition.perPortion?.carbohydrate ?? 'unknown'],
    ['of which sugars (g)', nutrition.sugars ?? 'unknown', nutrition.perPortion?.sugars ?? 'unknown'],
    ['Fibre (g)', nutrition.fibre ?? 'unknown', nutrition.perPortion?.fibre ?? 'unknown'],
    ['Protein (g)', nutrition.protein ?? 'unknown', nutrition.perPortion?.protein ?? 'unknown'],
    ['Salt (g)', nutrition.salt ?? 'unknown', nutrition.perPortion?.salt ?? 'unknown'],
  ];
  const csv = rows.map(r => r.map(v => `"${v}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `nutrition_${recipe.name}.csv`;
  a.click();
  saveExport(recipe.id, 'csv', { nutrition }, isApproved ? 'approved' : 'draft');
}

function exportAllergenCsv(allergenResult: any, recipe: Recipe, isApproved: boolean) {
  if (!allergenResult) return;
  const statusLabel = isApproved ? 'APPROVED' : 'DRAFT — NOT APPROVED FOR PACKAGING';
  const rows = [
    [`Export status: ${statusLabel}`, '', '', `Date: ${new Date().toLocaleDateString('en-GB')}`],
    ['Allergen', 'Status', 'Evidence', 'Specific Source'],
  ];
  allergenResult.results.forEach((r: any) => {
    rows.push([ALLERGEN_LABELS[r.allergen] || r.allergen, r.status, r.sources.join('; '), r.specificSource ?? '']);
  });
  const csv = rows.map(r => r.map(v => `"${v}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `allergen_matrix_${recipe.name}.csv`;
  a.click();
  saveExport(recipe.id, 'allergen_matrix', { allergens: allergenResult }, isApproved ? 'approved' : 'draft');
}

function exportTechSpec(recipe: Recipe, declaration: any, nutrition: any, allergenResult: any, costs: any, isApproved: boolean) {
  const banner = isApproved ? '' : draftBanner();
  const blockers: string[] = [];
  if (!declaration?.declaration_html) blockers.push('Ingredient declaration not generated');
  if (allergenResult?.unknownCount > 0) blockers.push(`${allergenResult.unknownCount} allergens with unknown status`);
  if (nutrition?.completenessPct < 100) blockers.push(`Nutrition ${nutrition?.completenessPct?.toFixed(0) ?? 0}% complete — missing data`);
  const blockersHtml = !isApproved && blockers.length > 0
    ? `<div style="border:1px solid #fca5a5;background:#fef2f2;padding:10px;margin-bottom:16px;border-radius:6px"><strong style="color:#dc2626">Blockers before approval:</strong><ul style="margin:6px 0 0 18px;color:#991b1b;font-size:13px">${blockers.map(b => `<li>${b}</li>`).join('')}</ul></div>`
    : '';
  let html = `${banner}${blockersHtml}<h1>Technical Product Specification</h1>`;
  html += `<p style="font-size:11px;color:#94a3b8">Export ${isApproved ? 'approved' : 'draft'} · ${new Date().toLocaleDateString('en-GB')}</p>`;
  html += `<h2>${recipe.name}</h2>`;
  html += `<table><tr><td>Legal name</td><td>${recipe.legal_name ?? recipe.name}</td></tr>`;
  html += `<tr><td>Category</td><td>${recipe.category}</td></tr>`;
  html += `<tr><td>Batch yield</td><td>${recipe.batch_yield} units</td></tr>`;
  html += `<tr><td>Finished unit weight</td><td>${recipe.finished_unit_weight ?? '—'}g</td></tr>`;
  html += `<tr><td>Product format</td><td>${recipe.product_format ?? '—'}</td></tr>`;
  html += `<tr><td>Cost per unit</td><td>£${costs?.costPerUnit.toFixed(4) ?? '—'}</td></tr></table>`;
  if (declaration?.declaration_html) {
    html += `<h3>Ingredient Declaration</h3><p>${declaration.declaration_html}</p>`;
  }
  if (nutrition) {
    html += `<h3>Nutrition (per 100g)</h3><table>`;
    html += `<tr><th>Nutrient</th><th>Per 100g</th></tr>`;
    html += `<tr><td>Energy</td><td>${nutrition.energy_kj ?? '—'} kJ / ${nutrition.energy_kcal ?? '—'} kcal</td></tr>`;
    html += `<tr><td>Fat</td><td>${nutrition.fat ?? '—'}g</td></tr>`;
    html += `<tr><td>of which saturates</td><td>${nutrition.saturates ?? '—'}g</td></tr>`;
    html += `<tr><td>Carbohydrate</td><td>${nutrition.carbohydrate ?? '—'}g</td></tr>`;
    html += `<tr><td>of which sugars</td><td>${nutrition.sugars ?? '—'}g</td></tr>`;
    html += `<tr><td>Protein</td><td>${nutrition.protein ?? '—'}g</td></tr>`;
    html += `<tr><td>Salt</td><td>${nutrition.salt ?? '—'}g</td></tr></table>`;
  }
  if (allergenResult) {
    html += `<h3>Allergen Matrix</h3><table><tr><th>Allergen</th><th>Status</th></tr>`;
    allergenResult.results.forEach((r: any) => {
      html += `<tr><td>${ALLERGEN_LABELS[r.allergen]}</td><td>${r.status}</td></tr>`;
    });
    html += `</table>`;
  }
  downloadHtml(`tech_spec_${recipe.name}.html`, html);
  saveExport(recipe.id, 'technical_spec', { recipe, declaration, nutrition, allergens: allergenResult, costs }, isApproved ? 'approved' : 'draft');
}

function exportFullPack(recipe: Recipe, declaration: any, nutrition: any, allergenResult: any, costs: any) {
  let html = `<h1>Product Pack — ${recipe.name}</h1>`;
  html += `<p><strong>Legal name:</strong> ${recipe.legal_name ?? recipe.name}</p>`;
  html += `<p><strong>Marketing name:</strong> ${recipe.marketing_name ?? '—'}</p>`;
  html += `<p><strong>Descriptor:</strong> ${recipe.product_descriptor ?? '—'}</p>`;
  if (declaration?.declaration_html) {
    html += `<h2>Ingredients</h2><p>${declaration.declaration_html}</p>`;
  }
  if (allergenResult?.consumerAdvice) {
    html += `<p>${allergenResult.consumerAdvice}</p>`;
  }
  if (allergenResult?.precautionaryWording) {
    html += `<p><em>${allergenResult.precautionaryWording}</em></p>`;
  }
  if (nutrition) {
    html += `<h2>Nutrition</h2><table><tr><th>Per 100g</th><th>Value</th></tr>`;
    html += `<tr><td>Energy</td><td>${nutrition.energy_kj ?? '—'} kJ / ${nutrition.energy_kcal ?? '—'} kcal</td></tr>`;
    html += `<tr><td>Fat</td><td>${nutrition.fat ?? '—'}g</td></tr>`;
    html += `<tr><td>of which saturates</td><td>${nutrition.saturates ?? '—'}g</td></tr>`;
    html += `<tr><td>Carbohydrate</td><td>${nutrition.carbohydrate ?? '—'}g</td></tr>`;
    html += `<tr><td>of which sugars</td><td>${nutrition.sugars ?? '—'}g</td></tr>`;
    html += `<tr><td>Protein</td><td>${nutrition.protein ?? '—'}g</td></tr>`;
    html += `<tr><td>Salt</td><td>${nutrition.salt ?? '—'}g</td></tr></table>`;
  }
  downloadHtml(`product_pack_${recipe.name}.html`, html);
  saveExport(recipe.id, 'pdf', { recipe, declaration, nutrition, allergens: allergenResult, costs }, 'approved');
}
