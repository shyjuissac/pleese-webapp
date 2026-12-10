import {
  ArrowLeft, ChevronRight, type LucideIcon,
} from 'lucide-react';
import type { ProductStatus } from '../types/database';

export interface WorkflowStep {
  id: string;
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  active?: boolean;
  done?: boolean;
}

const STATUS_COLORS: Record<ProductStatus, string> = {
  draft: 'bg-slate-100 text-slate-600',
  missing_info: 'bg-amber-100 text-amber-700',
  ready_for_review: 'bg-blue-100 text-blue-700',
  approved: 'bg-emerald-100 text-emerald-700',
  superseded: 'bg-slate-100 text-slate-400',
};

interface Props {
  productName: string;
  productCategory?: string;
  productStatus: ProductStatus;
  breadcrumbLabel: string;
  onBack: () => void;
  steps: WorkflowStep[];
  actions?: React.ReactNode;
}

export default function ProductWorkflowHeader({
  productName, productCategory, productStatus, breadcrumbLabel, onBack, steps, actions,
}: Props) {
  return (
    <div className="bg-white border-b border-slate-200 shrink-0">
      {/* Top row: breadcrumb + product name + actions */}
      <div className="px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={onBack} className="btn-ghost shrink-0 h-8 px-2.5">
            <ArrowLeft size={14} /><span className="text-sm hidden sm:inline">Products</span>
          </button>
          <span className="text-slate-200 hidden sm:inline">/</span>
          <span className="text-xs text-slate-400 hidden sm:inline">{breadcrumbLabel}</span>
          <span className="text-slate-200 hidden sm:inline">/</span>
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-slate-900 truncate">{productName}</div>
            {productCategory && <div className="text-xs text-slate-400">{productCategory}</div>}
          </div>
          <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${STATUS_COLORS[productStatus]}`}>
            {productStatus.replace(/_/g, ' ')}
          </span>
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </div>

      {/* Workflow step bar */}
      <div className="px-4 pb-2 flex items-center gap-1 overflow-x-auto scrollbar-thin">
        {steps.map((step, i) => {
          const Icon = step.icon;
          return (
            <div key={step.id} className="flex items-center shrink-0">
              <button
                onClick={step.onClick}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  step.active
                    ? 'bg-rose-50 text-rose-600'
                    : step.done
                    ? 'text-emerald-600 hover:bg-emerald-50'
                    : 'text-slate-500 hover:bg-slate-50'
                }`}
              >
                <Icon size={13} />
                <span className="hidden sm:inline">{step.label}</span>
                {step.done && <span className="text-emerald-500">✓</span>}
              </button>
              {i < steps.length - 1 && <ChevronRight size={12} className="text-slate-200 mx-0.5" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
