# Providers and evaluation

| Type | Check before use |
|---|---|
| `anthropic` | Region and usage terms, current model ids and limits from official docs, price |
| `qwen_api` | Which host, terms, data location, feature support, price |
| `qwen_local` | Model license, GPU memory, serving software, tool-call and structured-output support |
| `other` | The same as above |

## Configuration

See [the example](../assets/providers.example.json). `api_key_env` holds the variable **name**.
A capability counts only when `verified_on` has the date of a real test.

## Evaluation before enabling or changing a model

Fixed task set (Persian requirement extraction, tool calls, layout JSON), pass criteria checked by
code, failure rate, latency, token use, cost. Record results and get approval.
