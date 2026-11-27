"""Generate WebP images with the configured OpenAI account and keep the files on this Mac."""

from base64 import b64decode
from binascii import Error as Base64Error
import os
import re
import stat
from tempfile import NamedTemporaryFile
from threading import BoundedSemaphore
from uuid import uuid4

from openai_responses import OpenAIError
from workspace_config import APP_SUPPORT
from workspace_usage import token_counts


MODELS = {
    "gpt-image-2.6-flare": "GPT Image 2.6 Flare",
    "gpt-image-2.6-sunburst": "GPT Image 2.6 Sunburst",
    "gpt-image-2.5-flare": "GPT Image 2.5 Flare",
}
SIZES = ("1024x1024", "1536x1024", "1024x1536")
QUALITIES = ("low", "medium", "high")
IMAGE_DIR = APP_SUPPORT / "images"
MAX_PROMPT = 8_000
MAX_IMAGE_BYTES = 16 * 1024 * 1024
MAX_RESPONSE_BYTES = (MAX_IMAGE_BYTES + 2) // 3 * 4 + 4096
IMAGE_ID = re.compile(r"[0-9a-f]{32}")
IMAGE_SLOTS = BoundedSemaphore(1)


def image_model(request):
    model = request.get("model", next(iter(MODELS)))
    return model if isinstance(model, str) and model in MODELS else None


def _reference(image_id):
    return {"id": image_id, "url": f"/api/ai/images/{image_id}.webp"}


def _image_info(path):
    info = path.lstat()
    if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
            or info.st_mode & 0o077 or not 0 < info.st_size <= MAX_IMAGE_BYTES):
        return None
    return info


def _image_directory(*, create=False):
    if create:
        IMAGE_DIR.mkdir(parents=True, exist_ok=True, mode=0o700)
    info = IMAGE_DIR.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise OSError("invalid image directory permissions")
    return IMAGE_DIR


def _latest_image():
    try:
        directory = _image_directory()
    except FileNotFoundError:
        return None
    newest = None
    for path in directory.glob("*.webp"):
        if not IMAGE_ID.fullmatch(path.stem):
            continue
        try:
            info = _image_info(path)
        except FileNotFoundError:
            continue
        if info is not None:
            candidate = (info.st_mtime_ns, path.stem)
            if newest is None or candidate > newest:
                newest = candidate
    return _reference(newest[1]) if newest else None


def image_status(openai):
    try:
        latest = _latest_image()
    except OSError:
        raise OpenAIError("image_storage_unavailable", 503) from None
    return {"configured": openai.configured, "models": [
        {"id": model, "label": name} for model, name in MODELS.items()
    ], "latest": latest}


def _valid_webp(data):
    return (16 <= len(data) <= MAX_IMAGE_BYTES and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
            and int.from_bytes(data[4:8], "little") + 8 == len(data))


def read_image(image_id):
    if not IMAGE_ID.fullmatch(image_id):
        raise OpenAIError("image_not_found", 404)
    try:
        path = _image_directory() / f"{image_id}.webp"
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as image:
            info = os.fstat(image.fileno())
            if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                    or info.st_mode & 0o077 or not 0 < info.st_size <= MAX_IMAGE_BYTES):
                raise OpenAIError("image_not_found", 404)
            data = image.read(MAX_IMAGE_BYTES + 1)
        if not _valid_webp(data):
            raise OpenAIError("invalid_model_output", 502)
        return data
    except FileNotFoundError:
        raise OpenAIError("image_not_found", 404) from None
    except OSError:
        raise OpenAIError("image_storage_unavailable", 503) from None


def generate_image(openai, request):
    prompt = request.get("prompt")
    if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > MAX_PROMPT:
        raise OpenAIError("image_invalid_prompt", 400)
    if request.get("cloudConsent") is not True:
        raise OpenAIError("image_cloud_consent_required", 400)
    model = image_model(request)
    size = request.get("size", "1024x1024")
    quality = request.get("quality", "medium")
    if model is None or size not in SIZES or quality not in QUALITIES:
        raise OpenAIError("image_invalid_options", 400)
    if not IMAGE_SLOTS.acquire(blocking=False):
        raise OpenAIError("image_busy", 409)
    try:
        return _generate_image(openai, prompt.strip(), model, size, quality)
    finally:
        IMAGE_SLOTS.release()


def _generate_image(openai, prompt, model, size, quality):
    try:
        directory = _image_directory(create=True)
        with NamedTemporaryFile(dir=directory, prefix=".image-") as output:
            result = openai.request_image({
                "model": model, "prompt": prompt, "size": size, "quality": quality,
                "n": 1, "output_format": "webp", "output_compression": 90,
            }, MAX_RESPONSE_BYTES)
            try:
                image = b64decode(result["data"][0]["b64_json"], validate=True)
            except (Base64Error, AttributeError, IndexError, KeyError, TypeError, ValueError):
                raise OpenAIError("invalid_model_output", 502) from None
            if not _valid_webp(image):
                raise OpenAIError("invalid_model_output", 502)
            output.write(image)
            output.flush()
            image_id = uuid4().hex
            os.link(output.name, directory / f"{image_id}.webp")
    except OSError:
        raise OpenAIError("image_storage_unavailable", 503) from None
    usage = result.get("usage")
    usage = ({field: usage.get(key) for field, key in (
        ("inputTokens", "input_tokens"), ("outputTokens", "output_tokens"), ("totalTokens", "total_tokens")
    )} if isinstance(usage, dict) else None)
    return {**_reference(image_id), "model": model, "usage": usage if token_counts(usage) else None}
