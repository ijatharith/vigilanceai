import os

from vigil.llm.credentials import CredentialStore


def test_provider_keys_fall_back_to_environment(monkeypatch):
    monkeypatch.setenv("VIGIL_DEEPSEEK_API_KEY", "environment-secret")
    credentials = CredentialStore()
    assert credentials.get("deepseek") == "environment-secret"
    assert credentials.configured("deepseek") is True


def test_missing_provider_key_is_reported_without_storage(monkeypatch):
    for name in ("VIGIL_DEEPSEEK_API_KEY", "DEEPSEEK_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    credentials = CredentialStore()
    assert credentials.get("deepseek") is None
    assert credentials.configured("deepseek") is False


def test_ui_managed_provider_key_is_persistent_and_write_only(tmp_path, monkeypatch):
    monkeypatch.setenv("VIGIL_DEEPSEEK_API_KEY", "environment-secret")
    path = tmp_path / "provider-credentials.json"
    CredentialStore(path).set("deepseek", "ui-managed-secret")
    assert CredentialStore(path).get("deepseek") == "ui-managed-secret"
    if os.name != "nt":
        assert path.stat().st_mode & 0o777 == 0o600
    CredentialStore(path).remove("deepseek")
    assert CredentialStore(path).get("deepseek") == "environment-secret"
