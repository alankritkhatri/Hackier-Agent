// Sample guide for Notion so Hackier works without an API key.
// Written by hand as demo data: confidence labels reflect that. Check the sources before relying on it.
import type { RawGuide } from "../lib/types";

export const MOCK_NOTION: RawGuide = {
  product: {
    name: "Notion",
    website: "https://www.notion.com",
    developer_portal: "https://developers.notion.com",
    description: "All-in-one workspace for notes, docs, wikis and databases, with a public REST API.",
  },
  summary: {
    difficulty: 1,
    difficulty_reason:
      "Public integrations need no security review to work for other workspaces. The main effort is the company details and legal URLs Notion asks for before an integration can go public.",
    setup_time: "30–60 min",
    approval_wait: "None for OAuth; gallery listing is reviewed",
    cost: "Free",
    works_before_approval: "Yes. A public integration can be installed by any workspace once it is set to public.",
  },
  oauth: {
    app_type_name: "Public integration",
    auth_url: "https://api.notion.com/v1/oauth/authorize",
    token_url: "https://api.notion.com/v1/oauth/token",
    grant_types: ["authorization_code", "refresh_token"],
    pkce: "Not documented. Treat as unsupported (contact provider).",
    redirect_uri_rules:
      "Every redirect URI must be registered on the integration and match exactly. The token request must send the same redirect_uri used in the authorize step.",
    token_expiry: "Check the current docs: token lifetime has changed over time (contact provider if unclear).",
    refresh_tokens: "Token responses can include a refresh_token. Confirm in the authorization guide.",
    scopes: [
      { name: "Read content", description: "Read pages, databases and blocks the user shares with the integration.", sensitivity: "basic", needs_review: false },
      { name: "Update content", description: "Edit existing pages, blocks and database properties.", sensitivity: "sensitive", needs_review: false },
      { name: "Insert content", description: "Create new pages and blocks in shared locations.", sensitivity: "sensitive", needs_review: false },
      { name: "Read comments", description: "Read comments on shared pages and blocks.", sensitivity: "basic", needs_review: false },
      { name: "Insert comments", description: "Post comments on shared pages and blocks.", sensitivity: "sensitive", needs_review: false },
      { name: "Read user information including email addresses", description: "See workspace members' names, avatars and email addresses.", sensitivity: "restricted", needs_review: false },
    ],
  },
  steps: [
    {
      n: 1,
      title: "Create a new integration",
      detail:
        "Sign in to Notion, open the integrations dashboard (My integrations) and choose New integration. Pick the workspace that will own it and give it a name and logo.",
      who: "human",
      time: "5 min",
      gotchas: ["Only workspace owners can create integrations in some workspaces.", "The owning workspace cannot be changed later."],
      fields: [
        { name: "Associated workspace", meaning: "The workspace that owns the integration", example: "Acme HQ", required: "yes", changeable_later: "no" },
        { name: "Name", meaning: "Shown to users when they connect", example: "Acme Sync", required: "unknown", changeable_later: "unknown" },
        { name: "Logo", meaning: "Icon shown next to the name", example: "", required: "unknown", changeable_later: "unknown" },
      ],
      source: "https://developers.notion.com/docs/create-a-notion-integration",
      confidence: "sourced",
    },
    {
      n: 2,
      title: "Switch the type to Public integration",
      detail:
        "Internal integrations only work in the owning workspace and use a single secret. To let other workspaces connect through OAuth, set the integration type to Public integration.",
      who: "human",
      time: "2 min",
      gotchas: ["Moving to public asks for extra company details (next step); you cannot finish without them."],
      source: "https://developers.notion.com/docs/authorization",
      confidence: "sourced",
    },
    {
      n: 3,
      title: "Fill in company and legal details",
      detail:
        "Provide company name, website, privacy policy URL, terms of use URL and a support email. Notion shows these on the consent screen users see during OAuth.",
      who: "human",
      time: "10–20 min",
      gotchas: ["The privacy policy and terms URLs must be live pages, not placeholders.", "Use a support email you actually monitor: users will write to it."],
      source: "https://developers.notion.com/docs/authorization",
      confidence: "sourced",
    },
    {
      n: 4,
      title: "Choose capabilities",
      detail:
        "Select only the capabilities your app needs (read, update or insert content, comments, user information). Notion has no OAuth scope strings; these capabilities play that role.",
      who: "both",
      time: "5 min",
      gotchas: ["Users also choose which pages to share during consent, so your app may see fewer pages than expected."],
      source: "https://developers.notion.com/reference/capabilities",
      confidence: "sourced",
    },
    {
      n: 5,
      title: "Register redirect URIs",
      detail:
        "Add every redirect URI your app uses (local development and production). The redirect URI sent in the authorize and token requests must match one of these exactly.",
      who: "agent",
      time: "5 min",
      gotchas: ["A trailing slash or a different port counts as a different URI.", "Keep separate integrations for staging and production if you want separate credentials."],
      source: "https://developers.notion.com/docs/authorization",
      confidence: "sourced",
    },
    {
      n: 6,
      title: "Store the client ID and client secret",
      detail:
        "Copy the OAuth client ID and client secret into your server's secret store. The token exchange authenticates with HTTP Basic auth using both values.",
      who: "agent",
      time: "5 min",
      gotchas: ["Never put the client secret in browser or mobile code.", "Rotating the secret breaks running servers until they are updated."],
      source: "https://developers.notion.com/docs/authorization",
      confidence: "sourced",
    },
    {
      n: 7,
      title: "Test the install from a second workspace",
      detail:
        "Run the authorization flow from a workspace other than the owner to confirm the consent screen, page picker and token exchange all work for real users.",
      who: "both",
      time: "10 min",
      gotchas: ["Testing only in the owning workspace hides permission problems your users will hit."],
      source: "https://developers.notion.com/docs/authorization",
      confidence: "uncertain",
    },
    {
      n: 8,
      title: "Optional: submit to the Notion integrations gallery",
      detail:
        "The integration already works for anyone with the install link. To be listed where Notion users browse integrations, submit it for review through Notion's listing process.",
      who: "human",
      time: "30 min to apply",
      gotchas: ["Review timelines are not published (contact provider).", "Listings usually need screenshots, a help article and a demo workspace."],
      source: "https://www.notion.com/integrations",
      confidence: "uncertain",
    },
  ],
  marketplace: {
    exists: true,
    name: "Notion integrations gallery",
    url: "https://www.notion.com/integrations",
    review_required: true,
    requirements: [
      "A working public integration",
      "Live privacy policy and terms of use",
      "Logo, description and screenshots",
      "A help or setup article for users",
    ],
    review_time: "Not published (contact provider)",
    limits_if_unlisted: "None known for OAuth itself: unlisted public integrations can still be installed through your own install link.",
    source: "https://www.notion.com/integrations",
    confidence: "uncertain",
  },
  glossary: [
    { term: "Public integration", plain_meaning: "An app that any Notion workspace can connect to through OAuth.", provider_specific_name: "Public integration (formerly public connection)" },
    { term: "Internal integrations", plain_meaning: "A private app that only works inside the workspace that created it, using one fixed secret.", provider_specific_name: "Internal integration" },
    { term: "capabilities", plain_meaning: "The permissions your app asks for. Notion's version of OAuth scopes.", provider_specific_name: "Capabilities" },
    { term: "redirect URI", plain_meaning: "The address Notion sends the user back to after they approve your app.", provider_specific_name: "Redirect URI" },
    { term: "client secret", plain_meaning: "A password for your app. It proves to Notion that a token request comes from you.", provider_specific_name: "OAuth client secret" },
    { term: "consent screen", plain_meaning: "The page where a user reviews your app and chooses what to share with it.", provider_specific_name: "Notion authorization page" },
  ],
  blockers: [
    { issue: "Cannot make the integration public", fix: "Fill in every required company field and make sure the privacy policy and terms URLs load publicly." },
    { issue: "redirect_uri mismatch error", fix: "Make the URI in your code byte-for-byte identical to the one registered, including scheme, port and trailing slash." },
    { issue: "API returns object_not_found for pages the user can see", fix: "The user did not share that page during consent. Ask them to reconnect and select it, or share it via the page's Connections menu." },
  ],
  when_stuck: {
    support_url: "https://www.notion.com/help",
    community_url: "https://developers.notion.com",
    draft_email_to_provider:
      "Subject: Questions about a public integration and gallery listing\n\nHi Notion developer team,\n\nWe are building a public integration called [App name] (integration ID: [ID]) that lets [what it does].\n\nBefore we launch, could you confirm:\n1. Whether PKCE is supported in the OAuth authorization flow.\n2. The current access token lifetime and refresh token behaviour.\n3. The typical review time for listing in the integrations gallery, and what we should prepare.\n\nThank you,\n[Your name]\n[Company] · [Support email]",
  },
  sources: [
    { title: "Notion API: Authorization", url: "https://developers.notion.com/docs/authorization", accessed: "Sample data" },
    { title: "Notion API: Create an integration", url: "https://developers.notion.com/docs/create-a-notion-integration", accessed: "Sample data" },
    { title: "Notion API: Capabilities", url: "https://developers.notion.com/reference/capabilities", accessed: "Sample data" },
    { title: "Notion integrations gallery", url: "https://www.notion.com/integrations", accessed: "Sample data" },
  ],
};
