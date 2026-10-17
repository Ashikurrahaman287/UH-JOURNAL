import type { ReactNode } from "react";

type StatusMessageProps = {
  children: ReactNode;
  variant?: "neutral" | "loading" | "error";
};

export function StatusMessage({ children, variant = "neutral" }: StatusMessageProps) {
  const liveRole = variant === "error" ? "alert" : "status";

  return (
    <div className={`status-message status-message--${variant}`} role={liveRole}>
      {variant === "loading" && <span className="loading-dot" aria-hidden="true" />}
      <p>{children}</p>
    </div>
  );
}