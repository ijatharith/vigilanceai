import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Link } from "react-router";
import type { ApiError } from "../lib/api";
import { SEVERITY_LABEL, humanize, levelToSeverity } from "../lib/format";
import type { Assessment, ReviewDecision, ServiceStatus, Severity } from "../lib/types";
import { Icon } from "./icons";

// ---- Primitives ---------------------------------------------------------

export type Tone = "ok" | "warn" | "fail" | "info" | "neutral" | "primary";

const toneClasses: Record<Tone, string> = {
  ok: "bg-ok-bg text-ok",
  warn: "bg-warn-bg text-warn",
  fail: "bg-fail-bg text-fail",
  info: "bg-info-bg text-info",
  neutral: "bg-elevated text-slate-300",
  primary: "bg-primary-soft/40 text-accent",
};

export function Badge({ tone = "neutral", children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex flex-none items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold tracking-wide ${toneClasses[tone]}`}>
      {children}
    </span>
  );
}

export function Mono({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`font-mono text-[12.5px] ${className}`}>{children}</span>;
}

type BtnVariant = "primary" | "secondary" | "ghost" | "danger";
const btnClasses: Record<BtnVariant, string> = {
  primary: "border-transparent bg-primary text-white hover:bg-primary-soft",
  secondary: "border-line bg-surface text-fg hover:bg-hover",
  ghost: "border-transparent bg-transparent text-muted hover:bg-hover hover:text-fg",
  danger: "border-fail/40 bg-fail-bg text-fail hover:bg-fail-bg/70",
};

export function Button({
  variant = "secondary",
  size = "md",
  loading,
  icon,
  children,
  className = "",
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: "sm" | "md"; loading?: boolean; icon?: ReactNode }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
        size === "sm" ? "min-h-8 px-2.5 text-xs" : "min-h-10 px-3.5 text-[13px]"
      } ${btnClasses[variant]} ${className}`}
    >
      {loading ? <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}

export function Panel({
  title,
  aside,
  description,
  children,
  className = "",
  bodyClassName = "",
}: {
  title?: ReactNode;
  aside?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`flex min-w-0 flex-col rounded-xl border border-line bg-surface ${className}`}>
      {(title || aside) && (
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-4 sm:px-5 sm:pt-5">
          {title && <h2 className="m-0 text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>}
          {aside && <div className="flex items-center gap-2 text-xs text-muted">{aside}</div>}
        </div>
      )}
      {description && <p className="m-0 px-4 pt-1 text-[13px] leading-5 text-muted sm:px-5">{description}</p>}
      <div className={`flex min-w-0 flex-col gap-3.5 p-4 sm:p-5 ${title || description ? "pt-3.5 sm:pt-4" : ""} ${bodyClassName}`}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions, tags }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; tags?: ReactNode }) {
  return (
    <section className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="m-0 text-[24px] font-bold leading-tight tracking-[-0.02em] sm:text-[28px]">{title}</h1>
          {tags && <div className="flex flex-wrap items-center gap-2">{tags}</div>}
        </div>
        {subtitle && <p className="m-0 max-w-[70ch] text-[13.5px] leading-relaxed text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-none flex-wrap items-center gap-2 sm:pt-0.5">{actions}</div>}
    </section>
  );
}

/** Says where a panel's data comes from (operational honesty rule). */
export function SourceTag({ children, kind = "live" }: { children: ReactNode; kind?: "live" | "demo" | "planned" | "cached" }) {
  const cls = {
    live: "bg-ok-bg text-ok",
    demo: "bg-warn-bg text-warn",
    planned: "bg-elevated text-muted",
    cached: "bg-info-bg text-info",
  }[kind];
  return <span className={`rounded-md px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wider ${cls}`}>{children}</span>;
}

// ---- Domain badges ------------------------------------------------------

const sevShape: Record<Severity, string> = { critical: "◆", high: "▲", medium: "■", low: "●" };
const sevText: Record<Severity, string> = {
  critical: "text-red-300 bg-red-950/70",
  high: "text-orange-300 bg-orange-950/60",
  medium: "text-yellow-300 bg-yellow-950/50",
  low: "text-blue-300 bg-blue-950/60",
};

