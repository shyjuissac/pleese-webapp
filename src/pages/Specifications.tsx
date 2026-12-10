import { useState, useEffect, useMemo } from 'react';
import {
  FileText, Search, ChevronRight, AlertCircle, CheckCircle,
  Clock, XCircle, Plus, ArrowLeft,
  ShieldCheck, FlaskConical, Leaf, Scale, FileCheck2, Upload, Sparkles
} from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import { useToast } from '../components/Toast';
import Modal from '../components/Modal';
import { ALLERGENS, ALLERGEN_LABELS, DIETARY_CLAIMS, DIETARY_LABELS } from '../types/database';
import type {
  Ingredient, IngredientSpec, IngredientAllergen, IngredientNutrition,
  IngredientCompoundItem, IngredientDietary, VerificationStatus, AllergenStatus,
  NutritionBasis, NutritionSource, ApprovalStatus,
} from '../types/database';
import type { Page } from '../components/Layout';
import SpecUpload from '../components/SpecUpload';

interface SpecFull extends IngredientSpec {
  allergens: IngredientAllergen[];
  nutrition: IngredientNutrition | null;
  compound_items: IngredientCompoundItem[];
  dietary: IngredientDietary[];
}

interface IngredientWithSpecs extends Ingredient {
  specs?: SpecFull[];
}

type Tab = 'overview' | 'declaration' | 'allergens' | 'nutrition' | 'dietary' | 'verification';

const VERIFICATION_LABELS: Record<VerificationStatus, { label: string; color: string; icon: typeof CheckCircle }> = {
  verified: { label: 'Verified', color: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: CheckCircle },
  in_review: { label: 'In Review', color: 'bg-amber-50 text-amber-700 border-amber-200', icon: Clock },
  unverified: { label: 'Unverified', color: 'bg-rose-50 text-rose-700 border-rose-200', icon: AlertCircle },
};


