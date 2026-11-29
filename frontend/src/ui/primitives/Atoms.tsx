import React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  readonly size?: 'sm' | 'md' | 'lg';
  readonly loading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  ...rest
}) => {
  const variantClasses: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary:
      'bg-accent text-accent-contrast hover:bg-accent-hover shadow-glow font-semibold border border-accent',
    secondary:
      'bg-surface-muted text-text-primary hover:bg-surface-strong border border-surface-border',
    ghost:
      'bg-transparent text-text-secondary hover:text-text-primary hover:bg-surface-muted border border-transparent',
    danger:
      'bg-hostile text-text-primary hover:opacity-90 border border-hostile font-semibold',
  };

  const sizeClasses: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'px-3 py-1.5 text-xs rounded-xs',
    md: 'px-4 py-2 text-sm rounded-sm',
    lg: 'px-6 py-3 text-base rounded-sm tracking-wider uppercase font-display',
  };

  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-gap-tight transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 disabled:pointer-events-none ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...rest}
    >
      {loading && (
        <span className="inline-block w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-lg animate-spin" />
      )}
      {children}
    </button>
  );
};

export interface CardProps {
  readonly variant?: 'glass' | 'strong' | 'muted';
  readonly size?: 'sm' | 'md' | 'lg';
  readonly className?: string;
  readonly children: React.ReactNode;
}

export const Card: React.FC<CardProps> = ({
  variant = 'glass',
  size = 'md',
  className = '',
  children,
}) => {
  const vClass =
    variant === 'strong'
      ? 'tactical-glass-strong'
      : variant === 'muted'
        ? 'bg-surface-muted border border-surface-border'
        : 'tactical-glass';
  const sClass =
    size === 'sm' ? 'p-3 rounded-xs' : size === 'lg' ? 'p-6 rounded-md' : 'p-panel-pad rounded-sm';
  return <div className={`${vClass} ${sClass} ${className}`}>{children}</div>;
};

export interface BadgeProps {
  readonly variant?: 'accent' | 'ally' | 'hostile' | 'success' | 'neutral';
  readonly size?: 'sm' | 'md';
  readonly children: React.ReactNode;
}

export const Badge: React.FC<BadgeProps> = ({ variant = 'neutral', size = 'sm', children }) => {
  const map: Record<NonNullable<BadgeProps['variant']>, string> = {
    accent: 'bg-accent-muted text-accent border-accent',
    ally: 'bg-ally-muted text-ally border-ally',
    hostile: 'bg-hostile-muted text-hostile border-hostile',
    success: 'bg-success-muted text-success border-success',
    neutral: 'bg-surface-muted text-text-secondary border-surface-border',
  };
  const sz = size === 'sm' ? 'px-2 py-0.5 text-2xs' : 'px-2.5 py-1 text-xs';
  return (
    <span
      className={`inline-flex items-center font-mono uppercase tracking-wider border rounded-xs ${map[variant]} ${sz}`}
    >
      {children}
    </span>
  );
};

export interface ProgressBarProps {
  readonly value: number;
  readonly max?: number;
  readonly variant?: 'accent' | 'ally' | 'hostile' | 'success';
  readonly size?: 'sm' | 'md';
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  value,
  max = 100,
  variant = 'accent',
  size = 'md',
}) => {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  const fillMap: Record<NonNullable<ProgressBarProps['variant']>, string> = {
    accent: 'bg-accent',
    ally: 'bg-ally',
    hostile: 'bg-hostile',
    success: 'bg-success',
  };
  const hClass = size === 'sm' ? 'h-1.5' : 'h-2.5';
  return (
    <div className={`w-full bg-surface-muted rounded-xs overflow-hidden border border-surface-border ${hClass}`}>
      <div
        className={`h-full transition-all duration-150 ${fillMap[variant]}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
};

export interface ModalProps {
  readonly open: boolean;
  readonly title: string;
  readonly onClose?: () => void;
  readonly size?: 'md' | 'lg';
  readonly children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  title,
  onClose,
  size = 'md',
  children,
}) => {
  if (!open) return null;
  const maxW = size === 'lg' ? 'max-w-3xl' : 'max-w-xl';
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-bg-primary/80 p-4"
    >
      <Card variant="strong" size="lg" className={`w-full ${maxW} max-h-[90vh] overflow-y-auto`}>
        <div className="flex items-center justify-between border-b border-surface-border pb-3 mb-4">
          <h2 className="font-display text-xl uppercase tracking-wider text-text-primary">
            {title}
          </h2>
          {onClose && (
            <Button variant="ghost" size="sm" onClick={onClose}>
              ESC // CLOSE
            </Button>
          )}
        </div>
        {children}
      </Card>
    </div>
  );
};

export const Skeleton: React.FC<{ readonly className?: string }> = ({ className = 'h-8 w-full' }) => (
  <div className={`animate-pulse bg-surface-muted rounded-xs ${className}`} />
);

export interface DataTableColumn<Row> {
  readonly key: string;
  readonly header: string;
  readonly align?: 'left' | 'right' | 'center';
  readonly render: (row: Row) => React.ReactNode;
}

export interface DataTableProps<Row> {
  readonly columns: readonly DataTableColumn<Row>[];
  readonly rows: readonly Row[];
  readonly rowKey: (row: Row) => string;
  readonly loading?: boolean;
  readonly error?: string | null;
  readonly emptyMessage?: string;
  readonly highlightRow?: (row: Row) => boolean;
  readonly maxHeightClass?: string;
}

export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  loading = false,
  error = null,
  emptyMessage = 'No tactical telemetry records available.',
  highlightRow,
  maxHeightClass,
}: DataTableProps<Row>): React.ReactElement {
  if (loading) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 border border-hostile bg-hostile-muted text-hostile text-sm rounded-xs">
        {error}
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="p-6 text-center text-text-muted text-sm border border-surface-border rounded-xs">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div
      className={`overflow-x-auto border border-surface-border rounded-xs ${
        maxHeightClass ? `${maxHeightClass} overflow-y-auto` : ''
      }`}
    >
      <table className="w-full text-left border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-bg-elevated">
          <tr className="bg-bg-elevated border-b border-surface-border text-text-muted font-mono text-2xs uppercase">
            {columns.map((col) => (
              <th
                key={col.key}
                className={`py-2.5 px-3 ${
                  col.align === 'right'
                    ? 'text-right'
                    : col.align === 'center'
                      ? 'text-center'
                      : 'text-left'
                }`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-surface-border">
          {rows.map((row) => {
            const highlighted = highlightRow ? highlightRow(row) : false;
            return (
              <tr
                key={rowKey(row)}
                className={`transition-colors hover:bg-surface-muted ${
                  highlighted ? 'bg-accent-muted text-accent font-semibold' : 'text-text-primary'
                }`}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`py-2 px-3 font-mono text-xs ${
                      col.align === 'right'
                        ? 'text-right'
                        : col.align === 'center'
                          ? 'text-center'
                          : 'text-left'
                    }`}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
