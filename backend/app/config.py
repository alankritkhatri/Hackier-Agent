"""Settings, read from the environment or backend/.env. API keys never leave the server."""

from functools import lru_cache
from pathlib import Path

from pydantic import AliasChoices, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    # Exa: all searching (finds the pages).
    exa_api_key: str = ""
    exa_base_url: str = "https://api.exa.ai"

    # Firecrawl: reads the pages Exa returned little text for (and lists docs sites).
    firecrawl_api_key: str = ""
    firecrawl_base_url: str = "https://api.firecrawl.dev"
    firecrawl_concurrency: int = 8  # pages read at once

    # Page text budget. The old EXA_PAGE_CHARS / EXA_TOTAL_CHARS names still work.
    page_chars: int = Field(6000, validation_alias=AliasChoices("page_chars", "exa_page_chars"))  # text kept per page
    total_chars: int = Field(90000, validation_alias=AliasChoices("total_chars", "exa_total_chars"))  # per guide

    # Kimi: the model behind the agents.
    kimi_api_key: str = ""
    kimi_base_url: str = "https://api.moonshot.ai/v1"
    kimi_model: str = "kimi-k3"
    kimi_reasoning_effort: str = "medium"  # low | medium | high | max, used when writing the guide
    kimi_max_tokens: int = 32000  # output cap when writing the guide; reasoning counts against it
    kimi_rpm: int = 3  # requests per minute for your tier
    kimi_concurrency: int = 1  # requests in flight at once for your tier

    # Agent budget: extra searches the research agent may run on top of the fixed plan.
    max_followup_searches: int = 1

    # Postgres, normally Supabase: dashboard → Connect → Session pooler URI.
    # Any Postgres URL works. Empty means guides are not saved.
    database_url: str = ""
    # A saved guide younger than this is served instead of researching again.
    cache_days: int = 7

    cors_origins: list[str] = ["http://localhost:5173"]

    @field_validator("cors_origins")
    @classmethod
    def bare_origins(cls, v: list[str]) -> list[str]:
        """A browser's Origin has no trailing slash: "https://site.dev/" would never match, so it is trimmed."""
        return [o.strip().rstrip("/") for o in v if o.strip()]

    @property
    def has_keys(self) -> bool:
        return bool(self.exa_api_key and self.firecrawl_api_key and self.kimi_api_key)

    @property
    def missing_key_names(self) -> list[str]:
        """Names of the required keys that are not set. Names only: never the values."""
        return [k for k, v in (
            ("EXA_API_KEY", self.exa_api_key),
            ("FIRECRAWL_API_KEY", self.firecrawl_api_key),
            ("KIMI_API_KEY", self.kimi_api_key),
        ) if not v]

    @property
    def missing_keys(self) -> str:
        return " and ".join(self.missing_key_names)


@lru_cache
def get_settings() -> Settings:
    return Settings()
