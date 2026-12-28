"use client";

import Close from "@carbon/icons-react/es/Close.js";
import type { ButtonHTMLAttributes, ComponentType } from "react";

type IconComponent = ComponentType<{ size?: number; "aria-hidden"?: boolean }>;

export function Button({ children, renderIcon: Icon, quiet = false, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  renderIcon?: IconComponent;
  quiet?: boolean;
}) {
  return (
    <button type="button" className={quiet ? "quiet-button" : "button"} {...props}>
      {Icon && <Icon size={16} aria-hidden />}
      {children}
    </button>
  );
}

export function InlineNotification({ kind, onClose, subtitle, title }: {
  kind: "error" | "warning";
  onClose?: () => void;
  subtitle: string;
  title: string;
}) {
  return (
    <div className={`notice notice-${kind}`} role={kind === "error" ? "alert" : "status"}>
      <p><strong>{title}.</strong> {subtitle}</p>
      {onClose && (
        <button type="button" className="icon-button" aria-label={`Dismiss ${title.toLowerCase()}`} onClick={onClose}>
          <Close size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function SkeletonText({ lineCount = 1, paragraph = false }: { lineCount?: number; paragraph?: boolean }) {
  return (
    <div className="skeleton" aria-hidden="true">
      {Array.from({ length: paragraph ? lineCount : 1 }, (_, index) => <span key={index} />)}
    </div>
  );
}
