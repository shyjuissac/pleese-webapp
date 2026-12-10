import { useState, useEffect } from 'react';
import { Clock, Save, CheckCircle } from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import { formatCurrency } from '../lib/calculations';
import { useToast } from '../components/Toast';

interface LabourSettings {
  default_labour_rate: number;
  default_overhead_percentage: number;
  default_target_margin: number;
}

export default function LabourOverheads() {
  const toast = useToast();
  const [settings, setSettings] = useState<LabourSettings>({ default_labour_rate: 12, default_overhead_percentage: 10, default_target_margin: 65 });
  const [saving, setSaving] = useState(false);

  useEffect(() => { load(); }, []);

  async function load() {
    const { data } = await supabase.from('settings').select('key, value').eq('business_id', BUSINESS_ID);
    if (!data) return;
    const get = (key: string, def: number) => { const v = data.find((x: any) => x.key === key)?.value; return v ? parseFloat(v) : def; };
    setSettings({ default_labour_rate: get('default_labour_rate', 12), default_overhead_percentage: get('default_overhead_percentage', 10), default_target_margin: get('default_target_margin', 65) });
  }

  async function save() {
    setSaving(true);
    for (const [key, value] of Object.entries(settings)) {
      await supabase.from('settings').upsert({ business_id: BUSINESS_ID, key, value: String(value), updated_at: new Date().toISOString() }, { onConflict: 'business_id,key' });
    }
    setSaving(false);
    toast.success('Labour defaults saved');
  }

  const annualLabour = settings.default_labour_rate * 1960;

  return (
    <div className="p-8 max-w-2xl">
      <div className="page-header">
        <div>
          <h1 className="page-title">Labour & Overheads</h1>
          <p className="page-subtitle">Default rates applied when creating a new recipe</p>
        </div>
        <button className="btn-primary" onClick={save} disabled={saving}>
          {saving ? <><Save size={15} />Saving…</> : <><CheckCircle size={15} />Save Defaults</>}
        </button>
      </div>

      <div className="space-y-5">
        <div className="card p-6 space-y-5">
          <h3 className="text-sm font-bold text-slate-700 flex items-center gap-2 border-b border-slate-100 pb-3">
            <Clock size={15} className="text-rose-500" />Labour Rate
          </h3>
          <div>
            <label className="label">Hourly rate (£/hour)</label>
            <div className="flex items-center gap-3 max-w-xs">
              <input className="input" type="number" min="0" step="0.01" value={settings.default_labour_rate} onChange={e => setSettings(s => ({ ...s, default_labour_rate: Number(e.target.value) }))} />
              <span className="text-sm text-slate-500 shrink-0">/hour</span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div className="bg-slate-50 rounded-lg p-3 border border-slate-100">
                <div className="text-xs text-slate-400 mb-1">Annual equiv. (37.5hr week)</div>
                <div className="font-bold text-slate-900">{formatCurrency(annualLabour)}/year</div>
              </div>
              <div className="bg-amber-50 rounded-lg p-3 border border-amber-100">
                <div className="text-xs text-amber-600 mb-1">UK NMW (Apr 2024)</div>
                <div className="font-bold text-amber-800">£11.44/hour</div>
              </div>
            </div>
          </div>
        </div>

        <div className="card p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-700 border-b border-slate-100 pb-3">Overhead Percentage</h3>
          <div>
            <label className="label">Applied to (ingredients + packaging + labour)</label>
            <div className="flex items-center gap-3 max-w-xs">
              <input className="input" type="number" min="0" max="100" step="0.1" value={settings.default_overhead_percentage} onChange={e => setSettings(s => ({ ...s, default_overhead_percentage: Number(e.target.value) }))} />
              <span className="text-sm text-slate-500 shrink-0">%</span>
            </div>
            <p className="field-hint">Covers rent, utilities, equipment depreciation, insurance. Industry typical: 8–15%.</p>
          </div>
        </div>

        <div className="card p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-700 border-b border-slate-100 pb-3">Target Gross Margin</h3>
          <div>
            <label className="label">Default target gross margin %</label>
            <div className="flex items-center gap-3 max-w-xs">
              <input className="input" type="number" min="0" max="100" step="0.1" value={settings.default_target_margin} onChange={e => setSettings(s => ({ ...s, default_target_margin: Number(e.target.value) }))} />
              <span className="text-sm text-slate-500 shrink-0">%</span>
            </div>
            <p className="field-hint">Recipes below this threshold will be flagged. Retail food: 60–70%. Wholesale: 40–50%.</p>
          </div>
        </div>

        <div className="bg-blue-50 rounded-xl p-4 border border-blue-100 text-sm text-blue-700">
          These are defaults only. You can override all values per-recipe in the recipe builder.
        </div>
      </div>
    </div>
  );
}
