"""Download free open-source voice models (Kokoro-82M ONNX, Silero VAD ONNX, faster-whisper) for CPU execution."""

from __future__ import annotations

import argparse
import sys
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT_DIR / "backend" / "models"

FILES = {
    "kokoro-v1.0.onnx": "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/kokoro-v1.0.onnx",
    "voices-v1.0.bin": "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/voices-v1.0.bin",
    "silero_vad.onnx": "https://github.com/snakers4/silero-vad/raw/master/src/silero_vad/data/silero_vad.onnx",
}


def download_file(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 0:
        print(f"[skip] {dest.name} already exists ({dest.stat().st_size // (1024 * 1024)} MB)")
        return

    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    print(f"[download] {dest.name} <- {url}")

    def _progress(block_num: int, block_size: int, total_size: int) -> None:
        if total_size <= 0:
            return
        downloaded = min(block_num * block_size, total_size)
        pct = downloaded * 100 // total_size
        sys.stdout.write(f"\r  {dest.name}: {pct}% ({downloaded // (1024 * 1024)}/{total_size // (1024 * 1024)} MB)")
        sys.stdout.flush()

    req = urllib.request.Request(url, headers={"User-Agent": "TeamAIs-Setup/1.0"})
    with urllib.request.urlopen(req, timeout=120) as resp, open(tmp, "wb") as out:
        total = int(resp.headers.get("Content-Length") or 0)
        chunk_size = 1024 * 256
        downloaded = 0
        while True:
            chunk = resp.read(chunk_size)
            if not chunk:
                break
            out.write(chunk)
            downloaded += len(chunk)
            _progress(1, downloaded, total)
    print()
    tmp.replace(dest)
    print(f"[done] {dest.name}")


def setup_whisper(model_size: str) -> None:
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        print("[warn] faster-whisper not installed in active Python; skipping Whisper prefetch.")
        return

    print(f"[whisper] Ensuring faster-whisper '{model_size}' (CPU int8) is cached...")
    WhisperModel(model_size, device="cpu", compute_type="int8")
    print(f"[done] Whisper '{model_size}' ready.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Download open-source voice models for Team AIs.")
    parser.add_argument("--whisper-model", default="tiny.en", help="faster-whisper English model size (default: tiny.en)")
    parser.add_argument("--skip-whisper", action="store_true", help="Skip downloading the faster-whisper model")
    args = parser.parse_args()

    for filename, url in FILES.items():
        download_file(url, MODELS_DIR / filename)

    if not args.skip_whisper:
        setup_whisper(args.whisper_model)


if __name__ == "__main__":
    main()
