import os
from pathlib import Path
from dotenv import load_dotenv

# Ensure .env from backend directory is loaded
backend_dir = Path(__file__).resolve().parent.parent.parent
load_dotenv(dotenv_path=backend_dir / ".env")
load_dotenv()


def _csv(name: str, default: str) -> list[str]:
    raw = (os.getenv(name) or "").strip() or default
    return [item.strip() for item in raw.split(",") if item.strip()]


class Settings:
    # Wazuh Manager API
    WAZUH_API_URL: str = os.getenv("WAZUH_API_URL", "")
    WAZUH_HOST: str = os.getenv("WAZUH_HOST", "")
    WAZUH_PORT: str = os.getenv("WAZUH_PORT", "55000")

    WAZUH_USERNAME: str = (
        os.getenv("WAZUH_API_USERNAME")
        or os.getenv("WAZUH_USERNAME")
        or ""
    )
    WAZUH_PASSWORD: str = (
        os.getenv("WAZUH_API_PASSWORD")
        or os.getenv("WAZUH_PASSWORD")
        or ""
    )

    # Self-signed certificate in Wazuh lab/VM requires verify=False unless custom CA is configured
    WAZUH_VERIFY_SSL: bool = (
        os.getenv("WAZUH_VERIFY_SSL", "false").lower() in ("true", "1", "yes")
    )

    # Wazuh Indexer (OpenSearch / Elasticsearch)
    WAZUH_INDEXER_URL: str = os.getenv("WAZUH_INDEXER_URL", "https://127.0.0.1:9200")
    WAZUH_INDEXER_USERNAME: str = os.getenv("WAZUH_INDEXER_USERNAME", "admin")
    WAZUH_INDEXER_PASSWORD: str = os.getenv("WAZUH_INDEXER_PASSWORD", "")
    WAZUH_INDEXER_VERIFY_SSL: bool = (
        os.getenv("WAZUH_INDEXER_VERIFY_SSL", "false").lower() in ("true", "1", "yes")
    )

    # VIGIL agents service (agents/vigil-agents), run separately with `vigil serve`.
    # Default port 8100 so it does not clash with this backend on 8000.
    VIGIL_AGENTS_URL: str = os.getenv("VIGIL_AGENTS_URL", "http://127.0.0.1:8100")
    VIGIL_AGENTS_TOKEN: str = os.getenv("VIGIL_AGENTS_TOKEN", "")

    # n8n is a response executor only. The backend remains the policy,
    # approval, idempotency and audit authority.
    N8N_WEBHOOK_URL: str = os.getenv("N8N_WEBHOOK_URL", "")
    N8N_WEBHOOK_TOKEN: str = os.getenv("N8N_WEBHOOK_TOKEN", "")
    N8N_CALLBACK_TOKEN: str = os.getenv("N8N_CALLBACK_TOKEN", "")
    N8N_DRY_RUN: bool = os.getenv("N8N_DRY_RUN", "true").lower() in (
        "true",
        "1",
        "yes",
    )

    # Live response policy. Shared with n8n, which re-checks the same lists.
    SOAR_ALLOWED_AGENTS: list[str] = _csv("SOAR_ALLOWED_AGENTS", "")
    SOAR_PROTECTED_IPS: list[str] = _csv("SOAR_PROTECTED_IPS", "192.168.0.0/24,100.64.0.0/10")
    SOAR_PROTECTED_USERS: list[str] = _csv("SOAR_PROTECTED_USERS", "root,izzat,majdi,administrator,wazuh,ossec,docker")

    @property
    def wazuh_url(self) -> str:
        if self.WAZUH_API_URL:
            return self.WAZUH_API_URL.rstrip("/")
        if self.WAZUH_HOST:
            return f"https://{self.WAZUH_HOST}:{self.WAZUH_PORT}".rstrip("/")
        return ""


settings = Settings()

# Module-level exports for direct imports
WAZUH_API_URL = settings.wazuh_url
WAZUH_API_USERNAME = settings.WAZUH_USERNAME
WAZUH_API_PASSWORD = settings.WAZUH_PASSWORD
WAZUH_VERIFY_SSL = settings.WAZUH_VERIFY_SSL

WAZUH_INDEXER_URL = settings.WAZUH_INDEXER_URL
WAZUH_INDEXER_USERNAME = settings.WAZUH_INDEXER_USERNAME
WAZUH_INDEXER_PASSWORD = settings.WAZUH_INDEXER_PASSWORD
WAZUH_INDEXER_VERIFY_SSL = settings.WAZUH_INDEXER_VERIFY_SSL

