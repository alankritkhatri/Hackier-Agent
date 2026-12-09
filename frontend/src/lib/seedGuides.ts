import type { GuideListItem } from "./types";

// The saved guides as of 2026-12-09, built into the page so /guides shows at once on a new device.
// Order is the display order: Notion and GitHub first. Guides added later are appended after these.
export const SEED_GUIDES: GuideListItem[] = [
  {
    "id": "d966aa48-d24c-41b2-a715-131d0c7f608b",
    "created_at": "2026-12-07T23:38:58.226808Z",
    "product": {
      "name": "Notion",
      "website": "https://www.notion.com",
      "developer_portal": "https://developers.notion.com",
      "description": "All-in-one workspace for notes, docs, wikis and databases, with a public REST API.",
      "party": "provider"
    },
    "difficulty": 1,
    "steps": 6,
    "sources": 9
  },
  {
    "id": "8c8a59fc-bcbc-4d29-8a1b-1a2dd0ad4463",
    "created_at": "2026-12-07T02:25:55.300753Z",
    "product": {
      "name": "GitHub",
      "website": "https://github.com",
      "developer_portal": "https://docs.github.com",
      "description": "Code hosting with GitHub Apps and OAuth apps.",
      "party": "provider"
    },
    "difficulty": 1,
    "steps": 7,
    "sources": 8
  },
  {
    "id": "629708cd-729c-4bb4-8b36-acf552022368",
    "created_at": "2026-12-08T11:45:40.087864Z",
    "product": {
      "name": "Segment",
      "website": "https://segment.com/",
      "developer_portal": "https://app.segment.com/developer",
      "description": "Twilio Segment is a customer data platform; partners build OAuth Apps in its Developer Center that workspace owners authorize.",
      "party": "provider"
    },
    "difficulty": 2,
    "steps": 5,
    "sources": 6
  },
  {
    "id": "f14a0a65-5c52-4c09-94f2-360af220b3f1",
    "created_at": "2026-12-08T10:17:01.799895Z",
    "product": {
      "name": "Dropbox",
      "website": "https://www.dropbox.com",
      "developer_portal": "https://www.dropbox.com/developers",
      "description": "Cloud file storage with the Dropbox API.",
      "party": "provider"
    },
    "difficulty": 1,
    "steps": 7,
    "sources": 9
  },
  {
    "id": "a3447bfa-8048-404b-91bf-1f788f45413a",
    "created_at": "2026-12-08T05:13:42.538971Z",
    "product": {
      "name": "Attio",
      "website": "https://attio.com",
      "developer_portal": "https://docs.attio.com/rest-api/overview",
      "description": "A customizable CRM platform offering a REST API, App SDK, and OAuth 2.0 for building integrations.",
      "party": "provider"
    },
    "difficulty": 2,
    "steps": 6,
    "sources": 8
  },
  {
    "id": "8e057c69-689c-4931-a631-1885b5c0df27",
    "created_at": "2026-12-08T02:21:35.428276Z",
    "product": {
      "name": "Deel",
      "website": "https://www.deel.com/",
      "developer_portal": "https://developer.deel.com/home",
      "description": "Deel is a global HR and payroll platform for hiring, paying, and managing contractors and employees worldwide, with an API for contracts, payroll, and compliance.",
      "party": "provider"
    },
    "difficulty": 3,
    "steps": 6,
    "sources": 8
  },
  {
    "id": "76031dbd-b7ae-4a59-8d4a-2a8c027bbe15",
    "created_at": "2026-12-08T01:14:27.178540Z",
    "product": {
      "name": "Rippling",
      "website": "https://www.rippling.com/",
      "developer_portal": "https://developer.rippling.com/",
      "description": "Rippling is a workforce management platform combining HR, payroll, IT, and finance, with a developer platform and REST API for building integrations.",
      "party": "provider"
    },
    "difficulty": 3,
    "steps": 7,
    "sources": 9
  },
  {
    "id": "88988743-3ad6-4dd8-af50-f4c8fe19dd95",
    "created_at": "2026-12-07T23:38:48.807848Z",
    "product": {
      "name": "Gmail",
      "website": "https://www.google.com/gmail/about/",
      "developer_portal": "https://developers.google.com/gmail/api",
      "description": "Google's email service, reachable through the Gmail API.",
      "party": "provider"
    },
    "difficulty": 3,
    "steps": 8,
    "sources": 12
  },
  {
    "id": "511b00a4-8f27-4b80-8722-bf22d5f39a4c",
    "created_at": "2026-12-07T22:31:28.382252Z",
    "product": {
      "name": "Composio",
      "website": "https://composio.dev/",
      "developer_portal": "https://docs.composio.dev/reference",
      "description": "Composio is a platform that gives AI agents secure authenticated access to 1,500+ app toolkits via REST APIs and SDKs.",
      "party": "provider"
    },
    "difficulty": 2,
    "steps": 5,
    "sources": 6
  },
  {
    "id": "789aa555-4507-4f94-a577-cd2cd7972304",
    "created_at": "2026-12-07T07:06:27.879774Z",
    "product": {
      "name": "Vercel",
      "website": "https://vercel.com",
      "developer_portal": "https://vercel.com/docs/rest-api",
      "description": "Cloud platform for deploying frontend apps and AI agents, with a REST API for projects and deployments.",
      "party": "provider"
    },
    "difficulty": 2,
    "steps": 6,
    "sources": 8
  },
  {
    "id": "b7f2d84b-0cf6-4bd2-904f-ec12c24b0db1",
    "created_at": "2026-12-07T06:16:18.521544Z",
    "product": {
      "name": "QuickBooks",
      "website": "https://quickbooks.intuit.com",
      "developer_portal": "https://developer.intuit.com",
      "description": "Small-business accounting from Intuit.",
      "party": "provider"
    },
    "difficulty": 2,
    "steps": 7,
    "sources": 6
  },
  {
    "id": "d43d5528-a631-4500-a9e0-26218bca7ef1",
    "created_at": "2026-12-07T06:11:41.308308Z",
    "product": {
      "name": "HubSpot",
      "website": "https://www.hubspot.com",
      "developer_portal": "https://developers.hubspot.com",
      "description": "CRM, marketing and sales platform with a public app marketplace.",
      "party": "provider"
    },
    "difficulty": 2,
    "steps": 7,
    "sources": 6
  },
  {
    "id": "775c80eb-876f-4c4b-b34a-e8726c5ee425",
    "created_at": "2026-12-07T05:55:37.170917Z",
    "product": {
      "name": "Calendly",
      "website": "https://calendly.com",
      "developer_portal": "https://developer.calendly.com",
      "description": "Meeting scheduling with a public API.",
      "party": "provider"
    },
    "difficulty": 2,
    "steps": 6,
    "sources": 10
  },
  {
    "id": "458ba595-27af-44fa-a4f2-478f59976ffb",
    "created_at": "2026-12-07T05:30:23.551847Z",
    "product": {
      "name": "Xero",
      "website": "https://www.xero.com",
      "developer_portal": "https://developer.xero.com",
      "description": "Cloud accounting with an app store.",
      "party": "provider"
    },
    "difficulty": 2,
    "steps": 7,
    "sources": 6
  },
  {
    "id": "beb3fdb1-24d8-48aa-9695-62102074a00d",
    "created_at": "2026-12-07T05:16:17.633540Z",
    "product": {
      "name": "Salesforce",
      "website": "https://www.salesforce.com",
      "developer_portal": "https://developer.salesforce.com",
      "description": "CRM platform with connected apps and the AppExchange.",
      "party": "provider"
    },
    "difficulty": 3,
    "steps": 7,
    "sources": 7
  },
  {
    "id": "b970a968-3998-4d61-a836-fbe491081893",
    "created_at": "2026-12-07T05:06:44.182636Z",
    "product": {
      "name": "Google",
      "website": "https://www.google.com",
      "developer_portal": "https://developers.google.com",
      "description": "Gmail, Drive and Calendar through Google Cloud OAuth.",
      "party": "provider"
    },
    "difficulty": 3,
    "steps": 8,
    "sources": 8
  },
  {
    "id": "50b186f7-7045-4150-84ea-9ba8820282b3",
    "created_at": "2026-12-07T04:53:22.724312Z",
    "product": {
      "name": "Microsoft",
      "website": "https://www.microsoft.com/microsoft-365",
      "developer_portal": "https://learn.microsoft.com/graph",
      "description": "Outlook, Teams, OneDrive and more through Microsoft Graph.",
      "party": "provider"
    },
    "difficulty": 2,
    "steps": 8,
    "sources": 7
  },
  {
    "id": "345ad6be-0815-4bef-9879-36ba3ec02814",
    "created_at": "2026-12-07T04:52:55.164521Z",
    "product": {
      "name": "Shopify",
      "website": "https://www.shopify.com",
      "developer_portal": "https://shopify.dev",
      "description": "E-commerce platform with public apps and an App Store.",
      "party": "provider"
    },
    "difficulty": 3,
    "steps": 8,
    "sources": 4
  },
  {
    "id": "506588ad-0635-4801-ad13-80e2c971b555",
    "created_at": "2026-12-07T04:45:15.440595Z",
    "product": {
      "name": "Atlassian",
      "website": "https://www.atlassian.com",
      "developer_portal": "https://developer.atlassian.com",
      "description": "Jira and Confluence, with OAuth 2.0 (3LO) apps.",
      "party": "provider"
    },
    "difficulty": 2,
    "steps": 7,
    "sources": 6
  },
  {
    "id": "365ce523-3b8d-45ff-97e6-1bf8b166084d",
    "created_at": "2026-12-07T04:30:38.493924Z",
    "product": {
      "name": "Asana",
      "website": "https://asana.com",
      "developer_portal": "https://developers.asana.com",
      "description": "Work management for teams, with a REST API.",
      "party": "provider"
    },
    "difficulty": 1,
    "steps": 7,
    "sources": 7
  },
  {
    "id": "d834cdd3-c139-440e-86f0-4d6f7ca8cc5c",
    "created_at": "2026-12-07T04:23:55.417543Z",
    "product": {
      "name": "Figma",
      "website": "https://www.figma.com",
      "developer_portal": "https://www.figma.com/developers",
      "description": "Collaborative design tool with a REST API.",
      "party": "provider"
    },
    "difficulty": 2,
    "steps": 6,
    "sources": 12
  },
  {
    "id": "cff0faa1-7d20-4f69-ac06-07798d992a6e",
    "created_at": "2026-12-07T04:21:35.331960Z",
    "product": {
      "name": "Zoom",
      "website": "https://zoom.us",
      "developer_portal": "https://developers.zoom.us",
      "description": "Video meetings, with apps on the Zoom App Marketplace.",
      "party": "provider"
    },
    "difficulty": 3,
    "steps": 8,
    "sources": 9
  },
  {
    "id": "f7110a05-9505-410d-b925-bcc3c7d5b2b9",
    "created_at": "2026-12-07T04:09:25.926311Z",
    "product": {
      "name": "Discord",
      "website": "https://discord.com",
      "developer_portal": "https://discord.com/developers",
      "description": "Community chat with bots and OAuth2 apps.",
      "party": "provider"
    },
    "difficulty": 2,
    "steps": 5,
    "sources": 8
  },
  {
    "id": "19a540a1-ba61-4d63-9786-606aa5222a76",
    "created_at": "2026-12-07T04:03:42.856717Z",
    "product": {
      "name": "Slack",
      "website": "https://slack.com",
      "developer_portal": "https://api.slack.com",
      "description": "Team messaging with channels, bots and a Web API.",
      "party": "provider"
    },
    "difficulty": 2,
    "steps": 7,
    "sources": 9
  },
  {
    "id": "ab0b52b9-ebca-4128-8338-28547aebf7fc",
    "created_at": "2026-12-07T00:52:11.196957Z",
    "product": {
      "name": "Box",
      "website": "https://www.box.com",
      "developer_portal": "https://developer.box.com",
      "description": "Enterprise content management with the Box Platform.",
      "party": "provider"
    },
    "difficulty": 2,
    "steps": 8,
    "sources": 8
  },
  {
    "id": "cb9e070a-6723-4c41-b650-84a56b4ef9a2",
    "created_at": "2026-12-06T23:45:21.403789Z",
    "product": {
      "name": "Mercury",
      "website": "https://mercury.com",
      "developer_portal": "https://docs.mercury.com/docs/welcome",
      "description": "Mercury is a digital banking platform for businesses and startups offering a full banking API for accounts, transactions, and payments.",
      "party": "provider"
    },
    "difficulty": 3,
    "steps": 6,
    "sources": 9
  },
  {
    "id": "95281e49-8c93-4c0f-b977-d4811a9a27ba",
    "created_at": "2026-12-06T10:36:15.516277Z",
    "product": {
      "name": "Linear",
      "website": "https://linear.app",
      "developer_portal": "https://linear.app/developers",
      "description": "Issue tracking and project management tool with a GraphQL API, webhooks, and OAuth2 for third-party apps and agents.",
      "party": "provider"
    },
    "difficulty": 2,
    "steps": 9,
    "sources": 4
  }
];
