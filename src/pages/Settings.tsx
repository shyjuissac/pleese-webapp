import { useState, useEffect } from 'react';
import { Save, CheckCircle, Plus, X } from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import { useToast } from '../components/Toast';

interface SettingsState {
  business_name: string;
  currency: string;
  default_labour_rate: string;
  default_overhead_percentage: string;
  default_target_margin: string;
  vat_rate: string;
  product_categories: string;
  ingredient_categories: string;
  packaging_categories: string;
}

const DEFAULTS: SettingsState = {
  business_name: 'Pleese Desserts',
  currency: 'GBP',
  default_labour_rate: '12.00',
  default_overhead_percentage: '10',
  default_target_margin: '65',
  vat_rate: '20',
  product_categories: 'Cookies,Mini Cheesecakes,Chuffles,Cheesecakes,Sauces,Toppings,Event Products,Wholesale Products,Uncategorised',
  ingredient_categories: 'Dairy,Flour & Grains,Sugars & Sweeteners,Fats & Oils,Eggs,Fruit & Purees,Nuts & Seeds,Chocolate & Cocoa,Flavourings & Extracts,Raising Agents,Spices,General',
  packaging_categories: 'Boxes,Bags,Labels,Tubs & Pots,Boards & Bases,Tissue & Wrap,Tape & Fasteners,General',
};

export default function Settings() {
  const toast = useToast();
  const [form, setForm] = useState<SettingsState>({ ...DEFAULTS });
  const [saving, setSaving] = useState(false);
  const [newCat, setNewCat] = useState<Record<string, string>>({});

  useEffect(() => { load(); }, []);

  async function load() {
    const { data } = await supabase.from('settings').select('key, value').eq('business_id', BUSINESS_ID);
    if (!data) return;
    const map: Record<string, string> = {};
    data.forEach((d: any) => { map[d.key] = d.value; });
    setForm(f => ({ ...f, ...map }));
  }

  async function save() {
    setSaving(true);
    for (const [key, value] of Object.entries(form)) {
      await supabase.from('settings').upsert({
        business_id: BUSINESS_ID, key, value: String(value),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'business_id,key' });
    }
    setSaving(false);
    toast.success('Settings saved');
  }

  function addCategory(field: keyof SettingsState, value: string) {
    if (!value.trim()) return;
    const current = form[field].split(',').map(c => c.trim()).filter(Boolean);
    if (current.includes(value.trim())) { toast.warning('Already exists', `"${value}" is already in the list`); return; }
    setForm(f => ({ ...f, [field]: [...current, value.trim()].join(',') }));
    setNewCat(n => ({ ...n, [field]: '' }));
  }

  function removeCategory(field: keyof SettingsState, cat: string) {
    const current = form[field].split(',').map(c => c.trim()).filter(Boolean);
    setForm(f => ({ ...f, [field]: current.filter(c => c !== cat).join(',') }));
  }

  const CategoryManager = ({ field, label }: { field: keyof SettingsState; label: string }) => {
    const cats = form[field].split(',').map(c => c.trim()).filter(Boolean);
    return (
      <div className="card p-5">
        <h3 className="text-sm font-bold text-slate-700 mb-4">{label}</h3>
        <div className="flex flex-wrap gap-2 mb-3">
          {cats.map(c => (
            <span key={c} className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 text-slate-700 rounded-lg text-sm font-medium">
              {c}
              <button onClick={() => removeCategory(field, c)} className="text-slate-400 hover:text-rose-600 transition-colors"><X size={12} /></button>
            </span>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            className="input text-sm"
            placeholder={`Add new ${label.toLowerCase()} category…`}
            value={newCat[field] ?? ''}
            onChange={e => setNewCat(n => ({ ...n, [field]: e.target.value }))}
            onKeyDown={e => { if (e.key === 'Enter') addCategory(field, newCat[field] ?? ''); }}
          />
          <button className="btn-secondary shrink-0" onClick={() => addCategory(field, newCat[field] ?? '')}><Plus size={14} />Add</button>
        </div>
      </div>
    );
  };

  return (
    <div className="p-8 max-w-2xl">
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">Configure your costing system defaults and categories</p>
        </div>
        <button className="btn-primary" onClick={save} disabled={saving}>
          {saving ? <><Save size={15} />Saving…</> : <><CheckCircle size={15} />Save Settings</>}
        </button>
      </div>

      <div className="space-y-5">
        {/* General */}
        <div className="card p-6">
          <h3 className="text-sm font-bold text-slate-700 border-b border-slate-100 pb-3 mb-4">General</h3>
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className="label">Business name</label>
              <input className="input" value={form.business_name} onChange={e => setForm(f => ({ ...f, business_name: e.target.value }))} placeholder="e.g. Pleese Desserts" />
            </div>
            <div>
              <label className="label">Currency</label>
              <input className="input bg-slate-50 text-slate-500 cursor-not-allowed" value="GBP — British Pound (£)" readOnly />
            </div>
            <div>
              <label className="label">Standard VAT rate (%)</label>
              <input className="input" type="number" min="0" max="100" value={form.vat_rate} onChange={e => setForm(f => ({ ...f, vat_rate: e.target.value }))} />
            </div>
          </div>
        </div>

        {/* Costing defaults */}
        <div className="card p-6">
          <h3 className="text-sm font-bold text-slate-700 border-b border-slate-100 pb-3 mb-4">Costing Defaults</h3>
          <p className="text-xs text-slate-400 mb-4">These values are applied automatically when creating a new recipe. You can override them per-recipe.</p>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="label">Labour rate (£/hr)</label>
              <input className="input" type="number" min="0" step="0.01" value={form.default_labour_rate} onChange={e => setForm(f => ({ ...f, default_labour_rate: e.target.value }))} />
              <p className="field-hint">UK NMW: £11.44/hr</p>
            </div>
            <div>
              <label className="label">Overhead %</label>
              <input className="input" type="number" min="0" max="100" step="0.1" value={form.default_overhead_percentage} onChange={e => setForm(f => ({ ...f, default_overhead_percentage: e.target.value }))} />
              <p className="field-hint">Typical: 8–15%</p>
            </div>
            <div>
              <label className="label">Target margin %</label>
              <input className="input" type="number" min="0" max="100" step="0.1" value={form.default_target_margin} onChange={e => setForm(f => ({ ...f, default_target_margin: e.target.value }))} />
              <p className="field-hint">Retail: 60–70%</p>
            </div>
          </div>
        </div>

        {/* Categories */}
        <CategoryManager field="product_categories" label="Recipe Categories" />
        <CategoryManager field="ingredient_categories" label="Ingredient Categories" />
        <CategoryManager field="packaging_categories" label="Packaging Categories" />

        {/* System info */}
        <div className="card p-5">
          <h3 className="text-sm font-bold text-slate-700 border-b border-slate-100 pb-3 mb-4">System Info</h3>
          <div className="grid grid-cols-2 gap-y-2 text-sm">
            <span className="text-slate-500">Business ID</span><span className="font-mono text-xs text-slate-400">{BUSINESS_ID}</span>
            <span className="text-slate-500">Version</span><span className="font-medium">v2.0 Internal</span>
            <span className="text-slate-500">Structure</span><span className="font-medium">SaaS-ready (multi-tenant)</span>
          </div>
        </div>
      </div>
    </div>
  );
}
