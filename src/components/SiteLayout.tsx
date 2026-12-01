import { useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { Button } from "./Button";
import { useAuth } from "../lib/AuthContext";

export function SiteLayout() {
  const { user, loading, isAdmin, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  async function handleSignOut() {
    setLogoutBusy(true);
    setLogoutError("");
    const error = await signOut();
    if (error) setLogoutError(error);
    setLogoutBusy(false);
  }

  return (
    <div className="site-frame">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="site-header">
        <div className="header-inner">
          <Link className="brand" to="/" aria-label="Undergraduate Hub Journal home">
            <span className="brand-mark" aria-hidden="true">UH</span>
            <span className="brand-name">Undergraduate Hub <span>Journal</span></span>
          </Link>
          <button className="nav-toggle" type="button" aria-expanded={menuOpen} aria-controls="primary-navigation" onClick={() => setMenuOpen((open) => !open)}>
            <span className="nav-toggle-icon" aria-hidden="true"><span /><span /><span /></span>
            <span className="visually-hidden">{menuOpen ? "Close navigation" : "Open navigation"}</span>
          </button>
          <nav id="primary-navigation" className={`primary-nav${menuOpen ? " primary-nav--open" : ""}`} aria-label="Main navigation">
            <NavLink to="/" end onClick={() => setMenuOpen(false)}>Home</NavLink>
            <NavLink to="/articles" onClick={() => setMenuOpen(false)}>Explore Articles</NavLink>
            <NavLink to="/categories" onClick={() => setMenuOpen(false)}>Categories</NavLink>
            <Link to="/articles#search" onClick={() => setMenuOpen(false)}>Search</Link>
            {loading
              ? <span className="nav-loading" role="status">Checking session…</span>
              : user
                ? <>
                    <NavLink to="/profile" onClick={() => setMenuOpen(false)}>My Account</NavLink>
                    {isAdmin && <NavLink to="/admin" onClick={() => setMenuOpen(false)}>Moderation</NavLink>}
                    <Link className="nav-write" to="/write" onClick={() => setMenuOpen(false)}>Write an Article</Link>
                    <Button className="nav-logout" variant="secondary" type="button" disabled={logoutBusy} onClick={() => { void handleSignOut(); }}>{logoutBusy ? "Signing out…" : "Logout"}</Button>
                  </>
                : <>
                    <NavLink to="/login" onClick={() => setMenuOpen(false)}>Login</NavLink>
                    <Link className="nav-signin" to="/signup" onClick={() => setMenuOpen(false)}>Sign Up</Link>
                  </>}
          </nav>
        </div>
        {logoutError && <p className="nav-error" role="alert">{logoutError}</p>}
      </header>
      <main id="main-content" className="main-content">
        <Outlet />
      </main>
      <footer className="site-footer">
        <div className="footer-inner">
          <div className="footer-identity">
            <Link className="footer-brand" to="/">Undergraduate Hub Journal</Link>
            <p>A free journal, shaped by its community.</p>
          </div>
          <nav className="footer-links" aria-label="Footer navigation">
            <Link to="/about">About</Link>
            <Link to="/contact">Contact</Link>
            <Link to="/privacy">Privacy Policy</Link>
            <Link to="/terms">Terms</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}