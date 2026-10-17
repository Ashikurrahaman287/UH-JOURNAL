import { ActionLink } from "../components/ActionLink";
import { StatusMessage } from "../components/StatusMessage";

export function WritePage() {
  return (
    <section className="page-container page-section narrow-shell" aria-labelledby="write-title">
      <p className="eyebrow">Your words belong here</p>
      <h1 id="write-title" className="page-title">Start with a story.</h1>
      <p className="page-intro">The writing desk is being prepared. Publishing will be open to every registered member.</p>
      <StatusMessage>The editor and drafts will be added in a later implementation task.</StatusMessage>
      <ActionLink to="/signup">Join the journal</ActionLink>
    </section>
  );
}