import type { Product } from "../lib/types";
import { MOCK_NOTION } from "./mockNotion";
import { PROVIDERS } from "./providers";

// Pre-built guides offered on /guides, grouped by how hard the provider's review is.
export type Tier = "easy" | "medium" | "hard";

export interface PrebuiltGuide {
  /** Shown on the card. */
  label: string;
  /** What the provider covers, when the label alone doesn't say. */
  covers?: string;
  /** Review note for medium and hard providers. */
  note?: string;
  product: Product;
}

export const TIERS: { id: Tier; title: string; sub: string }[] = [
  { id: "easy", title: "Easy", sub: "Self-serve, little or no review" },
  { id: "medium", title: "Medium", sub: "Review only when you list publicly" },
  { id: "hard", title: "Hard", sub: "Strict review or partner programs" },
];

const known = (name: string): Product => {
  if (name === "Notion") return MOCK_NOTION.product as Product;
  const p = PROVIDERS.find((x) => x.name === name);
  if (!p) throw new Error(`Unknown provider: ${name}`);
  return p;
};

const GOOGLE: Product = {
  name: "Google",
  description: "Gmail, Drive and Calendar through Google Cloud OAuth.",
  website: "https://www.google.com",
  developer_portal: "https://developers.google.com",
};

const MICROSOFT: Product = {
  ...known("Microsoft 365"),
  name: "Microsoft",
};

export const GUIDES: Record<Tier, PrebuiltGuide[]> = {
  easy: [
    { label: "GitHub", product: known("GitHub") },
    { label: "Notion", product: known("Notion") },
    { label: "Slack", product: known("Slack") },
    { label: "Discord", product: known("Discord") },
    { label: "Linear", product: known("Linear") },
    { label: "Asana", product: known("Asana") },
    { label: "Dropbox", product: known("Dropbox") },
    { label: "Zoom", product: known("Zoom") },
    { label: "Figma", product: known("Figma") },
    { label: "Atlassian", covers: "Jira, Confluence", product: known("Atlassian") },
  ],
  medium: [
    { label: "HubSpot", product: known("HubSpot") },
    { label: "Microsoft", covers: "Outlook, Teams, OneDrive via Entra ID", product: MICROSOFT },
    { label: "Shopify", product: known("Shopify") },
    { label: "Box", product: known("Box") },
    { label: "Airtable", product: known("Airtable") },
    { label: "Calendly", product: known("Calendly") },
  ],
  hard: [
    { label: "Google", covers: "Gmail, Drive, Calendar", note: "Restricted scopes need a security assessment", product: GOOGLE },
    { label: "Salesforce", note: "AppExchange listing needs a security review", product: known("Salesforce") },
    { label: "Xero", note: "Partner certification past 25 connections", product: known("Xero") },
    { label: "QuickBooks", covers: "Intuit", note: "Production keys need an app assessment", product: known("QuickBooks") },
  ],
};
