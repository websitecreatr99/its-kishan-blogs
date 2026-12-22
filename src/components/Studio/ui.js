"use client";

import { cx } from "@/src/utils";

/** Small presentational primitives shared by the Blog Studio panels. */

export function Card({ title, subtitle, actions, children, className }) {
  return (
    <section className={cx("rounded-xl border border-dark/15 dark:border-light/20 bg-light dark:bg-dark p-4 sm:p-5", className)}>
      {(title || actions) && (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-lg font-semibold text-dark dark:text-light">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-sm text-gray">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Field({ label, hint, children, counter, className }) {
  return (
    <label className={cx("block", className)}>
      <span className="flex items-baseline justify-between gap-2 text-sm font-medium text-dark dark:text-light">
        <span>{label}</span>
        {counter}
      </span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-xs text-gray">{hint}</span>}
    </label>
  );
}

export const inputClass =
  "w-full rounded-lg border-dark/20 dark:border-light/30 bg-light dark:bg-dark text-dark dark:text-light text-sm focus:border-accent focus:ring-accent dark:focus:border-accentDark dark:focus:ring-accentDark disabled:opacity-60";

export function Counter({ value, min, max }) {
  const n = (value || "").length;
  const ok = n >= min && n <= max;
  return <span className={cx("text-xs tabular-nums", ok ? "text-green-600 dark:text-green-400" : "text-amber-600 dark:text-amber-400")}>{n}/{max}</span>;
}

const variants = {
  primary: "bg-accent dark:bg-accentDark text-light dark:text-dark hover:opacity-90",
  secondary: "border border-dark/25 dark:border-light/30 text-dark dark:text-light hover:bg-dark/5 dark:hover:bg-light/10",
  danger: "border border-red-500/50 text-red-600 dark:text-red-400 hover:bg-red-500/10",
  ghost: "text-dark dark:text-light hover:bg-dark/5 dark:hover:bg-light/10",
};

export function Button({ variant = "secondary", busy, className, children, disabled, ...props }) {
  return (
    <button
      type="button"
      disabled={disabled || busy}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50",
        variants[variant],
        className
      )}
      {...props}
    >
      {busy && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner({ className }) {
  return (
    <span
      aria-hidden="true"
      className={cx("inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent", className)}
    />
  );
}

const noticeStyles = {
  error: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
  warn: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200",
  info: "border-accent/30 bg-accent/5 text-dark dark:border-accentDark/40 dark:bg-accentDark/10 dark:text-light",
  success: "border-green-500/40 bg-green-500/10 text-green-800 dark:text-green-300",
};

export function Notice({ kind = "info", children, onClose }) {
  if (!children) return null;
  return (
    <div role={kind === "error" ? "alert" : "status"} className={cx("flex items-start justify-between gap-3 rounded-lg border px-3 py-2 text-sm whitespace-pre-line", noticeStyles[kind])}>
      <div className="min-w-0 break-words">{children}</div>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100">
          ✕
        </button>
      )}
    </div>
  );
}

export function Badge({ children, tone = "neutral" }) {
  const tones = {
    neutral: "bg-dark/10 text-dark dark:bg-light/15 dark:text-light",
    green: "bg-green-500/15 text-green-700 dark:text-green-300",
    amber: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
    red: "bg-red-500/15 text-red-700 dark:text-red-300",
    accent: "bg-accent/15 text-accent dark:bg-accentDark/20 dark:text-accentDark",
  };
  return <span className={cx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", tones[tone])}>{children}</span>;
}
