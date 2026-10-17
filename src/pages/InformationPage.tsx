import { Link, useParams } from "react-router-dom";
import { StatusMessage } from "../components/StatusMessage";
import { usePageMeta } from "../lib/usePageMeta";

const informationPages = {
  about: {
    title: "About the Journal",
    description: "Undergraduate Hub Journal is a free, community-driven digital magazine for student stories, opinions, experiences, and creative writing.",
    paragraphs: [
      "The Journal is a place for members of the university community to publish stories, perspectives, experiences, and creative work.",
      "Anyone can read published articles. Registered members can publish without waiting for editorial approval.",
    ],
  },
  contact: {
    title: "Contact",
    description: "Contact information for Undergraduate Hub Journal.",
    paragraphs: [
      "A public contact address has not been set up yet. No email address is published here so that messages are not sent to an unmonitored inbox.",
    ],
  },
  privacy: {
    title: "Privacy Policy",
    description: "How Undergraduate Hub Journal separates public author information from private member contact details.",
    paragraphs: [
      "Public author pages use the Journal's approved public profile projection: username, display name, optional university or department, and profile photo. Email addresses, phone numbers, and favorite book categories are not included in that public projection.",
      "Supabase Auth handles credentials and sessions. Profile photos are stored in private Supabase Storage and delivered through authorized signed URLs. Profile and article access is controlled by Supabase Row Level Security.",
      "This initial notice describes the implemented data boundaries. A complete privacy notice, including retention, operator contact, and jurisdiction-specific terms, must be reviewed before public launch.",
    ],
  },
  terms: {
    title: "Terms of Use",
    description: "Current access and publishing principles for Undergraduate Hub Journal.",
    paragraphs: [
      "Reading and publishing on the Journal are free. Registered members can publish articles without admin pre-approval.",
      "A complete set of terms, including content standards, copyright handling, and moderation procedures, must be reviewed and approved before public launch.",
    ],
  },
} as const;

export function InformationPage() {
  const { page = "" } = useParams();
  const content = informationPages[page as keyof typeof informationPages];
  usePageMeta({
    title: content?.title ?? "Page not found",
    description: content?.description ?? "This page is not available.",
    path: `/${encodeURIComponent(page)}`,
    noIndex: !content || page === "contact",
  });

  if (!content) {
    return <section className="page-container page-section narrow-shell"><h1 className="page-title">Page not found</h1><StatusMessage>This information page is unavailable.</StatusMessage><Link className="text-link" to="/">Return home</Link></section>;
  }

  return (
    <article className="page-container page-section narrow-shell information-page">
      <p className="eyebrow">Undergraduate Hub Journal</p>
      <h1 className="page-title">{content.title}</h1>
      {content.paragraphs.map((paragraph) => <p className="information-paragraph" key={paragraph}>{paragraph}</p>)}
    </article>
  );
}