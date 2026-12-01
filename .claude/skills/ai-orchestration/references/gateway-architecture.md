# Gateway design (proposed, not implemented)

```
API route -> AI Gateway -> policy and router -> adapter -> Claude | Qwen API | local Qwen | future
                 |
                 +-> usage log, budget, validation of output
```

Start as a backend module (`app/modules/ai_gateway`); split into a service only when load or
isolation requires it.

## Adapter contract

`complete(request) -> result`, `capabilities()`, `health()`. The request holds task type,
messages, tool schemas, output schema, limits and user/project ids. The result holds content or
tool calls, finish reason, token usage (or "unknown"), latency and provider/model ids. Adapters
translate vendor errors into: `auth`, `rate_limited`, `timeout`, `unavailable`, `invalid_request`,
`content_refused`, `invalid_output`.

## Routing

1. Filter: enabled, policy and region allowed, has required verified capabilities, context fits,
   budget remains.
2. Order by the configured list for the task type.
3. An administrator may pin a provider; filtering still applies.

## Reliability

- Timeouts on every call. Retry only `rate_limited`, `timeout`, `unavailable`, with backoff,
  jitter, a small cap and a total deadline; honour retry-after.
- Do not retry non-idempotent tool actions. Circuit-break a failing provider.
- If none is available, return a clear error; manual work must keep working.

## Tools and context

Allow-listed tools with schemas; arguments validated; tools act with the user's permissions; model
writes go through the same validated commands as the UI. Send only needed model parts, trim by
token budget, and treat file and drawing text as untrusted (prompt injection).

## Usage log

Time, user, project, task, provider, model, tokens in/out, price version, estimated cost, latency,
attempts, outcome. No keys; define retention and redaction for prompts.
