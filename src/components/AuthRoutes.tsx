import { Navigate, Outlet, useLocation } from "react-router-dom";
import { StatusMessage } from "./StatusMessage";
import { useAuth } from "../lib/AuthContext";

export function RequireAuth() {
  const { loading, user, authError } = useAuth();
  const location = useLocation();

  if (loading) {
    return <section className="page-container page-section narrow-shell"><StatusMessage variant="loading">Checking your session…</StatusMessage></section>;
  }
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname, authError }} />;
  }
  return <Outlet />;
}

export function RedirectAuthenticatedMember() {
  const { loading, user } = useAuth();
  const location = useLocation();
  const routeState = location.state as { from?: string } | null;
  const requestedPath = routeState?.from;
  const destination = requestedPath?.startsWith("/") && !requestedPath.startsWith("//")
    ? requestedPath
    : "/profile";

  if (loading) {
    return <section className="page-container page-section narrow-shell"><StatusMessage variant="loading">Checking your session…</StatusMessage></section>;
  }
  return user ? <Navigate to={destination} replace /> : <Outlet />;
}

export function RequireAdmin() {
  const { loading, user, isAdmin } = useAuth();
  const location = useLocation();

  if (loading) {
    return <section className="page-container page-section narrow-shell"><StatusMessage variant="loading">Checking administrator access…</StatusMessage></section>;
  }
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (!isAdmin) {
    return <section className="page-container page-section narrow-shell"><StatusMessage variant="error">You do not have permission to open the moderation dashboard.</StatusMessage></section>;
  }
  return <Outlet />;
}