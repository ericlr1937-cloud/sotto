"""Run Pi with user-selected text and table files, within the preview's provider settings."""

import json
from pathlib import Path
import select
import shutil
import subprocess
import time

import claude_code
from model_bridge import MODEL_BRIDGE_PREFIX
from openai_responses import OPENAI_PREFIX, OpenAIError


MAX_REQUEST_BYTES = 2 * 1024 * 1024
MAX_ATTACHMENT_CHARS = 120_000
MAX_MESSAGE_CHARS = 12_000
MAX_MESSAGES = 20
MAX_ATTACHMENTS = 4
# PDF and XLSX arrive as extracted text and CSV respectively.
ALLOWED_FILES = frozenset({".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".log", ".pdf", ".xlsx"})
WORKER_DIR = Path(__file__).resolve().with_name("pi-assistant")
BUNDLED_WORKER = WORKER_DIR / "chat.bundle.mjs"
WORKER = BUNDLED_WORKER if BUNDLED_WORKER.is_file() else WORKER_DIR / "chat.mjs"
WORKER_TIMEOUT = 110
MAX_EVENT_BYTES = 512 * 1024

STATUS_CODES = {
    "assistant_agent_auth_required": 401,
    "assistant_agent_unavailable": 503,
    "assistant_empty_response": 502,
    "assistant_unavailable": 503,
    "assistant_timeout": 504,
    "openai_invalid_key": 502,
    "openai_model_unavailable": 400,
    "openai_model_rejected": 400,
    "openai_insufficient_quota": 429,
    **{
        provider + suffix: status
        for provider in ("openai", "bridge", "ollama")
        for suffix, status in (
            ("_access_denied", 502),
            ("_rate_limited", 429),
            ("_timeout", 504),
            ("_unavailable", 503),
        )
    },
}


def worker_installed():
    return WORKER.is_file() and (WORKER == BUNDLED_WORKER or (
        WORKER_DIR / "node_modules" / "@earendil-works" / "pi-agent-core"
    ).is_dir())


def is_text(value):
    return isinstance(value, str) and not any("\ud800" <= char <= "\udfff" or char == "\0" for char in value)


def selected_messages(data):
    history = data.get("messages")
    if not isinstance(history, list) or not 1 <= len(history) <= MAX_MESSAGES:
        raise OpenAIError("assistant_invalid_messages", 400)
    messages, files, file_ids = [], [], {}
    characters = 0
    for message in history:
        if not isinstance(message, dict):
            raise OpenAIError("assistant_invalid_messages", 400)
        role, text = message.get("role"), message.get("text")
        attachments = message.get("attachments", [])
        if role not in ("user", "assistant") or not is_text(text) or not isinstance(attachments, list):
            raise OpenAIError("assistant_invalid_messages", 400)
        if len(text) > MAX_MESSAGE_CHARS:
            raise OpenAIError("assistant_message_too_large", 413)
        if not text.strip() and not attachments:
            raise OpenAIError("assistant_invalid_messages", 400)
        if len(attachments) > MAX_ATTACHMENTS:
            raise OpenAIError("assistant_too_many_files", 413)
        if role == "assistant" and attachments:
            raise OpenAIError("assistant_invalid_messages", 400)
        numbers = []
        for attachment in attachments:
            if not isinstance(attachment, dict):
                raise OpenAIError("assistant_invalid_file", 400)
            name, content = attachment.get("name"), attachment.get("text")
            if (not is_text(name) or not name.isprintable() or "/" in name or "\\" in name or
                    len(name) > 180 or Path(name).suffix.lower() not in ALLOWED_FILES or
                    not is_text(content) or not content.strip()):
                raise OpenAIError("assistant_invalid_file", 400)
            key = (name, content)
            if key not in file_ids:
                if len(files) >= MAX_ATTACHMENTS:
                    raise OpenAIError("assistant_too_many_files", 413)
                characters += len(content)
                if characters > MAX_ATTACHMENT_CHARS:
                    raise OpenAIError("assistant_files_too_large", 413)
                files.append({"name": name, "text": content})
                file_ids[key] = len(files)
            numbers.append(file_ids[key])
        messages.append({"role": role, "text": text.strip(), "files": numbers})
    if messages[-1]["role"] != "user":
        raise OpenAIError("assistant_invalid_messages", 400)
    return messages, files


def selected_provider(data, editor):
    model = data.get("model")
    if not isinstance(model, str) or not model:
        raise OpenAIError("assistant_invalid_model", 400)
    if model.startswith(OPENAI_PREFIX):
        if data.get("consent") is not True:
            raise OpenAIError("openai_consent_required", 400)
        return editor.openai.pi_provider(model)
    if model.startswith(MODEL_BRIDGE_PREFIX):
        if data.get("consent") is not True:
            raise OpenAIError("bridge_consent_required", 400)
        return editor.bridge.pi_provider(model)
    if model not in editor.installed():
        raise OpenAIError("assistant_model_unavailable", 400)
    return {"kind": "ollama", "id": model, "baseUrl": "http://127.0.0.1:11434/v1"}


def prepare_request(data, editor, instructions="", *, allow_claude_code=False):
    messages, files = selected_messages(data)
    model = data.get("model")
    context = {
        "messages": messages, "files": files,
        "language": "en" if data.get("language") == "en" else "zh", "instructions": instructions,
    }
    if isinstance(model, str) and model.startswith(claude_code.MODEL_PREFIX):
        if not allow_claude_code or model.removeprefix(claude_code.MODEL_PREFIX) not in claude_code.MODELS:
            raise OpenAIError("assistant_model_unavailable", 400)
        if data.get("consent") is not True:
            raise OpenAIError("bridge_consent_required", 400)
        binary = claude_code.executable()
        if binary is None:
            raise OpenAIError("assistant_agent_unavailable", 503)
        return binary, model, context
    provider = selected_provider(data, editor)
    node = shutil.which("node")
    if not node or not worker_installed():
        raise OpenAIError("assistant_not_installed", 503)
    return node, model, {**context, "provider": provider}


def error_event(code):
    return {"type": "error", "error": code if code in STATUS_CODES else "assistant_unavailable"}


def stream_reply(request):
    node, model_id, payload = request
    if model_id.startswith(claude_code.MODEL_PREFIX):
        yield from claude_code.stream_reply(node, model_id, payload)
        return
    timeout = 240 if payload["provider"].get("nonStreaming") else WORKER_TIMEOUT
    deadline = time.monotonic() + timeout
    process = None
    try:
        process = subprocess.Popen(
            [node, str(WORKER)], cwd=WORKER.parent, env={"PATH": str(Path(node).parent)},
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        )
        process.stdin.write(json.dumps(payload).encode("utf-8"))
        process.stdin.close()
        buffer = bytearray()
        while (remaining := deadline - time.monotonic()) > 0:
            if not select.select([process.stdout], [], [], min(remaining, 10))[0]:
                yield {"type": "keepalive"}
                continue
            chunk = process.stdout.read1(8192)
            if not chunk:
                break
            buffer.extend(chunk)
            if len(buffer) > MAX_EVENT_BYTES:
                break
            while (new_line := buffer.find(b"\n")) != -1:
                line = buffer[:new_line]
                del buffer[:new_line + 1]
                event = json.loads(line)
                match event.get("type"):
                    case "error":
                        yield error_event(event.get("error"))
                        return
                    case "done":
                        yield {**event, "model": model_id}
                        return
                    case "delta" | "reset" | "tool":
                        yield event
        code = "assistant_timeout" if time.monotonic() >= deadline else "assistant_unavailable"
        yield error_event(code)
    except (OSError, ValueError, AttributeError, TypeError):
        yield error_event("assistant_unavailable")
    finally:
        if process:
            if process.poll() is None:
                process.kill()
            process.wait()
            process.stdin.close()
            process.stdout.close()
