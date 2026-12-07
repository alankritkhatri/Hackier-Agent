// Offline tests: no API keys or network needed. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validate, extractJson, describe } from "../api/_lib/schema.js";
import { movedTo } from "../api/_lib/sources.js";
import { finalize } from "../api/_lib/finalize.js";
import { research, Run, SYSTEM } from "../api/_lib/agent.js";
import { normUrl } from "../api/_lib/http.js";

const seed = (slug) => JSON.parse(readFileSync(new URL(`../guides/${slug}.json`, import.meta.url), "utf8"));

test("every hand-checked seed matches the schema", () => {
  for (const slug of ["notion", "gmail", "github"]) assert.deepEqual(validate(seed(slug)), [], slug);
});

test("schema reports precise problems", () => {
  const g = seed("github");
  g.difficulty.score = 7;
  g.steps[0].actor = "robot";
  g.scopes[0].source = "not a url";
  delete g.review;
  const errs = validate(g);
  assert.ok(errs.some((e) => e.startsWith("guide.difficulty.score")));
  assert.ok(errs.some((e) => e.includes('steps[0].actor') && e.includes("agent | human")));
  assert.ok(errs.some((e) => e.includes("scopes[0].source")));
  assert.ok(errs.some((e) => e.includes('missing field "review"')));
});

test("the prompt carries the whole schema", () => {
  for (const k of ["redirect_uri_rules", "pre_approval_limits", "provider_email_draft", "changes_last_12_months"]) assert.ok(SYSTEM.includes(`"${k}"`), k);
  assert.ok(describe().length > 1000);
});

test("extractJson tolerates fences and prose", () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('Here it is: {"a":{"b":2}} done'), { a: { b: 2 } });
  assert.throws(() => extractJson("no json here"));
});

test("movedTo ignores language redirects and login walls", () => {
  assert.equal(movedTo("https://developers.google.com/x/y", "https://developers.google.com/x/y?hl=bn"), null);
  assert.equal(movedTo("https://console.cloud.google.com/auth", "https://accounts.google.com/v3/signin/identifier?continue=x"), null);
  assert.equal(movedTo("https://github.com/settings/developers", "https://github.com/login?return_to=%2Fsettings"), null);
  assert.equal(movedTo("https://www.notion.so/my-integrations", "https://app.notion.com/developers/connections"), "https://app.notion.com/developers/connections");
  assert.equal(movedTo("https://a.com/docs/", "https://www.a.com/docs"), null);
});

test("finalize rewrites moved links, downgrades unread or broken sources, flags stale ones", async () => {
  const g = seed("notion");
  delete g.checks;
  const OLD = "https://www.notion.so/my-integrations";
  const NEW = "https://app.notion.com/developers/connections";
  const BROKEN = "https://developers.notion.com/gone";
  g.steps[0].sources = [OLD];
  g.steps[1].sources = [BROKEN];
  g.sources.push({ url: "https://developers.notion.com/old", title: "Old page", date: "2023-01-01", kind: "official" });
  g.prerequisites[0].sources = ["https://developers.notion.com/old"];

  // Every cited URL is "known", so nothing touches the network. The agent read all but one page.
  const pages = new Map();
  const cited = JSON.stringify(g).match(/https?:\/\/[^"]+/g);
  for (const u of cited) pages.set(normUrl(u), { url: u, final_url: u, status: 200, ok: true, read: true });
  pages.set(normUrl(OLD), { url: OLD, final_url: NEW, status: 200, ok: true, read: true });
  pages.set(normUrl(BROKEN), { url: BROKEN, final_url: BROKEN, status: 404, ok: false, read: false });
  const unread = "https://developers.notion.com/reference/request-limits";
  pages.set(normUrl(unread), { url: unread, final_url: unread, status: 200, ok: true, read: false });

  await finalize(g, { pages, today: new Date("2026-12-06") });
  assert.deepEqual(g.steps[0].sources, [NEW], "moved link rewritten");
  assert.equal(g.steps[1].confidence, "inferred", "claim with only a broken source is downgraded");
  assert.ok(g.checks.broken.includes(BROKEN));
  assert.ok(g.checks.stale.includes("https://developers.notion.com/old"));
  assert.equal(g.pre_approval_limits[1].confidence, "inferred", "a source the agent never read can't back an official claim");
  assert.equal(g.last_verified, "2026-12-06");
  assert.deepEqual(validate(g), []);
});

// A stand-in for the Anthropic client: replays scripted turns and records requests.
function fakeClient(turns) {
  const requests = [];
  return {
    requests,
    beta: {
      messages: {
        stream(params) {
          requests.push(structuredClone(params));
          const msg = turns.shift();
          const handlers = {};
          return {
            on(ev, fn) {
              handlers[ev] = fn;
              return this;
            },
            async finalMessage() {
              for (const b of msg.content) if (b.type === "text") handlers.text?.(b.text);
              return msg;
            },
          };
        },
      },
    },
  };
}

test("agent loop: runs tools, repairs invalid JSON once, returns a valid guide", async () => {
  const good = seed("github");
  delete good.checks;
  delete good.meta;
  const bad = { ...good, difficulty: { score: 9, reason: "x" } };
  const client = fakeClient([
    {
      stop_reason: "tool_use",
      content: [
        { type: "tool_use", id: "t1", name: "search_web", input: { query: "GitHub OAuth app", purpose: "official_docs" } },
        { type: "tool_use", id: "t2", name: "read_page", input: { url: "not-a-url", purpose: "official_docs" } },
      ],
    },
    { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(bad) }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "```json\n" + JSON.stringify(good) + "\n```" }] },
  ]);
  const events = [];
  const run = new Run((e, d) => events.push([e, d]), new AbortController().signal);
  run.search = async function ({ purpose }) {
    this.tick(purpose, "searches"); // as the real search does, minus the network
    return { content: "[1] GitHub Docs\nURL: https://docs.github.com" };
  };

  const { guide } = await research({ name: "GitHub", official_domain: "github.com" }, run, { client });
  assert.equal(guide.product, "GitHub");
  assert.equal(client.requests.length, 3, "tool turn, answer, one repair");

  const toolResults = client.requests[1].messages.at(-1).content;
  assert.equal(toolResults.length, 2, "both tool results go back in one message");
  assert.equal(toolResults[1].is_error, true, "invalid tool input is rejected, not run");
  assert.match(client.requests[2].messages.at(-1).content, /difficulty\.score/, "repair prompt names the problem");
  assert.equal(client.requests[0].model, "claude-sonnet-5-5");
  assert.deepEqual(client.requests[0].cache_control, { type: "ephemeral" });

  const ids = events.filter(([e]) => e === "progress").map(([, d]) => `${d.id}:${d.status}`);
  for (const want of ["auth_type:running", "official_docs:running", "write:running", "validate:done"]) assert.ok(ids.includes(want), want);
});

test("agent loop: fails clearly when the repair is still invalid", async () => {
  const client = fakeClient([
    { stop_reason: "end_turn", content: [{ type: "text", text: '{"product":"X"}' }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "still not right" }] },
  ]);
  const run = new Run(() => {}, new AbortController().signal);
  await assert.rejects(research({ name: "X" }, run, { client }), /failed validation after one repair/);
});
