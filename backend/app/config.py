"""Application configuration for Team AIs backend (CPU-optimized open-source defaults)."""

from __future__ import annotations

from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    app_name: str = "Team AIs Open Studio"
    host: str = "127.0.0.1"
    port: int = 8000

    data_dir: Path = BACKEND_DIR / "data"
    models_dir: Path = BACKEND_DIR / "models"

    kokoro_model_path: Path = BACKEND_DIR / "models" / "kokoro-v1.0.onnx"
    kokoro_voices_path: Path = BACKEND_DIR / "models" / "voices-v1.0.bin"
    silero_vad_path: Path = BACKEND_DIR / "models" / "silero_vad.onnx"

    whisper_model_size: str = "tiny.en"
    whisper_compute_type: str = "int8"

    cors_origins: list[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]

    model_config = SettingsConfigDict(
        env_prefix="TEAM_AIS_",
        env_file=str(BACKEND_DIR / ".env"),
        extra="ignore",
    )

    @property
    def database_url(self) -> str:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        db_path = self.data_dir / "team_ais.db"
        return f"sqlite+aiosqlite:///{db_path.as_posix()}"


settings = Settings()
