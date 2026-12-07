You are setting up a {{provider}} OAuth app in {{provider}}'s developer console, working in my browser.{{agentNote}}
The code side is a separate job: do not write or change any code.

## Goal
Create and configure the app so my code can use OAuth, then stop. At the end I need: the app created, the redirect URI registered, the permissions chosen, and where to find the client ID and secret.

## What I've decided
- App name: {{appName}}
- App type: {{appType}}
- Redirect URI to register: {{redirectUri}} (rules: {{redirectRules}})
- Localhost redirect URIs: {{localhost}}.
{{#if localhostWarning}}- WARNING: {{localhostWarning}}
{{/if}}{{#if scopes}}- Permissions / scopes to select: {{scopes}}. Select nothing else; {{reviewScopesNote}}
{{/if}}{{#if consoleUrl}}- Start here: {{consoleUrl}}
{{/if}}

## Stop and ask me before you
- accept terms, sign legal agreements or enter company or legal details
- enter payment details or anything that costs money
- verify my identity, enter a 2FA code or change account security
- pick an option the steps below mark as "can't change later" if the value isn't given above
- press any final "Submit for review", "Publish" or "Make public" button
- do anything not covered by the steps below

## I'm watching, and may take over
- I'm monitoring this session. Say what you're about to do before each step, so I can stop you.
- I may take over the browser to change a setting myself. When I hand back: re-read the current page and settings,
  keep my changes (don't undo them), and continue from the next unfinished step.

## Never
- paste, type or repeat the client secret in this chat, a note or a screenshot. Tell me where it is shown and I will copy it into my .env myself.
- invent a field value. If a value isn't given here, ask me.
- change settings of other apps in this account.

## Steps
{{consoleSteps}}
{{#if reviewSteps}}

## Review (prepare only, don't submit)
{{reviewSteps}}
{{/if}}
{{#if gotchas}}

## Watch out for
{{gotchas}}
{{/if}}

## When done, report back
- Each step above: done, skipped (why) or blocked (on what).
- The app's name and its ID or client ID (the ID is fine to share; the secret is not).
- The exact redirect URI(s) now registered.
- The permissions / scopes now selected.
- Where in the console the client secret is shown, so I can copy it into my .env.
- Anything you saw that differs from these steps (the console may have changed).
{{#if sources}}

Docs these steps come from: {{sources}}
{{/if}}
{{#if checkedAt}}
Researched {{checkedAt}}.
{{/if}}
