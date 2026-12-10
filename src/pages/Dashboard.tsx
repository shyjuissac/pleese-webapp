import { useState, useEffect } from 'react';
import {
  TrendingUp, TrendingDown, Package, ChefHat, Truck, Box,
  AlertTriangle, Clock, ArrowUpRight, ArrowDownRight, Sparkles,
  RefreshCw, DollarSign, FileText, ScanSearch, ClipboardCheck, AlertCircle
} from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import { calcRecipeCosts, formatCurrency } from '../lib/calculations';
import { ingredientLinesWithSubrecipes, SUBRECIPE_LINKS_SELECT, type RecipeNode } from '../lib/subrecipes';
import type { Recipe, Ingredient, RecipeIngredient, RecipePackaging } from '../types/database';
import type { Page } from '../components/Layout';

interface RecipeRow extends Recipe {
  recipe_ingredients: (RecipeIngredient & { ingredient: Ingredient })[];
  recipe_packaging: (RecipePackaging & { packaging: any })[];
}

interface Stats {
  totalActiveRecipes: number;
  totalDraftRecipes: number;
  totalIngredients: number;
  totalSuppliers: number;
  totalPackaging: number;
  avgRetailMargin: number;
  avgWholesaleMargin: number;
  belowTargetCount: number;
  recentlyUpdated: number;
  staleIngredients: number;
  highestMargin: Array<{ name: string; margin: number; category: string }>;
  lowestMargin: Array<{ name: string; margin: number; category: string; target: number }>;
  topPriceIncreases: Array<{ name: string; pct: number; abs: number; date: string }>;
  mostExpensive: Array<{ name: string; price: number; unit: string }>;
  marginDistribution: Array<{ band: string; count: number; color: string }>;
  estimatedProfitLost: number;
  hasPricedRecipes: boolean;
  // Product development
  ingredientsMissingSpecs: number;
  unknownAllergenCount: number;
  draftProducts: number;
  specsNeedingVerification: number;
  recentImports: number;
  pendingApprovals: number;
  productsReadyForReview: number;
}

