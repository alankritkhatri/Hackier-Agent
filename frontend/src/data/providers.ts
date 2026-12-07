import type { Product } from "../lib/types";

// Providers offered as instant suggestions in the search bar.
// Picking one skips the identify call (1 Exa search + 1 Kimi request): research only needs the
// product's name and the domains of its website and developer portal. Anything not listed here
// still works: the search bar's last option looks the product up on the web.
const ROWS: [string, string, string, string][] = [
  ["Slack", "Team messaging with channels, bots and a Web API.", "https://slack.com", "https://api.slack.com"],
  ["Gmail", "Google's email service, reachable through the Gmail API.", "https://www.google.com/gmail/about/", "https://developers.google.com/gmail/api"],
  ["Google Drive", "File storage and sharing from Google, with the Drive API.", "https://www.google.com/drive/", "https://developers.google.com/drive"],
  ["Google Calendar", "Google's calendar, with the Calendar API.", "https://calendar.google.com", "https://developers.google.com/calendar"],
  ["GitHub", "Code hosting with GitHub Apps and OAuth apps.", "https://github.com", "https://docs.github.com"],
  ["Microsoft 365", "Outlook, Teams, OneDrive and more through Microsoft Graph.", "https://www.microsoft.com/microsoft-365", "https://learn.microsoft.com/graph"],
  ["HubSpot", "CRM, marketing and sales platform with a public app marketplace.", "https://www.hubspot.com", "https://developers.hubspot.com"],
  ["Salesforce", "CRM platform with connected apps and the AppExchange.", "https://www.salesforce.com", "https://developer.salesforce.com"],
  ["Shopify", "E-commerce platform with public apps and an App Store.", "https://www.shopify.com", "https://shopify.dev"],
  ["Stripe", "Payments platform with Stripe Apps and Connect.", "https://stripe.com", "https://docs.stripe.com"],
  ["Zoom", "Video meetings, with apps on the Zoom App Marketplace.", "https://zoom.us", "https://developers.zoom.us"],
  ["Atlassian", "Jira and Confluence, with OAuth 2.0 (3LO) apps.", "https://www.atlassian.com", "https://developer.atlassian.com"],
  ["Linear", "Issue tracking for software teams, with a GraphQL API.", "https://linear.app", "https://linear.app/developers"],
  ["Asana", "Work management for teams, with a REST API.", "https://asana.com", "https://developers.asana.com"],
  ["Airtable", "Spreadsheet-database hybrid with a Web API.", "https://airtable.com", "https://airtable.com/developers"],
  ["Dropbox", "Cloud file storage with the Dropbox API.", "https://www.dropbox.com", "https://www.dropbox.com/developers"],
  ["Box", "Enterprise content management with the Box Platform.", "https://www.box.com", "https://developer.box.com"],
  ["Figma", "Collaborative design tool with a REST API.", "https://www.figma.com", "https://www.figma.com/developers"],
  ["Discord", "Community chat with bots and OAuth2 apps.", "https://discord.com", "https://discord.com/developers"],
  ["Spotify", "Music streaming with the Spotify Web API.", "https://www.spotify.com", "https://developer.spotify.com"],
  ["X", "Social network formerly called Twitter, with the X API.", "https://x.com", "https://developer.x.com"],
  ["LinkedIn", "Professional network with LinkedIn APIs.", "https://www.linkedin.com", "https://developer.linkedin.com"],
  ["QuickBooks", "Small-business accounting from Intuit.", "https://quickbooks.intuit.com", "https://developer.intuit.com"],
  ["Xero", "Cloud accounting with an app store.", "https://www.xero.com", "https://developer.xero.com"],
  ["Calendly", "Meeting scheduling with a public API.", "https://calendly.com", "https://developer.calendly.com"],
  ["Intercom", "Customer messaging with an app store.", "https://www.intercom.com", "https://developers.intercom.com"],
  ["Zendesk", "Customer support software with a marketplace.", "https://www.zendesk.com", "https://developer.zendesk.com"],
  ["Pipedrive", "Sales CRM with a marketplace for apps.", "https://www.pipedrive.com", "https://developers.pipedrive.com"],
  ["Canva", "Online design tool with Canva Apps and Connect APIs.", "https://www.canva.com", "https://www.canva.dev"],
];

export const PROVIDERS: Product[] = ROWS.map(([name, description, website, developer_portal]) => ({ name, description, website, developer_portal }));
