# API Reference

Interactive OpenAPI is available at `/docs` while `agents-api` is running.

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | No | Process liveness |
| GET | `/ready` | No | Database and connector readiness |
| POST | `/api/v1/investigations` | Bearer | Create a case and durable job |
| GET | `/api/v1/investigations/{case_id}` | Bearer | Read job, case and agent-run state |
| GET | `/api/v1/investigations/{case_id}/report` | Bearer | Read the typed report |
| GET | `/api/v1/agents` | Bearer | Agent tools, skills and non-secret model assignments |
| GET | `/api/v1/providers` | Bearer | Provider names and configured flags |
| GET | `/api/v1/providers/{provider}/models` | Bearer | Live or cached provider model catalog |
| PUT | `/api/v1/agents/{agent}/model` | Bearer | Change one agent's provider and model |
| POST | `/api/v1/agents/{agent}/model/probe` | Bearer | Test structured tool-calling support |

Investigation requests are limited to 256 KiB. `X-Idempotency-Key` is bound to the normalized payload; reusing it with different data returns HTTP 409. Provider credentials are never returned by any endpoint.
