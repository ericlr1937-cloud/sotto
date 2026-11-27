"""Send explicitly selected workspace tasks to the OpenAI Responses API."""

from datetime import datetime, timezone
from hashlib import sha256
from http.client import HTTPException, HTTPSConnection
import json
import os
from pathlib import Path
import re
import stat
from tempfile import NamedTemporaryFile
from threading import RLock

from workspace_config import config_path


OPENAI_PREFIX = "openai/"
CODEX_MODELS = (
    "gpt-6.2-sol",
    "gpt-6.2-astra",
    "gpt-6.1-terra",
    "gpt-6.1-sol",
    "gpt-6-astra",
    "gpt-6-sol",
    "gpt-6-luna",
    "gpt-5.6-sol",
    "gpt-5.6-terra",
    "gpt-5.6-luna",
)
DEFAULT_MODEL = CODEX_MODELS[0]
OPENAI_MODEL = OPENAI_PREFIX + DEFAULT_MODEL
MAX_RESPONSE_BYTES = 1024 * 1024
ENV_FILE = config_path(".env.local")
MODELS_FILE = ENV_FILE.with_name(".sotto-openai-models.json")
KEY_PATTERN = re.compile(r"sk-[A-Za-z0-9_-]+")
MODEL_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,239}")
TEXT_MODEL = re.compile(r"(?:gpt-[3-9][\w.:-]*|o[1-9][\w.:-]*|chat-latest|chatgpt-4o-latest|"
                        r"codex-[\w.-]+|ft:(?:gpt-[3-9]|o[1-9])[\w.:-]+)")
SPECIAL_MODEL = re.compile(r"(?:^|[-:])(?:audio|image|realtime|live|search|transcribe|tts|"
                           r"vision-preview|deep-research|healthcare)(?:[-:]|$)")
NON_STREAMING_MODEL = re.compile(r"gpt-5\.5-pro(?:-|$)")
LEGACY_MODEL = re.compile(r"(?:gpt-[34][\w.:-]*|chatgpt-4o-latest)")
MAX_KEY_LENGTH = 2048


class OpenAIError(Exception):
    def __init__(self, code, status):
        super().__init__(code)
        self.code = code
        self.status = status


def local_setting(name):
    value = os.environ.get(name)
    if value is not None:
        return value.strip()
    if ENV_FILE.is_symlink():
        return None
    try:
        lines = ENV_FILE.read_text(encoding="utf-8").splitlines()
    except (OSError, UnicodeError):
        return None
    pattern = re.compile(rf"\s*(?:export\s+)?{re.escape(name)}\s*=\s*(.*?)\s*")
    for line in reversed(lines):
        if entry := pattern.fullmatch(line):
            value = entry[1].split("#", 1)[0].strip()
            if len(value) > 1 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            return value
    return None


def reasoning_effort(model):
    if model.startswith("gpt-5-pro"):
        return "high"
    if model.startswith(("gpt-5.2-pro", "gpt-5.4-pro", "gpt-5.5-pro")):
        return "medium"
    if model.startswith(("gpt-5", "gpt-6", "o3")):
        return "low"
    return None


def valid_model(model):
    return isinstance(model, str) and MODEL_PATTERN.fullmatch(model) and not model.startswith("sk-")


def valid_key(key):
    return isinstance(key, str) and len(key) <= MAX_KEY_LENGTH and KEY_PATTERN.fullmatch(key)


def key_fingerprint(key):
    return sha256(key.encode("utf-8")).hexdigest() if key is not None else None


