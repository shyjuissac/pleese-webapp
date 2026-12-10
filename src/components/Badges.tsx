import { AlertTriangle } from 'lucide-react';
import type { StatusType } from '../types/database';

interface StatusBadgeProps {
  status: StatusType;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  const styles: Record<StatusType, string> = {
    active: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
    draft: 'bg-amber-50 text-amber-700 border border-amber-200',
    archived: 'bg-slate-100 text-slate-500 border border-slate-200',
  };

  const labels: Record<StatusType, string> = {
    active: 'Active',
    draft: 'Draft',
    archived: 'Archived',
  };

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium ${styles[status]}`}>
      {labels[status]}
    </span>
  );
}

interface MarginBadgeProps {
  margin: number;
  target: number;
  className?: string;
}

export function MarginBadge({ margin, target, className = '' }: MarginBadgeProps) {
  let style = '';
  let label = '';

  if (margin >= target) {
    style = 'bg-emerald-50 text-emerald-700 border border-emerald-200';
    label = 'On target';
  } else if (margin >= target * 0.85) {
    style = 'bg-amber-50 text-amber-700 border border-amber-200';
    label = 'Near target';
  } else {
    style = 'bg-rose-50 text-rose-700 border border-rose-200';
    label = 'Below target';
  }

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <span className="font-medium text-slate-900">{margin.toFixed(1)}%</span>
      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium ${style}`}>
        {label}
      </span>
    </div>
  );
}

interface WarningTagProps {
  message: string;
}

export function WarningTag({ message }: WarningTagProps) {
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200">
      <AlertTriangle size={10} className="shrink-0" />
      {message}
    </span>
  );
}
