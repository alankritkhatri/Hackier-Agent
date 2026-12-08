"""What kind of party a product is in an OAuth connection.

Hackier writes guides for providers: the service that holds the data, where a developer registers an OAuth app.
Brokers, unified APIs, sign-in platforms and workflow tools sit between apps and providers instead. They are
flagged on the confirm screen, and research for them looks at how a developer sets up OAuth *through* them.

The identify agent classifies every product; a known domain below overrides it, so common ones never vary.
"""

from typing import Literal

from .urls import base_domain

Party = Literal["provider", "broker", "unified_api", "identity", "workflow"]

KNOWN: dict[str, Party] = {
    # Integration platforms (auth brokers): hold your OAuth apps and users' tokens, run the flow.
    "composio.dev": "broker",
    "nango.dev": "broker",
    "pipedream.com": "broker",
    "useparagon.com": "broker",
    "arcade.dev": "broker",
    # Unified APIs: one API per category over many providers.
    "merge.dev": "unified_api",
    "unified.to": "unified_api",
    "apideck.com": "unified_api",
    "tryfinch.com": "unified_api",
    # Sign-in platforms: log users in to your app, can hold provider credentials.
    "clerk.com": "identity",
    "auth0.com": "identity",
    "workos.com": "identity",
    "stytch.com": "identity",
    # Workflow and automation platforms.
    "zapier.com": "workflow",
    "make.com": "workflow",
    "n8n.io": "workflow",
    "workato.com": "workflow",
    "tray.io": "workflow",
}

# For prompts: what each party is and what a guide about it should cover.
WHAT: dict[Party, str] = {
    "provider": "an OAuth provider: it holds users' data and third-party apps register OAuth apps with it",
    "broker": "an integration platform (auth broker): it holds a developer's OAuth apps for other providers and users' tokens, and runs the OAuth flow",
    "unified_api": "a unified API: one API over many providers in a category, holding the OAuth apps for them",
    "identity": "a sign-in platform: it handles an app's login and can hold the app's OAuth credentials for providers like Google or GitHub",
    "workflow": "a workflow and automation platform: it connects apps without code, and may let a developer bring their own OAuth app",
}


def known(website: str, developer_portal: str = "") -> Party | None:
    for url in (website, developer_portal):
        d = base_domain(url) if url else ""
        if d in KNOWN:
            return KNOWN[d]
    return None
