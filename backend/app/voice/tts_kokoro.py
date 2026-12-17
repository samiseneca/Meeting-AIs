"""Open-source English TTS service backed by Kokoro-82M ONNX (CPU-friendly)."""

from __future__ import annotations

import asyncio
import io
import re
import threading
from typing import Any

import numpy as np
import soundfile as sf

from app.config import settings
from app.db.schemas import VoiceInfo


ENGLISH_VOICES: list[VoiceInfo] = [
    VoiceInfo(id="af_heart", name="Heart (US Female)", accent="American English", gender="Female"),
    VoiceInfo(id="af_bella", name="Bella (US Female)", accent="American English", gender="Female"),
    VoiceInfo(id="af_sarah", name="Sarah (US Female)", accent="American English", gender="Female"),
    VoiceInfo(id="af_nova", name="Nova (US Female)", accent="American English", gender="Female"),
    VoiceInfo(id="af_sky", name="Sky (US Female)", accent="American English", gender="Female"),
    VoiceInfo(id="af_nicole", name="Nicole (US Female)", accent="American English", gender="Female"),
    VoiceInfo(id="af_alloy", name="Alloy (US Female)", accent="American English", gender="Female"),
    VoiceInfo(id="af_aoede", name="Aoede (US Female)", accent="American English", gender="Female"),
    VoiceInfo(id="af_jessica", name="Jessica (US Female)", accent="American English", gender="Female"),
    VoiceInfo(id="af_kore", name="Kore (US Female)", accent="American English", gender="Female"),
    VoiceInfo(id="af_river", name="River (US Female)", accent="American English", gender="Female"),
    VoiceInfo(id="am_michael", name="Michael (US Male)", accent="American English", gender="Male"),
    VoiceInfo(id="am_adam", name="Adam (US Male)", accent="American English", gender="Male"),
    VoiceInfo(id="am_echo", name="Echo (US Male)", accent="American English", gender="Male"),
    VoiceInfo(id="am_eric", name="Eric (US Male)", accent="American English", gender="Male"),
    VoiceInfo(id="am_fenrir", name="Fenrir (US Male)", accent="American English", gender="Male"),
    VoiceInfo(id="am_liam", name="Liam (US Male)", accent="American English", gender="Male"),
    VoiceInfo(id="am_onyx", name="Onyx (US Male)", accent="American English", gender="Male"),
    VoiceInfo(id="am_puck", name="Puck (US Male)", accent="American English", gender="Male"),
    VoiceInfo(id="am_santa", name="Santa (US Male)", accent="American English", gender="Male"),
    VoiceInfo(id="bf_emma", name="Emma (UK Female)", accent="British English", gender="Female"),
    VoiceInfo(id="bf_alice", name="Alice (UK Female)", accent="British English", gender="Female"),
    VoiceInfo(id="bf_isabella", name="Isabella (UK Female)", accent="British English", gender="Female"),
    VoiceInfo(id="bf_lily", name="Lily (UK Female)", accent="British English", gender="Female"),
    VoiceInfo(id="bm_george", name="George (UK Male)", accent="British English", gender="Male"),
    VoiceInfo(id="bm_daniel", name="Daniel (UK Male)", accent="British English", gender="Male"),
    VoiceInfo(id="bm_fable", name="Fable (UK Male)", accent="British English", gender="Male"),
    VoiceInfo(id="bm_lewis", name="Lewis (UK Male)", accent="British English", gender="Male"),
]

VOICE_IDS = {v.id for v in ENGLISH_VOICES}


class KokoroTTSService:
    """Thread-safe lazy loader and synthesizer for Kokoro-82M ONNX."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._kokoro: Any = None

    def is_ready(self) -> bool:
        return settings.kokoro_model_path.exists() and settings.kokoro_voices_path.exists()

    def _get_engine(self) -> Any:
        if self._kokoro is not None:
            return self._kokoro

        with self._lock:
            if self._kokoro is not None:
                return self._kokoro

            if not self.is_ready():
                raise FileNotFoundError(
                    "Kokoro ONNX model files are missing. Run `python scripts/setup_models.py` first."
                )

            from kokoro_onnx import Kokoro

            self._kokoro = Kokoro(
                str(settings.kokoro_model_path),
                str(settings.kokoro_voices_path),
            )
            return self._kokoro

    def _synthesize_sync(self, text: str, voice_id: str, speed: float) -> tuple[bytes, float]:
        clean = clean_text_for_speech(text)
        if not clean:
            return b"", 0.0

        kokoro = self._get_engine()
        safe_voice = voice_id if voice_id in VOICE_IDS else "af_heart"
        lang = "en-gb" if safe_voice.startswith(("bf_", "bm_")) else "en-us"

        samples, sample_rate = kokoro.create(
            clean,
            voice=safe_voice,
            speed=max(0.5, min(2.0, speed)),
            lang=lang,
        )
        samples_arr = np.asarray(samples, dtype=np.float32)
        duration = float(len(samples_arr) / sample_rate) if sample_rate else 0.0

        buf = io.BytesIO()
        sf.write(buf, samples_arr, sample_rate, format="WAV", subtype="PCM_16")
        return buf.getvalue(), duration

    async def synthesize_wav(self, text: str, voice_id: str = "af_heart", speed: float = 1.0) -> tuple[bytes, float]:
        return await asyncio.to_thread(self._synthesize_sync, text, voice_id, speed)


def clean_text_for_speech(text: str) -> str:
    """Strip markdown symbols and stage tags so Kokoro reads clean English prose."""
    cleaned = re.sub(r"```[\s\S]*?```", " ", text)
    cleaned = re.sub(r"\[STAGE\][\s\S]*?\[/STAGE\]", " ", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"[*_`#>]+", "", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def split_sentences(text: str) -> list[str]:
    """Split text into short sentences for low-latency streaming synthesis."""
    cleaned = clean_text_for_speech(text)
    if not cleaned:
        return []
    parts = re.split(r"(?<=[.!?])\s+", cleaned)
    return [p.strip() for p in parts if p.strip()]


tts_service = KokoroTTSService()
