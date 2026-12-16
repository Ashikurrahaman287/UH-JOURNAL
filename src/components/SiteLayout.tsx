import { useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Button } from "./Button";
import { useAuth } from "../lib/AuthContext";

const JOURNAL_LOGO_URL = "https://ubrrbrqkgxdawghjugrj.supabase.co/storage/v1/object/public/ash/731199743_1760603715098133_612000889256513142_n.jpg";

export function SiteLayout() {
  const { user, loading, signOut } = useAuth();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const isMemberPage = ["/login", "/signup", "/profile", "/reset-password"].includes(location.pathname)
    || location.pathname.startsWith("/write");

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
          <Link className="brand header-brand" to="/" aria-label="Undergraduate Hub Journal home">
            <img className="header-logo" src={JOURNAL_LOGO_URL} alt="Undergraduate Hub" />
          </Link>
          <nav id="primary-navigation" className={`primary-nav${menuOpen ? " primary-nav--open" : ""}`} aria-label="Main navigation">
            <NavLink to="/" end onClick={() => setMenuOpen(false)}>Home</NavLink>
            <NavLink to="/articles" onClick={() => setMenuOpen(false)}>Articles</NavLink>
            <NavLink to="/categories" onClick={() => setMenuOpen(false)}>Categories</NavLink>
            <NavLink to="/about" onClick={() => setMenuOpen(false)}>About</NavLink>
            <NavLink to="/contact" onClick={() => setMenuOpen(false)}>Contact</NavLink>
            {loading
              ? <span className="nav-loading" role="status">Checking session…</span>
              : user
                ? <>
                    <NavLink to="/profile" onClick={() => setMenuOpen(false)}>My Account</NavLink>
                    <Link className="nav-write" to="/write" onClick={() => setMenuOpen(false)}>Write an Article</Link>
                    <Button className="nav-logout" variant="secondary" type="button" disabled={logoutBusy} onClick={() => { void handleSignOut(); }}>{logoutBusy ? "Signing out…" : "Logout"}</Button>
                  </>
                : <>
                    <NavLink to="/login" onClick={() => setMenuOpen(false)}>Login</NavLink>
                    <Link className="nav-signin" to="/signup" onClick={() => setMenuOpen(false)}>Join</Link>
                  </>}
          </nav>
          <div className="header-tools">
            <Link className="search-link" to="/articles#search" aria-label="Search articles" title="Search articles" onClick={() => setMenuOpen(false)}>
              <svg aria-hidden="true" fill="none" viewBox="0 0 24 24">
                <circle cx="10.8" cy="10.8" r="6.6" />
                <path d="m16 16 4.2 4.2" />
              </svg>
            </Link>
            <button className="nav-toggle" type="button" aria-expanded={menuOpen} aria-controls="primary-navigation" onClick={() => setMenuOpen((open) => !open)}>
              <span className="nav-toggle-icon" aria-hidden="true"><span /><span /><span /></span>
              <span className="visually-hidden">{menuOpen ? "Close navigation" : "Open navigation"}</span>
            </button>
          </div>
        </div>
        {logoutError && <p className="nav-error" role="alert">{logoutError}</p>}
      </header>
      {isMemberPage && <div className="member-navigation-band">
        <div className="member-navigation-inner">
          <div className="member-navigation-brand">
            <span>Undergraduate Hub Journal</span>
            <strong>Stories to escape into. Ideas to live by.</strong>
          </div>
          <nav className="member-navigation" aria-label="Member navigation">
            <Link to={user ? "/profile" : "/login"}>{user ? "My Account" : "Member sign in"}</Link>
            <Link className="member-nav-action" to="/articles">Explore articles <span aria-hidden="true">↗</span></Link>
          </nav>
        </div>
      </div>}
      <main id="main-content" className="main-content">
        <Outlet />
      </main>
      <footer className="site-footer">
        <div className="footer-main">
          <div className="footer-brand-block">
            <Link className="footer-brand" to="/" aria-label="Undergraduate Hub Journal home">
              <img className="footer-logo" src={JOURNAL_LOGO_URL} alt="Undergraduate Hub" loading="lazy" />
            </Link>
            <p>Stories to escape into.<br />Ideas to live by.</p>
          </div>
          <div className="footer-column">
            <span className="footer-heading">Explore</span>
            <nav className="footer-links" aria-label="Footer navigation">
              <Link to="/articles">Articles</Link>
              <Link to="/categories">Categories</Link>
              <Link to="/about">About</Link>
              <Link to="/contact">Contact</Link>
              <Link to="/privacy">Privacy Policy</Link>
              <Link to="/terms">Terms</Link>
              <Link to="/partner-guidelines">Article sharing guidelines</Link>
            </nav>
          </div>
          <div className="footer-column">
            <span className="footer-heading">Connect</span>
            <nav className="footer-links" aria-label="Connect with Undergraduate Hub">
              <a href="https://www.facebook.com/undergraduate.hub" target="_blank" rel="noopener noreferrer">
                Facebook <span aria-hidden="true">↗</span>
              </a>
              <a href="https://instagram.com/undergraduatehub_Com" target="_blank" rel="noopener noreferrer">
                Instagram <span aria-hidden="true">↗</span>
              </a>
              <a href="https://library.undergraduatehub.com/" target="_blank" rel="noopener noreferrer">
                Undergraduate HUB Library <span aria-hidden="true">↗</span>
              </a>
               <a href="https://www.linkedin.com/company/undergraduate-hub" target="_blank" rel="noopener noreferrer">
               Linkedln<span aria-hidden="true">↗</span>
              </a>
            </nav>
          </div>
          <div className="footer-column footer-location">
            <span className="footer-heading">Location</span>
            <p>East West University, Block A, Road 01, Aftabnagar, Dhaka, Bangladesh</p>
            <a href="https://maps.google.com/?q=East%20West%20University%2C%20Block%20A%2C%20Road%2001%2C%20Aftabnagar%2C%20Dhaka%2C%20Bangladesh" target="_blank" rel="noopener noreferrer">
              Map directions <span aria-hidden="true">↗</span>
            </a>
          </div>
        </div>
        <div className="footer-bottom">
          <span>| © 2026 UNDERGRADUATE HUB | TECHNOLOGY PARTNER - SAGA LAB &amp; SPUDBLOCKS | BACKED BY - AGT VENTURE |</span>
        </div>
      </footer>
    </div>
  );
}