export function SeverityBadge({ level, severity }: { level?: number | null; severity?: Severity | null }) {
  const sev = severity ?? levelToSeverity(level);
  if (!sev) return <Badge>Unknown</Badge>;
  return (
    <span className={`inline-flex flex-none items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold ${sevText[sev]}`}>
      <span aria-hidden="true" className="text-[9px]">{sevShape[sev]}</span>
      {SEVERITY_LABEL[sev]}
      {level !== undefined && level !== null && <span className="font-mono font-normal opacity-75">L{level}</span>}
    </span>
  );
}

export function RunStatusBadge({ status }: { status: string | null | undefined }) {
  const map: Record<string, Tone> = { queued: "neutral", running: "info", completed: "ok", partial: "warn", failed: "fail", cancelled: "neutral" };
  const s = status ?? "unknown";
  return (
    <Badge tone={map[s] ?? "neutral"}>
      {s === "running" && <span className="size-1.5 animate-pulse rounded-full bg-current" aria-hidden="true" />}
      {humanize(s)}
    </Badge>
  );
}

export function AssessmentBadge({ value }: { value: Assessment | null | undefined }) {
  if (!value) return <span className="text-xs text-subtle">Pending</span>;
  const map: Record<Assessment, Tone> = { suspicious: "fail", benign: "ok", unknown: "neutral", inconclusive: "warn" };
  return <Badge tone={map[value]} title="AI assessment — requires analyst review">AI: {humanize(value)}</Badge>;
}

export function ReviewBadge({ value }: { value: ReviewDecision | null | undefined }) {
  if (!value) return <Badge tone="warn">Awaiting review</Badge>;
  const map: Record<ReviewDecision, [Tone, string]> = {
    findings_accepted: ["ok", "Findings accepted"],
    findings_rejected: ["neutral", "Findings rejected"],
    escalated: ["fail", "Escalated"],
  };
  const [tone, label] = map[value];
  return <Badge tone={tone}>{label}</Badge>;
}

export function ServiceDot({ status }: { status: ServiceStatus | "unknown" }) {
  const cls = { connected: "bg-ok", unavailable: "bg-fail", not_configured: "bg-subtle", unknown: "bg-subtle" }[status];
  return <span className={`inline-block size-2 flex-none rounded-full ${cls}`} aria-hidden="true" />;
}

export const SERVICE_LABEL: Record<ServiceStatus | "unknown", string> = {
  connected: "Connected",
  unavailable: "Unavailable",
  not_configured: "Not configured",
  unknown: "Unknown",
};

// ---- States -------------------------------------------------------------

