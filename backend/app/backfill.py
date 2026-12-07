"""Add the setup diagram ("setup_flow") to guides saved before it existed, without researching again.

One small Kimi call per guide, made from the guide's own steps, OAuth details and marketplace info.
No Exa or Firecrawl. The diagram is written into the saved guide in place (same id, same share link).

    uv run python -m app.backfill              # latest guide per product, only those without a diagram
    uv run python -m app.backfill --dry-run    # show what would change, save nothing
    uv run python -m app.backfill --all        # every saved guide, not just the latest per product
    uv run python -m app.backfill --force      # redo guides that already have a diagram
    uv run python -m app.backfill --limit 3    # try a few first
"""

import argparse
import asyncio
import json
import logging
import os

os.environ.setdefault("PYDANTIC_AI_NO_BANNER", "1")

from pydantic_ai import Agent, ModelRetry, PromptedOutput, RunContext
from pydantic_ai.models.openai import OpenAIChatModelSettings
from sqlalchemy import select

from . import db
from .agents import model
from .schemas import SetupFlow

log = logging.getLogger("backfill")

flow_agent = Agent(
    # JSON as text, like the research agent: Kimi handles it better than a tool call.
    output_type=PromptedOutput(SetupFlow),
    name="setup_flow",
    deps_type=int,  # how many steps the guide has
    retries=2,
    defer_model_check=True,
    instructions="""\
You draw the SETUP journey for one provider's OAuth app as a small diagram, from a finished guide you are given.
Not the runtime sign-in: where the developer goes and what moves between places, in order.

- Actors (2-5): you (the developer), the provider's developer console, your app (the codebase), any broker
  dashboard, the review or marketplace (only if the guide has review steps or a marketplace), and your users once live.
- Links (3-7) are hand-offs in order, e.g. you -> console "Create the integration", console -> your app
  "Copy credentials" with chip "Client ID + secret", your app -> review "Submit for review".
- "kind": a platform that holds OAuth apps for you (Composio, Nango, Merge, Paragon) is "broker"; an app installed
  into a workspace or org (GitHub App, Slack app) is "app_install"; a public client with PKCE and no secret is "pkce".
- "steps" on actors and links are the guide's step numbers done there; every step appears on at least one actor
  or link. Use only step numbers that exist.
- Chips use the guide's own words. "domain" is a domain that appears in the guide (for the logo), or ''.
- Use only what the guide says. Facts, not paragraphs: labels within their word limits.""",
)


@flow_agent.output_validator
def check_flow(ctx: RunContext[int], out: SetupFlow) -> SetupFlow:
    ids = {a.id for a in out.actors}
    bad = [f"{l.from_actor}->{l.to_actor}" for l in out.links if l.from_actor not in ids or l.to_actor not in ids]
    if len(out.actors) < 2 or not out.links:
        raise ModelRetry("Give 2-5 actors and 3-7 links.")
    if bad:
        raise ModelRetry(f"These links name actors that don't exist: {', '.join(bad)}. Use only these ids: {', '.join(sorted(ids))}.")
    max_step = ctx.deps
    for x in [*out.actors, *out.links]:
        x.steps = sorted({n for n in x.steps if 1 <= n <= max_step})
    return out


def brief(guide: dict) -> str:
    """The parts of a saved guide the diagram is drawn from."""
    o = guide.get("oauth") or {}
    m = guide.get("marketplace") or {}
    steps = [
        {k: s.get(k) for k in ("title", "where", "console_url") if s.get(k)} | {"n": i}
        for i, s in enumerate(guide.get("steps") or [], 1)
        if isinstance(s, dict)
    ]
    return json.dumps(
        {
            "product": guide.get("product"),
            "oauth": {k: o.get(k) for k in ("app_type_name", "grant_types", "pkce", "auth_url")},
            "marketplace": {k: m.get(k) for k in ("exists", "name", "url", "review_required")},
            "process": guide.get("process"),
            "steps": steps,
        },
        ensure_ascii=False,
    )


async def run(args: argparse.Namespace) -> None:
    if not await db.init():
        raise SystemExit("No database: set DATABASE_URL in backend/.env")
    async with db.Session() as s:
        q = select(db.GuideRow).order_by(db.GuideRow.created_at.desc())
        rows = list(await s.scalars(q))
    if not args.all:  # newest per product: the one the app opens
        seen: set[int] = set()
        rows = [r for r in rows if not (r.provider_id in seen or seen.add(r.provider_id))]
    if not args.force:
        rows = [r for r in rows if not ((r.guide or {}).get("setup_flow") or {}).get("actors")]
    if args.limit:
        rows = rows[: args.limit]
    print(f"{len(rows)} guide(s) to update{' (dry run)' if args.dry_run else ''}")

    settings = OpenAIChatModelSettings(openai_reasoning_effort="low", max_tokens=12000)  # reasoning counts against it  # type: ignore[typeddict-item]
    sem = asyncio.Semaphore(4)
    done = failed = 0

    async def one(row: db.GuideRow) -> None:
        nonlocal done, failed
        name = ((row.guide or {}).get("product") or {}).get("name", "?")
        n_steps = len((row.guide or {}).get("steps") or [])
        async with sem:
            try:
                res = await flow_agent.run(brief(row.guide), model=model(), model_settings=settings, deps=n_steps)
            except Exception as e:  # noqa: BLE001
                failed += 1
                print(f"  x {name} ({row.id}): {e}")
                return
        flow = res.output.model_dump()
        path = " -> ".join(a["label"] for a in flow["actors"])
        if args.dry_run:
            print(f"  - {name}: {flow['kind']} | {path}")
            done += 1
            return
        async with db.Session() as s:
            fresh = await s.get(db.GuideRow, row.id)
            if fresh is None:
                return
            fresh.guide = {**fresh.guide, "setup_flow": flow}  # a new dict, so SQLAlchemy saves the JSONB
            await s.commit()
        done += 1
        print(f"  ok {name}: {flow['kind']} | {path}")

    await asyncio.gather(*(one(r) for r in rows))
    print(f"Done: {done} {'drawn (nothing saved)' if args.dry_run else 'updated'}, {failed} failed")
    await db.close()


def main() -> None:
    logging.basicConfig(level=logging.WARNING)
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--all", action="store_true", help="every saved guide, not just the latest per product")
    p.add_argument("--force", action="store_true", help="redo guides that already have a diagram")
    p.add_argument("--dry-run", action="store_true", help="show the diagrams, save nothing")
    p.add_argument("--limit", type=int, default=0, help="at most this many guides")
    asyncio.run(run(p.parse_args()))


if __name__ == "__main__":
    main()
