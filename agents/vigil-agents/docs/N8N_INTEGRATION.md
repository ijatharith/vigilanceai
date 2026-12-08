# n8n Boundary

The agents service does not integrate with n8n directly. This separation prevents model output from becoming an execution command.

The main Vigilance backend owns response policy, action allowlists, target validation, idempotency, human approval and audit. Only after approval does it call the n8n webhook. n8n returns completion to an authenticated backend callback.

The deployed workflow is in `infra/n8n/workflows/vigilance-response.json`. It is imported and activated by the root Docker Compose service. Dry-run mode is enabled by default and blocks live endpoint mutations.
