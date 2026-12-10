import { useState, useEffect, useCallback } from 'react';
import { Search, ChevronRight, Package, ChefHat, Truck } from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import type { Page } from '../components/Layout';

interface Props {
  onNavigate: (page: Page) => void;
  onEditRecipe: (id: string) => void;
}

interface SearchResult {
  id: string;
  name: string;
  type: 'recipe' | 'ingredient' | 'supplier' | 'packaging';
  subtitle: string;
  icon: typeof Package;
}

export default function GlobalSearch({ onNavigate, onEditRecipe }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  useEffect(() => {
    const saved = localStorage.getItem('pleese_recent_searches');
    if (saved) setRecentSearches(JSON.parse(saved));
  }, []);

  const search = useCallback(async (q: string) => {
    if (!q.trim()) { setResults([]); return; }
    setLoading(true);

    const [recRes, ingRes, supRes, pkgRes] = await Promise.all([
      supabase.from('recipes').select('id, name, category, status').eq('business_id', BUSINESS_ID).ilike('name', `%${q}%`).limit(10),
      supabase.from('ingredients').select('id, name, category, status').eq('business_id', BUSINESS_ID).ilike('name', `%${q}%`).limit(10),
      supabase.from('suppliers').select('id, name, status').eq('business_id', BUSINESS_ID).ilike('name', `%${q}%`).limit(5),
      supabase.from('packaging').select('id, name, category, status').eq('business_id', BUSINESS_ID).ilike('name', `%${q}%`).limit(5),
    ]);

    const all: SearchResult[] = [];
    (recRes.data ?? []).forEach((r: any) => all.push({ id: r.id, name: r.name, type: 'recipe', subtitle: r.category, icon: ChefHat }));
    (ingRes.data ?? []).forEach((i: any) => all.push({ id: i.id, name: i.name, type: 'ingredient', subtitle: i.category, icon: Package }));
    (supRes.data ?? []).forEach((s: any) => all.push({ id: s.id, name: s.name, type: 'supplier', subtitle: 'Supplier', icon: Truck }));
    (pkgRes.data ?? []).forEach((p: any) => all.push({ id: p.id, name: p.name, type: 'packaging', subtitle: p.category, icon: Package }));

    setResults(all);
    setLoading(false);

    const updated = [q, ...recentSearches.filter(s => s !== q)].slice(0, 5);
    setRecentSearches(updated);
    localStorage.setItem('pleese_recent_searches', JSON.stringify(updated));
  }, [recentSearches]);

  function handleResult(r: SearchResult) {
    if (r.type === 'recipe') onEditRecipe(r.id);
    else if (r.type === 'ingredient') onNavigate('ingredients');
    else if (r.type === 'supplier') onNavigate('suppliers');
    else if (r.type === 'packaging') onNavigate('packaging');
  }

  return (
    <div className="p-8 max-w-3xl mx-auto">
      <div className="page-header">
        <div>
          <h1 className="page-title">Global Search</h1>
          <p className="page-subtitle">Search across recipes, ingredients, suppliers and packaging</p>
        </div>
      </div>

      <div className="relative mb-6">
        <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          autoFocus
          className="input pl-11 text-base"
          value={query}
          onChange={e => { setQuery(e.target.value); search(e.target.value); }}
          placeholder="Type to search…"
        />
        {loading && <div className="absolute right-4 top-1/2 -translate-y-1/2 text-xs text-slate-400">Searching…</div>}
      </div>

      {/* Recent searches */}
      {query.length === 0 && recentSearches.length > 0 && (
        <div className="mb-6">
          <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Recent searches</div>
          <div className="flex flex-wrap gap-2">
            {recentSearches.map(s => (
              <button key={s} onClick={() => { setQuery(s); search(s); }}
                className="px-3 py-1.5 rounded-lg bg-slate-100 text-sm text-slate-600 hover:bg-slate-200 transition-colors">
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Results */}
      {results.length > 0 ? (
        <div className="space-y-2">
          {results.map(r => {
            const Icon = r.icon;
            return (
              <button
                key={r.id}
                onClick={() => handleResult(r)}
                className="w-full card p-4 flex items-center gap-3 hover:shadow-md transition-all hover:-translate-y-px text-left"
              >
                <div className="w-9 h-9 rounded-xl bg-slate-50 flex items-center justify-center shrink-0">
                  <Icon size={16} className="text-slate-500" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">{r.name}</div>
                  <div className="text-xs text-slate-400">{r.type} · {r.subtitle}</div>
                </div>
                <ChevronRight size={16} className="text-slate-300 shrink-0" />
              </button>
            );
          })}
        </div>
      ) : query.length > 0 && !loading ? (
        <div className="py-12 text-center">
          <Search size={28} className="mx-auto mb-3 text-slate-300" />
          <p className="text-sm text-slate-400">No results for "{query}"</p>
        </div>
      ) : null}
    </div>
  );
}
