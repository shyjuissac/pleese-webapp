import { useState, useEffect } from 'react';
import { Download, Search, Printer } from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import { calcRecipeCosts, formatCurrency } from '../lib/calculations';
import { ingredientLinesWithSubrecipes, SUBRECIPE_LINKS_SELECT, type RecipeNode } from '../lib/subrecipes';
import { MarginBadge } from '../components/Badges';
import type { Recipe, RecipeIngredient, RecipePackaging, Ingredient, Packaging } from '../types/database';

type ReportTab = 'costing_summary' | 'margin_report' | 'price_changes' | 'affected_recipes' | 'supplier_pricelist' | 'packaging_costs' | 'low_margin';

interface RecipeRow extends Recipe {
  recipe_ingredients: (RecipeIngredient & { ingredient: Ingredient })[];
  recipe_packaging: (RecipePackaging & { packaging: Packaging })[];
}

const REPORT_TABS: { id: ReportTab; label: string }[] = [
  { id: 'costing_summary', label: 'Recipe Costing Summary' },
  { id: 'margin_report', label: 'Margin Report' },
  { id: 'low_margin', label: 'Low Margin Products' },
  { id: 'price_changes', label: 'Price Changes' },
  { id: 'affected_recipes', label: 'Recipes Affected' },
  { id: 'supplier_pricelist', label: 'Supplier Price List' },
  { id: 'packaging_costs', label: 'Packaging Costs' },
];

