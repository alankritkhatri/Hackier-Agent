You are adding {{provider}} OAuth to this project.{{agentNote}}

## Context
- Stack: {{stack}}
- The {{provider}} console setup is ALREADY done, separately in the browser (app created, redirect URI registered,
  permissions chosen). Do not try to do console steps; if something there is missing, tell me what to change.
- App type: {{appType}}. Auth: {{authType}}.
{{#if providerPrompt}}

## {{provider}}'s official guidance for coding agents (verbatim, source: {{providerPromptUrl}})
{{providerPrompt}}
{{/if}}

## Endpoints
- Authorize: {{authorizeUrl}}
- Token: {{tokenUrl}} (client auth: {{clientAuthMethod}})
- Refresh: {{refreshUrl}}
- Revoke: {{revokeUrl}}
Required params: {{requiredParams}}
PKCE: {{pkce}}
{{#if scopes}}

## Scopes
Request only: {{scopes}} (separator: {{scopeSeparator}})
Do not add scopes beyond these; {{reviewScopesNote}}
{{/if}}

## Redirect URI
Use {{redirectUri}}. Rules: {{redirectRules}}
Localhost redirect URIs: {{localhost}}.
{{#if localhostWarning}}
WARNING: {{localhostWarning}}
{{/if}}

## Tokens
{{tokenBehavior}}
Store tokens server-side, never in localStorage or logs.

## Environment
Create .env.example with: {{envVars}}. Never commit real values.

{{#if codeSteps}}
## Code steps from the guide
{{codeSteps}}

{{/if}}
## Build
1. Route that redirects to the authorize URL with a random `state` (and PKCE verifier if supported).
2. Callback route that validates `state`, exchanges the code, and stores tokens.
3. Refresh logic: {{refreshNote}}.
4. One test API call: {{testCall}}.
5. Clear error handling for: {{commonErrors}}.
Use the official SDK if it fits: {{sdk}}.
{{#if gotchas}}

## Gotchas
{{gotchas}}
{{/if}}

## Rules
- I'm reviewing your changes as you go: work in small steps and say what each change does.
- If I edit a file while you work, keep my edits and build on them.
- Anything marked "unknown" above: ask me, don't guess.
- Cite the source link in a code comment for each endpoint.
- When done, give me a checklist to test the flow on localhost.
{{#if sources}}

Sources: {{sources}}
If something fails, check these pages first.
{{/if}}
{{#if checkedAt}}
Researched {{checkedAt}}.
{{/if}}
