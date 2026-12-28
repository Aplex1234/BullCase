import ArrowRight from "@carbon/icons-react/es/ArrowRight.js";
import type { ReactNode } from "react";

export function SectionHeading({ id, title, detail, action, children }: {
  id?: string;
  title: string;
  detail?: string;
  action?: { label: string; onClick: () => void };
  children?: ReactNode;
}) {
  return (
    <div className="section-heading">
      <h2 id={id}>{title}</h2>
      {detail && <p>{detail}</p>}
      {action && <button type="button" className="text-button" onClick={action.onClick}>{action.label}<ArrowRight size={16} aria-hidden="true" /></button>}
      {children}
    </div>
  );
}

export function PageIntro({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="page-intro"><h2>{title}</h2>{children && <p>{children}</p>}</div>;
}

export function DataRow({ label, note, value, tone }: { label: string; note?: string; value: string; tone?: "up" | "down" | "flat" }) {
  return (
    <div className="data-row">
      <span>{label}{note && <small>{note}</small>}</span>
      <strong className={tone ? `change ${tone}` : undefined}>{value}</strong>
    </div>
  );
}

export function DeferredPanel({ label }: { label: string }) {
  return <div className="deferred-panel" role="status" aria-label={label} />;
}

export function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: ReadonlyArray<{ key: T; label: string; disabled?: boolean }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.key} type="button" aria-pressed={value === option.key} disabled={option.disabled} onClick={() => onChange(option.key)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Keyboard users need focus on the region to scroll a wide table. */
export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
  return <div className="table-scroll" tabIndex={0} role="region" aria-label={label}>{children}</div>;
}
