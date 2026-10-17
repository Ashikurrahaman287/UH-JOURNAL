import { ActionLink } from "../components/ActionLink";

export function NotFoundPage() {
  return (
    <section className="page-container page-section narrow-shell" aria-labelledby="not-found-title">
      <p className="eyebrow">404 / Page not found</p>
      <h1 id="not-found-title" className="page-title">This page is still unwritten.</h1>
      <ActionLink to="/">Back to the journal</ActionLink>
    </section>
  );
}