export default function Dashboard({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => { load(); }, []);

  async function load(isRefresh = false) {
    if (isRefresh) setRefreshing(true); else setLoading(true);

    const [recRes, ingRes, supRes, pkgRes, phRes, specRes, allergenRes] = await Promise.all([
      supabase.from('recipes').select(`*, recipe_ingredients(*, ingredient:ingredients(*)), recipe_packaging(*, packaging:packaging(*)), ${SUBRECIPE_LINKS_SELECT}`).eq('business_id', BUSINESS_ID),
      supabase.from('ingredients').select('id, name, price_per_base_unit, base_unit, last_updated, status').eq('business_id', BUSINESS_ID),
      supabase.from('suppliers').select('id, status').eq('business_id', BUSINESS_ID),
      supabase.from('packaging').select('id, status').eq('business_id', BUSINESS_ID),
      supabase.from('ingredient_price_history').select('*, ingredient:ingredients(name, business_id)').order('changed_at', { ascending: false }).limit(50),
      supabase.from('ingredient_specs').select('id, ingredient_id, verification_status'),
      supabase.from('ingredient_allergens').select('id, spec_id, status'),
    ]);

    const specs = (specRes.data ?? []) as any[];
    const allergens = (allergenRes.data ?? []) as any[];

    const recipes = (recRes.data ?? []) as RecipeRow[];
    const ingredients = (ingRes.data ?? []) as Ingredient[];
    const suppliers = supRes.data ?? [];
    const packaging = pkgRes.data ?? [];
    const priceHistory = ((phRes.data ?? []) as any[]).filter(p => p.ingredient?.business_id === BUSINESS_ID);

    const now = new Date();
    const sevenAgo = new Date(now.getTime() - 7 * 86400000);
    const thirtyAgo = new Date(now.getTime() - 30 * 86400000);

    const activeRecipes = recipes.filter(r => r.status === 'active');
    const recipeMargins = activeRecipes.map(r => {
      const costs = calcRecipeCosts(r, ingredientLinesWithSubrecipes(r as unknown as RecipeNode, recipes as unknown as RecipeNode[]), r.recipe_packaging || []);
      return { name: r.name, category: r.category, target: r.target_margin, retail: costs.grossMarginPct, wholesale: costs.wholesaleMarginPct, hasSell: !!r.selling_price, hasWholesale: !!r.wholesale_price };
    });

    const retailMargins = recipeMargins.filter(r => r.hasSell).map(r => r.retail);
    const wholesaleMargins = recipeMargins.filter(r => r.hasWholesale).map(r => r.wholesale);
    const avgRetail = retailMargins.length ? retailMargins.reduce((a, b) => a + b, 0) / retailMargins.length : 0;
    const avgWholesale = wholesaleMargins.length ? wholesaleMargins.reduce((a, b) => a + b, 0) / wholesaleMargins.length : 0;
    const belowTarget = recipeMargins.filter(r => r.hasSell && r.retail < r.target).length;

    const sortedMargins = [...recipeMargins].filter(r => r.hasSell).sort((a, b) => b.retail - a.retail);

    // Price increases
    const seenIds = new Set<string>();
    const increases: Stats['topPriceIncreases'] = [];
    for (const ph of priceHistory) {
      if (!seenIds.has(ph.ingredient_id) && ph.old_pack_price != null) {
        seenIds.add(ph.ingredient_id);
        const pct = ph.old_pack_price > 0 ? ((ph.new_pack_price - ph.old_pack_price) / ph.old_pack_price) * 100 : 0;
        if (pct !== 0) {
          increases.push({ name: ph.ingredient?.name ?? '', pct, abs: ph.new_pack_price - ph.old_pack_price, date: ph.changed_at });
        }
      }
    }
    increases.sort((a, b) => b.pct - a.pct);

    // Most expensive ingredients (by price per base unit)
    const mostExpensive = [...ingredients]
      .filter(i => i.status === 'active')
      .sort((a, b) => Number(b.price_per_base_unit) - Number(a.price_per_base_unit))
      .slice(0, 5)
      .map(i => ({ name: i.name, price: Number(i.price_per_base_unit), unit: i.base_unit }));

    // Margin distribution bands
    const retailWithPrice = recipeMargins.filter(r => r.hasSell);
    const marginDistribution = [
      { band: '70%+', count: retailWithPrice.filter(r => r.retail >= 70).length, color: 'bg-emerald-500' },
      { band: '60–70%', count: retailWithPrice.filter(r => r.retail >= 60 && r.retail < 70).length, color: 'bg-emerald-300' },
      { band: '50–60%', count: retailWithPrice.filter(r => r.retail >= 50 && r.retail < 60).length, color: 'bg-amber-400' },
      { band: '<50%', count: retailWithPrice.filter(r => r.retail < 50).length, color: 'bg-rose-400' },
    ];

    // Estimated profit impact from price increases (last 90 days)
    const ninetyAgo = new Date(now.getTime() - 90 * 86400000);
    const recentIncreases = priceHistory.filter(ph =>
      ph.old_pack_price != null && new Date(ph.changed_at) > ninetyAgo &&
      ph.new_pack_price > ph.old_pack_price
    );
    const estimatedProfitLost = recentIncreases.reduce((sum, ph) => {
      return sum + (ph.new_pack_price - (ph.old_pack_price ?? 0));
    }, 0);

    const specIngredientIds = new Set(specs.map((s: any) => s.ingredient_id));
    const activeIngredients = ingredients.filter(i => i.status === 'active');
    const activeIngredientIds = new Set(activeIngredients.map(i => i.id));
    const ingredientsMissingSpecs = activeIngredients.filter(i => !specIngredientIds.has(i.id)).length;
    const activeSpecIds = new Set(specs.filter((s: any) => activeIngredientIds.has(s.ingredient_id)).map((s: any) => s.id));
    const unknownAllergenCount = allergens.filter((a: any) => a.status === 'unknown' && activeSpecIds.has(a.spec_id)).length
      + ingredientsMissingSpecs; // ingredients without specs have inherently unknown allergens
    const draftProducts = recipes.filter(r => r.status === 'draft').length;
    const specsNeedingVerification = specs.filter((s: any) =>
      activeIngredientIds.has(s.ingredient_id) && (s.verification_status === 'unverified' || s.verification_status === 'in_review')
    ).length;
    const recentImports = recipes.filter(r => r.status === 'draft' && new Date(r.created_at) > sevenAgo).length;
    const pendingApprovals = recipes.filter((r: any) => r.product_status === 'ready_for_review').length;
    const productsReadyForReview = recipes.filter((r: any) => r.product_status === 'ready_for_review' || (r.product_status === 'missing_info')).length;

    setStats({
      totalActiveRecipes: recipes.filter(r => r.status === 'active').length,
      totalDraftRecipes: recipes.filter(r => r.status === 'draft').length,
      totalIngredients: ingredients.filter(i => i.status === 'active').length,
      totalSuppliers: suppliers.filter(s => (s as any).status === 'active').length,
      totalPackaging: packaging.filter(p => (p as any).status === 'active').length,
      avgRetailMargin: avgRetail,
      avgWholesaleMargin: avgWholesale,
      belowTargetCount: belowTarget,
      recentlyUpdated: ingredients.filter(i => new Date(i.last_updated) > sevenAgo && i.status !== 'archived').length,
      staleIngredients: ingredients.filter(i => new Date(i.last_updated) < thirtyAgo && i.status === 'active').length,
      highestMargin: sortedMargins.slice(0, 5).map(r => ({ name: r.name, margin: r.retail, category: r.category })),
      lowestMargin: sortedMargins.slice(-5).reverse().map(r => ({ name: r.name, margin: r.retail, category: r.category, target: r.target })),
      topPriceIncreases: increases.slice(0, 5),
      mostExpensive,
      marginDistribution,
      estimatedProfitLost,
      hasPricedRecipes: retailMargins.length > 0,
      ingredientsMissingSpecs,
      unknownAllergenCount,
      draftProducts,
      specsNeedingVerification,
      recentImports,
      pendingApprovals,
      productsReadyForReview,
    });

    setLoading(false);
    setRefreshing(false);
  }

  if (loading) return <DashboardSkeleton />;
  if (!stats) return null;

  const defaultTarget = 65;
  const marginHealth = !stats.hasPricedRecipes ? undefined
    : stats.avgRetailMargin >= defaultTarget ? 'good' : stats.avgRetailMargin >= defaultTarget * 0.9 ? 'warn' : 'bad';

  return (
    <div className="p-8 max-w-[1400px] mx-auto">
      {/* Header */}
      <div className="flex items-start justify-between mb-8">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[11px] font-bold text-rose-500 uppercase tracking-widest">Pleese Desserts</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Business Overview</h1>
          <p className="text-sm text-slate-500 mt-0.5">Your costing system at a glance</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => load(true)}
            className={`btn-ghost ${refreshing ? 'opacity-50 cursor-not-allowed' : ''}`}
            disabled={refreshing}
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </button>
          <button className="btn-primary" onClick={() => onNavigate('recipe-builder')}>
            <Sparkles size={15} />
            New Recipe
          </button>
        </div>
      </div>

      {/* ── Top metric row ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <MetricCard
          icon={<ChefHat size={18} className="text-rose-500" />}
          label="Active Recipes"
          value={stats.totalActiveRecipes}
          sub={stats.totalDraftRecipes > 0 ? `${stats.totalDraftRecipes} in draft` : undefined}
          onClick={() => onNavigate('recipes')}
        />
        <MetricCard
          icon={<TrendingUp size={18} className={marginHealth === 'good' ? 'text-emerald-500' : marginHealth === 'warn' ? 'text-amber-500' : marginHealth === 'bad' ? 'text-rose-500' : 'text-slate-400'} />}
          label="Avg Retail Margin"
          value={stats.hasPricedRecipes ? `${stats.avgRetailMargin.toFixed(1)}%` : 'Not calculated'}
          sub={stats.hasPricedRecipes ? `Wholesale: ${stats.avgWholesaleMargin.toFixed(1)}%` : 'No recipes with selling prices'}
          trend={marginHealth}
        />
        <MetricCard
          icon={<AlertTriangle size={18} className={!stats.hasPricedRecipes ? 'text-slate-400' : stats.belowTargetCount === 0 ? 'text-emerald-500' : 'text-amber-500'} />}
          label="Below Target"
          value={stats.hasPricedRecipes ? stats.belowTargetCount : 'Not assessed'}
          sub={stats.hasPricedRecipes ? 'recipes need attention' : 'No recipes with selling prices'}
          trend={!stats.hasPricedRecipes ? undefined : stats.belowTargetCount === 0 ? 'good' : stats.belowTargetCount <= 2 ? 'warn' : 'bad'}
          onClick={stats.hasPricedRecipes && stats.belowTargetCount > 0 ? () => onNavigate('reports') : undefined}
        />
        <MetricCard
          icon={<Package size={18} className="text-blue-500" />}
          label="Ingredients"
          value={stats.totalIngredients}
          sub={`${stats.totalSuppliers} suppliers · ${stats.totalPackaging} packaging`}
          onClick={() => onNavigate('ingredients')}
        />
      </div>

      {/* ── Second row ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <MetricCard
          icon={<Clock size={18} className="text-emerald-500" />}
          label="Updated (7 days)"
          value={stats.recentlyUpdated}
          sub="ingredient prices"
          trend="good"
        />
        <MetricCard
          icon={<Clock size={18} className={stats.staleIngredients > 5 ? 'text-rose-500' : stats.staleIngredients > 0 ? 'text-amber-500' : 'text-emerald-500'} />}
          label="Stale Prices (30+ days)"
          value={stats.staleIngredients}
          sub="ingredients"
          trend={stats.staleIngredients === 0 ? 'good' : stats.staleIngredients <= 5 ? 'warn' : 'bad'}
          onClick={stats.staleIngredients > 0 ? () => onNavigate('ingredients') : undefined}
        />
        <MetricCard
          icon={<Truck size={18} className="text-slate-500" />}
          label="Suppliers"
          value={stats.totalSuppliers}
          sub="active"
          onClick={() => onNavigate('suppliers')}
        />
        <MetricCard
          icon={<Box size={18} className="text-slate-500" />}
          label="Packaging Items"
          value={stats.totalPackaging}
          sub="active"
          onClick={() => onNavigate('packaging')}
        />
        {stats.estimatedProfitLost > 0 && (
          <MetricCard
            icon={<TrendingDown size={18} className="text-rose-500" />}
            label="Cost Increases (90d)"
            value={formatCurrency(stats.estimatedProfitLost)}
            sub="ingredient price rises"
            trend="bad"
            onClick={() => onNavigate('reports')}
          />
        )}
      </div>

      {/* ── Product Development row ── */}
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-3">
          <ClipboardCheck size={15} className="text-slate-500" />
          <span className="text-sm font-bold text-slate-700">Product Development</span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <MetricCard
            icon={<FileText size={18} className="text-amber-500" />}
            label="Missing Specs"
            value={stats.ingredientsMissingSpecs}
            sub="ingredients without specification"
            trend={stats.ingredientsMissingSpecs === 0 ? 'good' : stats.ingredientsMissingSpecs <= 5 ? 'warn' : 'bad'}
            onClick={stats.ingredientsMissingSpecs > 0 ? () => onNavigate('specifications') : undefined}
          />
          <MetricCard
            icon={<AlertCircle size={18} className={stats.unknownAllergenCount === 0 ? 'text-emerald-500' : 'text-rose-500'} />}
            label="Unknown Allergens"
            value={stats.unknownAllergenCount}
            sub="allergen statuses not yet reviewed"
            trend={stats.unknownAllergenCount === 0 ? 'good' : 'bad'}
            onClick={stats.unknownAllergenCount > 0 ? () => onNavigate('specifications') : undefined}
          />
          <MetricCard
            icon={<ScanSearch size={18} className="text-blue-500" />}
            label="Draft Products"
            value={stats.draftProducts}
            sub={stats.recentImports > 0 ? `${stats.recentImports} imported this week` : 'in development (not Active recipes)'}
            trend={stats.draftProducts === 0 ? 'good' : 'warn'}
            onClick={stats.draftProducts > 0 ? () => onNavigate('recipes') : undefined}
          />
          <MetricCard
            icon={<ClipboardCheck size={18} className={stats.specsNeedingVerification === 0 ? 'text-emerald-500' : 'text-amber-500'} />}
            label="Specs to Verify"
            value={stats.specsNeedingVerification}
            sub="awaiting technical review"
            trend={stats.specsNeedingVerification === 0 ? 'good' : 'warn'}
            onClick={stats.specsNeedingVerification > 0 ? () => onNavigate('specifications') : undefined}
          />
          <MetricCard
            icon={<ClipboardCheck size={18} className={stats.pendingApprovals === 0 ? 'text-emerald-500' : 'text-blue-500'} />}
            label="Pending Approval"
            value={stats.pendingApprovals}
            sub="products ready for technical review"
            trend={stats.pendingApprovals === 0 ? 'good' : 'warn'}
            onClick={stats.pendingApprovals > 0 ? () => onNavigate('recipes') : undefined}
          />
        </div>
      </div>

      {/* ── Charts / Tables row ── */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 mb-6">
        {/* Margin distribution chart */}
        <div className="card p-5">
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp size={15} className="text-slate-500" />
            <div>
              <div className="text-[13px] font-bold text-slate-800">Margin Distribution</div>
              <div className="text-xs text-slate-400">Retail margin bands</div>
            </div>
          </div>
          {stats.marginDistribution.every(b => b.count === 0) ? (
            <div className="py-6 text-center text-sm text-slate-400">
              {stats.totalActiveRecipes === 0
                ? 'No active recipes yet'
                : 'No recipes with selling prices yet — add prices to see margin distribution'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {stats.marginDistribution.map(band => {
                const total = stats.marginDistribution.reduce((s, b) => s + b.count, 0);
                const pct = total > 0 ? (band.count / total) * 100 : 0;
                return (
                  <div key={band.band}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600 font-medium">{band.band}</span>
                      <span className="text-slate-400">{band.count} recipe{band.count !== 1 ? 's' : ''}</span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full transition-all ${band.color}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Highest margin */}
        <InsightCard
          title="Top Performers"
          subtitle="Highest retail margin"
          icon={<TrendingUp size={15} className="text-emerald-500" />}
          empty={stats.highestMargin.length === 0}
          emptyMsg={stats.totalActiveRecipes === 0 ? 'No active recipes yet' : 'No recipes with selling prices yet'}
        >
          {stats.highestMargin.map((r, i) => (
            <RankRow key={i} rank={i + 1} name={r.name} sub={r.category} value={`${r.margin.toFixed(1)}%`} valueColor="text-emerald-600" />
          ))}
        </InsightCard>

        {/* Lowest margin */}
        <InsightCard
          title="Needs Attention"
          subtitle="Lowest retail margin"
          icon={<TrendingDown size={15} className="text-rose-500" />}
          empty={stats.lowestMargin.length === 0}
          emptyMsg={stats.totalActiveRecipes === 0 ? 'No active recipes yet' : 'No recipes with selling prices yet'}
        >
          {stats.lowestMargin.map((r, i) => (
            <RankRow
              key={i}
              rank={i + 1}
              name={r.name}
              sub={r.category}
              value={`${r.margin.toFixed(1)}%`}
              valueColor={r.margin < r.target ? 'text-rose-600' : 'text-slate-700'}
              warning={r.margin < r.target}
            />
          ))}
        </InsightCard>

        {/* Recent price changes */}
        <InsightCard
          title="Price Changes"
          subtitle="Recent ingredient updates"
          icon={<DollarSign size={15} className="text-amber-500" />}
          empty={stats.topPriceIncreases.length === 0}
          emptyMsg="No price changes recorded"
        >
          {stats.topPriceIncreases.map((item, i) => (
            <div key={i} className="flex items-center justify-between py-2.5 border-b border-slate-50 last:border-0">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-800 truncate">{item.name}</div>
                <div className="text-xs text-slate-400">{new Date(item.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</div>
              </div>
              <div className="text-right shrink-0 ml-3">
                <div className={`text-sm font-bold flex items-center gap-0.5 ${item.pct > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                  {item.pct > 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                  {Math.abs(item.pct).toFixed(1)}%
                </div>
                <div className="text-xs text-slate-400">{item.abs > 0 ? '+' : ''}{formatCurrency(item.abs)}</div>
              </div>
            </div>
          ))}
        </InsightCard>
      </div>

      {/* ── Most expensive ingredients ── */}
      <InsightCard
        title="Most Expensive Ingredients"
        subtitle="By price per base unit"
        icon={<Package size={15} className="text-blue-500" />}
        empty={stats.mostExpensive.length === 0}
        emptyMsg="No ingredients added yet"
        wide
      >
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pt-1">
          {stats.mostExpensive.map((item, i) => (
            <div key={i} className="bg-slate-50 rounded-xl p-3 border border-slate-100">
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">#{i + 1}</div>
              <div className="text-sm font-semibold text-slate-900 mb-1 truncate">{item.name}</div>
              <div className="text-base font-bold text-slate-800">£{item.price.toFixed(4)}</div>
              <div className="text-xs text-slate-400">per {item.unit}</div>
            </div>
          ))}
        </div>
      </InsightCard>

      {/* ── Alert banners ── */}
      {(stats.belowTargetCount > 0 || stats.staleIngredients > 0) && (
        <div className="mt-6 space-y-3">
          {stats.belowTargetCount > 0 && (
            <AlertBanner
              variant="warning"
              message={`${stats.belowTargetCount} recipe${stats.belowTargetCount !== 1 ? 's are' : ' is'} below target margin.`}
              action="Review in Reports"
              onAction={() => onNavigate('reports')}
            />
          )}
          {stats.staleIngredients > 0 && (
            <AlertBanner
              variant="info"
              message={`${stats.staleIngredients} ingredient${stats.staleIngredients !== 1 ? 's haven\'t' : ' hasn\'t'} had a price update in 30+ days.`}
              action="Update prices"
              onAction={() => onNavigate('ingredients')}
            />
          )}
        </div>
      )}
    </div>
  );
}

// ── Sub-components ──────────────────────────────────────────

function MetricCard({ icon, label, value, sub, trend, onClick }: {
  icon: React.ReactNode; label: string; value: string | number; sub?: string;
  trend?: 'good' | 'warn' | 'bad'; onClick?: () => void;
}) {
  const borderColor = trend === 'good' ? 'border-l-emerald-400' : trend === 'warn' ? 'border-l-amber-400' : trend === 'bad' ? 'border-l-rose-400' : 'border-l-slate-200';
  return (
    <div
      className={`card border-l-4 ${borderColor} p-5 ${onClick ? 'cursor-pointer hover:shadow-md transition-all duration-200 hover:-translate-y-px' : ''}`}
      onClick={onClick}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2">{label}</div>
          <div className="text-2xl font-bold text-slate-900 tracking-tight leading-none">{value}</div>
          {sub && <div className="text-xs text-slate-400 mt-1.5">{sub}</div>}
        </div>
        <div className="w-9 h-9 rounded-xl bg-slate-50 flex items-center justify-center shrink-0 border border-slate-100">
          {icon}
        </div>
      </div>
    </div>
  );
}

function InsightCard({ title, subtitle, icon, children, empty, emptyMsg, wide }: {
  title: string; subtitle: string; icon: React.ReactNode;
  children: React.ReactNode; empty: boolean; emptyMsg: string; wide?: boolean;
}) {
  return (
    <div className={`card p-5 ${wide ? 'lg:col-span-4' : ''}`}>
      <div className="flex items-center justify-between mb-4">
        <div>
          <div className="flex items-center gap-2">
            {icon}
            <span className="text-[13px] font-bold text-slate-800">{title}</span>
          </div>
          <div className="text-xs text-slate-400 mt-0.5 ml-5">{subtitle}</div>
        </div>
      </div>
      {empty ? (
        <div className="py-6 text-center text-sm text-slate-400">{emptyMsg}</div>
      ) : children}
    </div>
  );
}

function RankRow({ rank, name, sub, value, valueColor, warning }: {
  rank: number; name: string; sub: string; value: string; valueColor: string; warning?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 py-2.5 border-b border-slate-50 last:border-0">
      <span className="w-5 h-5 rounded-full bg-slate-100 flex items-center justify-center text-[10px] font-bold text-slate-500 shrink-0">{rank}</span>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-slate-800 truncate">{name}</div>
        <div className="text-xs text-slate-400">{sub}</div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {warning && <span className="text-[10px] px-1.5 py-0.5 bg-rose-50 text-rose-600 border border-rose-200 rounded font-semibold">Low</span>}
        <span className={`text-sm font-bold ${valueColor}`}>{value}</span>
      </div>
    </div>
  );
}

function AlertBanner({ variant, message, action, onAction }: {
  variant: 'warning' | 'info'; message: string; action: string; onAction: () => void;
}) {
  const styles = {
    warning: 'bg-amber-50 border-amber-200 text-amber-800',
    info: 'bg-blue-50 border-blue-200 text-blue-800',
  };
  return (
    <div className={`flex items-center justify-between px-4 py-3 rounded-xl border ${styles[variant]}`}>
      <div className="flex items-center gap-2 text-sm">
        <AlertTriangle size={14} />
        <span>{message}</span>
      </div>
      <button className="text-sm font-semibold underline underline-offset-2 ml-4 shrink-0" onClick={onAction}>
        {action} →
      </button>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="p-8">
      <div className="h-8 w-48 bg-slate-200 rounded-lg animate-pulse mb-2" />
      <div className="h-4 w-64 bg-slate-100 rounded animate-pulse mb-8" />
      <div className="grid grid-cols-4 gap-4 mb-6">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="h-28 bg-slate-100 rounded-xl animate-pulse" />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-6">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="h-64 bg-slate-100 rounded-xl animate-pulse" />
        ))}
      </div>
    </div>
  );
}
