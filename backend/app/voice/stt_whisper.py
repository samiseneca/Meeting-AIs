"""Open-source English STT and VAD service backed by faster-whisper and Silero VAD ONNX."""

from __future__ import annotations

import asyncio
import io
import threading
import wave
from typing import Any

import numpy as np

from app.config import settings


class WhisperSTTService:
    """CPU-optimized English speech-to-text and voice activity detection."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._whisper: Any = None
        self._vad_session: Any = None

    def is_vad_ready(self) -> bool:
        return settings.silero_vad_path.exists()

    def _get_whisper(self) -> Any:
        if self._whisper is not None:
            return self._whisper
        with self._lock:
            if self._whisper is not None:
                return self._whisper
            from faster_whisper import WhisperModel

            self._whisper = WhisperModel(
                settings.whisper_model_size,
                device="cpu",
                compute_type=settings.whisper_compute_type,
            )
            return self._whisper

    def _get_vad(self) -> Any:
        if self._vad_session is not None:
            return self._vad_session
        if not self.is_vad_ready():
            return None
        with self._lock:
            if self._vad_session is not None:
                return self._vad_session
            import onnxruntime as ort

            self._vad_session = ort.InferenceSession(
                str(settings.silero_vad_path),
                providers=["CPUExecutionProvider"],
            )
            return self._vad_session

    def has_speech_sync(self, audio_float32: np.ndarray, sample_rate: int = 16000) -> bool:
        """Detect speech using Silero VAD ONNX when present, or RMS fallback."""
        if len(audio_float32) == 0:
            return False

        rms = float(np.sqrt(np.mean(np.square(audio_float32))))
        if rms < 0.006:
            return False

        session = self._get_vad()
        if session is None or sample_rate != 16000:
            return rms >= 0.015

        # Silero VAD v5 expects 512-sample chunks prepended with 64 context samples at 16 kHz.
        window = 512
        context_len = 64
        state = np.zeros((2, 1, 128), dtype=np.float32)
        context = np.zeros((1, context_len), dtype=np.float32)
        sr = np.array(16000, dtype=np.int64)
        max_prob = 0.0

        for start in range(0, len(audio_float32) - window + 1, window):
            chunk = audio_float32[start : start + window].reshape(1, window).astype(np.float32)
            inp = np.concatenate([context, chunk], axis=1)
            out, state = session.run(None, {"input": inp, "state": state, "sr": sr})
            context = chunk[:, -context_len:]
            prob = float(out[0][0])
            if prob > max_prob:
                max_prob = prob
                if max_prob >= 0.45:
                    return True
        return max_prob >= 0.45

    def _transcribe_wav_sync(self, wav_bytes: bytes) -> str:
        with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
            sample_rate = wf.getframerate()
            channels = wf.getnchannels()
            raw = wf.readframes(wf.getnframes())

        pcm = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
        if channels > 1:
            pcm = pcm.reshape(-1, channels).mean(axis=1)

        if sample_rate != 16000 and len(pcm) > 0:
            ratio = 16000 / sample_rate
            target_len = max(1, int(len(pcm) * ratio))
            x_old = np.linspace(0, 1, len(pcm), endpoint=False)
            x_new = np.linspace(0, 1, target_len, endpoint=False)
            pcm = np.interp(x_new, x_old, pcm).astype(np.float32)

        if not self.has_speech_sync(pcm, 16000):
            return ""

        model = self._get_whisper()
        segments, _ = model.transcribe(
            pcm,
            language="en",
            beam_size=1,
            vad_filter=True,
        )
        return " ".join(seg.text.strip() for seg in segments if seg.text.strip()).strip()

    async def transcribe_wav(self, wav_bytes: bytes) -> str:
        return await asyncio.to_thread(self._transcribe_wav_sync, wav_bytes)


stt_service = WhisperSTTService()