export function Skeleton({ className = "h-4 w-full" }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

export function LoadingRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-2.5" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}

export function EmptyState({ title, children, icon, action }: { title: string; children?: ReactNode; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line px-6 py-9 text-center">
      <span className="text-subtle">{icon ?? <Icon.Info size={22} />}</span>
      <p className="m-0 text-sm font-semibold">{title}</p>
      {children && <div className="m-0 max-w-120 text-[13px] text-muted">{children}</div>}
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

const ERROR_HINTS: Record<string, string> = {
  BACKEND_UNREACHABLE: "Check that the Vigilance backend container is running and healthy.",
  AGENTS_UNAVAILABLE: "Check that agents-api and agents-worker containers are running and healthy.",
  AGENTS_NOT_CONFIGURED: "Set VIGIL_AGENTS_TOKEN in .env to match VIGIL_API_TOKEN.",
  AGENTS_AUTH_FAILED: "VIGIL_AGENTS_TOKEN does not match the agents service token.",
  DATABASE_UNAVAILABLE: "Check that PostgreSQL is running and DATABASE_URL is reachable.",
  WAZUH_INDEXER_UNAVAILABLE: "Check wazuh-tunnel and that the Wazuh Indexer is active on VM100.",
  WAZUH_MANAGER_UNAVAILABLE: "Check WAZUH_API_URL and that wazuh-manager is active on VM100.",
};

/** Error / disconnected / AI-unavailable state. Shows the safe backend code. */
export function ErrorState({ error, onRetry, title }: { error: ApiError; onRetry?: () => void; title?: string }) {
  const disconnected = /UNAVAILABLE|UNREACHABLE|TIMEOUT|NOT_CONFIGURED/.test(error.code);
  const hint = ERROR_HINTS[error.code];
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-lg border border-fail/30 bg-fail-bg/40 px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-fail">{disconnected ? <Icon.Plug size={16} /> : <Icon.X size={16} />}</span>
        <span className="text-sm font-semibold">{title ?? (disconnected ? "Service disconnected" : "Something went wrong")}</span>
        <Mono className="text-xs text-muted">{error.code}</Mono>
      </div>
      <p className="m-0 text-[13px] text-slate-300">{error.message}</p>
      {hint && <p className="m-0 font-mono text-xs text-muted">{hint}</p>}
      {onRetry && (
        <div>
          <Button size="sm" onClick={onRetry} icon={<Icon.Refresh size={14} />}>
            Retry
          </Button>
        </div>
      )}
    </div>
  );
}

export function Notice({ tone = "info", title, children }: { tone?: "info" | "warn"; title: string; children?: ReactNode }) {
  return (
    <div className={`flex gap-3 rounded-lg border px-4 py-3 ${tone === "warn" ? "border-warn/30 bg-warn-bg/50" : "border-info/25 bg-info-bg/50"}`}>
      <span className={`pt-0.5 ${tone === "warn" ? "text-warn" : "text-info"}`}>
        <Icon.Info size={16} />
      </span>
      <div className="flex flex-col gap-0.5">
        <span className="text-[13px] font-semibold">{title}</span>
        {children && <div className="text-[13px] text-muted">{children}</div>}
      </div>
    </div>
  );
}

// ---- Data display -------------------------------------------------------

export function Kpi({ label, value, sub, loading, tone, to }: { label: string; value: ReactNode; sub?: ReactNode; loading?: boolean; tone?: "critical" | "warn"; to?: string }) {
  const inner = (
    <>
      <span className="truncate text-[12px] font-medium text-muted">{label}</span>
      {loading ? (
        <Skeleton className="h-8 w-16" />
      ) : (
        <span className={`text-[28px] font-bold leading-none tracking-[-0.02em] tabular-nums ${tone === "critical" ? "text-red-300" : tone === "warn" ? "text-warn" : "text-fg"}`}>{value}</span>
      )}
      {sub && <span className="truncate text-[11.5px] text-subtle">{sub}</span>}
    </>
  );
  const cls = "flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-line bg-surface p-4 text-left no-underline transition-colors duration-150";
  if (to) {
    return (
      <Link to={to} className={`${cls} hover:border-accent/50 hover:bg-elevated/40`}>
        {inner}
      </Link>
    );
  }
  return <div className={cls}>{inner}</div>;
}

export function KeyValue({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="m-0 grid grid-cols-[minmax(110px,auto)_1fr] gap-x-4 gap-y-2 text-[13px]">
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="m-0 min-w-0 break-words">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Raw, untrusted data: always rendered as text, never as HTML. */
export function JsonBlock({ value, maxHeight = "max-h-96" }: { value: unknown; maxHeight?: string }) {
  return (
    <pre className={`m-0 overflow-auto rounded-lg border border-line bg-bg p-3 font-mono text-[11.5px] leading-relaxed text-slate-300 ${maxHeight}`}>
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

export function Table({ head, children, minWidth = "min-w-180" }: { head: ReactNode[]; children: ReactNode; minWidth?: string }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className={`w-full border-collapse text-left text-[13px] ${minWidth}`}>
        <thead className="bg-elevated/60 text-xs text-muted">
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" className="whitespace-nowrap px-3.5 py-2.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-t [&>tr]:border-line">{children}</tbody>
      </table>
    </div>
  );
}

export const tdClass = "px-4 py-3 align-middle";
export const rowButtonClass = "cursor-pointer transition-colors duration-150 hover:bg-hover/50 focus-visible:bg-hover/50";

export function Select<T extends string>({
  label,
  value,
  onChange,
  options,
  disabled,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-muted">
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as T)}
        className="min-h-10 rounded-lg border border-line bg-bg px-3 text-[13px] text-fg transition-colors duration-150 hover:border-subtle focus:border-accent disabled:cursor-not-allowed disabled:opacity-50"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function TextInput({ label, className = "", id: propId, ...rest }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const autoId = useId();
  const id = propId ?? autoId;
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-xs font-medium text-muted">
        {label}
      </label>
      <input
        id={id}
        {...rest}
        className="min-h-10 w-full rounded-lg border border-line bg-bg px-3 text-[13px] text-fg transition-colors duration-150 placeholder:text-subtle hover:border-subtle focus:border-accent disabled:cursor-not-allowed disabled:opacity-50"
      />
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode }[] }) {
  return (
    <div role="tablist" className="inline-flex self-start flex-wrap gap-1 rounded-lg border border-line bg-surface p-1">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          type="button"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={`min-h-9 cursor-pointer rounded-md border-0 px-3 text-[13px] transition-colors duration-150 ${
            value === t.value ? "bg-elevated font-semibold text-fg" : "bg-transparent text-muted hover:text-fg"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

// ---- Overlays -----------------------------------------------------------

export function Drawer({ open, onClose, title, subtitle, children, footer }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[1px]" onClick={onClose} aria-hidden="true" />
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className="relative flex h-full w-full max-w-160 flex-col border-l border-line bg-surface shadow-2xl outline-none">
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-4 sm:px-6">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id={titleId} className="m-0 text-base font-semibold">{title}</h2>
            {subtitle && <div className="text-xs text-muted">{subtitle}</div>}
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close panel" icon={<Icon.Close size={16} />} />
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-5 sm:px-6">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3.5 sm:px-6">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = "Delete",
  busy = false,
  confirmDisabled = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  busy?: boolean;
  confirmDisabled?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onCancelRef = useRef(onCancel);
  const busyRef = useRef(busy);
  onCancelRef.current = onCancel;
  busyRef.current = busy;
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busyRef.current) onCancelRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-[1px]" onClick={() => !busy && onCancel()} aria-hidden="true" />
      <div ref={ref} tabIndex={-1} role="alertdialog" aria-modal="true" aria-labelledby={titleId} className="relative w-full max-w-md rounded-xl border border-line bg-surface p-5 shadow-2xl outline-none">
        <h2 id={titleId} className="m-0 text-base font-semibold">{title}</h2>
        <div className="mt-2 text-[13px] leading-relaxed text-muted">{children}</div>
        <div className="mt-5 flex justify-end gap-2">
          <Button disabled={busy} onClick={onCancel}>Cancel</Button>
          <Button variant="danger" loading={busy} disabled={busy || confirmDisabled} onClick={onConfirm} icon={<Icon.Trash size={15} />}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <h3 className="m-0 text-[11px] font-semibold uppercase tracking-widest text-subtle">{children}</h3>;
}

export function Pagination({ offset, limit, total, onChange }: { offset: number; limit: number; total: number; onChange: (offset: number) => void }) {
  if (total <= limit) return null;
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.ceil(total / limit);
  return (
    <div className="flex items-center justify-between gap-3 text-xs text-muted">
      <span>
        {offset + 1}–{Math.min(offset + limit, total)} of {total}
      </span>
      <div className="flex items-center gap-1.5">
        <Button size="sm" disabled={page <= 1} onClick={() => onChange(Math.max(0, offset - limit))} aria-label="Previous page" icon={<Icon.ChevronLeft size={14} />} />
        <span>
          Page {page} / {pages}
        </span>
        <Button size="sm" disabled={page >= pages} onClick={() => onChange(offset + limit)} aria-label="Next page" icon={<Icon.ChevronRight size={14} />} />
      </div>
    </div>
  );
}