export default function Reports() {
  const [activeReport, setActiveReport] = useState<ReportTab>('costing_summary');
  const [recipes, setRecipes] = useState<RecipeRow[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [packagingItems, setPackagingItems] = useState<Packaging[]>([]);
  const [priceHistory, setPriceHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => { loadAll(); }, []);
  useEffect(() => { setSearch(''); }, [activeReport]);

  async function loadAll() {
    setLoading(true);
    const [recRes, ingRes, pkgRes, phRes] = await Promise.all([
      supabase.from('recipes').select(`*, recipe_ingredients(*, ingredient:ingredients(*)), recipe_packaging(*, packaging:packaging(*)), ${SUBRECIPE_LINKS_SELECT}`).eq('business_id', BUSINESS_ID).order('name'),
      supabase.from('ingredients').select('*, supplier:suppliers(name)').eq('business_id', BUSINESS_ID).order('name'),
      supabase.from('packaging').select('*, supplier:suppliers(name)').eq('business_id', BUSINESS_ID).order('name'),
      supabase.from('ingredient_price_history').select('*, ingredient:ingredients(name, business_id)').order('changed_at', { ascending: false }).limit(200),
    ]);
    setRecipes((recRes.data ?? []) as RecipeRow[]);
    setIngredients(ingRes.data ?? []);
    setPackagingItems(pkgRes.data ?? []);
    setPriceHistory(((phRes.data ?? []) as any[]).filter(p => p.ingredient?.business_id === BUSINESS_ID));
    setLoading(false);
  }

  function exportCsv(headers: string[], rows: (string | number)[][], filename: string) {
    const csv = [headers, ...rows].map(r => r.map(v => `"${v}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `${filename}.csv`;
    a.click();
  }

  const recipeData = recipes.map(r => {
    const costs = calcRecipeCosts(r, ingredientLinesWithSubrecipes(r as unknown as RecipeNode, recipes as unknown as RecipeNode[]), r.recipe_packaging || []);
    return { ...r, costs };
  });

  const filterData = <T extends Record<string, any>>(data: T[], keys: (keyof T)[]): T[] => {
    if (!search.trim()) return data;
    const q = search.toLowerCase();
    return data.filter(row => keys.some(k => row[k] != null && String(row[k]).toLowerCase().includes(q)));
  };

  if (loading) return <div className="p-8 text-center text-slate-400">Loading reports…</div>;

  const currentLabel = REPORT_TABS.find(t => t.id === activeReport)?.label ?? '';

  return (
    <div className="flex h-full">
      {/* Report sidebar */}
      <aside className="w-52 bg-white border-r border-slate-200 p-4 shrink-0 overflow-y-auto scrollbar-thin">
        <p className="section-label mb-3 px-2">Reports</p>
        <div className="space-y-0.5">
          {REPORT_TABS.map(t => (
            <button key={t.id} onClick={() => setActiveReport(t.id)}
              className={`w-full text-left px-3 py-2.5 rounded-lg text-[13px] transition-colors font-medium ${
                activeReport === t.id ? 'bg-rose-50 text-rose-700' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </aside>

      {/* Report content */}
      <div className="flex-1 overflow-y-auto p-8 scrollbar-thin">
        {/* ── Costing Summary ── */}
        {activeReport === 'costing_summary' && (() => {
          const data = filterData(recipeData, ['name', 'category']);
          const total = data.reduce((s, r) => s + r.costs.totalBatchCost, 0);
          return (
            <ReportContainer title={currentLabel} search={search} onSearch={setSearch}
              onExport={() => exportCsv(['recipe','category','yield','ingredients','packaging','labour','overhead','batch_total','cost_per_unit','status'],
                data.map(r => [r.name,r.category,r.batch_yield,r.costs.totalIngredientCost.toFixed(4),r.costs.totalPackagingCost.toFixed(4),r.costs.labourCost.toFixed(4),r.costs.overheadCost.toFixed(4),r.costs.totalBatchCost.toFixed(4),r.costs.costPerUnit.toFixed(4),r.status]),
                'recipe_costing_summary'
              )}
            >
              <table className="w-full text-sm">
                <thead className="bg-slate-50"><tr>
                  {['Recipe','Category','Yield','Ingredients','Packaging','Labour','Overhead','Batch Total','Per Unit','Status'].map(h => <Th key={h}>{h}</Th>)}
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.map(r => <tr key={r.id} className="hover:bg-slate-50/80">
                    <Td bold>{r.name}</Td><Td muted>{r.category}</Td><Td>{r.batch_yield}</Td>
                    <Td mono>{formatCurrency(r.costs.totalIngredientCost)}</Td>
                    <Td mono>{formatCurrency(r.costs.totalPackagingCost)}</Td>
                    <Td mono>{formatCurrency(r.costs.labourCost)}</Td>
                    <Td mono>{formatCurrency(r.costs.overheadCost)}</Td>
                    <Td mono bold>{formatCurrency(r.costs.totalBatchCost)}</Td>
                    <Td mono highlight>{formatCurrency(r.costs.costPerUnit)}</Td>
                    <Td><StatusChip status={r.status} /></Td>
                  </tr>)}
                </tbody>
                <tfoot className="bg-slate-50 border-t-2 border-slate-300">
                  <tr>
                    <td className="px-4 py-3 font-bold text-slate-800 text-sm" colSpan={7}>Total ({data.length} recipes)</td>
                    <td className="px-4 py-3 font-bold font-mono text-slate-900">{formatCurrency(total)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </ReportContainer>
          );
        })()}

        {/* ── Margin Report ── */}
        {activeReport === 'margin_report' && (() => {
          const data = filterData(recipeData, ['name', 'category']).sort((a, b) => b.costs.grossMarginPct - a.costs.grossMarginPct);
          const priced = data.filter(r => r.selling_price);
          const avgMargin = priced.length ? priced.reduce((s, r) => s + r.costs.grossMarginPct, 0) / priced.length : 0;
          return (
            <ReportContainer title={currentLabel} search={search} onSearch={setSearch}
              onExport={() => exportCsv(['recipe','category','cost_per_unit','selling_price','gross_profit','gross_margin','target','status'],
                data.map(r => [r.name,r.category,r.costs.costPerUnit.toFixed(4),r.selling_price??'',r.costs.grossProfitPerUnit.toFixed(4),r.costs.grossMarginPct.toFixed(2),r.target_margin,r.status]),
                'margin_report'
              )}
              summary={priced.length > 0 ? `Average retail margin: ${avgMargin.toFixed(1)}% across ${priced.length} priced recipes` : undefined}
            >
              <table className="w-full text-sm">
                <thead className="bg-slate-50"><tr>
                  {['Recipe','Category','Cost / Unit','Sell Price','Gross Profit','Margin','Target','Status'].map(h => <Th key={h}>{h}</Th>)}
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.map(r => <tr key={r.id} className="hover:bg-slate-50/80">
                    <Td bold>{r.name}</Td><Td muted>{r.category}</Td>
                    <Td mono>{formatCurrency(r.costs.costPerUnit)}</Td>
                    <Td mono>{r.selling_price ? formatCurrency(r.selling_price) : <span className="text-slate-300">—</span>}</Td>
                    <Td mono><span className={r.costs.grossProfitPerUnit > 0 ? 'text-emerald-600' : 'text-rose-600'}>{r.selling_price ? formatCurrency(r.costs.grossProfitPerUnit) : <span className="text-slate-300">—</span>}</span></Td>
                    <Td>{r.selling_price ? <MarginBadge margin={r.costs.grossMarginPct} target={r.target_margin} /> : <span className="text-slate-300 text-xs">No price</span>}</Td>
                    <Td muted>{r.target_margin}%</Td>
                    <Td><StatusChip status={r.status} /></Td>
                  </tr>)}
                </tbody>
              </table>
            </ReportContainer>
          );
        })()}

        {/* ── Low Margin ── */}
        {activeReport === 'low_margin' && (() => {
          const data = filterData(recipeData.filter(r => r.selling_price && r.costs.grossMarginPct < r.target_margin), ['name', 'category'])
            .sort((a, b) => a.costs.grossMarginPct - b.costs.grossMarginPct);
          return (
            <ReportContainer title={currentLabel} search={search} onSearch={setSearch}
              onExport={() => exportCsv(['recipe','category','cost_per_unit','selling_price','margin','target','gap'],
                data.map(r => [r.name,r.category,r.costs.costPerUnit.toFixed(4),r.selling_price??'',r.costs.grossMarginPct.toFixed(2),r.target_margin,(r.target_margin-r.costs.grossMarginPct).toFixed(2)]),
                'low_margin_products'
              )}
              summary={data.length > 0 ? `${data.length} recipe${data.length !== 1 ? 's are' : ' is'} below target margin` : 'All recipes are above target margin'}
            >
              {data.length === 0 ? (
                <div className="py-16 text-center text-slate-400 text-sm">All priced recipes are at or above their target margin.</div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-slate-50"><tr>
                    {['Recipe','Category','Cost / Unit','Sell Price','Margin','Target','Gap'].map(h => <Th key={h}>{h}</Th>)}
                  </tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.map(r => <tr key={r.id} className="hover:bg-rose-50/30">
                      <Td bold>{r.name}</Td><Td muted>{r.category}</Td>
                      <Td mono>{formatCurrency(r.costs.costPerUnit)}</Td>
                      <Td mono>{r.selling_price ? formatCurrency(r.selling_price) : '—'}</Td>
                      <Td><span className="text-rose-600 font-semibold">{r.costs.grossMarginPct.toFixed(1)}%</span></Td>
                      <Td muted>{r.target_margin}%</Td>
                      <Td><span className="text-rose-600 font-semibold">-{(r.target_margin - r.costs.grossMarginPct).toFixed(1)}%</span></Td>
                    </tr>)}
                  </tbody>
                </table>
              )}
            </ReportContainer>
          );
        })()}

        {/* ── Price Changes ── */}
        {activeReport === 'price_changes' && (() => {
          const data = filterData(
            priceHistory
              .filter(p => p.old_pack_price != null)
              .map(p => ({ ...p, ingredient_name: p.ingredient?.name ?? '' })),
            ['ingredient_name']
          ).map(p => {
            const pct = p.old_pack_price > 0 ? ((p.new_pack_price - p.old_pack_price) / p.old_pack_price) * 100 : 0;
            return { ...p, pct, isUp: pct > 0 };
          });
          return (
            <ReportContainer title={currentLabel} search={search} onSearch={setSearch}
              onExport={() => exportCsv(['ingredient','old_price','new_price','change_pct','change_abs','date'],
                data.map(p => [p.ingredient?.name??'',p.old_pack_price,p.new_pack_price,p.pct.toFixed(2),(p.new_pack_price-p.old_pack_price).toFixed(4),new Date(p.changed_at).toLocaleDateString('en-GB')]),
                'price_changes'
              )}
              summary={`${data.length} price change${data.length !== 1 ? 's' : ''} recorded`}
            >
              {data.length === 0 ? <EmptyReport message="No price changes recorded yet." /> : (
                <table className="w-full text-sm">
                  <thead className="bg-slate-50"><tr>
                    {['Ingredient','Old Pack Price','New Pack Price','Change','Date'].map(h => <Th key={h}>{h}</Th>)}
                  </tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.map(p => <tr key={p.id} className="hover:bg-slate-50/80">
                      <Td bold>{p.ingredient?.name ?? 'Unknown'}</Td>
                      <Td mono muted>£{Number(p.old_pack_price).toFixed(4)}</Td>
                      <Td mono>£{Number(p.new_pack_price).toFixed(4)}</Td>
                      <Td>
                        <span className={`font-semibold ${p.isUp ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {p.isUp ? '+' : ''}{p.pct.toFixed(1)}%
                        </span>
                        <span className="text-xs text-slate-400 ml-2">({p.isUp ? '+' : ''}£{(p.new_pack_price - p.old_pack_price).toFixed(4)})</span>
                      </Td>
                      <Td muted>{new Date(p.changed_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</Td>
                    </tr>)}
                  </tbody>
                </table>
              )}
            </ReportContainer>
          );
        })()}

        {/* ── Affected Recipes ── */}
        {activeReport === 'affected_recipes' && (() => {
          const thirtyAgo = new Date(Date.now() - 30 * 86400000);
          const recentChangedIds = new Set(priceHistory.filter(p => new Date(p.changed_at) > thirtyAgo && p.old_pack_price != null).map(p => p.ingredient_id));
          const affected = recipeData.filter(r => (r.recipe_ingredients || []).some(ri => recentChangedIds.has(ri.ingredient_id)));
          const filtered = filterData(affected, ['name', 'category']);
          return (
            <ReportContainer title={currentLabel} search={search} onSearch={setSearch}
              summary={`${filtered.length} recipe${filtered.length !== 1 ? 's' : ''} affected by price changes in the last 30 days`}
            >
              {filtered.length === 0 ? <EmptyReport message="No recipes affected by recent price changes." /> : (
                <div className="space-y-3 p-2">
                  {filtered.map(r => {
                    const changedIngs = (r.recipe_ingredients || []).filter(ri => recentChangedIds.has(ri.ingredient_id));
                    return (
                      <div key={r.id} className="card p-4 border-l-4 border-l-amber-400">
                        <div className="flex items-start justify-between mb-2">
                          <div>
                            <span className="font-semibold text-slate-900">{r.name}</span>
                            <span className="text-xs text-slate-400 ml-2">{r.category}</span>
                          </div>
                          <div className="text-sm text-right">
                            <div className="font-mono font-bold text-rose-700">{formatCurrency(r.costs.costPerUnit)}<span className="text-slate-400 font-normal text-xs ml-1">/ unit</span></div>
                            {r.selling_price && (
                              <div className={`text-xs font-semibold mt-0.5 ${r.costs.grossMarginPct >= r.target_margin ? 'text-emerald-600' : 'text-rose-600'}`}>
                                {r.costs.grossMarginPct.toFixed(1)}% margin
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-1.5 border border-amber-200">
                          Affected ingredients: {changedIngs.map(ri => ri.ingredient?.name ?? 'Unknown').join(', ')}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </ReportContainer>
          );
        })()}

        {/* ── Supplier Price List ── */}
        {activeReport === 'supplier_pricelist' && (() => {
          const data = filterData(
            ingredients.filter(i => i.status === 'active').map(i => ({ ...i, supplier_name: (i as any).supplier?.name ?? '' })),
            ['name', 'supplier_name']
          );
          return (
            <ReportContainer title={currentLabel} search={search} onSearch={setSearch}
              onExport={() => exportCsv(['ingredient','supplier','pack_size','pack_unit','pack_price','price_per_base_unit','base_unit','last_updated'],
                data.map(i => [i.name,(i as any).supplier?.name??'',i.pack_size,i.pack_unit,i.pack_price,i.price_per_base_unit,i.base_unit,new Date(i.last_updated).toLocaleDateString('en-GB')]),
                'supplier_pricelist'
              )}
              summary={`${data.length} active ingredients`}
            >
              <table className="w-full text-sm">
                <thead className="bg-slate-50"><tr>
                  {['Ingredient','Supplier','Pack Size','Pack Price','Per Base Unit','Last Updated'].map(h => <Th key={h}>{h}</Th>)}
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.map(i => <tr key={i.id} className="hover:bg-slate-50/80">
                    <Td bold>{i.name}</Td>
                    <Td muted>{(i as any).supplier?.name ?? <span className="text-slate-300">—</span>}</Td>
                    <Td mono>{i.pack_size}{i.pack_unit}</Td>
                    <Td mono>£{Number(i.pack_price).toFixed(4)}</Td>
                    <Td><span className="font-mono text-xs font-semibold">£{Number(i.price_per_base_unit).toFixed(6)}</span><span className="text-slate-400 text-xs ml-1">/{i.base_unit}</span></Td>
                    <Td muted>{new Date(i.last_updated).toLocaleDateString('en-GB')}</Td>
                  </tr>)}
                </tbody>
              </table>
            </ReportContainer>
          );
        })()}

        {/* ── Packaging Costs ── */}
        {activeReport === 'packaging_costs' && (() => {
          const data = filterData(packagingItems, ['name']);
          return (
            <ReportContainer title={currentLabel} search={search} onSearch={setSearch}
              onExport={() => exportCsv(['item','supplier','category','pack_qty','pack_price','cost_per_item','vat','status'],
                data.map(p => [p.name,(p as any).supplier?.name??'',p.category||'',p.pack_quantity,p.pack_price,p.cost_per_item,p.vat_status,p.status]),
                'packaging_costs'
              )}
              summary={`${data.length} items`}
            >
              <table className="w-full text-sm">
                <thead className="bg-slate-50"><tr>
                  {['Item','Supplier','Category','Pack Qty','Pack Price','Cost / Item','VAT','Status'].map(h => <Th key={h}>{h}</Th>)}
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.map(p => <tr key={p.id} className="hover:bg-slate-50/80">
                    <Td bold>{p.name}</Td>
                    <Td muted>{(p as any).supplier?.name ?? <span className="text-slate-300">—</span>}</Td>
                    <Td muted>{p.category || 'General'}</Td>
                    <Td mono>{p.pack_quantity}</Td>
                    <Td mono>£{Number(p.pack_price).toFixed(4)}</Td>
                    <Td><span className="font-mono text-xs font-semibold">£{Number(p.cost_per_item).toFixed(6)}</span></Td>
                    <Td muted>{p.vat_status === 'zero' ? '0%' : p.vat_status === 'standard' ? '20%' : 'Exempt'}</Td>
                    <Td><StatusChip status={p.status} /></Td>
                  </tr>)}
                </tbody>
              </table>
            </ReportContainer>
          );
        })()}
      </div>
    </div>
  );
}

// ── Table helpers ──────────────────────────────────────────

function Th({ children }: { children: React.ReactNode }) {
  return <th className="px-4 py-3 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">{children}</th>;
}

function Td({ children, bold, muted, mono, highlight }: { children: React.ReactNode; bold?: boolean; muted?: boolean; mono?: boolean; highlight?: boolean }) {
  return (
    <td className={`px-4 py-3 ${bold ? 'font-semibold text-slate-900' : ''} ${muted ? 'text-slate-500' : ''} ${mono ? 'font-mono' : ''} ${highlight ? 'text-rose-700 font-bold font-mono' : ''}`}>
      {children}
    </td>
  );
}

function StatusChip({ status }: { status: string }) {
  const styles: Record<string, string> = {
    active: 'bg-emerald-50 text-emerald-700',
    draft: 'bg-amber-50 text-amber-700',
    archived: 'bg-slate-100 text-slate-500',
  };
  return <span className={`text-xs px-2 py-0.5 rounded-md font-semibold ${styles[status] ?? styles.archived}`}>{status}</span>;
}

function EmptyReport({ message }: { message: string }) {
  return <div className="py-16 text-center text-slate-400 text-sm">{message}</div>;
}

function ReportContainer({ title, children, onExport, search, onSearch, summary }: {
  title: string; children: React.ReactNode;
  onExport?: () => void; search: string; onSearch: (v: string) => void; summary?: string;
}) {
  return (
    <div>
      <div className="flex items-start justify-between mb-5 print:hidden">
        <div>
          <h2 className="page-title">{title}</h2>
          {summary && <p className="page-subtitle">{summary}</p>}
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-secondary" onClick={() => window.print()}><Printer size={14} />Print</button>
          {onExport && <button className="btn-secondary" onClick={onExport}><Download size={14} />Export CSV</button>}
        </div>
      </div>
      {/* Print header (only visible in print) */}
      <div className="hidden print:block mb-4">
        <h2 className="text-xl font-bold text-slate-900">{title}</h2>
        {summary && <p className="text-sm text-slate-500">{summary}</p>}
        <p className="text-xs text-slate-400 mt-1">Printed {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })}</p>
      </div>
      <div className="mb-4 print:hidden">
        <div className="relative max-w-sm">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input className="input pl-9" value={search} onChange={e => onSearch(e.target.value)} placeholder="Filter this report…" />
        </div>
      </div>
      <div className="card overflow-hidden print:shadow-none print:border-0">
        <div className="overflow-x-auto">{children}</div>
      </div>
    </div>
  );
}
