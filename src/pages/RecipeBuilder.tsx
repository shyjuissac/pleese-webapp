import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ArrowLeft, Trash2, Save, CheckCircle, History,
  AlertCircle, Clock, Star, Search, Package, ChefHat,
  ChevronDown, ChevronUp, Plus, Scale, Layers, FileText
} from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import {
  calcRecipeCosts, calcIngredientLineCost, calcPackagingLineCost,
  formatCurrency, marginBgColor
} from '../lib/calculations';
import { RECIPE_TREE_SELECT, subrecipeIngredientLines, wouldCreateCycle, type RecipeNode } from '../lib/subrecipes';
import { MarginBadge } from '../components/Badges';
import Modal from '../components/Modal';
import SpecUpload from '../components/SpecUpload';
import { useToast } from '../components/Toast';
import type { Recipe, Ingredient, Packaging, StatusType, PackUnit, ProductFormat } from '../types/database';

const UNITS: PackUnit[] = ['g', 'kg', 'ml', 'L', 'each'];
const DEFAULT_CATEGORIES = ['Cookies', 'Mini Cheesecakes', 'Chuffles', 'Cheesecakes', 'Sauces', 'Toppings', 'Event Products', 'Wholesale Products', 'Uncategorised'];

interface Props { recipeId: string | null; onBack: () => void; onSaved: (id: string) => void; }
interface RILine { id?: string; ingredient_id: string; quantity: number; unit: PackUnit; ingredient?: Ingredient; }
interface RPLine { id?: string; packaging_id: string; quantity: number; packaging?: Packaging; }
interface SRLine { id?: string; subrecipe_id: string; quantity: number; unit: PackUnit; subrecipe?: Recipe; }

type LeftMode = 'ingredients' | 'packaging' | 'subrecipes';

function emptyForm(): Omit<Recipe, 'id' | 'business_id' | 'created_at' | 'updated_at'> {
  return {
    name: '', category: 'Cookies', batch_yield: 12, finished_unit_size: '',
    labour_time_minutes: 60, labour_rate: 12, overhead_percentage: 10,
    wastage_percentage: 0, target_margin: 65, selling_price: null,
    wholesale_price: null, notes: '', status: 'draft',
    raw_batch_weight: null, finished_batch_weight: null, moisture_loss_pct: null,
    physical_waste_pct: null, finished_unit_weight: null, portion_count: null,
    product_format: null, legal_name: null, marketing_name: null, product_descriptor: null,
  };
}

function loadFavourites(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem('pleese_fav_ing') ?? '[]')); } catch { return new Set(); }
}
function saveFavourites(ids: Set<string>) {
  localStorage.setItem('pleese_fav_ing', JSON.stringify([...ids]));
}