class OpenAIResponses:
    def __init__(self, models_file=MODELS_FILE):
        self._models_file = models_file
        self._models_lock = RLock()

    @property
    def configured(self):
        try:
            return self.public()["configured"]
        except OpenAIError:
            return False

    def _read_settings(self):
        empty = {"manual": [], "discovered": [], "disabled": [], "catalogUpdatedAt": None,
                 "catalogFor": None, "key": None}
        try:
            fd = os.open(self._models_file, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            with os.fdopen(fd, encoding="utf-8") as source:
                info = os.fstat(source.fileno())
                if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                        or info.st_mode & 0o077 or info.st_size > MAX_RESPONSE_BYTES):
                    raise ValueError
                saved = json.loads(source.read(MAX_RESPONSE_BYTES + 1))
            if isinstance(saved, list):
                saved = {"manual": saved}
            if not isinstance(saved, dict):
                raise ValueError
            settings = {name: saved.get(name, value) for name, value in empty.items()}
            for name in ("manual", "discovered", "disabled"):
                models = settings[name]
                if not isinstance(models, list) or not all(valid_model(model) for model in models):
                    raise ValueError
                settings[name] = list(dict.fromkeys(models))
            if settings["key"] is not None and not valid_key(settings["key"]):
                raise ValueError
            for name in ("catalogUpdatedAt", "catalogFor"):
                if settings[name] is not None and not isinstance(settings[name], str):
                    raise ValueError
            return settings
        except FileNotFoundError:
            return empty
        except (OSError, ValueError, RecursionError):
            raise OpenAIError("profile_storage_unavailable", 503) from None

    def _write_settings(self, settings):
        temporary = None
        try:
            self._models_file.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            with NamedTemporaryFile("w", dir=self._models_file.parent, prefix=".sotto-openai-models-",
                                    encoding="utf-8", delete=False) as output:
                temporary = Path(output.name)
                json.dump(settings, output)
                output.flush()
                os.fsync(output.fileno())
            os.replace(temporary, self._models_file)
        except OSError:
            raise OpenAIError("profile_storage_unavailable", 503) from None
        finally:
            if temporary is not None:
                try:
                    temporary.unlink(missing_ok=True)
                except OSError:
                    pass

    @staticmethod
    def _credential(settings):
        if settings["key"] is not None:
            return settings["key"], "managed"
        key = local_setting("OPENAI_API_KEY")
        if valid_key(key):
            return key, "environment" if "OPENAI_API_KEY" in os.environ else "local-file"
        return None, None

    @staticmethod
    def _public(settings, key, source):
        current = key is not None and settings["catalogFor"] == key_fingerprint(key)
        account_catalog = set(settings["discovered"]) if current else set()
        discovered = [model for model in CODEX_MODELS if model in account_catalog]
        disabled = set(settings["disabled"])
        manual = [model for model in settings["manual"] if not LEGACY_MODEL.fullmatch(model)]
        candidates = list(dict.fromkeys([*discovered, *manual]))
        enabled = [model for model in candidates if model not in disabled] if key is not None else []
        return {
            "configured": key is not None,
            "defaultModel": DEFAULT_MODEL if DEFAULT_MODEL in enabled else None,
            "models": [model for model in enabled if model != DEFAULT_MODEL],
            "discovered": discovered,
            "disabledModels": [model for model in discovered if model in disabled],
            "keySource": source,
            "catalogUpdatedAt": settings["catalogUpdatedAt"] if current else None,
        }

    def public(self):
        with self._models_lock:
            settings = self._read_settings()
            return self._public(settings, *self._credential(settings))

    @staticmethod
    def _model_ids(public):
        if not public["configured"]:
            return []
        ids = public["models"]
        if public["defaultModel"] is not None:
            ids = [public["defaultModel"], *ids]
        return [OPENAI_PREFIX + model for model in ids]

    def model_ids(self):
        try:
            return self._model_ids(self.public())
        except OpenAIError:
            return []

    def _require_model(self, model):
        with self._models_lock:
            settings = self._read_settings()
            key, source = self._credential(settings)
            public = self._public(settings, key, source)
        if key is None:
            raise OpenAIError("openai_not_configured", 503)
        if model not in self._model_ids(public):
            raise OpenAIError("openai_model_unavailable", 400)
        return key

    def pi_provider(self, model):
        key = self._require_model(model)
        model_id = model.removeprefix(OPENAI_PREFIX)
        return {"kind": "openai", "id": model_id, "baseUrl": "https://api.openai.com/v1",
                "apiKey": key, "reasoningEffort": reasoning_effort(model_id),
                "nonStreaming": bool(NON_STREAMING_MODEL.match(model_id))}

    def request_image(self, payload, max_bytes):
        with self._models_lock:
            key, _ = self._credential(self._read_settings())
        if key is None:
            raise OpenAIError("openai_not_configured", 503)
        return self._request("/v1/images/generations", key=key, timeout=180,
                             payload=payload, max_bytes=max_bytes)

    def _discover(self, key):
        result = self._request("/v1/models", key=key, timeout=12)
        if not isinstance(result, dict) or not isinstance(result.get("data"), list):
            raise OpenAIError("invalid_model_output", 502)
        models = set()
        for entry in result["data"]:
            model = entry.get("id") if isinstance(entry, dict) else None
            if valid_model(model) and TEXT_MODEL.fullmatch(model) and not SPECIAL_MODEL.search(model):
                models.add(model)
        return sorted(models)

    def manage(self, data):
        action = data.get("action")
        if action in ("discover", "save-key"):
            return self._manage_catalog(action, data)
        model = data.get("model")
        if not valid_model(model):
            raise OpenAIError("openai_invalid_model", 400)
        if action not in ("test", "add", "remove"):
            raise OpenAIError("openai_invalid_action", 400)
        if action != "remove" and LEGACY_MODEL.fullmatch(model):
            raise OpenAIError("openai_model_unavailable", 400)
        with self._models_lock:
            settings = self._read_settings()
            key, source = self._credential(settings)
        if action != "remove":
            if key is None:
                raise OpenAIError("openai_not_configured", 503)
            timeout = 60 if NON_STREAMING_MODEL.match(model) else 25
            self._generate("Reply with OK.", "Connection test.", key=key, model=model,
                           max_tokens=2048, timeout=timeout)
        with self._models_lock:
            settings = self._read_settings()
            current_key, source = self._credential(settings)
            if key != current_key:
                raise OpenAIError("openai_settings_changed", 409)
            if action == "remove":
                if model == DEFAULT_MODEL:
                    raise OpenAIError("openai_invalid_action", 400)
                settings["manual"] = [item for item in settings["manual"] if item != model]
                if model in settings["discovered"] and model not in settings["disabled"]:
                    settings["disabled"].append(model)
                self._write_settings(settings)
            elif action == "add":
                settings["disabled"] = [item for item in settings["disabled"] if item != model]
                if model not in [*settings["manual"], *self._public(settings, key, source)["discovered"]]:
                    settings["manual"].append(model)
                self._write_settings(settings)
            return self._public(settings, key, source)

    def _manage_catalog(self, action, data):
        with self._models_lock:
            settings = self._read_settings()
            previous_key, _ = self._credential(settings)
        if action == "save-key":
            value = data.get("key")
            key = value.strip() if isinstance(value, str) else None
            if not valid_key(key):
                raise OpenAIError("openai_invalid_key", 400)
        else:
            key = previous_key
            if key is None:
                raise OpenAIError("openai_not_configured", 503)
        models = self._discover(key)
        with self._models_lock:
            settings = self._read_settings()
            current_key, source = self._credential(settings)
            if current_key != previous_key:
                raise OpenAIError("openai_settings_changed", 409)
            if action == "save-key":
                settings["key"] = key
                source = "managed"
                if key != previous_key:
                    settings["manual"] = [model for model in settings["manual"] if model in models]
            settings.update(discovered=models, catalogFor=key_fingerprint(key),
                            catalogUpdatedAt=datetime.now(timezone.utc).isoformat())
            self._write_settings(settings)
            return self._public(settings, key, source)

    def generate(self, instruction, source, *, consent, max_tokens, timeout, schema=None, model=OPENAI_MODEL):
        if consent is not True:
            raise OpenAIError("openai_consent_required", 400)
        key = self._require_model(model)
        return self._generate(instruction, source, key=key, model=model.removeprefix(OPENAI_PREFIX),
                              max_tokens=max_tokens, timeout=timeout, schema=schema)

    def _generate(self, instruction, source, *, key, model, max_tokens, timeout, schema=None):
        payload = {
            "model": model,
            "instructions": instruction,
            "input": source,
            "store": False,
            "max_output_tokens": max_tokens,
        }
        if effort := reasoning_effort(model):
            payload["reasoning"] = {"effort": effort}
        if schema is not None:
            if model.startswith(("gpt-5.2-pro", "gpt-5.4-pro")):
                payload["instructions"] += " Return only a JSON object matching this schema: " + json.dumps(schema)
            else:
                payload["text"] = {"format": {
                    "type": "json_schema", "name": "workspace_analysis", "strict": True, "schema": schema,
                }}
        result = self._request("/v1/responses", key=key, timeout=timeout, payload=payload)
        try:
            if result["status"] != "completed":
                raise ValueError("Response incomplete")
            parts = []
            for item in result["output"]:
                if item["type"] != "message" or item["role"] != "assistant":
                    continue
                for content in item["content"]:
                    if content["type"] == "refusal":
                        raise ValueError("Response refused")
                    if content["type"] == "output_text":
                        parts.append(content["text"])
            text = "".join(parts).strip()
            if not text:
                raise ValueError("Empty response")
            return text
        except (KeyError, TypeError, ValueError, RecursionError):
            raise OpenAIError("invalid_model_output", 502) from None

    def _request(self, path, *, key, timeout, payload=None, max_bytes=MAX_RESPONSE_BYTES):
        connection = HTTPSConnection("api.openai.com", timeout=timeout)
        headers = {"Authorization": f"Bearer {key}", "Accept": "application/json"}
        if payload is not None:
            headers["Content-Type"] = "application/json"
        try:
            connection.request("GET" if payload is None else "POST", path,
                               body=None if payload is None else json.dumps(payload).encode("utf-8"), headers=headers)
            response = connection.getresponse()
            limit = max_bytes if response.status == 200 else MAX_RESPONSE_BYTES
            body = response.read(limit + 1)
            if response.status != 200:
                raise self._request_error(response.status, body)
        except TimeoutError:
            raise OpenAIError("openai_timeout", 504) from None
        except (OSError, HTTPException):
            raise OpenAIError("openai_unavailable", 503) from None
        finally:
            connection.close()
        try:
            if len(body) > max_bytes:
                raise ValueError
            return json.loads(body)
        except (ValueError, RecursionError):
            raise OpenAIError("invalid_model_output", 502) from None

    @staticmethod
    def _request_error(status, body):
        code = None
        try:
            if len(body) <= MAX_RESPONSE_BYTES:
                code = json.loads(body)["error"].get("code")
        except (AttributeError, KeyError, TypeError, ValueError, RecursionError):
            pass
        if status == 401 or code == "invalid_api_key":
            return OpenAIError("openai_invalid_key", 502)
        if status == 404 or code == "model_not_found":
            return OpenAIError("openai_model_unavailable", 400)
        if status == 403:
            return OpenAIError("openai_access_denied", 502)
        if status == 429:
            if code in ("insufficient_quota", "billing_hard_limit_reached"):
                return OpenAIError("openai_insufficient_quota", 429)
            return OpenAIError("openai_rate_limited", 429)
        if status in (408, 504):
            return OpenAIError("openai_timeout", 504)
        if status == 400:
            return OpenAIError("openai_model_rejected", 400)
        return OpenAIError("openai_unavailable", 503)