export default function Specifications({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const toast = useToast();
  const [ingredients, setIngredients] = useState<IngredientWithSpecs[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | VerificationStatus>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [specModal, setSpecModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingSpecIngredient, setPendingSpecIngredient] = useState<string | null>(null);


  const selected = ingredients.find(i => i.id === selectedId);
  const currentSpec = selected?.specs?.find(s => s.verification_status !== undefined) ?? selected?.specs?.[0] ?? null;

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    setLoadError(null);
    const { data: ingData, error: ingErr } = await supabase
      .from('ingredients')
      .select('*')
      .eq('business_id', BUSINESS_ID)
      .order('name');

    if (ingErr) { setLoadError(ingErr.message); setLoading(false); return; }
    if (!ingData) { setLoading(false); return; }

    const ingIds = ingData.map(i => i.id);
    if (ingIds.length === 0) { setIngredients([]); setLoading(false); return; }

    const { data: specsData } = await supabase
      .from('ingredient_specs')
      .select('*')
      .in('ingredient_id', ingIds)
      .order('created_at', { ascending: false });

    const specIds = (specsData ?? []).map(s => s.id);
    let allergensMap: Record<string, IngredientAllergen[]> = {};
    let nutritionMap: Record<string, IngredientNutrition> = {};
    let compoundMap: Record<string, IngredientCompoundItem[]> = {};
    let dietaryMap: Record<string, IngredientDietary[]> = {};

    if (specIds.length > 0) {
      const [alRes, nuRes, coRes, diRes] = await Promise.all([
        supabase.from('ingredient_allergens').select('*').in('spec_id', specIds),
        supabase.from('ingredient_nutrition').select('*').in('spec_id', specIds),
        supabase.from('ingredient_compound_ingredients').select('*').in('spec_id', specIds).order('display_order'),
        supabase.from('ingredient_dietary').select('*').in('spec_id', specIds),
      ]);
      (alRes.data ?? []).forEach(a => {
        if (!allergensMap[a.spec_id]) allergensMap[a.spec_id] = [];
        allergensMap[a.spec_id].push(a);
      });
      (nuRes.data ?? []).forEach(n => { nutritionMap[n.spec_id] = n; });
      (coRes.data ?? []).forEach(c => {
        if (!compoundMap[c.spec_id]) compoundMap[c.spec_id] = [];
        compoundMap[c.spec_id].push(c);
      });
      (diRes.data ?? []).forEach(d => {
        if (!dietaryMap[d.spec_id]) dietaryMap[d.spec_id] = [];
        dietaryMap[d.spec_id].push(d);
      });
    }

    const withSpecs: IngredientWithSpecs[] = ingData.map(ing => {
      const specs = (specsData ?? []).filter(s => s.ingredient_id === ing.id).map(s => ({
        ...s,
        allergens: allergensMap[s.id] ?? [],
        nutrition: nutritionMap[s.id] ?? null,
        compound_items: compoundMap[s.id] ?? [],
        dietary: dietaryMap[s.id] ?? [],
      }));
      return { ...ing, specs };
    });

    setIngredients(withSpecs);
    setLoading(false);
  }

  const filtered = useMemo(() => {
    return ingredients.filter(i => {
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchName = i.name.toLowerCase().includes(q);
        const matchLabel = i.label_name?.toLowerCase().includes(q);
        if (!matchName && !matchLabel) return false;
      }
      if (filterStatus !== 'all') {
        const spec = i.specs?.[0];
        if (filterStatus === 'verified' && spec?.verification_status !== 'verified') return false;
        if (filterStatus === 'in_review' && spec?.verification_status !== 'in_review') return false;
        if (filterStatus === 'unverified' && (!spec || spec.verification_status === 'unverified')) return false;
      }
      return true;
    });
  }, [ingredients, search, filterStatus]);

  const stats = useMemo(() => {
    const total = ingredients.length;
    const verified = ingredients.filter(i => i.specs?.[0]?.verification_status === 'verified').length;
    const inReview = ingredients.filter(i => i.specs?.[0]?.verification_status === 'in_review').length;
    const noSpec = ingredients.filter(i => !i.specs?.length).length;
    return { total, verified, inReview, noSpec };
  }, [ingredients]);

  async function openIngredient(id: string) {
    const ing = ingredients.find(i => i.id === id);
    if (!ing) return;
    if (!ing.specs?.length) {
      setSelectedId(id);
      setActiveTab('overview');
      setPendingSpecIngredient(id);
      return;
    }
    setSelectedId(id);
    setActiveTab('overview');
  }

  function triggerUpload(ingredientId: string) {
    openIngredient(ingredientId);
  }

  async function createSpec(ingredientId: string) {
    setSaving(true);
    const { data, error } = await supabase
      .from('ingredient_specs')
      .insert({
        ingredient_id: ingredientId,
        spec_version: '1',
        verification_status: 'unverified' as VerificationStatus,
      })
      .select()
      .maybeSingle();

    if (error || !data) {
      toast.error('Failed to create specification', error?.message);
      setSaving(false);
      return;
    }

    const specId = data.id;
    const allergenRows = ALLERGENS.map(a => ({ spec_id: specId, allergen: a, status: 'unknown' as AllergenStatus }));
    await supabase.from('ingredient_allergens').insert(allergenRows);

    await supabase.from('ingredient_nutrition').insert({
      spec_id: specId,
      basis: 'as_sold' as NutritionBasis,
    });

    await supabase.from('ingredients')
      .update({ spec_version: '1' })
      .eq('id', ingredientId);

    toast.success('Specification created', 'Add supplier declaration and allergen data to begin');
    setSaving(false);
    setSpecModal(false);
    load();
  }

  async function updateSpec(specId: string, updates: Partial<IngredientSpec>) {
    const { error } = await supabase
      .from('ingredient_specs')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', specId);
    if (error) toast.error('Failed to save', error.message);
    load();
  }

  async function updateAllergen(allergenId: string, updates: Partial<IngredientAllergen>) {
    const { error } = await supabase
      .from('ingredient_allergens')
      .update(updates)
      .eq('id', allergenId);
    if (error) toast.error('Failed to save allergen', error.message);
    load();
  }

  async function updateNutrition(nutritionId: string, updates: Partial<IngredientNutrition>) {
    const { error } = await supabase
      .from('ingredient_nutrition')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', nutritionId);
    if (error) toast.error('Failed to save nutrition', error.message);
    load();
  }

  async function updateDietary(dietaryId: string, updates: Partial<IngredientDietary>) {
    const { error } = await supabase
      .from('ingredient_dietary')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', dietaryId);
    if (error) toast.error('Failed to save dietary claim', error.message);
    load();
  }

  async function addDietaryClaim(specId: string, claim: string) {
    const existing = currentSpec?.dietary.find(d => d.claim === claim);
    if (existing) { toast.warning('Already exists', `${DIETARY_LABELS[claim]} is already tracked`); return; }
    const { error } = await supabase
      .from('ingredient_dietary')
      .insert({ spec_id: specId, claim, approval_status: 'pending' as ApprovalStatus });
    if (error) toast.error('Failed to add claim', error.message);
    else toast.success('Claim added', DIETARY_LABELS[claim]);
    load();
  }

  async function removeDietaryClaim(dietaryId: string) {
    await supabase.from('ingredient_dietary').delete().eq('id', dietaryId);
    load();
  }

  async function addCompoundItem(specId: string) {
    const nextOrder = (currentSpec?.compound_items.length ?? 0);
    const { error } = await supabase
      .from('ingredient_compound_ingredients')
      .insert({ spec_id: specId, sub_ingredient_name: '', display_order: nextOrder });
    if (error) toast.error('Failed to add', error.message);
    load();
  }

  async function updateCompoundItem(itemId: string, updates: Partial<IngredientCompoundItem>) {
    const { error } = await supabase
      .from('ingredient_compound_ingredients')
      .update(updates)
      .eq('id', itemId);
    if (error) toast.error('Failed to save', error.message);
    load();
  }

  async function deleteCompoundItem(itemId: string) {
    await supabase.from('ingredient_compound_ingredients').delete().eq('id', itemId);
    load();
  }

  if (loading) return <div className="p-8 text-slate-400">Loading specifications…</div>;
  if (loadError) return (
    <div className="p-8 max-w-md mx-auto">
      <div className="card p-6 border-rose-200">
        <div className="flex items-start gap-3">
          <AlertCircle size={18} className="text-rose-500 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-rose-800 mb-1">Could not load specifications</p>
            <p className="text-xs text-rose-600 font-mono mb-3">{loadError}</p>
            <button className="btn-secondary text-sm h-8" onClick={load}>Retry</button>
          </div>
        </div>
      </div>
    </div>
  );

  // Show pending-spec prompt when an ingredient without a spec is opened
  if (selected && !currentSpec) {
    return (
      <PendingSpecPrompt
        ingredient={selected}
        onBack={() => { setSelectedId(null); setPendingSpecIngredient(null); }}
        onCreate={() => {
          if (pendingSpecIngredient) createSpec(pendingSpecIngredient);
        }}
        saving={saving}
      />
    );
  }

  if (selected && currentSpec) {
    return (
      <SpecDetail
        ingredient={selected}
        spec={currentSpec}
        activeTab={activeTab}
        onTab={setActiveTab}
        onBack={() => setSelectedId(null)}
        onUpdateSpec={updateSpec}
        onUpdateAllergen={updateAllergen}
        onUpdateNutrition={updateNutrition}
        onUpdateDietary={updateDietary}
        onAddDietaryClaim={addDietaryClaim}
        onRemoveDietaryClaim={removeDietaryClaim}
        onAddCompoundItem={addCompoundItem}
        onUpdateCompoundItem={updateCompoundItem}
        onDeleteCompoundItem={deleteCompoundItem}
        onNavigate={onNavigate}
      />
    );
  }

  return (
    <div className="p-8 max-w-[1200px] mx-auto">
      <div className="page-header">
        <div>
          <h1 className="page-title">Ingredient Specifications</h1>
          <p className="page-subtitle">Supplier declarations, allergens, nutrition and dietary evidence</p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-secondary" onClick={() => setSpecModal(true)}>
            <Plus size={15} /> Create specification
          </button>
          <button className="btn-primary" onClick={() => {
            toast.info('Choose an ingredient', 'Select an ingredient to upload a supplier specification document to.');
            document.getElementById('spec-ingredient-list')?.scrollIntoView({ behavior: 'smooth' });
          }}>
            <Upload size={15} /> Upload supplier specification
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4 mb-6">
        <StatCard icon={<FileText size={16} className="text-slate-500" />} label="Total Ingredients" value={stats.total} />
        <StatCard icon={<ShieldCheck size={16} className="text-emerald-500" />} label="Verified" value={stats.verified} />
        <StatCard icon={<Clock size={16} className="text-amber-500" />} label="In Review" value={stats.inReview} />
        <StatCard icon={<AlertCircle size={16} className="text-rose-500" />} label="No Spec / Unverified" value={stats.noSpec + ingredients.filter(i => i.specs?.[0]?.verification_status === 'unverified').length} />
      </div>

      {/* Search + filter */}
      <div className="flex items-center gap-3 mb-4">
        <div className="relative flex-1 max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input className="input pl-9" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search ingredients…" />
        </div>
        <select className="select w-44" value={filterStatus} onChange={e => setFilterStatus(e.target.value as 'all' | VerificationStatus)}>
          <option value="all">All verification</option>
          <option value="verified">Verified</option>
          <option value="in_review">In Review</option>
          <option value="unverified">Unverified / No spec</option>
        </select>
      </div>

      {/* List */}
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Ingredient</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Label Name</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Spec Version</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Verification</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Allergens</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Nutrition</th>
              <th className="px-4 py-3 w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {filtered.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400">No ingredients match your filters.</td></tr>
            ) : filtered.map(ing => {
              const spec = ing.specs?.[0];
              const verifIcon = spec ? VERIFICATION_LABELS[spec.verification_status] : VERIFICATION_LABELS.unverified;
              const VerifIcon = verifIcon.icon;
              const allergenCount = spec?.allergens.filter(a => a.status === 'present').length ?? 0;
              const unknownAllergens = spec?.allergens.filter(a => a.status === 'unknown').length ?? 14;
              const hasNutrition = spec?.nutrition && (spec.nutrition.energy_kj != null || spec.nutrition.energy_kcal != null);
              return (
                <tr key={ing.id} className="hover:bg-slate-50/80 cursor-pointer transition-colors" onClick={() => openIngredient(ing.id)}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{ing.name}</div>
                    <div className="text-xs text-slate-400">{ing.category}</div>
                  </td>
                  <td className="px-4 py-3 text-sm text-slate-600">{ing.label_name || spec?.label_name || <span className="text-slate-300">—</span>}</td>
                  <td className="px-4 py-3 text-sm text-slate-600">{spec ? `v${spec.spec_version}` : <span className="text-slate-300">No spec</span>}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium ${verifIcon.color}`}>
                      <VerifIcon size={11} /> {verifIcon.label}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {allergenCount > 0 && <span className="text-rose-600 font-semibold">{allergenCount} present</span>}
                    {allergenCount === 0 && unknownAllergens > 0 && <span className="text-slate-400">{unknownAllergens} unknown</span>}
                    {allergenCount === 0 && unknownAllergens === 0 && <span className="text-emerald-600">All reviewed</span>}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {hasNutrition ? <span className="text-emerald-600 font-semibold">Complete</span> : <span className="text-slate-400">Missing</span>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                      <button onClick={() => triggerUpload(ing.id)} title={spec ? 'Upload spec document' : 'Open ingredient'} aria-label="Upload specification" className="btn-icon h-7 w-7">
                        <Upload size={13} />
                      </button>
                      <ChevronRight size={14} className="text-slate-300" />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Create spec modal */}
      <Modal open={specModal} onClose={() => setSpecModal(false)} title="Create Specification" size="sm">
        <p className="text-sm text-slate-500 mb-4">Select an ingredient without a specification to create one for.</p>
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {ingredients.filter(i => !i.specs?.length).map(ing => (
            <button key={ing.id} onClick={() => createSpec(ing.id)} disabled={saving}
              className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-slate-50 transition-colors text-sm font-medium text-slate-700 border border-slate-100">
              {ing.name}
              <span className="text-xs text-slate-400 ml-2">{ing.category}</span>
            </button>
          ))}
          {ingredients.filter(i => !i.specs?.length).length === 0 && (
            <p className="text-sm text-slate-400 text-center py-4">All ingredients have specifications.</p>
          )}
        </div>
      </Modal>
    </div>
  );
}

// ── Spec detail view ──────────────────────────────────────

function SpecDetail({
  ingredient, spec, activeTab, onTab, onBack,
  onUpdateSpec, onUpdateAllergen, onUpdateNutrition, onUpdateDietary,
  onAddDietaryClaim, onRemoveDietaryClaim, onAddCompoundItem, onUpdateCompoundItem, onDeleteCompoundItem,
  onNavigate,
}: {
  ingredient: IngredientWithSpecs;
  spec: SpecFull;
  activeTab: Tab;
  onTab: (t: Tab) => void;
  onBack: () => void;
  onUpdateSpec: (id: string, updates: Partial<IngredientSpec>) => void;
  onUpdateAllergen: (id: string, updates: Partial<IngredientAllergen>) => void;
  onUpdateNutrition: (id: string, updates: Partial<IngredientNutrition>) => void;
  onUpdateDietary: (id: string, updates: Partial<IngredientDietary>) => void;
  onAddDietaryClaim: (specId: string, claim: string) => void;
  onRemoveDietaryClaim: (id: string) => void;
  onAddCompoundItem: (specId: string) => void;
  onUpdateCompoundItem: (id: string, updates: Partial<IngredientCompoundItem>) => void;
  onDeleteCompoundItem: (id: string) => void;
  onNavigate: (page: Page) => void;
}) {
  const tabs: { key: Tab; label: string; icon: typeof FileText }[] = [
    { key: 'overview', label: 'Overview', icon: FileText },
    { key: 'declaration', label: 'Declaration', icon: FileCheck2 },
    { key: 'allergens', label: 'Allergens', icon: ShieldCheck },
    { key: 'nutrition', label: 'Nutrition', icon: FlaskConical },
    { key: 'dietary', label: 'Dietary', icon: Leaf },
    { key: 'verification', label: 'Verification', icon: Scale },
  ];

  return (
    <div className="flex flex-col h-full overflow-hidden bg-slate-50">
      {/* Top bar */}
      <div className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={onBack} className="btn-ghost h-8 px-2.5">
            <ArrowLeft size={14} /><span className="text-sm hidden sm:inline">Specifications</span>
          </button>
          <span className="text-slate-200 hidden sm:inline">/</span>
          <div className="min-w-0">
            <div className="font-semibold text-slate-900 text-[15px] truncate">{ingredient.name}</div>
            <div className="text-xs text-slate-400">{ingredient.label_name || spec.label_name || 'No label name set'}</div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button onClick={() => onTab('verification')} className="btn-secondary h-8 px-3 text-sm">
            <Upload size={13} /> Upload spec
          </button>
          {(() => {
            const v = VERIFICATION_LABELS[spec.verification_status];
            const VIcon = v.icon;
            return <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold ${v.color}`}><VIcon size={12} />{v.label}</span>;
          })()}
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white border-b border-slate-200 px-4 flex items-center gap-1 shrink-0 overflow-x-auto">
        {tabs.map(t => {
          const TIcon = t.icon;
          return (
            <button key={t.key} onClick={() => onTab(t.key)}
              className={`flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === t.key ? 'border-rose-500 text-rose-600' : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}>
              <TIcon size={14} />{t.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        <div className="max-w-3xl mx-auto px-6 py-5">
          {activeTab === 'overview' && <OverviewTab ingredient={ingredient} spec={spec} onUpdateSpec={onUpdateSpec} />}
          {activeTab === 'declaration' && <DeclarationTab spec={spec} onAddCompoundItem={onAddCompoundItem} onUpdateCompoundItem={onUpdateCompoundItem} onDeleteCompoundItem={onDeleteCompoundItem} onUpdateSpec={onUpdateSpec} />}
          {activeTab === 'allergens' && <AllergensTab spec={spec} onUpdateAllergen={onUpdateAllergen} />}
          {activeTab === 'nutrition' && <NutritionTab spec={spec} nutrition={spec.nutrition} onUpdateNutrition={onUpdateNutrition} />}
          {activeTab === 'dietary' && <DietaryTab spec={spec} onAddClaim={onAddDietaryClaim} onRemoveClaim={onRemoveDietaryClaim} onUpdate={onUpdateDietary} />}
          {activeTab === 'verification' && <VerificationTab ingredient={ingredient} spec={spec} onUpdateSpec={onUpdateSpec} onNavigate={onNavigate} />}
        </div>
      </div>
    </div>
  );
}

// ── Overview tab ──────────────────────────────────────────

function OverviewTab({ ingredient, spec, onUpdateSpec }: {
  ingredient: IngredientWithSpecs;
  spec: SpecFull;
  onUpdateSpec: (id: string, updates: Partial<IngredientSpec>) => void;
}) {
  return (
    <div className="space-y-5">
      <div className="card p-5">
        <h3 className="text-sm font-bold text-slate-700 border-b border-slate-100 pb-3 mb-4">Identification</h3>
        <div className="grid grid-cols-2 gap-4">
          <div className="col-span-2">
            <label className="label">Internal name (purchasing)</label>
            <input className="input bg-slate-50" value={ingredient.name} readOnly />
            <p className="field-hint">Used in recipes and purchasing — not for labels</p>
          </div>
          <div>
            <label className="label">Label name (approved)</label>
            <input className="input" defaultValue={spec.label_name ?? ingredient.label_name ?? ''}
              placeholder="e.g. Milk Chocolate"
              onBlur={e => onUpdateSpec(spec.id, { label_name: e.target.value || null })}
            />
            <p className="field-hint">The name that appears on the ingredient declaration</p>
          </div>
          <div>
            <label className="label">Supplier product name</label>
            <input className="input" defaultValue={spec.supplier_product_name ?? ''}
              placeholder="e.g. Belgian Milk Chocolate Callets 33.6%"
              onBlur={e => onUpdateSpec(spec.id, { supplier_product_name: e.target.value || null })}
            />
          </div>
          <div>
            <label className="label">SKU / Supplier product code</label>
            <input className="input" defaultValue={spec.sku ?? ingredient.sku ?? ''}
              placeholder="e.g. CHOC-MILK-336"
              onBlur={e => onUpdateSpec(spec.id, { sku: e.target.value || null })}
            />
          </div>
          <div>
            <label className="label">Specification version</label>
            <input className="input" defaultValue={spec.spec_version}
              placeholder="e.g. 2.1"
              onBlur={e => onUpdateSpec(spec.id, { spec_version: e.target.value })}
            />
          </div>
          <div>
            <label className="label">Effective date</label>
            <input className="input" type="date" defaultValue={spec.effective_date ?? ''}
              onBlur={e => onUpdateSpec(spec.id, { effective_date: e.target.value || null })}
            />
          </div>
        </div>
      </div>

      <div className="card p-5">
        <h3 className="text-sm font-bold text-slate-700 border-b border-slate-100 pb-3 mb-4">Physical Properties</h3>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="label">Density (g/ml)</label>
            <input className="input" type="number" step="0.001" min="0" defaultValue={spec.nutrition?.density ?? ingredient.density ?? ''}
              placeholder="e.g. 1.03"
              onBlur={e => {
                if (spec.nutrition && e.target.value) {
                  // density update would go through onUpdateNutrition
                }
              }}
            />
            <p className="field-hint">Required for volume-to-mass conversions</p>
          </div>
          <div>
            <label className="label">Unit weight (g per 'each')</label>
            <input className="input" type="number" step="0.01" min="0" defaultValue={ingredient.unit_weight ?? ''}
              placeholder="e.g. 50"
            />
            <p className="field-hint">Weight of one unit when pack unit is 'each'</p>
          </div>
        </div>
      </div>

      <SpecUpload specId={spec.id} supplierId={ingredient.supplier_id ?? null} ingredientId={ingredient.id} compact />
    </div>
  );
}

// ── Declaration tab ───────────────────────────────────────

function DeclarationTab({ spec, onAddCompoundItem, onUpdateCompoundItem, onDeleteCompoundItem, onUpdateSpec }: {
  spec: SpecFull;
  onAddCompoundItem: (specId: string) => void;
  onUpdateCompoundItem: (id: string, updates: Partial<IngredientCompoundItem>) => void;
  onDeleteCompoundItem: (id: string) => void;
  onUpdateSpec: (id: string, updates: Partial<IngredientSpec>) => void;
}) {
  const incomplete = spec.compound_items.some(c => !c.sub_ingredient_name.trim());
  const hasCompounds = spec.compound_items.length > 0;

  return (
    <div className="space-y-5">
      <div className="card p-5">
        <h3 className="text-sm font-bold text-slate-700 border-b border-slate-100 pb-3 mb-4">Supplier Ingredient Declaration</h3>
        <textarea
          className="input resize-none"
          rows={4}
          defaultValue={spec.supplier_declaration ?? ''}
          placeholder="Paste the full supplier ingredient declaration, e.g. Sugar, cocoa butter, whole milk powder, cocoa mass, emulsifier: soya lecithin, vanilla extract"
          onBlur={e => onUpdateSpec(spec.id, { supplier_declaration: e.target.value || null })}
        />
        <p className="field-hint">The full declaration as provided by the supplier. Compound ingredients should also be structured below.</p>
      </div>

      <div className="card p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-bold text-slate-700">Compound Ingredient Structure</h3>
            <p className="text-xs text-slate-400 mt-0.5">Structured sub-ingredients for this ingredient (e.g. milk chocolate components)</p>
          </div>
          <button className="btn-secondary h-8 px-3 text-xs" onClick={() => onAddCompoundItem(spec.id)}>
            <Plus size={13} />Add sub-ingredient
          </button>
        </div>

        {incomplete && (
          <div className="mb-4 flex items-center gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            <AlertCircle size={13} /> Some sub-ingredients have missing names — the declaration cannot be approved until resolved.
          </div>
        )}

        {!hasCompounds ? (
          <div className="py-6 text-center text-sm text-slate-400">
            No compound sub-ingredients recorded. This is correct for single-ingredient items.
          </div>
        ) : (
          <div className="space-y-2">
            {spec.compound_items.map((item, i) => (
              <div key={item.id} className="flex items-center gap-2 p-3 bg-slate-50 rounded-lg border border-slate-100">
                <span className="text-xs font-bold text-slate-400 w-6 shrink-0">{i + 1}</span>
                <input
                  className="input text-sm flex-1"
                  defaultValue={item.sub_ingredient_name}
                  placeholder="Sub-ingredient name"
                  onBlur={e => onUpdateCompoundItem(item.id, { sub_ingredient_name: e.target.value })}
                />
                <input
                  className="input text-sm w-20"
                  type="number" step="0.01" min="0" max="100"
                  defaultValue={item.percentage ?? ''}
                  placeholder="%"
                  onBlur={e => onUpdateCompoundItem(item.id, { percentage: e.target.value ? Number(e.target.value) : null })}
                />
                <input
                  className="input text-sm w-32"
                  defaultValue={item.additive_class ?? ''}
                  placeholder="Additive class"
                  onBlur={e => onUpdateCompoundItem(item.id, { additive_class: e.target.value || null })}
                />
                <input
                  className="input text-sm w-20"
                  defaultValue={item.additive_e_number ?? ''}
                  placeholder="E-no."
                  onBlur={e => onUpdateCompoundItem(item.id, { additive_e_number: e.target.value || null })}
                />
                <button onClick={() => onDeleteCompoundItem(item.id)} className="btn-icon hover:text-rose-600 hover:bg-rose-50 shrink-0">
                  <XCircle size={14} />
                </button>
              </div>
            ))}
          </div>
        )}

        {hasCompounds && (
          <div className="mt-4 pt-3 border-t border-slate-100">
            <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Preview</div>
            <div className="bg-slate-50 rounded-lg p-3 text-sm text-slate-700">
              {spec.label_name || 'Compound ingredient'} (
              {spec.compound_items.map((c, i) => (
                <span key={c.id}>
                  {i > 0 && ', '}
                  {c.sub_ingredient_name || '—'}
                  {c.percentage != null && ` ${c.percentage}%`}
                  {c.additive_class && ` (${c.additive_class}${c.additive_e_number ? ` ${c.additive_e_number}` : ''})`}
                </span>
              ))}
              )
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Allergens tab ─────────────────────────────────────────

function AllergensTab({ spec, onUpdateAllergen }: {
  spec: SpecFull;
  onUpdateAllergen: (id: string, updates: Partial<IngredientAllergen>) => void;
}) {
  const present = spec.allergens.filter(a => a.status === 'present');
  const unknown = spec.allergens.filter(a => a.status === 'unknown');

  return (
    <div className="space-y-5">
      {unknown.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          <AlertCircle size={13} /> {unknown.length} of 14 allergens have unknown status. These remain unknown — they are not assumed absent.
        </div>
      )}

      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Allergen</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Status</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Specific Source</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {spec.allergens.map(a => (
              <tr key={a.id} className="hover:bg-slate-50/60">
                <td className="px-4 py-3 font-medium text-slate-800">{ALLERGEN_LABELS[a.allergen]}</td>
                <td className="px-4 py-3">
                  <select
                    className="select text-xs w-36"
                    value={a.status}
                    onChange={e => onUpdateAllergen(a.id, { status: e.target.value as AllergenStatus })}
                  >
                    <option value="unknown">Unknown</option>
                    <option value="present">Present</option>
                    <option value="precautionary">Precautionary</option>
                    <option value="reviewed_absent">Reviewed Absent</option>
                  </select>
                </td>
                <td className="px-4 py-3">
                  {(a.allergen === 'cereals_gluten' || a.allergen === 'nuts') ? (
                    <input
                      className="input text-xs w-32"
                      defaultValue={a.specific_source ?? ''}
                      placeholder={a.allergen === 'cereals_gluten' ? 'e.g. wheat' : 'e.g. almond'}
                      onBlur={e => onUpdateAllergen(a.id, { specific_source: e.target.value || null })}
                    />
                  ) : (
                    <span className="text-slate-300 text-xs">—</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <input
                    className="input text-xs"
                    defaultValue={a.notes ?? ''}
                    placeholder="Supplier statement…"
                    onBlur={e => onUpdateAllergen(a.id, { notes: e.target.value || null })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {present.length > 0 && (
        <div className="card p-4 bg-rose-50 border-rose-200">
          <div className="text-sm font-bold text-rose-800 mb-1">Present allergens (for label emphasis)</div>
          <div className="flex flex-wrap gap-1.5">
            {present.map(a => (
              <span key={a.id} className="px-2 py-0.5 bg-white text-rose-700 border border-rose-300 rounded text-xs font-bold">
                {ALLERGEN_LABELS[a.allergen]}{a.specific_source ? ` (${a.specific_source})` : ''}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Nutrition tab ─────────────────────────────────────────

function NutritionTab({ spec, onUpdateNutrition }: {
  spec: SpecFull;
  nutrition: IngredientNutrition | null;
  onUpdateNutrition: (id: string, updates: Partial<IngredientNutrition>) => void;
}) {
  const n = spec.nutrition;
  if (!n) return <div className="text-center py-8 text-slate-400 text-sm">No nutrition record. One should have been created automatically.</div>;

  const missingFields = ['energy_kj', 'energy_kcal', 'fat', 'saturates', 'carbohydrate', 'sugars', 'protein', 'salt']
    .filter(f => (n as any)[f] == null);

  const fields: { key: keyof IngredientNutrition; label: string; unit: string; required?: boolean }[] = [
    { key: 'energy_kj', label: 'Energy', unit: 'kJ', required: true },
    { key: 'energy_kcal', label: '', unit: 'kcal', required: true },
    { key: 'fat', label: 'Fat', unit: 'g' },
    { key: 'saturates', label: 'of which saturates', unit: 'g' },
    { key: 'carbohydrate', label: 'Carbohydrate', unit: 'g' },
    { key: 'sugars', label: 'of which sugars', unit: 'g' },
    { key: 'fibre', label: 'Fibre', unit: 'g' },
    { key: 'protein', label: 'Protein', unit: 'g' },
    { key: 'salt', label: 'Salt', unit: 'g' },
  ];

  return (
    <div className="space-y-5">
      {missingFields.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          <AlertCircle size={13} /> {missingFields.length} required nutrition fields are missing. Missing values stay unknown — they are never assumed to be zero.
        </div>
      )}

      <div className="card p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-bold text-slate-700">Nutrition per 100g / 100ml</h3>
          <div className="flex items-center gap-2">
            <select
              className="select text-xs w-32"
              value={n.basis}
              onChange={e => onUpdateNutrition(n.id, { basis: e.target.value as NutritionBasis })}
            >
              <option value="as_sold">As sold</option>
              <option value="as_prepared">As prepared</option>
            </select>
            <select
              className="select text-xs w-36"
              value={n.source ?? ''}
              onChange={e => onUpdateNutrition(n.id, { source: (e.target.value || null) as NutritionSource | null })}
            >
              <option value="">No source set</option>
              <option value="supplier_declared">Supplier declared</option>
              <option value="laboratory">Laboratory</option>
              <option value="recipe_calculated">Recipe calculated</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          {fields.map(f => (
            <div key={f.key as string} className={f.label === '' ? '' : ''}>
              <label className="label">{f.label || 'Energy (kcal)'} <span className="text-slate-400 font-normal">/ 100{f.unit === 'kJ' || f.unit === 'kcal' ? '' : 'g'}</span></label>
              <div className="flex items-center gap-2">
                <input
                  className="input"
                  type="number" step="0.01" min="0"
                  defaultValue={(n as any)[f.key] ?? ''}
                  placeholder="—"
                  onBlur={e => onUpdateNutrition(n.id, { [f.key]: e.target.value ? Number(e.target.value) : null } as any)}
                />
                <span className="text-sm text-slate-500 shrink-0 w-8">{f.unit}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card p-5">
        <h3 className="text-sm font-bold text-slate-700 border-b border-slate-100 pb-3 mb-4">Sodium & Density</h3>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="label">Sodium (g / 100g)</label>
            <input
              className="input"
              type="number" step="0.001" min="0"
              defaultValue={n.sodium ?? ''}
              placeholder="—"
              onBlur={e => onUpdateNutrition(n.id, { sodium: e.target.value ? Number(e.target.value) : null })}
            />
            <p className="field-hint">Salt = sodium × 2.54. Enter salt if that's what the supplier provides.</p>
          </div>
          <div>
            <label className="label">Density (g/ml)</label>
            <input
              className="input"
              type="number" step="0.001" min="0"
              defaultValue={n.density ?? ''}
              placeholder="—"
              onBlur={e => onUpdateNutrition(n.id, { density: e.target.value ? Number(e.target.value) : null })}
            />
            <p className="field-hint">Required for volume-to-mass conversions</p>
          </div>
        </div>
      </div>

      {n.lab_reference && (
        <div className="card p-4 bg-emerald-50 border-emerald-200">
          <div className="flex items-center gap-2 text-sm text-emerald-800">
            <FlaskConical size={14} /> Laboratory reference: <span className="font-semibold">{n.lab_reference}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Dietary tab ───────────────────────────────────────────

function DietaryTab({ spec, onAddClaim, onRemoveClaim, onUpdate }: {
  spec: SpecFull;
  onAddClaim: (specId: string, claim: string) => void;
  onRemoveClaim: (id: string) => void;
  onUpdate: (id: string, updates: Partial<IngredientDietary>) => void;
}) {
  const trackedClaims = new Set(spec.dietary.map(d => d.claim));
  const availableClaims = DIETARY_CLAIMS.filter(c => !trackedClaims.has(c));

  return (
    <div className="space-y-5">
      <div className="card p-4 bg-amber-50 border-amber-200">
        <div className="flex gap-3">
          <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-800">
            <p className="font-semibold mb-1">Dietary claims require evidence</p>
            <p className="text-amber-700">Vegan does not imply milk-free or egg-free. Gluten-free does not follow from the absence of gluten in the recipe. Each claim must be backed by supplier evidence or risk assessment.</p>
          </div>
        </div>
      </div>

      {spec.dietary.length > 0 && (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Claim</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Evidence Required</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Evidence Supplied</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Reviewer</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Status</th>
                <th className="px-4 py-3 w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {spec.dietary.map(d => (
                <tr key={d.id}>
                  <td className="px-4 py-3 font-semibold text-slate-800">{DIETARY_LABELS[d.claim]}</td>
                  <td className="px-4 py-3">
                    <input className="input text-xs" defaultValue={d.evidence_required ?? ''} placeholder="What evidence is needed?"
                      onBlur={e => onUpdate(d.id, { evidence_required: e.target.value || null })} />
                  </td>
                  <td className="px-4 py-3">
                    <input className="input text-xs" defaultValue={d.evidence_supplied ?? ''} placeholder="What was provided?"
                      onBlur={e => onUpdate(d.id, { evidence_supplied: e.target.value || null })} />
                  </td>
                  <td className="px-4 py-3">
                    <input className="input text-xs w-24" defaultValue={d.reviewer ?? ''} placeholder="Name"
                      onBlur={e => onUpdate(d.id, { reviewer: e.target.value || null })} />
                  </td>
                  <td className="px-4 py-3">
                    <select className="select text-xs w-24" value={d.approval_status}
                      onChange={e => onUpdate(d.id, { approval_status: e.target.value as ApprovalStatus })}>
                      <option value="pending">Pending</option>
                      <option value="approved">Approved</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <button onClick={() => onRemoveClaim(d.id)} className="btn-icon hover:text-rose-600 hover:bg-rose-50"><XCircle size={14} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {availableClaims.length > 0 && (
        <div className="card p-4">
          <label className="label">Add dietary claim</label>
          <div className="flex flex-wrap gap-2">
            {availableClaims.map(c => (
              <button key={c} onClick={() => onAddClaim(spec.id, c)}
                className="px-3 py-1.5 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-600 rounded-lg text-sm font-medium transition-colors">
                <Plus size={12} className="inline mr-1" />{DIETARY_LABELS[c]}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Verification tab ──────────────────────────────────────

function VerificationTab({ ingredient, spec, onUpdateSpec, onNavigate }: {
  ingredient: IngredientWithSpecs;
  spec: SpecFull;
  onUpdateSpec: (id: string, updates: Partial<IngredientSpec>) => void;
  onNavigate: (page: Page) => void;
}) {
  return (
    <div className="space-y-5">
      <div className="card p-5">
        <h3 className="text-sm font-bold text-slate-700 border-b border-slate-100 pb-3 mb-4">Supplier Specification Documents</h3>
        <SpecUpload specId={spec.id} supplierId={ingredient.supplier_id ?? null} ingredientId={ingredient.id} />
        <div className="mt-3 space-y-2">
          <div className="flex items-start gap-2 text-xs text-slate-600 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
            <FileText size={13} className="shrink-0 mt-0.5 text-blue-500" />
            <span><strong>Attachment support:</strong> Files are stored privately and can be previewed or downloaded. Version history is retained for audit.</span>
          </div>
          <div className="flex items-start gap-2 text-xs text-slate-600 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
            <Sparkles size={13} className="shrink-0 mt-0.5 text-emerald-500" />
            <span><strong>AI extraction available:</strong> Click the extract button (sparkle icon) on any document to automatically extract proposed declaration, allergens, nutrition and compound ingredients. The document is shown beside editable fields — you review and confirm before anything is saved. Nothing is auto-verified. Manual entry is always available as a fallback.</span>
          </div>
        </div>
      </div>

      <div className="card p-5">
        <h3 className="text-sm font-bold text-slate-700 border-b border-slate-100 pb-3 mb-4">Verification Status</h3>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="label">Verification status</label>
            <select
              className="select"
              value={spec.verification_status}
              onChange={e => onUpdateSpec(spec.id, { verification_status: e.target.value as VerificationStatus })}
            >
              <option value="unverified">Unverified</option>
              <option value="in_review">In Review</option>
              <option value="verified">Verified</option>
            </select>
          </div>
          <div>
            <label className="label">Reviewer</label>
            <input className="input" defaultValue={spec.reviewer ?? ''} placeholder="Reviewer name"
              onBlur={e => onUpdateSpec(spec.id, { reviewer: e.target.value || null })} />
          </div>
          <div>
            <label className="label">Review date</label>
            <input className="input" type="date" defaultValue={spec.review_date ?? ''}
              onBlur={e => onUpdateSpec(spec.id, { review_date: e.target.value || null })} />
          </div>
          <div className="col-span-2">
            <label className="label">Review notes</label>
            <textarea className="input resize-none" rows={2} defaultValue={spec.review_notes ?? ''}
              placeholder="Notes on verification, discrepancies, or follow-up actions"
              onBlur={e => onUpdateSpec(spec.id, { review_notes: e.target.value || null })} />
          </div>
        </div>
      </div>

      <div className="card p-5">
        <h3 className="text-sm font-bold text-slate-700 border-b border-slate-100 pb-3 mb-4">Completeness Check</h3>
        <CompletenessItem label="Supplier declaration recorded" done={!!spec.supplier_declaration} />
        <CompletenessItem label="Label name set" done={!!(spec.label_name || ingredient.label_name)} />
        <CompletenessItem label="All 14 allergens reviewed (not unknown)" done={spec.allergens.every(a => a.status !== 'unknown')} />
        <CompletenessItem label="Nutrition data present" done={!!(spec.nutrition && (spec.nutrition.energy_kj != null || spec.nutrition.energy_kcal != null))} />
        <CompletenessItem label="Compound ingredients structured (or none)" done={spec.compound_items.length === 0 || spec.compound_items.every(c => !!c.sub_ingredient_name.trim())} />
        <CompletenessItem label="Verification reviewed" done={spec.verification_status === 'verified'} />
      </div>

      <div className="card p-5">
        <h3 className="text-sm font-bold text-slate-700 border-b border-slate-100 pb-3 mb-4">Affected Recipes</h3>
        <p className="text-xs text-slate-400 mb-3">Changes to this ingredient's specification will flag all recipes using it for review.</p>
        <button className="btn-secondary text-xs h-8 px-3" onClick={() => onNavigate('ingredients')}>
          View ingredient usage <ChevronRight size={12} className="inline" />
        </button>
      </div>
    </div>
  );
}

function CompletenessItem({ label, done }: { label: string; done: boolean }) {
  return (
    <div className="flex items-center gap-2 py-2 border-b border-slate-50 last:border-0">
      {done ? <CheckCircle size={15} className="text-emerald-500 shrink-0" /> : <XCircle size={15} className="text-slate-300 shrink-0" />}
      <span className={`text-sm ${done ? 'text-slate-700' : 'text-slate-400'}`}>{label}</span>
    </div>
  );
}

// ── Pending spec prompt (no auto-creation) ───────────────

function PendingSpecPrompt({ ingredient, onBack, onCreate, saving }: {
  ingredient: IngredientWithSpecs;
  onBack: () => void;
  onCreate: () => void;
  saving: boolean;
}) {
  return (
    <div className="flex flex-col h-full overflow-hidden bg-slate-50">
      <div className="bg-white border-b border-slate-200 px-4 py-3 flex items-center gap-3 shrink-0">
        <button onClick={onBack} className="btn-ghost h-8 px-2.5">
          <ArrowLeft size={14} /><span className="text-sm hidden sm:inline">Specifications</span>
        </button>
        <span className="text-slate-200 hidden sm:inline">/</span>
        <div className="min-w-0">
          <div className="font-semibold text-slate-900 text-[15px] truncate">{ingredient.name}</div>
          <div className="text-xs text-slate-400">No specification yet</div>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin">
        <div className="max-w-lg mx-auto p-8">
          <div className="card p-8 text-center">
            <div className="w-14 h-14 bg-amber-50 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <AlertCircle size={24} className="text-amber-500" />
            </div>
            <h2 className="text-lg font-bold text-slate-900 mb-2">No specification for {ingredient.name}</h2>
            <p className="text-sm text-slate-500 mb-6">
              This ingredient does not have a specification record yet. Creating one sets up allergen tracking, nutrition, and document storage. No data is auto-extracted — you will fill in the specification fields manually from your supplier documents.
            </p>
            <div className="flex gap-3 justify-center">
              <button className="btn-primary" onClick={onCreate} disabled={saving}>
                {saving ? 'Creating…' : 'Create specification'}
              </button>
              <button className="btn-secondary" onClick={onBack}>Cancel</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Stat card ─────────────────────────────────────────────

function StatCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="card p-4">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-slate-50 flex items-center justify-center shrink-0 border border-slate-100">{icon}</div>
        <div>
          <div className="text-xl font-bold text-slate-900 leading-none">{value}</div>
          <div className="text-xs text-slate-400 mt-1">{label}</div>
        </div>
      </div>
    </div>
  );
}
