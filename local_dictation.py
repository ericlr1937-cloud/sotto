"""转写录音，优先使用 Handy 已安装的 Whisper 模型。"""

import argparse
from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
from shutil import which
import subprocess
import sys
import tempfile
import threading
import time
import wave

from workspace_config import APP_SUPPORT


HANDY_MODEL_FILES = {
    "turbo": ("Whisper Large V3 Turbo", "ggml-large-v3-turbo.bin"),
    "large": ("Whisper Large V3", "ggml-large-v3-q5_0.bin"),
    "medium": ("Whisper Medium", "whisper-medium-q4_1.bin"),
    "small": ("Whisper Small", "ggml-small.bin"),
    "breeze-asr": ("Breeze ASR", "breeze-asr-q5_k.bin"),
}
QWEN_MODEL = "Qwen3-ASR-0.6B-8bit"
OFFLINE_ENV = {**os.environ, "HF_HUB_OFFLINE": "1", "HF_HUB_DISABLE_TELEMETRY": "1"}
EMPTY_TRANSCRIPT = "这段录音未识别出文字。"
MAX_AUDIO_SECONDS = 7200


class AudioError(ValueError):
    pass


class ModelError(ValueError):
    pass


@dataclass(frozen=True)
class Model:
    id: str
    name: str
    source: str
    file: Path | None = None
    handy_active: bool = False

    def public(self):
        return {"id": self.id, "name": self.name, "source": self.source, "handyActive": self.handy_active}


def executable(name):
    return which(name, path=os.pathsep.join((os.environ.get("PATH", ""), "/opt/homebrew/bin", "/usr/local/bin")))


def run_local(command, timeout, env=None):
    return subprocess.run(command, env=env, capture_output=True, text=True, check=True, timeout=timeout)


