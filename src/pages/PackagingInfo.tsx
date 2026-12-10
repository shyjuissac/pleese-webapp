import { useState, useEffect, useCallback } from 'react';
import {
  Tag, CheckCircle, Info, Save, ClipboardCheck, FileText,
  Wand, ChevronDown, ChevronUp
} from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import { useToast } from '../components/Toast';
import ProductWorkflowHeader from '../components/ProductWorkflowHeader';
import type { Recipe, PackagingInfo, ProductStatus } from '../types/database';

interface Props {
  recipeId: string;
  onBack: () => void;
  onOpenProductDev: (id: string) => void;
  onOpenPackAssistant: (id: string) => void;
}

const CHECKLIST_ITEMS: Array<{ key: string; label: string; automated: boolean; source?: string }> = [
  { key: 'product_name', label: 'Product name (legal or descriptive)', automated: false },
  { key: 'ingredient_list', label: 'Ingredient list with allergen emphasis', automated: true, source: 'Generated from declaration' },
  { key: 'quid', label: 'QUID information where required', automated: true, source: 'Calculated from recipe' },
  { key: 'allergen_advice', label: 'Allergen advice statement', automated: true, source: 'From allergen assessment' },
  { key: 'net_quantity', label: 'Net quantity', automated: false },
  { key: 'nutrition_declaration', label: 'Nutrition declaration', automated: true, source: 'From nutrition calculation' },
  { key: 'storage', label: 'Storage conditions', automated: false },
  { key: 'after_opening', label: 'After-opening instructions', automated: false },
  { key: 'preparation', label: 'Preparation/cooking instructions', automated: false },
  { key: 'date_marking', label: 'Date marking type and wording', automated: false },
  { key: 'batch_coding', label: 'Batch/lot coding', automated: false },
  { key: 'fbo', label: 'Food business operator name and address', automated: false },
  { key: 'origin', label: 'Origin information (where applicable)', automated: false },
  { key: 'warnings', label: 'Conditional warnings (sweeteners, colours, etc.)', automated: false },
  { key: 'barcode', label: 'Barcode data', automated: false },
  { key: 'recycling', label: 'Recycling information', automated: false },
  { key: 'marketing_copy', label: 'Approved marketing copy', automated: false },
];

const MARKET_PROFILES: Array<{ value: PackagingInfo['market_profile']; label: string; desc: string }> = [
  { value: 'gb', label: 'Great Britain', desc: 'Prepacked food — GB ruleset' },
  { value: 'ni_eu', label: 'Northern Ireland / EU', desc: 'EU FIC ruleset' },
  { value: 'ppds', label: 'PPDS', desc: 'Prepacked for Direct Sale' },
];

