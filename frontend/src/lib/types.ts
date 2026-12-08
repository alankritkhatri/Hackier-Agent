/** What a product is in an OAuth connection. Hackier's guides are written for providers. */
export type Party = "provider" | "broker" | "unified_api" | "identity" | "workflow";

export interface Product {
  name: string;
  website: string;
  developer_portal: string;
  description: string;
  /** Set by identify; missing on older guides and the built-in lists, which are providers. */
  party?: Party;
}

export type Confidence = "verified" | "sourced" | "uncertain";
export type Who = "agent" | "human" | "both";
export type Sensitivity = "basic" | "sensitive" | "restricted";

export const SNIPPET_LANGUAGES = ["python", "typescript", "go", "java", "csharp", "php", "ruby", "curl"] as const;
export type SnippetLanguage = (typeof SNIPPET_LANGUAGES)[number];

/** One code step in one language, written by the model from the docs. */
export interface CodeSnippet {
  language: SnippetLanguage;
  code: string;
  /** Checked by code: every URL in it is on a source page or is one of the guide's endpoints. null = not checked. */
  urls_found: boolean | null;
}

export interface Step {
  n: number;
  title: string;
  detail: string;
  who: Who;
  time: string;
  gotchas: string[];
  source: string;
  /** A sentence from the source page, confirmed by code to be on it; "" when not confirmed. */
  evidence: string;
  confidence: Confidence;
  /** The provider form's fields, for steps that fill one in; empty otherwise. */
  fields: FormField[];
  /** Where the step happens: the provider's website (browser agent or person), the codebase (coding agent), or review. */
  where: Where;
  /** For console steps: the exact page to open, when the docs give it. */
  console_url: string;
  /** For code steps: the same code in several languages; empty otherwise and for older guides. */
  snippets: CodeSnippet[];
}

export type Where = "console" | "code" | "review";

export type Tri = "yes" | "no" | "unknown";

export interface FormField {
  name: string;
  meaning: string;
  example: string;
  required: Tri;
  changeable_later: Tri;
}

/** Did the endpoint answer when checked? "unchecked" for guides written before checks existed. */
export type EndpointCheck = "ok" | "not_found" | "unreachable" | "unchecked";

export interface Scope {
  name: string;
  description: string;
  sensitivity: Sensitivity;
  needs_review: boolean;
  /** Does the exact name appear on an official page? null = not checked. */
  found_in_docs: boolean | null;
}

export interface GlossaryItem {
  term: string;
  plain_meaning: string;
  provider_specific_name: string;
}

/** A guide after normalize(): every field present and of the right type. */
export interface Guide {
  product: Product;
  summary: {
    difficulty: number;
    difficulty_reason: string;
    /** 2-4 short facts; empty for guides written before they existed. */
    key_facts: string[];
    setup_time: string;
    approval_wait: string;
    cost: string;
    works_before_approval: string;
  };
  oauth: {
    app_type_name: string;
    auth_url: string;
    token_url: string;
    grant_types: string[];
    pkce: string;
    redirect_uri_rules: string;
    /** Can a redirect URI use localhost / 127.0.0.1? Older guides get it from redirect_uri_rules. */
    localhost_redirect: Tri;
    /** The rule in a few words, e.g. "http://localhost allowed; other URIs need HTTPS". */
    localhost_note: string;
    token_expiry: string;
    refresh_tokens: string;
    scopes: Scope[];
    auth_url_check: EndpointCheck;
    token_url_check: EndpointCheck;
    endpoints_from_discovery: boolean;
  };
  /** Facts where the sources give different values. */
  conflicts: { topic: string; claims: { value: string; source: string }[]; advice: string }[];
  /** Tips from Reddit, GitHub issues, Stack Overflow, YouTube and blogs; empty for older guides. */
  community_tips: { tip: string; source: string; kind: CommunityKind }[];
  /** The setup journey for this provider; guides written before it existed get one built from their steps. */
  setup_flow: SetupFlow;
  /** The whole journey in 4-6 phases; empty for guides written before phases existed. */
  process: { title: string; steps: number[] }[];
  steps: Step[];
  marketplace: {
    exists: boolean;
    name: string;
    url: string;
    review_required: unknown;
    requirements: string[];
    review_time: string;
    limits_if_unlisted: string;
    source: string;
    confidence: Confidence;
  };
  glossary: GlossaryItem[];
  blockers: { issue: string; fix: string }[];
  when_stuck: { support_url: string; community_url: string; draft_email_to_provider: string };
  sources: { title: string; url: string; accessed: string }[];
  /** Found by the pipeline, not the model; empty for older guides. */
  support: Support;
}

export type FlowKind = "standard" | "pkce" | "broker" | "app_install" | "client_credentials" | "device" | "other";
export type FlowRole = "you" | "console" | "your_app" | "broker" | "review" | "users" | "other";

export interface SetupFlow {
  kind: FlowKind;
  headline: string;
  /** steps: guide step numbers that set up this actor or build this arrow (links to the steps below). */
  actors: { id: string; label: string; role: FlowRole; domain: string; chips: string[]; steps: number[] }[];
  links: { from: string; to: string; label: string; chip: string; steps: number[] }[];
  /** Built in the browser from the OAuth details (older guides), not written by the model. */
  derived: boolean;
}

export interface Support {
  /** At the provider's own domain: found on its pages, or (guessed) a common address like support@ at a domain that takes mail. */
  emails: { address: string; label: string; source: string; guessed: boolean }[];
  /** Public LinkedIn profiles whose headline names the provider and a support role. */
  people: {
    name: string;
    role: string;
    profile_url: string;
    /** From the profile, e.g. "Hyderabad, Telangana, India". */
    location: string;
    /** Published on their profile or an official page that names them, or guessed from the company's email format. */
    email: string;
    /** Where the address, or the email format behind a guess, was found. */
    email_source: string;
    email_guessed: boolean;
    /** For a guess: the format used, e.g. "first.last". */
    email_pattern: string;
  }[];
}

/** Guide JSON as it arrives from the API, the mock or a share link: trust nothing. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RawGuide = Record<string, any>;

export interface ProgressEvent {
  id: string;
  label: string;
  status: "running" | "done" | "error";
  detail?: string;
}

export interface IdentifyResult {
  status: "match" | "ambiguous" | "not_found" | "demo_only";
  candidates: Product[];
  sample?: boolean;
}

/** Run before research: can a third-party app connect to the product over OAuth? */
export interface OAuthCheck {
  status: "yes" | "no" | "unclear";
  /** Ways the API lets apps authenticate, e.g. "API key". */
  methods: string[];
  reason: string;
  /** Quoted word for word from `source`. */
  evidence: string;
  source: string;
}

/** A guide as the backend returns it: with its database id when it was saved. */
export interface SavedGuide {
  id: string | null;
  created_at: string | null;
  cached: boolean;
  model: string;
  guide: RawGuide;
}

export interface GuideListItem {
  id: string;
  created_at: string;
  product: Product;
  difficulty: number;
  steps: number;
  sources: number;
}

export interface Health {
  live: boolean;
  db: boolean;
  model?: string;
  /** False when /api/health did not answer: the server is down or the URL is wrong. */
  reachable: boolean;
  /** Names of the API keys the server lacks, e.g. ["KIMI_API_KEY"]. */
  missing: string[];
}

export type CommunityKind = "reddit" | "github" | "stackoverflow" | "youtube" | "blog" | "forum";
