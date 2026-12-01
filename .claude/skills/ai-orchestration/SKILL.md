---
name: ai-orchestration
description: "Multi-model AI: AI Gateway, Claude API, Qwen API and local Qwen adapters, routing, tool calls, tokens, cost, retries, fallback. Use when connecting or choosing AI models."
---

# AI orchestration

No AI code exists in the product. This is the design to follow when it is built.

## Decisions to respect

- Recorded owner decision (2026-11-29): self-hosted open-source Qwen. A later owner instruction
  asks for a gateway that can also use a Qwen API and the Claude API. Confirm the current decision
  in `repo:DEVELOPMENT_HANDOFF.md` before enabling any provider.
- Users are mainly in Iran, which is not on Anthropic's supported regions list. Check current
  terms before enabling Claude for any user or deployment; server location alone does not settle it.
- No real API key, paid service or model change without owner approval and an evaluation.

## Rules

- The core depends on a provider interface, never on one vendor SDK.
- Model id, endpoint and settings come from configuration. Keys come from environment variables or
  secret management; never in code, Git, logs or skills.
- Verify each provider's real features (tools, structured output, streaming, context size,
  usage fields) from current documentation and a test. "OpenAI compatible" is proven per feature.
- Any Qwen API host is allowed; do not tie the adapter to one company.
- Model output is data: validate its schema and verify engineering values with deterministic code.
  Sensitive operations need that independent validation and human approval.
- Fallback is explicit, logged and only to a provider allowed for that data and user.

Check configuration: `scripts/check_provider_config.py assets/providers.example.json`.

Read as needed: [gateway design](references/gateway-architecture.md),
[providers and evaluation](references/providers.md).

Script and file paths without `repo:` are relative to this skill's folder.