export default function PackagingInfoPage({ recipeId, onBack, onOpenProductDev, onOpenPackAssistant }: Props) {
  const toast = useToast();
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [pkgInfo, setPkgInfo] = useState<PackagingInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    naming: true, mandatory: true, instructions: true, coding: true, optional: false,
  });

  useEffect(() => { load(); }, [recipeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    setLoading(true);
    const { data: rec } = await supabase.from('recipes').select('*').eq('id', recipeId).maybeSingle();
    setRecipe(rec as Recipe | null);

    const { data: existing } = await supabase
      .from('packaging_info')
      .select('*')
      .eq('business_id', BUSINESS_ID)
      .eq('recipe_id', recipeId)
      .maybeSingle();

    if (existing) {
      setPkgInfo(existing as PackagingInfo);
    } else {
      // Auto-create from recipe data
      const newInfo = {
        business_id: BUSINESS_ID,
        recipe_id: recipeId,
        legal_name: rec?.legal_name ?? null,
        marketing_name: rec?.marketing_name ?? null,
        descriptor: rec?.product_descriptor ?? null,
        market_profile: 'gb' as const,
        checklist_data: {},
        completion_pct: 0,
      };
      const { data: created } = await supabase.from('packaging_info').insert(newInfo).select().maybeSingle();
      if (created) setPkgInfo(created as PackagingInfo);
    }
    setLoading(false);
  }, [recipeId]);

  async function updateField(field: string, value: any) {
    if (!pkgInfo) return;
    const updated = { ...pkgInfo, [field]: value, updated_at: new Date().toISOString() };
    setPkgInfo(updated);
  }

  async function save() {
    if (!pkgInfo) return;
    setSaving(true);
    // Calculate completion
    const checklistData = { ...pkgInfo.checklist_data };
    let doneCount = 0;
    for (const item of CHECKLIST_ITEMS) {
      if (checklistData[item.key]?.done) doneCount++;
    }
    const completionPct = (doneCount / CHECKLIST_ITEMS.length) * 100;

    await supabase.from('packaging_info').update({
      legal_name: pkgInfo.legal_name,
      marketing_name: pkgInfo.marketing_name,
      descriptor: pkgInfo.descriptor,
      net_quantity: pkgInfo.net_quantity,
      pack_count: pkgInfo.pack_count,
      portion_info: pkgInfo.portion_info,
      storage_conditions: pkgInfo.storage_conditions,
      after_opening: pkgInfo.after_opening,
      preparation_instructions: pkgInfo.preparation_instructions,
      date_marking_type: pkgInfo.date_marking_type,
      date_marking_wording: pkgInfo.date_marking_wording,
      batch_coding: pkgInfo.batch_coding,
      fbo_name: pkgInfo.fbo_name,
      fbo_address: pkgInfo.fbo_address,
      origin: pkgInfo.origin,
      conditional_warnings: pkgInfo.conditional_warnings,
      barcode: pkgInfo.barcode,
      recycling_info: pkgInfo.recycling_info,
      marketing_copy: pkgInfo.marketing_copy,
      market_profile: pkgInfo.market_profile,
      checklist_data: checklistData,
      completion_pct: completionPct,
      updated_at: new Date().toISOString(),
    }).eq('id', pkgInfo.id);

    setSaving(false);
    toast.success('Saved', `${doneCount} of ${CHECKLIST_ITEMS.length} items complete`);
  }

  function toggleChecklistItem(key: string) {
    if (!pkgInfo) return;
    const checklistData = { ...pkgInfo.checklist_data };
    const current = checklistData[key] ?? { done: false, automated: false };
    checklistData[key] = { ...current, done: !current.done };
    setPkgInfo({ ...pkgInfo, checklist_data: checklistData });
  }

  if (loading) return <div className="p-8 text-slate-400">Loading…</div>;
  if (!recipe || !pkgInfo) return <div className="p-8 text-slate-400">Not found</div>;

  const doneCount = CHECKLIST_ITEMS.filter(item => pkgInfo.checklist_data[item.key]?.done).length;
  const completionPct = (doneCount / CHECKLIST_ITEMS.length) * 100;

  const productStatus = ((recipe as any).product_status as ProductStatus) ?? 'draft';

  return (
    <div className="flex flex-col h-full overflow-hidden bg-slate-50">
      <ProductWorkflowHeader
        productName={recipe.name}
        productCategory={recipe.category}
        productStatus={productStatus}
        breadcrumbLabel="Packaging & Labels"
        onBack={() => onOpenProductDev(recipeId)}
        steps={[
          { id: 'recipe', label: 'Recipe', icon: ClipboardCheck, onClick: () => onBack() },
          { id: 'specs', label: 'Specs', icon: FileText, onClick: () => onOpenProductDev(recipeId) },
          { id: 'dev', label: 'Dev', icon: ClipboardCheck, onClick: () => onOpenProductDev(recipeId) },
          { id: 'packaging', label: 'Packaging', icon: Tag, onClick: () => {}, active: true, done: doneCount > 0 },
          { id: 'pack-copy', label: 'Pack Copy', icon: Wand, onClick: () => onOpenPackAssistant(recipeId) },
        ]}
        actions={
          <button className="btn-primary h-8 px-3 text-sm" onClick={save} disabled={saving}>
            <Save size={13} />{saving ? 'Saving…' : 'Save'}
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        <div className="max-w-4xl mx-auto p-6 space-y-4">
          {/* Completion bar */}
          <div className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Tag size={16} className="text-rose-500" />
                <span className="font-semibold text-slate-800">Labelling Checklist</span>
              </div>
              <span className="text-sm font-bold text-slate-700">{doneCount} of {CHECKLIST_ITEMS.length}</span>
            </div>
            <div className="h-2 bg-slate-100 rounded-full overflow-hidden mb-3">
              <div className="h-full bg-gradient-to-r from-rose-400 to-rose-500 rounded-full transition-all" style={{ width: `${completionPct}%` }} />
            </div>
            <div className="space-y-1.5">
              {CHECKLIST_ITEMS.map(item => {
                const done = pkgInfo.checklist_data[item.key]?.done ?? false;
                return (
                  <div key={item.key} className="flex items-center gap-3 py-1">
                    <button onClick={() => toggleChecklistItem(item.key)} className="shrink-0">
                      {done ? <CheckCircle size={16} className="text-emerald-500" /> : <div className="w-4 h-4 rounded-full border-2 border-slate-300" />}
                    </button>
                    <span className={`text-sm flex-1 ${done ? 'text-slate-500' : 'text-slate-700'}`}>{item.label}</span>
                    {item.automated && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-600 font-bold">Automated</span>
                    )}
                    {item.source && (
                      <span className="text-xs text-slate-400">{item.source}</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Market profile */}
          <div className="card p-5">
            <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Market Profile</div>
            <div className="grid grid-cols-3 gap-3">
              {MARKET_PROFILES.map(p => (
                <button
                  key={p.value}
                  onClick={() => updateField('market_profile', p.value)}
                  className={`text-left rounded-xl border p-3 transition-all ${
                    pkgInfo.market_profile === p.value ? 'border-rose-300 bg-rose-50' : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="text-sm font-semibold text-slate-800">{p.label}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{p.desc}</div>
                </button>
              ))}
            </div>
            <p className="text-xs text-amber-600 mt-3">
              Each market profile has different requirements. GB ruleset does not cover NI/EU or PPDS — do not assume one ruleset covers all.
            </p>
          </div>

          {/* Naming section */}
          <SectionCard title="Product Naming" expanded={expandedSections.naming}
            onToggle={() => setExpandedSections(s => ({ ...s, naming: !s.naming }))}>
            <Field label="Legal or descriptive food name" value={pkgInfo.legal_name ?? ''} onChange={v => updateField('legal_name', v || null)} placeholder="e.g. Chocolate Brownie" />
            <Field label="Marketing name" value={pkgInfo.marketing_name ?? ''} onChange={v => updateField('marketing_name', v || null)} placeholder="e.g. Triple Chocolate Dream" />
            <Field label="Short product descriptor" value={pkgInfo.descriptor ?? ''} onChange={v => updateField('descriptor', v || null)} placeholder="e.g. Individually wrapped dessert" />
            <p className="text-xs text-slate-400 mt-2">Keep the legal name separate from marketing name and promotional descriptor.</p>
          </SectionCard>

          {/* Mandatory information */}
          <SectionCard title="Mandatory Information" expanded={expandedSections.mandatory}
            onToggle={() => setExpandedSections(s => ({ ...s, mandatory: !s.mandatory }))}>
            <Field label="Net quantity" value={pkgInfo.net_quantity ?? ''} onChange={v => updateField('net_quantity', v || null)} placeholder="e.g. 80g" />
            <Field label="Pack count" value={pkgInfo.pack_count != null ? String(pkgInfo.pack_count) : ''} onChange={v => updateField('pack_count', v ? Number(v) : null)} type="number" placeholder="e.g. 6" />
            <Field label="Portion information" value={pkgInfo.portion_info ?? ''} onChange={v => updateField('portion_info', v || null)} placeholder="e.g. Contains 2 servings" />
            <Field label="FBO name" value={pkgInfo.fbo_name ?? ''} onChange={v => updateField('fbo_name', v || null)} placeholder="Food business operator name" />
            <Field label="FBO address" value={pkgInfo.fbo_address ?? ''} onChange={v => updateField('fbo_address', v || null)} placeholder="Postal address" />
          </SectionCard>

          {/* Instructions */}
          <SectionCard title="Storage & Instructions" expanded={expandedSections.instructions}
            onToggle={() => setExpandedSections(s => ({ ...s, instructions: !s.instructions }))}>
            <Field label="Storage conditions" value={pkgInfo.storage_conditions ?? ''} onChange={v => updateField('storage_conditions', v || null)} placeholder="e.g. Keep refrigerated below 5°C" />
            <Field label="After opening" value={pkgInfo.after_opening ?? ''} onChange={v => updateField('after_opening', v || null)} placeholder="e.g. Consume within 2 days of opening" />
            <Field label="Preparation / cooking instructions" value={pkgInfo.preparation_instructions ?? ''} onChange={v => updateField('preparation_instructions', v || null)} placeholder="e.g. Bake at 180°C for 12 minutes" />
            <p className="text-xs text-amber-600 mt-2">Do not invent shelf life, storage conditions, or safe cooking instructions. Use verified data only.</p>
          </SectionCard>

          {/* Coding */}
          <SectionCard title="Date & Batch Coding" expanded={expandedSections.coding}
            onToggle={() => setExpandedSections(s => ({ ...s, coding: !s.coding }))}>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="label">Date marking type</label>
                <select className="select" value={pkgInfo.date_marking_type ?? ''} onChange={e => updateField('date_marking_type', e.target.value || null)}>
                  <option value="">— Not set —</option>
                  <option value="best_before">Best Before</option>
                  <option value="use_by">Use By</option>
                </select>
              </div>
              <Field label="Date marking wording" value={pkgInfo.date_marking_wording ?? ''} onChange={v => updateField('date_marking_wording', v || null)} placeholder="e.g. See base of pack" />
            </div>
            <Field label="Batch / lot coding" value={pkgInfo.batch_coding ?? ''} onChange={v => updateField('batch_coding', v || null)} placeholder="e.g. Lot number printed on seal" />
            <Field label="Barcode" value={pkgInfo.barcode ?? ''} onChange={v => updateField('barcode', v || null)} placeholder="e.g. 5012345678900" />
            <p className="text-xs text-amber-600 mt-2">Do not invent barcode numbers. Enter only verified data.</p>
          </SectionCard>

          {/* Optional */}
          <SectionCard title="Additional Information" expanded={expandedSections.optional}
            onToggle={() => setExpandedSections(s => ({ ...s, optional: !s.optional }))}>
            <Field label="Origin information" value={pkgInfo.origin ?? ''} onChange={v => updateField('origin', v || null)} placeholder="e.g. Made in the UK" />
            <Field label="Recycling information" value={pkgInfo.recycling_info ?? ''} onChange={v => updateField('recycling_info', v || null)} placeholder="e.g. Widely recycled — check local facilities" />
            <Field label="Marketing copy (approved)" value={pkgInfo.marketing_copy ?? ''} onChange={v => updateField('marketing_copy', v || null)} placeholder="Approved front-of-pack copy" textarea />
          </SectionCard>

          {/* Info note */}
          <div className="card p-4 bg-blue-50 border-blue-200">
            <div className="flex gap-3">
              <Info size={16} className="text-blue-600 shrink-0 mt-0.5" />
              <div className="text-sm text-blue-800">
                This workspace uses a Great Britain prepacked-food profile. Northern Ireland/EU and PPDS are separate profiles.
                Automated checklist items pull from your declaration, allergen assessment, and nutrition calculation. Manual items require human review.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SectionCard({ title, expanded, onToggle, children }: {
  title: string; expanded: boolean; onToggle: () => void; children: React.ReactNode;
}) {
  return (
    <div className="card overflow-hidden">
      <button className="w-full px-5 py-3.5 flex items-center justify-between hover:bg-slate-50 transition-colors" onClick={onToggle}>
        <span className="font-semibold text-slate-800 text-sm">{title}</span>
        {expanded ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />}
      </button>
      {expanded && <div className="p-5 space-y-4 border-t border-slate-100">{children}</div>}
    </div>
  );
}

function Field({ label, value, onChange, placeholder, type = 'text', textarea }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string; textarea?: boolean;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      {textarea ? (
        <textarea className="input resize-none" rows={3} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} />
      ) : (
        <input className="input" type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} />
      )}
    </div>
  );
}