export default function RecipeBuilder({ recipeId, onBack, onSaved }: Props) {
  const toast = useToast();
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [packagingItems, setPackagingItems] = useState<Packaging[]>([]);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [pkgCategories, setPkgCategories] = useState<string[]>([]);
  const [riLines, setRiLines] = useState<RILine[]>([]);
  const [rpLines, setRpLines] = useState<RPLine[]>([]);
  const [srLines, setSrLines] = useState<SRLine[]>([]);
  const [allRecipes, setAllRecipes] = useState<Recipe[]>([]);
  const [recipeTree, setRecipeTree] = useState<RecipeNode[]>([]);
  const [saving, setSaving] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [versions, setVersions] = useState<any[]>([]);
  const [selectedVersion, setSelectedVersion] = useState<any | null>(null);
  const [error, setError] = useState('');
  const [isDirty, setIsDirty] = useState(false);
  const [autoSavedAt, setAutoSavedAt] = useState<string | null>(null);
  const [loadingRecipe, setLoadingRecipe] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Left panel state
  const [leftMode, setLeftMode] = useState<LeftMode>('ingredients');
  const [leftSearch, setLeftSearch] = useState('');
  const [leftCategory, setLeftCategory] = useState('all');
  const [favouriteIds, setFavouriteIds] = useState<Set<string>>(loadFavourites);
  const [recentIds, setRecentIds] = useState<string[]>([]);

  // Centre sections collapsed state
  const [packagingOpen, setPackagingOpen] = useState(true);
  const [costsOpen, setCostsOpen] = useState(true);
  const [subrecipesOpen, setSubrecipesOpen] = useState(true);

  const [form, setForm] = useState<Omit<Recipe, 'id' | 'business_id' | 'created_at' | 'updated_at'>>(emptyForm());
  const [productionOpen, setProductionOpen] = useState(false);
  const [specIngredient, setSpecIngredient] = useState<Ingredient | null>(null);
  const [specIdForModal, setSpecIdForModal] = useState<string | null>(null);
  const [specModalLoading, setSpecModalLoading] = useState(false);
  const [specNeedsCreation, setSpecNeedsCreation] = useState(false);
  const [specCreating, setSpecCreating] = useState(false);

  // Refs for auto-save (avoid stale closures)
  const initializedRef = useRef(false);
  const isDirtyRef = useRef(false);
  const savingRef = useRef(false);
  const formRef = useRef(form);
  const riLinesRef = useRef(riLines);
  const rpLinesRef = useRef(rpLines);
  const srLinesRef = useRef(srLines);
  const recipeIdRef = useRef(recipeId);
  const loadedUpdatedAtRef = useRef<string | null>(null);
  const savedFormSnapshotRef = useRef<string>('');

  useEffect(() => { formRef.current = form; }, [form]);
  useEffect(() => { riLinesRef.current = riLines; }, [riLines]);
  useEffect(() => { rpLinesRef.current = rpLines; }, [rpLines]);
  useEffect(() => { srLinesRef.current = srLines; }, [srLines]);
  useEffect(() => { savingRef.current = saving; }, [saving]);
  useEffect(() => { isDirtyRef.current = isDirty; }, [isDirty]);
  useEffect(() => { recipeIdRef.current = recipeId; }, [recipeId]);

  useEffect(() => { loadMasterData(); }, []);

  useEffect(() => {
    if (recipeId) {
      setLoadingRecipe(true);
      setLoadError(null);
      initializedRef.current = false;
      loadRecipe(recipeId).finally(() => {
        setTimeout(() => { initializedRef.current = true; }, 100);
      });
    } else {
      setForm(emptyForm());
      setRiLines([]);
      setRpLines([]);
      setSrLines([]);
      setLoadError(null);
      initializedRef.current = false;
      setTimeout(() => { initializedRef.current = true; }, 100);
    }
  }, [recipeId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!initializedRef.current) return;
    const currentSnapshot = JSON.stringify({ form, riLines, rpLines, srLines });
    if (currentSnapshot === savedFormSnapshotRef.current) {
      savedFormSnapshotRef.current = '';
      return;
    }
    setIsDirty(true);
    setAutoSavedAt(null);
  }, [form, riLines, rpLines, srLines]);

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (isDirtyRef.current) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      if (isDirtyRef.current && formRef.current.name.trim() && !savingRef.current) {
        performSave(undefined, true);
      }
    }, 30000);
    return () => clearInterval(interval);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadMasterData() {
    const [ingRes, pkgRes, settingsRes, recRes, treeRes] = await Promise.all([
      supabase.from('ingredients').select('*').eq('business_id', BUSINESS_ID).eq('status', 'active').order('name'),
      supabase.from('packaging').select('*').eq('business_id', BUSINESS_ID).eq('status', 'active').order('name'),
      supabase.from('settings').select('key, value').eq('business_id', BUSINESS_ID),
      supabase.from('recipes').select('id, name, category, status').eq('business_id', BUSINESS_ID).neq('id', recipeId ?? '00000000-0000-0000-0000-000000000000').order('name'),
      // All recipes with ingredients, used to cost subrecipes and detect loops
      supabase.from('recipes').select(RECIPE_TREE_SELECT).eq('business_id', BUSINESS_ID),
    ]);
    void settingsRes;
    setIngredients(ingRes.data ?? []);
    setPackagingItems(pkgRes.data ?? []);
    setAllRecipes((recRes.data ?? []) as Recipe[]);
    setRecipeTree((treeRes.data ?? []) as unknown as RecipeNode[]);

    const s = settingsRes.data ?? [];
    const getSetting = (key: string) => s.find((x: any) => x.key === key)?.value;
    const getNum = (key: string, def: number) => { const v = getSetting(key); return v ? parseFloat(v) : def; };

    const cats = getSetting('product_categories');
    if (cats) setCategories(cats.split(',').map((c: string) => c.trim()).filter(Boolean));
    const pkgCats = getSetting('packaging_categories');
    if (pkgCats) setPkgCategories(pkgCats.split(',').map((c: string) => c.trim()).filter(Boolean));

    if (!recipeId) {
      setForm(f => ({
        ...f,
        labour_rate: getNum('default_labour_rate', 12),
        overhead_percentage: getNum('default_overhead_percentage', 10),
        target_margin: getNum('default_target_margin', 65),
      }));
    }
    setTimeout(() => { initializedRef.current = true; }, 100);
  }

  async function loadRecipe(id: string) {
    try {
      const { data, error: err } = await supabase
        .from('recipes')
        .select(`*, recipe_ingredients(*, ingredient:ingredients(*)), recipe_packaging(*, packaging:packaging(*)), recipe_subrecipes!recipe_subrecipes_recipe_id_fkey(*, subrecipe:recipes!recipe_subrecipes_subrecipe_id_fkey(*))`)
        .eq('id', id).maybeSingle();
      setLoadingRecipe(false);
      if (err || !data) {
        setLoadError(err?.message ?? 'Recipe not found');
        return;
      }
      setForm({
        name: data.name, category: data.category, batch_yield: data.batch_yield,
        finished_unit_size: data.finished_unit_size ?? '', labour_time_minutes: data.labour_time_minutes,
        labour_rate: data.labour_rate, overhead_percentage: data.overhead_percentage,
        wastage_percentage: data.wastage_percentage, target_margin: data.target_margin,
        selling_price: data.selling_price, wholesale_price: data.wholesale_price,
        notes: data.notes ?? '', status: data.status,
        raw_batch_weight: data.raw_batch_weight ?? null,
        finished_batch_weight: data.finished_batch_weight ?? null,
        moisture_loss_pct: data.moisture_loss_pct ?? null,
        physical_waste_pct: data.physical_waste_pct ?? null,
        finished_unit_weight: data.finished_unit_weight ?? null,
        portion_count: data.portion_count ?? null,
        product_format: data.product_format ?? null,
        legal_name: data.legal_name ?? null,
        marketing_name: data.marketing_name ?? null,
        product_descriptor: data.product_descriptor ?? null,
      });
      setRiLines((data.recipe_ingredients ?? []).map((ri: any) => ({ id: ri.id, ingredient_id: ri.ingredient_id, quantity: ri.quantity, unit: ri.unit, ingredient: ri.ingredient })));
      setRpLines((data.recipe_packaging ?? []).map((rp: any) => ({ id: rp.id, packaging_id: rp.packaging_id, quantity: rp.quantity, packaging: rp.packaging })));
      setSrLines((data.recipe_subrecipes ?? []).map((sr: any) => ({ id: sr.id, subrecipe_id: sr.subrecipe_id, quantity: sr.quantity, unit: sr.unit, subrecipe: sr.subrecipe })));
      loadedUpdatedAtRef.current = data.updated_at;
    } catch (e) {
      setLoadingRecipe(false);
      setLoadError(e instanceof Error ? e.message : 'Failed to load recipe');
    }
  }

  async function loadVersions() {
    if (!recipeId) return;
    const { data } = await supabase.from('recipe_versions').select('*').eq('recipe_id', recipeId).order('version_number', { ascending: false });
    setVersions(data ?? []);
  }

  const performSave = useCallback(async (newStatus?: StatusType, silent = false) => {
    if (savingRef.current) return; // prevent double-submit

    const currentForm = formRef.current;
    const currentRiLines = riLinesRef.current;
    const currentRpLines = rpLinesRef.current;
    const currentSrLines = srLinesRef.current;
    const currentRecipeId = recipeIdRef.current;

    if (!currentForm.name.trim()) {
      if (!silent) setError('Recipe name is required');
      return;
    }
    setError('');
    setSaving(true);
    savingRef.current = true;

    const recipePayload = {
      id: currentRecipeId ?? null,
      business_id: BUSINESS_ID, name: currentForm.name.trim(), category: currentForm.category,
      batch_yield: currentForm.batch_yield, finished_unit_size: currentForm.finished_unit_size || null,
      labour_time_minutes: currentForm.labour_time_minutes, labour_rate: currentForm.labour_rate,
      overhead_percentage: currentForm.overhead_percentage, wastage_percentage: currentForm.wastage_percentage,
      target_margin: currentForm.target_margin, selling_price: currentForm.selling_price,
      wholesale_price: currentForm.wholesale_price, notes: currentForm.notes || null,
      status: newStatus ?? currentForm.status,
      raw_batch_weight: currentForm.raw_batch_weight,
      finished_batch_weight: currentForm.finished_batch_weight,
      moisture_loss_pct: currentForm.moisture_loss_pct,
      physical_waste_pct: currentForm.physical_waste_pct,
      finished_unit_weight: currentForm.finished_unit_weight,
      portion_count: currentForm.portion_count,
      product_format: currentForm.product_format,
      legal_name: currentForm.legal_name,
      marketing_name: currentForm.marketing_name,
      product_descriptor: currentForm.product_descriptor,
    };

    const ingredientsPayload = currentRiLines.map(l => ({
      ingredient_id: l.ingredient_id, quantity: l.quantity, unit: l.unit,
    }));
    const packagingPayload = currentRpLines.map(l => ({
      packaging_id: l.packaging_id, quantity: l.quantity,
    }));
    const subrecipesPayload = currentSrLines.map(l => ({
      subrecipe_id: l.subrecipe_id, quantity: l.quantity, unit: l.unit,
    }));

    const recipeForCosts = { ...currentForm, id: currentRecipeId ?? '', business_id: BUSINESS_ID, created_at: '', updated_at: '' };
    const riWithIng = currentRiLines.map(l => ({ ...l, id: l.id ?? '', recipe_id: currentRecipeId ?? '', created_at: '', wastage_percentage: 0, notes: null, ingredient: l.ingredient! })).filter(l => l.ingredient);
    const rpWithPkg = currentRpLines.map(l => ({ ...l, id: l.id ?? '', recipe_id: currentRecipeId ?? '', created_at: '', notes: null, packaging: l.packaging! })).filter(l => l.packaging);
    const snapshotSubLines = subrecipeIngredientLines(currentRecipeId ?? null, currentSrLines, recipeTree).lines;
    const snapshotCosts = calcRecipeCosts(recipeForCosts, [...riWithIng, ...snapshotSubLines], rpWithPkg);
    const snapshot = {
      form: { ...currentForm, status: newStatus ?? currentForm.status },
      riLines: currentRiLines.map(l => ({ ...l, ingredient: undefined })),
      rpLines: currentRpLines.map(l => ({ ...l, packaging: undefined })),
      costs: snapshotCosts, savedAt: new Date().toISOString(),
    };

    const { data: savedId, error: saveErr } = await supabase
      .rpc('save_recipe_atomic', {
        p_recipe: recipePayload,
        p_ingredients: ingredientsPayload,
        p_packaging: packagingPayload,
        p_subrecipes: subrecipesPayload,
        p_snapshot: snapshot,
        p_new_status: newStatus ?? null,
        p_expected_updated_at: currentRecipeId ? loadedUpdatedAtRef.current : null,
      });

    if (saveErr || !savedId) {
      const msg = saveErr?.message ?? 'Unknown error';
      if (msg.startsWith('CONFLICT:')) {
        if (!silent) {
 toast.error('Save conflict — recipe was modified elsewhere', 'Another session saved this recipe after you loaded it. Your edits are preserved. Reload the recipe to see their changes, then re-apply your edits.');
        }
      } else {
        if (!silent) toast.error('Save failed', msg);
      }
      setSaving(false);
      savingRef.current = false;
      return;
    }

    const result = savedId as unknown as { id: string; updated_at: string };
    const id = result.id;

    const savedFormBaseline = {
      ...currentForm,
      status: newStatus === 'active' ? 'active' as StatusType : currentForm.status,
    };
    savedFormSnapshotRef.current = JSON.stringify({
      form: savedFormBaseline,
      riLines: currentRiLines,
      rpLines: currentRpLines,
      srLines: currentSrLines,
    });
    setForm(f => ({ ...f, status: newStatus === 'active' ? 'active' : f.status }));
    setIsDirty(false);
    isDirtyRef.current = false;

    if (result.updated_at) loadedUpdatedAtRef.current = result.updated_at;

    if (silent) {
      setAutoSavedAt(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
    } else {
      toast.success(currentRecipeId ? 'Recipe saved' : 'Recipe created', currentForm.name);
    }

    setSaving(false);
    savingRef.current = false;
    onSaved(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function handleBack() {
    if (isDirty && !window.confirm('You have unsaved changes. Leave without saving?')) return;
    onBack();
  }

  function addIngredient(ing: Ingredient) {
    if (riLines.some(l => l.ingredient_id === ing.id)) {
      toast.warning('Already added', `${ing.name} is already in this recipe`);
      return;
    }
    const defaultUnit = (ing.pack_unit === 'kg' ? 'g' : ing.pack_unit === 'L' ? 'ml' : ing.pack_unit) as PackUnit;
    setRiLines(ls => [...ls, { ingredient_id: ing.id, quantity: 0, unit: defaultUnit, ingredient: ing }]);
    setRecentIds(ids => [ing.id, ...ids.filter(id => id !== ing.id)].slice(0, 6));
    setLeftSearch('');
  }

  function addSubrecipe(sr: Recipe) {
    if (recipeId && sr.id === recipeId) {
      toast.warning('Circular reference', 'A recipe cannot contain itself');
      return;
    }
    if (srLines.some(l => l.subrecipe_id === sr.id)) {
      toast.warning('Already added', `${sr.name} is already a subrecipe`);
      return;
    }
    // Block circular references at any depth (A uses B, B uses C, C uses A)
    if (recipeId && wouldCreateCycle(recipeId, sr.id, recipeTree)) {
      toast.error('Circular subrecipe', `${sr.name} already uses this recipe, so it can't be added here`);
      return;
    }
    setSrLines(ls => [...ls, { subrecipe_id: sr.id, quantity: 100, unit: 'g', subrecipe: sr }]);
    setLeftSearch('');
  }

  function addPackaging(pkg: Packaging) {
    if (rpLines.some(l => l.packaging_id === pkg.id)) {
      toast.warning('Already added', `${pkg.name} is already in this recipe`);
      return;
    }
    setRpLines(ls => [...ls, { packaging_id: pkg.id, quantity: 1, packaging: pkg }]);
    setLeftSearch('');
  }

  async function openIngredientSpec(ing: Ingredient) {
    setSpecModalLoading(true);
    setSpecNeedsCreation(false);
    setSpecIngredient(ing);
    const { data: existingSpec } = await supabase
      .from('ingredient_specs')
      .select('id')
      .eq('ingredient_id', ing.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (existingSpec?.id) {
      setSpecIdForModal(existingSpec.id);
    } else {
      setSpecIdForModal(null);
      setSpecNeedsCreation(true);
    }
    setSpecModalLoading(false);
  }

  async function createSpecFromModal() {
    if (!specIngredient) return;
    setSpecCreating(true);
    const { data: newSpec, error } = await supabase
      .from('ingredient_specs')
      .insert({ ingredient_id: specIngredient.id, spec_version: '1', verification_status: 'unverified' })
      .select()
      .maybeSingle();
    if (error || !newSpec) {
      toast.error('Could not create specification', error?.message ?? 'Unknown error');
      setSpecCreating(false);
      return;
    }
    setSpecIdForModal(newSpec.id);
    setSpecNeedsCreation(false);
    setSpecCreating(false);
  }

  function closeIngredientSpec() {
    setSpecIngredient(null);
    setSpecIdForModal(null);
    setSpecNeedsCreation(false);
  }

  function toggleFavourite(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    setFavouriteIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      saveFavourites(next);
      return next;
    });
  }

  const recipe = { ...form, id: recipeId ?? '', business_id: BUSINESS_ID, created_at: '', updated_at: '' };
  const riWithIng = riLines.map(l => ({ ...l, id: l.id ?? '', recipe_id: recipeId ?? '', created_at: '', wastage_percentage: 0, notes: null, ingredient: l.ingredient! })).filter(l => l.ingredient);
  const rpWithPkg = rpLines.map(l => ({ ...l, id: l.id ?? '', recipe_id: recipeId ?? '', created_at: '', notes: null, packaging: l.packaging! })).filter(l => l.packaging);
  // Ingredient cost of subrecipes (scaled to the amount used) is included in the batch cost
  const subrecipeCostLines = useMemo(
    () => subrecipeIngredientLines(recipeId, srLines, recipeTree).lines,
    [recipeId, srLines, recipeTree],
  );
  const costs = useMemo(() => calcRecipeCosts(recipe, [...riWithIng, ...subrecipeCostLines], rpWithPkg), [form, riLines, rpLines, subrecipeCostLines]); // eslint-disable-line react-hooks/exhaustive-deps

  // Left panel filtered lists
  const ingCats = ['all', ...Array.from(new Set(ingredients.map(i => i.category).filter(Boolean))).sort()];
  const pkgCats2 = ['all', ...Array.from(new Set([...pkgCategories, ...packagingItems.map(p => p.category).filter(Boolean)])).sort()];

  const filteredIngredients = useMemo(() => {
    return ingredients.filter(i => {
      const matchSearch = !leftSearch.trim() || i.name.toLowerCase().includes(leftSearch.toLowerCase());
      const matchCat = leftCategory === 'all' || i.category === leftCategory;
      return matchSearch && matchCat;
    });
  }, [ingredients, leftSearch, leftCategory]);

  const filteredPackaging = useMemo(() => {
    return packagingItems.filter(p => {
      const matchSearch = !leftSearch.trim() || p.name.toLowerCase().includes(leftSearch.toLowerCase());
      const matchCat = leftCategory === 'all' || p.category === leftCategory;
      return matchSearch && matchCat;
    });
  }, [packagingItems, leftSearch, leftCategory]);

  const favouriteIngredients = filteredIngredients.filter(i => favouriteIds.has(i.id));
  const recentIngredients = recentIds.map(id => ingredients.find(i => i.id === id)).filter((i): i is Ingredient => !!i && !favouriteIds.has(i.id) && (leftCategory === 'all' || i.category === leftCategory) && (!leftSearch.trim() || i.name.toLowerCase().includes(leftSearch.toLowerCase())));
  const allOtherIngredients = filteredIngredients.filter(i => !favouriteIds.has(i.id) && !recentIds.includes(i.id));

  const alreadyAddedIngIds = new Set(riLines.map(l => l.ingredient_id));
  const alreadyAddedPkgIds = new Set(rpLines.map(l => l.packaging_id));

  return (
    <div className="flex flex-col h-full overflow-hidden bg-slate-50">
      {/* ── Top bar ── */}
      <div className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between shrink-0 z-10">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={handleBack} className="btn-ghost shrink-0 h-8 px-2.5">
            <ArrowLeft size={14} />
            <span className="text-sm hidden sm:inline">Recipes</span>
          </button>
          <span className="text-slate-200 hidden sm:inline">/</span>
          <div className="flex items-center gap-2.5 min-w-0">
            <input
              className="text-[15px] font-semibold text-slate-900 bg-transparent border-0 outline-none focus:ring-0 min-w-0 max-w-xs placeholder:text-slate-300"
              value={form.name}
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              placeholder="Recipe name…"
              disabled={loadingRecipe || !!loadError}
            />
            <StatusPill status={form.status} />
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {error && <span className="text-xs text-rose-600 flex items-center gap-1"><AlertCircle size={12} />{error}</span>}
          {autoSavedAt && !isDirty && (
            <span className="text-xs text-slate-400 flex items-center gap-1 hidden sm:flex">
              <Clock size={11} />Auto-saved {autoSavedAt}
            </span>
          )}
          {isDirty && <span className="text-xs text-amber-500 font-medium hidden sm:inline">Unsaved</span>}
          {recipeId && (
            <button className="btn-ghost h-8 px-2.5 text-xs" onClick={() => { loadVersions(); setHistoryOpen(true); }}>
              <History size={13} />
              <span className="hidden sm:inline">History</span>
            </button>
          )}
          <button className="btn-secondary h-8 px-3 text-sm" onClick={() => performSave(undefined, false)} disabled={saving || loadingRecipe || !!loadError}>
            <Save size={13} />{saving ? 'Saving…' : 'Save'}
          </button>
          {form.status !== 'active'
            ? <button className="btn-primary h-8 px-3 text-sm" onClick={() => performSave('active')} disabled={saving || loadingRecipe || !!loadError}><CheckCircle size={13} />Publish</button>
            : <button className="btn-primary h-8 px-3 text-sm" onClick={() => performSave(undefined, false)} disabled={saving || loadingRecipe || !!loadError}><Save size={13} />Save</button>
          }
        </div>
      </div>

      {/* Loading / error overlay */}
      {(loadingRecipe || loadError) && (
        <div className="flex-1 flex items-center justify-center">
          {loadError ? (
            <div className="text-center max-w-sm">
              <AlertCircle size={32} className="mx-auto mb-3 text-rose-400" />
              <p className="text-sm font-semibold text-slate-700 mb-1">Could not load recipe</p>
              <p className="text-xs text-slate-500 mb-4">{loadError}</p>
              <button onClick={handleBack} className="btn-secondary h-8 px-4 text-sm">Back to Recipes</button>
            </div>
          ) : (
            <div className="text-sm text-slate-400">Loading recipe…</div>
          )}
        </div>
      )}

      {/* ── 3-panel body ── */}
      {!loadingRecipe && !loadError && (
      <div className="flex flex-1 overflow-hidden">

        {/* ── LEFT: Ingredient / Packaging browser ── */}
        <div className="w-64 xl:w-72 bg-white border-r border-slate-200 flex flex-col overflow-hidden shrink-0">
          {/* Mode toggle */}
          <div className="p-3 border-b border-slate-100">
            <div className="flex rounded-lg bg-slate-100 p-0.5">
              <button
                onClick={() => { setLeftMode('ingredients'); setLeftCategory('all'); setLeftSearch(''); }}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-semibold transition-all ${leftMode === 'ingredients' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <ChefHat size={12} />Ingredients
              </button>
              <button
                onClick={() => { setLeftMode('subrecipes'); setLeftCategory('all'); setLeftSearch(''); }}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-semibold transition-all ${leftMode === 'subrecipes' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <Layers size={12} />Subrecipes
              </button>
              <button
                onClick={() => { setLeftMode('packaging'); setLeftCategory('all'); setLeftSearch(''); }}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-semibold transition-all ${leftMode === 'packaging' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <Package size={12} />Packaging
              </button>
            </div>
          </div>

          {/* Search */}
          <div className="px-3 py-2 border-b border-slate-100">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                className="w-full pl-7 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-400 focus:border-transparent"
                value={leftSearch}
                onChange={e => setLeftSearch(e.target.value)}
                placeholder={leftMode === 'ingredients' ? 'Search ingredients…' : 'Search packaging…'}
              />
            </div>
          </div>

          {/* Category chips */}
          <div className="px-3 py-2 flex gap-1.5 flex-wrap border-b border-slate-100">
            {(leftMode === 'ingredients' ? ingCats : pkgCats2).map(cat => (
              <button
                key={cat}
                onClick={() => setLeftCategory(cat)}
                className={`text-[11px] px-2 py-0.5 rounded-full font-medium transition-colors ${leftCategory === cat ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
              >
                {cat === 'all' ? 'All' : cat}
              </button>
            ))}
          </div>

          {/* Items list */}
          <div className="flex-1 overflow-y-auto scrollbar-thin py-1">
            {leftMode === 'ingredients' ? (
              <>
                {/* Favourites */}
                {favouriteIngredients.length > 0 && (
                  <div>
                    <div className="px-3 py-1.5 text-[10px] font-bold text-amber-500 uppercase tracking-widest flex items-center gap-1">
                      <Star size={9} className="fill-amber-400 text-amber-400" />Favourites
                    </div>
                    {favouriteIngredients.map(i => (
                      <IngredientItem
                        key={i.id} item={i} added={alreadyAddedIngIds.has(i.id)}
                        starred={true}
                        onAdd={() => addIngredient(i)}
                        onToggleStar={e => toggleFavourite(i.id, e)}
                      />
                    ))}
                    <div className="mx-3 my-1 border-t border-slate-100" />
                  </div>
                )}
                {/* Recently added */}
                {recentIngredients.length > 0 && (
                  <div>
                    <div className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Recent</div>
                    {recentIngredients.map(i => (
                      <IngredientItem
                        key={i.id} item={i} added={alreadyAddedIngIds.has(i.id)}
                        starred={favouriteIds.has(i.id)}
                        onAdd={() => addIngredient(i)}
                        onToggleStar={e => toggleFavourite(i.id, e)}
                      />
                    ))}
                    <div className="mx-3 my-1 border-t border-slate-100" />
                  </div>
                )}
                {/* All other */}
                {allOtherIngredients.length > 0 && (
                  <div>
                    {(favouriteIngredients.length > 0 || recentIngredients.length > 0) && (
                      <div className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-widest">All</div>
                    )}
                    {allOtherIngredients.map(i => (
                      <IngredientItem
                        key={i.id} item={i} added={alreadyAddedIngIds.has(i.id)}
                        starred={false}
                        onAdd={() => addIngredient(i)}
                        onToggleStar={e => toggleFavourite(i.id, e)}
                      />
                    ))}
                  </div>
                )}
                {filteredIngredients.length === 0 && (
                  <div className="py-8 text-center text-xs text-slate-400">
                    {leftSearch ? 'No ingredients match' : 'No active ingredients'}
                  </div>
                )}
              </>
            ) : leftMode === 'subrecipes' ? (
              <>
                {allRecipes
                  .filter(r => !leftSearch.trim() || r.name.toLowerCase().includes(leftSearch.toLowerCase()))
                  .filter(r => !srLines.some(l => l.subrecipe_id === r.id))
                  .map(r => (
                    <button
                      key={r.id}
                      onClick={() => addSubrecipe(r)}
                      className="w-full px-3 py-2 flex items-center gap-2.5 hover:bg-rose-50/60 transition-colors text-left group"
                    >
                      <div className="w-7 h-7 rounded-lg bg-violet-50 flex items-center justify-center shrink-0">
                        <Layers size={13} className="text-violet-500" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-slate-800 truncate">{r.name}</div>
                        <div className="text-[11px] text-slate-400">{r.category} · {r.status}</div>
                      </div>
                      <Plus size={14} className="text-slate-300 group-hover:text-rose-400 shrink-0" />
                    </button>
                  ))}
                {allRecipes.filter(r => !srLines.some(l => l.subrecipe_id === r.id)).length === 0 && (
                  <div className="py-8 text-center text-xs text-slate-400">
                    {leftSearch ? 'No recipes match' : 'No recipes available'}
                  </div>
                )}
              </>
            ) : (
              <>
                {filteredPackaging.map(p => (
                  <PackagingItem key={p.id} item={p} added={alreadyAddedPkgIds.has(p.id)} onAdd={() => addPackaging(p)} />
                ))}
                {filteredPackaging.length === 0 && (
                  <div className="py-8 text-center text-xs text-slate-400">
                    {leftSearch ? 'No packaging matches' : 'No active packaging'}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Left footer count */}
          <div className="px-3 py-2 border-t border-slate-100 text-[11px] text-slate-400">
            {leftMode === 'ingredients'
              ? `${riLines.length} ingredient${riLines.length !== 1 ? 's' : ''} in recipe`
              : leftMode === 'subrecipes'
              ? `${srLines.length} subrecipe${srLines.length !== 1 ? 's' : ''} in recipe`
              : `${rpLines.length} packaging item${rpLines.length !== 1 ? 's' : ''} in recipe`
            }
          </div>
        </div>

        {/* ── CENTRE: Recipe builder ── */}
        <div className="flex-1 overflow-y-auto scrollbar-thin">
          <div className="max-w-3xl mx-auto px-6 py-5 space-y-4">

            {/* Recipe Info card */}
            <div className="card p-5">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="label">Category</label>
                  <select className="select" value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}>
                    {categories.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label">Status</label>
                  <select className="select" value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value as StatusType }))}>
                    <option value="draft">Draft</option>
                    <option value="active">Active</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
                <div>
                  <label className="label">Batch yield (units)</label>
                  <input className="input" type="number" min="1" step="1" value={form.batch_yield} onChange={e => setForm(f => ({ ...f, batch_yield: Math.max(1, Number(e.target.value)) }))} />
                  <p className="field-hint">{form.batch_yield} finished units per batch</p>
                </div>
                <div>
                  <label className="label">Finished unit size</label>
                  <input className="input" value={form.finished_unit_size ?? ''} onChange={e => setForm(f => ({ ...f, finished_unit_size: e.target.value }))} placeholder="e.g. 45g · 6 inch · 125ml" />
                </div>
                <div className="col-span-2">
                  <label className="label">Notes / Instructions</label>
                  <textarea className="input resize-none" rows={2} value={form.notes ?? ''} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Allergens, storage instructions, production notes…" />
                </div>
              </div>
            </div>

            {/* Production Data card */}
            <div className="card overflow-hidden">
              <button
                className="w-full px-5 py-3.5 border-b border-slate-100 flex items-center justify-between hover:bg-slate-50 transition-colors"
                onClick={() => setProductionOpen(o => !o)}
              >
                <div className="flex items-center gap-2">
                  <Scale size={15} className="text-slate-400" />
                  <span className="font-semibold text-slate-800 text-sm">Production Data</span>
                  {form.product_format && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full font-bold bg-slate-100 text-slate-600">{form.product_format.replace(/_/g, ' ')}</span>
                  )}
                </div>
                {productionOpen ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />}
              </button>

              {productionOpen && (
                <div className="p-5 space-y-4">
                  {/* Product naming */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="col-span-2">
                      <label className="label">Legal name</label>
                      <input className="input" value={form.legal_name ?? ''} onChange={e => setForm(f => ({ ...f, legal_name: e.target.value || null }))} placeholder="e.g. Chocolate Brownie with Belgian Chocolate" />
                      <p className="field-hint">Statutory name shown on packaging</p>
                    </div>
                    <div>
                      <label className="label">Marketing name</label>
                      <input className="input" value={form.marketing_name ?? ''} onChange={e => setForm(f => ({ ...f, marketing_name: e.target.value || null }))} placeholder="e.g. Triple Chocolate Dream" />
                    </div>
                    <div>
                      <label className="label">Product descriptor</label>
                      <input className="input" value={form.product_descriptor ?? ''} onChange={e => setForm(f => ({ ...f, product_descriptor: e.target.value || null }))} placeholder="e.g. Individually wrapped dessert" />
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="label">Product format</label>
                        <select className="select" value={form.product_format ?? ''} onChange={e => setForm(f => ({ ...f, product_format: (e.target.value || null) as ProductFormat | null }))}>
                          <option value="">— Not set —</option>
                          <option value="ambient">Ambient</option>
                          <option value="chilled">Chilled</option>
                          <option value="frozen">Frozen</option>
                          <option value="fresh">Fresh</option>
                          <option value="hot">Hot served</option>
                        </select>
                      </div>
                      <div>
                        <label className="label">Portion count</label>
                        <input className="input" type="number" min="1" step="1" value={form.portion_count ?? ''} onChange={e => setForm(f => ({ ...f, portion_count: e.target.value ? Math.max(1, Number(e.target.value)) : null }))} placeholder="e.g. 12" />
                        <p className="field-hint">Servings per batch (optional)</p>
                      </div>
                    </div>
                  </div>

                  {/* Batch weights */}
                  <div className="border-t border-slate-100 pt-4">
                    <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-3">Batch Composition</div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="label">Raw batch weight (g)</label>
                        <input className="input" type="number" min="0" step="any" value={form.raw_batch_weight ?? ''} onChange={e => setForm(f => ({ ...f, raw_batch_weight: e.target.value ? Number(e.target.value) : null }))} placeholder="—" />
                      </div>
                      <div>
                        <label className="label">Finished batch weight (g)</label>
                        <input className="input" type="number" min="0" step="any" value={form.finished_batch_weight ?? ''} onChange={e => setForm(f => ({ ...f, finished_batch_weight: e.target.value ? Number(e.target.value) : null }))} placeholder="—" />
                      </div>
                      <div>
                        <label className="label">Moisture loss (%)</label>
                        <input className="input" type="number" min="0" max="100" step="0.1" value={form.moisture_loss_pct ?? ''} onChange={e => setForm(f => ({ ...f, moisture_loss_pct: e.target.value ? Math.min(100, Math.max(0, Number(e.target.value))) : null }))} placeholder="—" />
                        <p className="field-hint">Physical weight loss during baking/setting</p>
                      </div>
                      <div>
                        <label className="label">Physical waste (%)</label>
                        <input className="input" type="number" min="0" max="100" step="0.1" value={form.physical_waste_pct ?? ''} onChange={e => setForm(f => ({ ...f, physical_waste_pct: e.target.value ? Math.min(100, Math.max(0, Number(e.target.value))) : null }))} placeholder="—" />
                        <p className="field-hint">Discarded production material (not commercial waste)</p>
                      </div>
                      <div>
                        <label className="label">Finished unit weight (g)</label>
                        <input className="input" type="number" min="0" step="any" value={form.finished_unit_weight ?? ''} onChange={e => setForm(f => ({ ...f, finished_unit_weight: e.target.value ? Number(e.target.value) : null }))} placeholder="—" />
                        <p className="field-hint">Weight of one finished unit for nutrition</p>
                      </div>
                    </div>
                    {form.raw_batch_weight && form.finished_batch_weight && (
                      <div className="mt-3 text-xs text-slate-500 bg-slate-50 rounded-lg p-3">
                        Yield: {(((form.finished_batch_weight / form.raw_batch_weight) * 100).toFixed(1))}% of raw weight
                        {form.raw_batch_weight > form.finished_batch_weight && (
                          <span className="ml-2 text-amber-600">· {((form.raw_batch_weight - form.finished_batch_weight) / form.raw_batch_weight * 100).toFixed(1)}% lost</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Ingredients section */}
            <div className="card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ChefHat size={15} className="text-rose-400" />
                  <span className="font-semibold text-slate-800 text-sm">Ingredients</span>
                  {riLines.length > 0 && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full font-bold bg-rose-50 text-rose-600">{riLines.length}</span>
                  )}
                </div>
                <span className="text-sm font-bold text-slate-700">{formatCurrency(costs.totalIngredientCost)}</span>
              </div>

              {riLines.length === 0 ? (
                <div className="px-5 py-8 text-center">
                  <p className="text-sm text-slate-400">Click an ingredient on the left to add it to this recipe</p>
                </div>
              ) : (
                <div>
                  <div className="grid grid-cols-12 gap-2 px-5 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-50">
                    <div className="col-span-5">Ingredient</div>
                    <div className="col-span-3">Quantity</div>
                    <div className="col-span-2">Unit</div>
                    <div className="col-span-2 text-right">Cost</div>
                  </div>
                  {riLines.map((line, i) => {
                    const ing = line.ingredient!;
                    const lineCost = ing ? calcIngredientLineCost({ ...line, id: line.id ?? '', recipe_id: '', created_at: '', wastage_percentage: 0, notes: null, ingredient: ing }) : 0;
                    return (
                      <div key={line.ingredient_id + i} className="grid grid-cols-12 gap-2 items-center px-5 py-2.5 border-b border-slate-50 last:border-0 hover:bg-slate-50/60 transition-colors group">
                        <div className="col-span-5">
                          <div className="flex items-center gap-1.5">
                            <div className="text-sm font-medium text-slate-900">{ing?.name ?? '—'}</div>
                            {ing && (
                              <button
                                onClick={() => openIngredientSpec(ing)}
                                title="Add ingredient information — upload spec or take packaging photos"
                                className="btn-icon w-5 h-5 text-slate-300 hover:text-rose-500 hover:bg-rose-50"
                              >
                                <FileText size={11} />
                              </button>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono">£{Number(ing?.price_per_base_unit ?? 0).toFixed(6)}/{ing?.base_unit}</div>
                        </div>
                        <div className="col-span-3">
                          <input
                            type="number" min="0" step="any"
                            className="input text-sm py-1 ingredient-qty-input"
                            value={line.quantity || ''} placeholder="0"
                            onChange={e => setRiLines(ls => ls.map((l, j) => j === i ? { ...l, quantity: Number(e.target.value) } : l))}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const inputs = document.querySelectorAll<HTMLInputElement>('.ingredient-qty-input');
                                if (inputs[i + 1]) inputs[i + 1].focus();
                              }
                            }}
                          />
                        </div>
                        <div className="col-span-2">
                          <select className="select text-sm py-1" value={line.unit} onChange={e => setRiLines(ls => ls.map((l, j) => j === i ? { ...l, unit: e.target.value as PackUnit } : l))}>
                            {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                          </select>
                        </div>
                        <div className="col-span-1 text-right text-sm font-mono font-semibold text-slate-800">{formatCurrency(lineCost)}</div>
                        <div className="col-span-1 flex justify-end opacity-0 group-hover:opacity-100 transition-opacity">
                          <button onClick={() => setRiLines(ls => ls.filter((_, j) => j !== i))} className="btn-icon w-6 h-6 hover:text-rose-600 hover:bg-rose-50"><Trash2 size={11} /></button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Subrecipes section */}
            <div className="card overflow-hidden">
              <button
                className="w-full px-5 py-3.5 border-b border-slate-100 flex items-center justify-between hover:bg-slate-50 transition-colors"
                onClick={() => setSubrecipesOpen(o => !o)}
              >
                <div className="flex items-center gap-2">
                  <Layers size={15} className="text-violet-400" />
                  <span className="font-semibold text-slate-800 text-sm">Subrecipes</span>
                  {srLines.length > 0 && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full font-bold bg-violet-50 text-violet-600">{srLines.length}</span>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  {subrecipesOpen ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />}
                </div>
              </button>

              {subrecipesOpen && (
                srLines.length === 0 ? (
                  <div className="px-5 py-6 text-center">
                    <p className="text-sm text-slate-400">Switch to Subrecipes in the left panel to add nested recipes like cookie dough, biscuit base, or caramel</p>
                  </div>
                ) : (
                  <div>
                    <div className="grid grid-cols-12 gap-2 px-5 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-50">
                      <div className="col-span-5">Subrecipe</div>
                      <div className="col-span-3">Quantity</div>
                      <div className="col-span-2">Unit</div>
                      <div className="col-span-2"></div>
                    </div>
                    {srLines.map((line, i) => (
                      <div key={line.subrecipe_id + i} className="grid grid-cols-12 gap-2 items-center px-5 py-2.5 border-b border-slate-50 last:border-0 hover:bg-slate-50/60 transition-colors group">
                        <div className="col-span-5">
                          <div className="text-sm font-medium text-slate-900">{line.subrecipe?.name ?? '—'}</div>
                          <div className="text-[11px] text-slate-400">{line.subrecipe?.category}</div>
                        </div>
                        <div className="col-span-3">
                          <input
                            type="number" min="0" step="any"
                            className="input text-sm py-1"
                            value={line.quantity || ''} placeholder="0"
                            onChange={e => setSrLines(ls => ls.map((l, j) => j === i ? { ...l, quantity: Number(e.target.value) } : l))}
                          />
                        </div>
                        <div className="col-span-2">
                          <select className="select text-sm py-1" value={line.unit} onChange={e => setSrLines(ls => ls.map((l, j) => j === i ? { ...l, unit: e.target.value as PackUnit } : l))}>
                            {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                          </select>
                        </div>
                        <div className="col-span-2 flex justify-end opacity-0 group-hover:opacity-100 transition-opacity">
                          <button onClick={() => setSrLines(ls => ls.filter((_, j) => j !== i))} className="btn-icon w-6 h-6 hover:text-rose-600 hover:bg-rose-50"><Trash2 size={11} /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>

            {/* Packaging section */}
            <div className="card overflow-hidden">
              <button
                className="w-full px-5 py-3.5 border-b border-slate-100 flex items-center justify-between hover:bg-slate-50 transition-colors"
                onClick={() => setPackagingOpen(o => !o)}
              >
                <div className="flex items-center gap-2">
                  <Package size={15} className="text-slate-400" />
                  <span className="font-semibold text-slate-800 text-sm">Packaging</span>
                  {rpLines.length > 0 && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full font-bold bg-slate-100 text-slate-600">{rpLines.length}</span>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold text-slate-700">{formatCurrency(costs.totalPackagingCost)}</span>
                  {packagingOpen ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />}
                </div>
              </button>

              {packagingOpen && (
                rpLines.length === 0 ? (
                  <div className="px-5 py-6 text-center">
                    <p className="text-sm text-slate-400">Switch to Packaging in the left panel to add items</p>
                  </div>
                ) : (
                  <div>
                    <div className="grid grid-cols-10 gap-2 px-5 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-50">
                      <div className="col-span-6">Item</div>
                      <div className="col-span-2">Qty / batch</div>
                      <div className="col-span-2 text-right">Cost</div>
                    </div>
                    {rpLines.map((line, i) => {
                      const pkg = line.packaging!;
                      const lineCost = pkg ? calcPackagingLineCost({ ...line, id: line.id ?? '', recipe_id: '', created_at: '', notes: null, packaging: pkg }) : 0;
                      return (
                        <div key={line.packaging_id + i} className="grid grid-cols-10 gap-2 items-center px-5 py-2.5 border-b border-slate-50 last:border-0 hover:bg-slate-50/60 transition-colors group">
                          <div className="col-span-6">
                            <div className="text-sm font-medium text-slate-900">{pkg?.name ?? '—'}</div>
                            <div className="text-[11px] text-slate-400 font-mono">£{Number(pkg?.cost_per_item ?? 0).toFixed(6)}/item</div>
                          </div>
                          <div className="col-span-2">
                            <input type="number" min="1" step="1" className="input text-sm py-1" value={line.quantity}
                              onChange={e => setRpLines(ls => ls.map((l, j) => j === i ? { ...l, quantity: Math.max(1, Number(e.target.value)) } : l))} />
                          </div>
                          <div className="col-span-1 text-right text-sm font-mono font-semibold text-slate-800">{formatCurrency(lineCost)}</div>
                          <div className="col-span-1 flex justify-end opacity-0 group-hover:opacity-100 transition-opacity">
                            <button onClick={() => setRpLines(ls => ls.filter((_, j) => j !== i))} className="btn-icon w-6 h-6 hover:text-rose-600 hover:bg-rose-50"><Trash2 size={11} /></button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              )}
            </div>

            {/* Labour & Overheads */}
            <div className="card overflow-hidden">
              <button
                className="w-full px-5 py-3.5 border-b border-slate-100 flex items-center justify-between hover:bg-slate-50 transition-colors"
                onClick={() => setCostsOpen(o => !o)}
              >
                <span className="font-semibold text-slate-800 text-sm">Labour & Overheads</span>
                <div className="flex items-center gap-3">
                  <span className="text-sm text-slate-500">{formatCurrency(costs.labourCost + costs.overheadCost)}</span>
                  {costsOpen ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />}
                </div>
              </button>

              {costsOpen && (
                <div className="p-5 grid grid-cols-2 gap-4">
                  <div>
                    <label className="label">Labour time (minutes)</label>
                    <input className="input" type="number" min="0" step="1" value={form.labour_time_minutes}
                      onChange={e => setForm(f => ({ ...f, labour_time_minutes: Math.max(0, Number(e.target.value)) }))} />
                    <p className="field-hint">{(form.labour_time_minutes / 60).toFixed(2)} hrs</p>
                  </div>
                  <div>
                    <label className="label">Labour rate (£/hour)</label>
                    <input className="input" type="number" min="0" step="0.01" value={form.labour_rate}
                      onChange={e => setForm(f => ({ ...f, labour_rate: Math.max(0, Number(e.target.value)) }))} />
                    <p className="field-hint">UK NMW: £11.44/hr</p>
                  </div>
                  <div>
                    <label className="label">Overhead % (of sub-total)</label>
                    <input className="input" type="number" min="0" max="100" step="0.1" value={form.overhead_percentage}
                      onChange={e => setForm(f => ({ ...f, overhead_percentage: Math.min(100, Math.max(0, Number(e.target.value))) }))} />
                    <p className="field-hint">Rent, utilities, equipment</p>
                  </div>
                  <div>
                    <label className="label">Recipe wastage %</label>
                    <input className="input" type="number" min="0" max="100" step="0.1" value={form.wastage_percentage}
                      onChange={e => setForm(f => ({ ...f, wastage_percentage: Math.min(100, Math.max(0, Number(e.target.value))) }))} />
                    <p className="field-hint">Broken items, test batches</p>
                  </div>
                </div>
              )}
            </div>

          </div>
        </div>

        {/* ── RIGHT: Live cost summary ── */}
        <div className="w-72 xl:w-80 bg-white border-l border-slate-200 flex flex-col overflow-hidden shrink-0">
          <div className="overflow-y-auto scrollbar-thin flex-1">

            {/* Hero cost per unit */}
            <div className="p-5 border-b border-slate-100 bg-gradient-to-br from-slate-900 to-slate-800">
              <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">Cost per Unit</div>
              <div className="text-3xl font-bold text-white tracking-tight">{formatCurrency(costs.costPerUnit)}</div>
              <div className="text-xs text-slate-400 mt-1">batch of {form.batch_yield} → {formatCurrency(costs.totalBatchCost)}</div>
            </div>

            {/* Cost breakdown */}
            <div className="p-4 border-b border-slate-100">
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">Cost Breakdown</div>
              <div className="space-y-2 text-sm">
                <CostLine label="Ingredients" value={costs.totalIngredientCost} sub={`${riLines.length} items`} />
                <CostLine label="Packaging" value={costs.totalPackagingCost} sub={`${rpLines.length} items`} />
                <CostLine label={`Labour (${form.labour_time_minutes}min)`} value={costs.labourCost} />
                <CostLine label={`Overhead (${form.overhead_percentage}%)`} value={costs.overheadCost} />
                {form.wastage_percentage > 0 && (
                  <CostLine label={`Wastage (${form.wastage_percentage}%)`} value={costs.totalBatchCost - (costs.totalIngredientCost + costs.totalPackagingCost + costs.labourCost + costs.overheadCost)} />
                )}
                <div className="pt-2 mt-2 border-t-2 border-slate-200 flex justify-between items-center font-bold">
                  <span className="text-slate-800">Batch total</span>
                  <span className="font-mono text-slate-900">{formatCurrency(costs.totalBatchCost)}</span>
                </div>
              </div>
            </div>

            {/* Target margin & recommended price */}
            <div className="p-4 border-b border-slate-100">
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">Target Margin</div>
              <div className="flex items-center gap-2 mb-3">
                <input
                  type="range" min="0" max="90" step="1"
                  value={form.target_margin}
                  onChange={e => setForm(f => ({ ...f, target_margin: Number(e.target.value) }))}
                  className="flex-1 accent-rose-500"
                />
                <span className="text-sm font-bold text-slate-900 w-10 text-right">{form.target_margin}%</span>
              </div>
              <div className="bg-rose-50 rounded-xl p-3 border border-rose-100">
                <div className="text-[10px] text-rose-500 font-bold uppercase tracking-wider mb-0.5">Recommended sell price</div>
                <div className="text-xl font-bold text-rose-700">{formatCurrency(costs.recommendedSellingPrice)}</div>
                <div className="text-xs text-rose-400 mt-0.5">Wholesale: {formatCurrency(costs.recommendedWholesalePrice)}</div>
              </div>
            </div>

            {/* Actual pricing inputs */}
            <div className="p-4 border-b border-slate-100">
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">Actual Pricing</div>
              <div className="space-y-3">
                <div>
                  <label className="label text-xs">Selling price (£)</label>
                  <div className="relative">
                    <input
                      className="input text-sm"
                      type="number" min="0" step="0.01"
                      value={form.selling_price ?? ''}
                      onChange={e => setForm(f => ({ ...f, selling_price: e.target.value ? Number(e.target.value) : null }))}
                      placeholder={costs.recommendedSellingPrice.toFixed(2)}
                    />
                  </div>
                  {form.selling_price && (
                    <div className="mt-1.5 flex items-center justify-between">
                      <span className="text-xs text-slate-500">Retail margin</span>
                      <MarginBadge margin={costs.grossMarginPct} target={form.target_margin} />
                    </div>
                  )}
                </div>
                <div>
                  <label className="label text-xs">Wholesale price (£)</label>
                  <input
                    className="input text-sm"
                    type="number" min="0" step="0.01"
                    value={form.wholesale_price ?? ''}
                    onChange={e => setForm(f => ({ ...f, wholesale_price: e.target.value ? Number(e.target.value) : null }))}
                    placeholder={costs.recommendedWholesalePrice.toFixed(2)}
                  />
                  {form.wholesale_price && (
                    <div className="mt-1.5 flex items-center justify-between">
                      <span className="text-xs text-slate-500">Wholesale margin</span>
                      <MarginBadge margin={costs.wholesaleMarginPct} target={form.target_margin * 0.7} />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Margin summary */}
            {form.selling_price && (
              <div className="p-4">
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">Margin Analysis</div>
                <div className={`rounded-xl p-3 border text-sm ${marginBgColor(costs.grossMarginPct, form.target_margin)}`}>
                  <div className="flex justify-between items-center">
                    <span className="font-semibold">Gross profit / unit</span>
                    <span className="font-mono font-bold">{formatCurrency(costs.grossProfitPerUnit)}</span>
                  </div>
                  <div className="flex justify-between items-center mt-1">
                    <span>Retail margin</span>
                    <span className="font-bold">{costs.grossMarginPct.toFixed(1)}%</span>
                  </div>
                  <div className={`text-xs mt-2 opacity-80`}>
                    {costs.grossMarginPct >= form.target_margin
                      ? `+${(costs.grossMarginPct - form.target_margin).toFixed(1)}% above target`
                      : `-${(form.target_margin - costs.grossMarginPct).toFixed(1)}% below target`
                    }
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {/* ── Version history modal ── */}
      <Modal open={historyOpen} onClose={() => { setHistoryOpen(false); setSelectedVersion(null); }} title="Version History" size="xl">
        <div className="flex gap-4 h-[480px]">
          <div className="w-56 shrink-0 border-r border-slate-100 pr-4 overflow-y-auto scrollbar-thin space-y-1">
            {versions.length === 0 ? (
              <p className="text-xs text-slate-400 text-center pt-8">No versions saved yet</p>
            ) : versions.map(v => (
              <button
                key={v.id}
                onClick={() => setSelectedVersion(v)}
                className={`w-full text-left px-3 py-2.5 rounded-lg text-sm transition-colors ${selectedVersion?.id === v.id ? 'bg-rose-50 text-rose-700 font-semibold' : 'hover:bg-slate-50 text-slate-700'}`}
              >
                <div className="font-medium">v{v.version_number}</div>
                <div className="text-xs text-slate-400 mt-0.5">{new Date(v.created_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto scrollbar-thin">
            {!selectedVersion ? (
              <div className="h-full flex items-center justify-center text-slate-400 text-sm">Select a version to view snapshot</div>
            ) : <VersionDetail version={selectedVersion} />}
          </div>
        </div>
      </Modal>

      {/* ── Ingredient spec modal ── */}
      <Modal
        open={!!specIngredient}
        onClose={closeIngredientSpec}
        title={specIngredient ? `Ingredient information — ${specIngredient.name}` : 'Ingredient information'}
        size="xl"
      >
        {specModalLoading ? (
          <div className="py-12 text-center text-sm text-slate-400">Loading…</div>
        ) : specNeedsCreation ? (
          <div className="py-8 text-center max-w-sm mx-auto">
            <FileText size={32} className="mx-auto mb-3 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700 mb-1">No specification yet</p>
            <p className="text-xs text-slate-500 mb-4">
              {specIngredient?.name} doesn't have a specification record. Create one to start adding supplier declarations, allergens, and nutrition data.
            </p>
            <button onClick={createSpecFromModal} disabled={specCreating} className="btn-primary h-9 px-4 text-sm">
              {specCreating ? 'Creating…' : 'Create specification'}
            </button>
          </div>
        ) : !specIdForModal ? (
          <div className="py-12 text-center text-sm text-slate-400">No specification found.</div>
        ) : (
          <SpecUpload
            specId={specIdForModal}
            ingredientId={specIngredient?.id}
            compact={false}
            onManualEntry={undefined}
          />
        )}
      </Modal>
    </div>
  );
}

// ── Left panel item components ──

function IngredientItem({ item, added, starred, onAdd, onToggleStar }: {
  item: Ingredient; added: boolean; starred: boolean;
  onAdd: () => void; onToggleStar: (e: React.MouseEvent) => void;
}) {
  return (
    <button
      onClick={onAdd}
      className={`w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-rose-50 transition-colors group ${added ? 'opacity-50' : ''}`}
    >
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-slate-900 truncate">{item.name}</div>
        <div className="text-[11px] text-slate-400 font-mono">£{Number(item.price_per_base_unit).toFixed(4)}/{item.base_unit}</div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {added ? (
          <span className="text-[10px] text-rose-400 font-semibold">✓</span>
        ) : (
          <Plus size={12} className="text-slate-300 group-hover:text-rose-500 transition-colors" />
        )}
        <button
          onClick={onToggleStar}
          className={`p-0.5 rounded transition-colors ${starred ? 'text-amber-400' : 'text-slate-200 hover:text-amber-300'}`}
        >
          <Star size={11} className={starred ? 'fill-amber-400' : ''} />
        </button>
      </div>
    </button>
  );
}

function PackagingItem({ item, added, onAdd }: {
  item: Packaging; added: boolean; onAdd: () => void;
}) {
  return (
    <button
      onClick={onAdd}
      className={`w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-rose-50 transition-colors group ${added ? 'opacity-50' : ''}`}
    >
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-slate-900 truncate">{item.name}</div>
        <div className="text-[11px] text-slate-400 font-mono">£{Number(item.cost_per_item).toFixed(4)}/item</div>
      </div>
      {added
        ? <span className="text-[10px] text-rose-400 font-semibold shrink-0">✓</span>
        : <Plus size={12} className="text-slate-300 group-hover:text-rose-500 transition-colors shrink-0" />
      }
    </button>
  );
}

// ── Right panel helpers ──

function CostLine({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return (
    <div className="flex items-center justify-between">
      <div>
        <span className="text-slate-600">{label}</span>
        {sub && <span className="text-xs text-slate-400 ml-1.5">{sub}</span>}
      </div>
      <span className="font-mono text-slate-800 text-sm">{formatCurrency(value)}</span>
    </div>
  );
}

// ── Status pill ──

function StatusPill({ status }: { status: StatusType }) {
  const styles: Record<StatusType, string> = {
    active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    draft: 'bg-amber-50 text-amber-700 border-amber-200',
    archived: 'bg-slate-100 text-slate-500 border-slate-200',
  };
  return <span className={`text-[11px] px-2 py-0.5 rounded-md font-bold border uppercase tracking-wider ${styles[status]}`}>{status}</span>;
}

// ── Version history detail ──

function VersionDetail({ version }: { version: any }) {
  const snap = version.snapshot;
  if (!snap) return <div className="text-slate-400 text-sm">No snapshot data</div>;
  const { form, costs } = snap;
  return (
    <div className="space-y-4 text-sm">
      <div className="bg-slate-50 rounded-xl p-4 border border-slate-100">
        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">v{version.version_number} — {new Date(version.created_at).toLocaleString('en-GB')}</p>
        <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
          {form && <>
            <KV k="Name" v={form.name} />
            <KV k="Category" v={form.category} />
            <KV k="Status" v={form.status} />
            <KV k="Batch yield" v={`${form.batch_yield} units`} />
            <KV k="Target margin" v={`${form.target_margin}%`} />
            <KV k="Selling price" v={form.selling_price ? `£${Number(form.selling_price).toFixed(2)}` : '—'} />
            <KV k="Wholesale price" v={form.wholesale_price ? `£${Number(form.wholesale_price).toFixed(2)}` : '—'} />
            <KV k="Labour time" v={`${form.labour_time_minutes}min`} />
            <KV k="Labour rate" v={`£${form.labour_rate}/hr`} />
            <KV k="Overhead" v={`${form.overhead_percentage}%`} />
          </>}
        </div>
      </div>
      {costs && (
        <div className="bg-slate-50 rounded-xl p-4 border border-slate-100">
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Costs at this version</p>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
            <KV k="Cost per unit" v={`£${Number(costs.costPerUnit ?? 0).toFixed(4)}`} />
            <KV k="Total batch" v={`£${Number(costs.totalBatchCost ?? 0).toFixed(4)}`} />
            <KV k="Retail margin" v={costs.grossMarginPct != null ? `${Number(costs.grossMarginPct).toFixed(1)}%` : '—'} />
            <KV k="Wholesale margin" v={costs.wholesaleMarginPct != null ? `${Number(costs.wholesaleMarginPct).toFixed(1)}%` : '—'} />
          </div>
        </div>
      )}
    </div>
  );
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-2">
      <span className="text-slate-400 shrink-0 w-28">{k}</span>
      <span className="font-medium text-slate-900 truncate">{v}</span>
    </div>
  );
}
