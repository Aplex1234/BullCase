"use client";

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

export function SkeletonText({ lineCount = 1, paragraph = false }: { lineCount?: number; paragraph?: boolean }) {
  return (
    <div className="skeleton" aria-hidden="true">
      {Array.from({ length: paragraph ? lineCount : 1 }, (_, index) => <span key={index} />)}
    </div>
  );
}
