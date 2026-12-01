import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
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

  if (loading) {
    return <section className="page-container page-section narrow-shell"><StatusMessage variant="loading">Checking administrator access…</StatusMessage></section>;
  }
  if (!user) {
    return <Navigate to="/ashik-loves-jannat/login" replace />;
  }
  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
}

export function RequireVerifiedMember() {
  const { loading, memberAccess, authError } = useAuth();

  if (loading) {
    return <section className="page-container page-section narrow-shell"><StatusMessage variant="loading">Checking profile verification…</StatusMessage></section>;
  }
  if (!memberAccess) {
    return <section className="page-container page-section narrow-shell">
      <StatusMessage variant="error">{authError || "Profile verification could not be checked. Refresh and try again."}</StatusMessage>
      <Link className="text-link" to="/profile">Open My Account</Link>
    </section>;
  }
  if (memberAccess.verification_status !== "verified") {
    return <section className="page-container page-section narrow-shell">
      <p className="eyebrow">Member verification</p>
      <h1 className="page-title">Verify your profile first.</h1>
      <StatusMessage>Complete profile verification and wait for administrator approval before using publishing tools.</StatusMessage>
      <Link className="text-link" to="/profile">Complete verification in My Account</Link>
    </section>;
  }
  if (memberAccess.posting_blocked) {
    return <section className="page-container page-section narrow-shell">
      <p className="eyebrow">Posting restricted</p>
      <h1 className="page-title">Publishing is temporarily unavailable.</h1>
      <StatusMessage>Your account has an active posting restriction. Contact Journal support if you believe this is an error.</StatusMessage>
    </section>;
  }
  return <Outlet />;
}