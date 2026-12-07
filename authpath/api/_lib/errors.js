import Anthropic from "@anthropic-ai/sdk";
import { UpstreamError } from "./http.js";

export function missingKeys() {
  return ["ANTHROPIC_API_KEY", "EXA_API_KEY"].filter((k) => !process.env[k]).join(" and ");
}

/** Turn any failure into a message a developer can act on. Details stay in the server log. */
export function friendly(err) {
  if (err instanceof Anthropic.AuthenticationError) return "The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.";
  if (err instanceof Anthropic.RateLimitError) return "Claude is rate-limiting requests right now. Wait a minute and try again.";
  if (err instanceof Anthropic.APIConnectionTimeoutError) return "Claude took too long to answer. Please try again.";
  if (err instanceof Anthropic.APIConnectionError) return "Could not reach Claude. Check the server's network and try again.";
  if (err instanceof Anthropic.APIError) return `Claude returned an error (${err.status ?? "?"}). Please try again.`;
  if (err instanceof UpstreamError) {
    if (err.status === 401 || err.status === 403) return `${err.service} rejected the API key. Check its key in the environment.`;
    if (err.status === 402) return `${err.service} is out of credits.`;
    return `${err.service} failed (${err.message.replace(/^[^:]+:\s*/, "").slice(0, 160)}). Please try again.`;
  }
  return err?.message && err.message.length < 300 ? err.message : "Something went wrong. Please try again.";
}