class LocalDictation:
    def __init__(self):
        default_handy = Path.home() / "Library/Application Support/com.pais.handy"
        self.handy_dir = Path(os.environ.get("VOICE_HANDY_DIR", default_handy)).expanduser()
        default_qwen = APP_SUPPORT / "Speech Models"
        qwen_root = Path(os.environ.get("VOICE_MODELS_DIR", default_qwen)).expanduser()
        self.qwen_command = [qwen_root / "qwen-mlx/.venv/bin/python", qwen_root / "audio-reader/align_engine.py"]
        self.qwen_ready = False
        self.qwen_checked_at = float("-inf")
        self.check_lock = threading.Lock()
        self.inference_slot = threading.BoundedSemaphore(1)

    def _handy_settings(self):
        try:
            settings = json.loads((self.handy_dir / "settings_store.json").read_text(encoding="utf-8"))
            data = settings.get("settings", settings)
            return data if isinstance(data, dict) else {}
        except (OSError, ValueError, AttributeError):
            return {}

    def active_handy_id(self):
        model_id = self._handy_settings().get("selected_model")
        return model_id if isinstance(model_id, str) else ""

    def handy_shortcut(self):
        settings = self._handy_settings()
        bindings = settings.get("bindings")
        transcribe = bindings.get("transcribe") if isinstance(bindings, dict) else None
        shortcut = transcribe.get("current_binding") if isinstance(transcribe, dict) else None
        if not isinstance(shortcut, str) or not re.fullmatch(r"[A-Za-z0-9_+\- ]{1,64}", shortcut):
            return None
        return {"keys": shortcut, "pushToTalk": settings.get("push_to_talk") is True}

    def has_qwen(self):
        with self.check_lock:
            now = time.monotonic()
            if now - self.qwen_checked_at >= 30:
                try:
                    run = run_local([*self.qwen_command, "--check"], 8, OFFLINE_ENV)
                    self.qwen_ready = json.loads(run.stdout).get("available") is True
                except (OSError, subprocess.SubprocessError, ValueError, AttributeError):
                    self.qwen_ready = False
                self.qwen_checked_at = now
            return self.qwen_ready

    def models(self):
        active_id = self.active_handy_id()
        models = []
        if executable("whisper-cli") and executable("ffmpeg"):
            for model_id, (name, filename) in HANDY_MODEL_FILES.items():
                file = self.handy_dir / "models" / filename
                try:
                    if file.is_file() and file.stat().st_size > 0:
                        models.append(Model(f"handy:{model_id}", name, "handy", file, model_id == active_id))
                except OSError:
                    continue
        models.sort(key=lambda model: not model.handy_active)
        if self.has_qwen():
            models.append(Model("qwen", QWEN_MODEL, "qwen"))
        return models

    def transcribe(self, audio, models, selected="auto", language="zh"):
        primary = models[0] if selected == "auto" else next(model for model in models if model.id == selected)
        try:
            return self.run_model(audio, primary, language), primary, False
        except ModelError:
            fallback = next((model for model in models if model.source == "qwen"), None)
            if selected != "auto" or primary.source != "handy" or fallback is None:
                raise
            return self.run_model(audio, fallback, language), fallback, True

    def run_model(self, audio, model, language):
        with tempfile.TemporaryDirectory(prefix="mask-dictation-") as work:
            if model.source == "handy":
                return self.run_whisper(audio, model.file, Path(work), language)
            return self.run_qwen(audio, Path(work), language)

    @staticmethod
    def run_whisper(audio, model_file, work, language):
        ffmpeg, whisper = executable("ffmpeg"), executable("whisper-cli")
        if not ffmpeg or not whisper:
            raise ModelError("Handy 模型的本地推理环境不可用。")
        wav = work / "speech.wav"
        try:
            run_local([ffmpeg, "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe",
                       "-format_whitelist", "aac,aiff,caf,flac,matroska,webm,mov,mp3,ogg,wav",
                       "-i", audio, "-map", "0:a:0", "-vn", "-sn", "-dn", "-ar", "16000", "-ac", "1",
                       "-c:a", "pcm_s16le", "-t", str(MAX_AUDIO_SECONDS + 1), wav], 90)
            with wave.open(str(wav), "rb") as recording:
                duration = recording.getnframes() / recording.getframerate()
            if not .2 <= duration <= MAX_AUDIO_SECONDS:
                raise AudioError("录音时长需要在 0.2 秒到 2 小时之间。")
        except (subprocess.SubprocessError, OSError, EOFError, wave.Error) as error:
            raise AudioError("无法读取这段录音。") from error
        output = work / "result"
        try:
            run_local([whisper, "-m", model_file, "-f", wav, "-l", language,
                       "-oj", "-of", output, "-np", "-sns"], 600)
            result = json.loads(output.with_suffix(".json").read_text(encoding="utf-8"))
            pieces = [segment["text"].strip() for segment in result["transcription"]]
        except (subprocess.SubprocessError, OSError, ValueError, KeyError, TypeError, AttributeError) as error:
            raise ModelError("Handy 模型未能完成转写。") from error
        text = "\n".join(piece for piece in pieces if piece and not re.fullmatch(r"\[[^\[\]]+\]", piece)).strip()
        if not text:
            raise AudioError(EMPTY_TRANSCRIPT)
        return text

    def run_qwen(self, audio, work, language):
        result_file = work / "result.json"
        # The existing Qwen engine exposes a Mandarin mode and recognizes English mixed into speech.
        try:
            run_local([*self.qwen_command, "--mode", "transcribe", "--language", "zh" if language == "en" else language,
                       "--audio", audio, "--output", result_file], 600, OFFLINE_ENV)
            result = json.loads(result_file.read_text(encoding="utf-8"))
            text = "\n".join(cue["text"] for cue in result["cues"]).strip()
        except (subprocess.SubprocessError, OSError, ValueError, KeyError, TypeError) as error:
            raise ModelError("Qwen 本地模型未能完成转写。") from error
        if not text:
            raise AudioError(EMPTY_TRANSCRIPT)
        return text


def transcribe(audio_file: Path) -> str:
    audio_file = Path(audio_file).expanduser().resolve()
    if not audio_file.is_file():
        raise ValueError("找不到录音文件。")
    service = LocalDictation()
    models = service.models()
    if not models:
        raise ModelError("找不到已就绪的本地识别模型。")
    return service.transcribe(audio_file, models)[0]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("audio_file", type=Path, help="录音文件，例如 WAV")
    args = parser.parse_args()
    try:
        print(transcribe(args.audio_file))
    except (ValueError, OSError) as error:
        sys.exit(str(error))
