from __future__ import annotations

import httpx


class WazuhManagerClient:
    def __init__(self, base_url: str, token: str | None = None, *, username: str | None = None, password: str | None = None, verify: bool | str = True, transport: httpx.AsyncBaseTransport | None = None) -> None:
        if not base_url.lower().startswith("https://"):
            raise ValueError("Wazuh Manager URL must use HTTPS")
        if verify is False:
            raise ValueError("TLS verification cannot be disabled")
        self.base_url = base_url.rstrip("/")
        if not token and not (username and password):
            raise ValueError("Wazuh Manager requires a token or username and password")
        self.token = token
        self.username = username
        self.password = password
        self.verify = verify
        self.transport = transport

    async def get_agent(self, agent_id: str) -> dict:
        token = self.token
        async with httpx.AsyncClient(verify=self.verify, timeout=10, transport=self.transport, follow_redirects=False) as client:
            if not token:
                auth = await client.post(f"{self.base_url}/security/user/authenticate", params={"raw": "true"}, auth=(self.username or "", self.password or ""))
                auth.raise_for_status()
                token = auth.text.strip().strip('"')
                if not token:
                    raise RuntimeError("Wazuh Manager returned an empty authentication token")
            client.headers["Authorization"] = f"Bearer {token}"
            response = await client.get(f"{self.base_url}/agents", params={"agents_list": agent_id, "limit": 1})
            response.raise_for_status()
            return response.json()

