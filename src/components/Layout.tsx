import React, { useState, useEffect } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  LayoutDashboard, Package, Truck, Box, ChefHat,
  Clock, BarChart3, Settings, ChevronRight, Sparkles, TrendingUp, Database,
  FileText, ClipboardCheck, ScanSearch, Tag, Search, HelpCircle, Wand, LogOut
} from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import { useAuth } from '../lib/auth';

export type Page =
  | 'dashboard' | 'suppliers' | 'ingredients' | 'packaging'
  | 'recipes' | 'recipe-builder' | 'labour' | 'reports' | 'settings' | 'data-migration'
  | 'specifications' | 'recipe-import' | 'product-dev' | 'packaging-info' | 'global-search' | 'platform-help' | 'pack-assistant';

interface NavItem {
  page: Page;
  label: string;
  icon: LucideIcon;
  section?: string;
}

const NAV: NavItem[] = [
  { page: 'dashboard', label: 'Home', icon: LayoutDashboard },
  { page: 'recipes', label: 'Products', icon: ChefHat, section: 'Products' },
  { page: 'recipe-import', label: 'Import Recipe', icon: ScanSearch },
  { page: 'product-dev', label: 'Product Development', icon: ClipboardCheck },
  { page: 'packaging-info', label: 'Packaging & Labels', icon: Tag },
  { page: 'pack-assistant', label: 'Pack Assistant', icon: Wand },
  { page: 'ingredients', label: 'Ingredients', icon: Package, section: 'Data' },
  { page: 'specifications', label: 'Specifications', icon: FileText },
  { page: 'suppliers', label: 'Suppliers', icon: Truck },
  { page: 'packaging', label: 'Packaging Materials', icon: Box },
  { page: 'reports', label: 'Reports', icon: BarChart3, section: 'Insights' },
  { page: 'global-search', label: 'Global Search', icon: Search, section: 'Support' },
  { page: 'platform-help', label: 'Help', icon: HelpCircle },
  { page: 'settings', label: 'Settings', icon: Settings, section: 'System' },
  { page: 'labour', label: 'Labour & Overheads', icon: Clock },
  { page: 'data-migration', label: 'Data Migration', icon: Database },
];

interface LayoutProps {
  currentPage: Page;
  onNavigate: (page: Page) => void;
  children: React.ReactNode;
}

export default function Layout({ currentPage, onNavigate, children }: LayoutProps) {
  let sectionSeen = new Set<string>();
  const [businessName, setBusinessName] = useState('Pleese Desserts');
  const { user, workspaceRole, signOut } = useAuth();

  useEffect(() => {
    supabase.from('settings').select('value').eq('business_id', BUSINESS_ID).eq('key', 'business_name').maybeSingle()
      .then(({ data }) => { if (data?.value) setBusinessName(data.value); });
  }, []);

  return (
    <div className="flex h-screen bg-slate-50 overflow-hidden">
      {/* ── Sidebar ─── */}
      <aside className="w-[220px] bg-sidebar flex flex-col shrink-0 overflow-y-auto scrollbar-thin select-none">
        {/* Logo */}
        <div className="px-5 pt-7 pb-6">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-400 to-rose-600 flex items-center justify-center shadow-lg shadow-rose-900/40 shrink-0">
              <Sparkles size={17} className="text-white" />
            </div>
            <div>
              <div className="text-white font-bold text-[18px] leading-tight tracking-[-0.01em]">pleese</div>
              <div className="text-slate-600 text-[9px] font-semibold mt-px tracking-[0.15em] uppercase">Product Platform</div>
            </div>
          </div>
        </div>

        {/* Divider */}
        <div className="mx-4 mb-3 h-px bg-white/6" />

        {/* Nav */}
        <nav className="flex-1 px-3 pb-4 space-y-px">
          {NAV.map((item) => {
            const Icon = item.icon;
            const isActive = currentPage === item.page ||
              (currentPage === 'recipe-builder' && item.page === 'recipes');
            const showSection = item.section && !sectionSeen.has(item.section);
            if (item.section) sectionSeen.add(item.section);

            return (
              <React.Fragment key={item.page}>
                {showSection && (
                  <div className="pt-5 pb-1.5 px-3">
                    <span className="section-label">{item.section}</span>
                  </div>
                )}
                <button
                  onClick={() => onNavigate(item.page)}
                  className={`sidebar-link ${isActive ? 'sidebar-link-active' : 'sidebar-link-inactive'}`}
                >
                  <Icon size={15} className="shrink-0" />
                  <span className="flex-1 text-[13px]">{item.label}</span>
                  {isActive && <ChevronRight size={13} className="opacity-50" />}
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        {/* Footer */}
        <div className="mx-3 mb-4 p-3 rounded-xl bg-white/4 border border-white/6">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-rose-500/20 flex items-center justify-center">
              <TrendingUp size={13} className="text-rose-400" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] font-semibold text-slate-300 truncate">{businessName}</div>
              <div className="text-[10px] text-slate-600 truncate">
                {user?.email ?? 'Unknown'} · {workspaceRole ?? '—'}
              </div>
            </div>
            <button onClick={() => signOut()} title="Sign out" className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-white/5">
              <LogOut size={13} />
            </button>
          </div>
        </div>
      </aside>

      {/* ── Main ─── */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <main className="flex-1 overflow-y-auto scrollbar-thin">
          {children}
        </main>
      </div>
    </div>
  );
}
