from __future__ import annotations

import os
from pathlib import Path
from pydantic import BaseModel, Field


def _local_data_dir() -> Path:
    return Path(os.getenv("VIGIL_DATA_DIR", Path.cwd() / ".vigil-data"))


def _local_config_dir() -> Path:
    return Path(os.getenv("VIGIL_CONFIG_DIR", _local_data_dir() / "config"))


class Settings(BaseModel):
    data_dir: Path = Field(default_factory=_local_data_dir)
    config_dir: Path = Field(default_factory=_local_config_dir)
    database_url: str = Field(
        default_factory=lambda: os.getenv(
            "VIGIL_DATABASE_URL",
            os.getenv("DATABASE_URL", "sqlite+pysqlite:///:memory:"),
        )
    )
    connector_mode: str = Field(default_factory=lambda: os.getenv("VIGIL_CONNECTOR_MODE", "mock"))
    cloud_egress_mode: str = Field(default_factory=lambda: os.getenv("VIGIL_CLOUD_EGRESS_MODE", "disabled").strip().lower())
    api_token: str | None = Field(default_factory=lambda: os.getenv("VIGIL_API_TOKEN"))
    max_tool_calls: int = 6
    max_rounds: int = 6
    max_tool_calls_per_round: int = 4
    max_context_chars: int = 32_000
    max_events: int = 100
    max_file_bytes: int = 5 * 1024 * 1024
    worker_lease_seconds: int = 120
    worker_max_attempts: int = 3
    fixture_dir: Path = Field(default_factory=lambda: Path(os.getenv("VIGIL_FIXTURE_DIR", Path(__file__).resolve().parents[2] / "fixtures")))
    analysis_dir: Path = Field(default_factory=lambda: Path(os.getenv("VIGIL_ANALYSIS_DIR", Path(__file__).resolve().parents[2] / "fixtures" / "safe_samples")))

    def prepare(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.config_dir.mkdir(parents=True, exist_ok=True)
        self.analysis_dir.mkdir(parents=True, exist_ok=True)


def get_settings() -> Settings:
    settings = Settings()
    settings.prepare()
    return settings

