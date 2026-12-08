from vigil.llm.credentials import CredentialStore


def test_provider_keys_are_environment_only(monkeypatch):
    monkeypatch.setenv("VIGIL_OPENAI_API_KEY", "environment-secret")
    credentials = CredentialStore()
    assert credentials.get("openai") == "environment-secret"
    assert credentials.configured("openai") is True


def test_missing_provider_key_is_reported_without_storage(monkeypatch):
    for name in ("VIGIL_OPENAI_API_KEY", "OPENAI_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    credentials = CredentialStore()
    assert credentials.get("openai") is None
    assert credentials.configured("openai") is False
