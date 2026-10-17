import { Link, type LinkProps } from "react-router-dom";

type ActionLinkProps = LinkProps & {
  variant?: "primary" | "secondary";
};

export function ActionLink({ variant = "primary", className = "", ...props }: ActionLinkProps) {
  return <Link className={`action-link action-link--${variant} ${className}`.trim()} {...props} />;
}