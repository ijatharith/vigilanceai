# Vigilance Dashboard

React 19, TypeScript, Vite and Tailwind dashboard for the Vigilance backend. The browser calls only `/api/v1`; it never receives Wazuh, PostgreSQL, n8n or model-provider credentials.

The production image is built by the root Docker Compose project and served by an unprivileged Nginx container at `http://localhost:8080`.

Main workflows:

- Overview: plain-language security posture and latest AI briefing
- Alerts: sync, search and investigate Wazuh alerts
- Incidents: human case lifecycle separated from technical AI job state
- AI Analyst: submit alerts and follow bounded agent activity
- Response automation: create, approve and audit n8n requests
- Endpoints: Wazuh agent health
- Settings: integration health and per-agent cloud model selection

Local build:

```powershell
npm ci
npm run build
```
