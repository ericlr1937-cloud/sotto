"""Store Mac-managed provider connections and route their registered models."""

import json
import os
from pathlib import Path
import re
import stat
from tempfile import NamedTemporaryFile
from threading import RLock
from uuid import uuid4

from model_bridge import (
    CHAT_COMPLETIONS, MODEL_BRIDGE_PREFIX, NATIVE_PROVIDER_URLS, ModelBridge, bridge_address, valid_model_id,
)
from openai_responses import OpenAIError
from workspace_config import config_path


MAX_PROFILES = 8
MAX_MODELS = 32
PROFILE_FILE = config_path(".sotto-model-profiles.json")
PROFILE_MODEL_PREFIX = MODEL_BRIDGE_PREFIX + "@"
PROFILE_ID = re.compile(r"[0-9a-f]{32}")


def profile_prefix(profile):
    return PROFILE_MODEL_PREFIX + profile["id"] + "/"


def public_profile(profile):
    return {field: profile[field] for field in ("id", "name", "url", "models", "protocol")} | {
        "hasKey": bool(profile["key"]),
    }


def profile_protocol(value):
    if not isinstance(value, str) or value not in (CHAT_COMPLETIONS, *NATIVE_PROVIDER_URLS):
        raise OpenAIError("profile_invalid_protocol", 400)
    return value


def profile_url(value, protocol=CHAT_COMPLETIONS):
    native_url = NATIVE_PROVIDER_URLS.get(protocol)
    if native_url and (value is None or isinstance(value, str) and not value.strip()):
        return native_url
    if not isinstance(value, str):
        raise OpenAIError("profile_invalid_url", 400)
    value = value.strip().rstrip("/")
    if native_url and value != native_url:
        raise OpenAIError("profile_invalid_url", 400)
    address = bridge_address(value)
    if (not address or len(value) > 500 or not value.isascii() or not value.isprintable()
            or " " in value or "\\" in value or "%" in address.netloc
            or address.path.endswith(("/models", "/chat/completions"))):
        raise OpenAIError("profile_invalid_url", 400)
    return address.geturl()


def profile_key(value):
    if not isinstance(value, str) or len(value) > 2048 or not re.fullmatch(r"[!-~]*", value):
        raise OpenAIError("profile_invalid_key", 400)
    return value


def profile_name(value):
    if not isinstance(value, str):
        raise OpenAIError("profile_invalid_name", 400)
    value = value.strip()
    if not 0 < len(value) <= 60 or not value.isprintable():
        raise OpenAIError("profile_invalid_name", 400)
    return value


def profile_models(values, protocol=CHAT_COMPLETIONS):
    if not isinstance(values, list) or not 1 <= len(values) <= MAX_MODELS:
        raise OpenAIError("profile_invalid_models", 400)
    if any(not valid_model_id(model, protocol) or model != model.strip() for model in values):
        raise OpenAIError("profile_invalid_models", 400)
    return list(dict.fromkeys(values))


class ModelProfiles:
    def __init__(self, path=PROFILE_FILE):
        self.path = path
        self.lock = RLock()

    def read(self):
        with self.lock:
            try:
                fd = os.open(self.path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            except FileNotFoundError:
                return []
            except OSError:
                raise OpenAIError("profile_storage_unavailable", 503) from None
            try:
                with os.fdopen(fd, "rb") as file:
                    info = os.fstat(file.fileno())
                    if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                            or info.st_mode & 0o077 or info.st_size > 288 * 1024):
                        raise ValueError
                    profiles = json.load(file)
                if not isinstance(profiles, list) or len(profiles) > MAX_PROFILES:
                    raise ValueError
                ids = set()
                for profile in profiles:
                    profile_id = profile["id"]
                    if not PROFILE_ID.fullmatch(profile_id) or profile_id in ids:
                        raise ValueError
                    ids.add(profile_id)
                    protocol = profile_protocol(profile.get("protocol", CHAT_COMPLETIONS))
                    profile["protocol"] = protocol
                    profile_name(profile["name"])
                    profile["url"] = profile_url(profile["url"], protocol)
                    profile_key(profile["key"])
                    profile_models(profile["models"], protocol)
                return profiles
            except (OSError, ValueError, TypeError, KeyError, RecursionError, OpenAIError):
                raise OpenAIError("profile_storage_unavailable", 503) from None

    def write(self, profiles):
        temp_path = None
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            with NamedTemporaryFile("w", encoding="utf-8", prefix=".sotto-model-profiles-",
                                    dir=self.path.parent, delete=False) as file:
                temp_path = Path(file.name)
                json.dump(profiles, file, ensure_ascii=False)
                file.flush()
                os.fsync(file.fileno())
            os.replace(temp_path, self.path)
        except OSError:
            if temp_path:
                temp_path.unlink(missing_ok=True)
            raise OpenAIError("profile_storage_unavailable", 503) from None

    def public(self):
        return {"profiles": [public_profile(profile) for profile in self.read()]}

    def handle(self, data):
        action = data.get("action")
        if action not in ("test", "check", "save", "remove"):
            raise OpenAIError("profile_invalid_action", 400)

        with self.lock:
            profiles = self.read()
            current = None
            profile_id = data.get("id")
            if profile_id is not None:
                if not isinstance(profile_id, str) or not PROFILE_ID.fullmatch(profile_id):
                    raise OpenAIError("profile_not_found", 404)
                current = next((p for p in profiles if p["id"] == profile_id), None)
                if current is None:
                    raise OpenAIError("profile_not_found", 404)
            if action == "remove":
                if current is None:
                    raise OpenAIError("profile_not_found", 404)
                self.write([profile for profile in profiles if profile["id"] != profile_id])
                return self.public()

            protocol = profile_protocol(data.get("protocol", current["protocol"] if current else CHAT_COMPLETIONS))
            url = profile_url(data.get("url"), protocol)
            key = profile_key(data.get("key", ""))
            if (not key and current and current["url"] == url and current["protocol"] == protocol
                    and data.get("forgetKey") is not True):
                key = current["key"]
            profile = {"id": profile_id or uuid4().hex, "protocol": protocol, "url": url, "key": key, "models": []}
            if action == "save":
                if current is None and len(profiles) >= MAX_PROFILES:
                    raise OpenAIError("profile_limit", 400)
                profile["name"] = profile_name(data.get("name"))
                profile["models"] = profile_models(data.get("models"), protocol)
                if current is None:
                    profiles.append(profile)
                else:
                    profiles[profiles.index(current)] = profile
                self.write(profiles)
                return self.public()

        bridge = ModelBridge.from_profile(profile, profile_prefix(profile))
        if action == "check":
            model, = profile_models([data.get("model")], protocol)
            bridge.check(model)
            return {"ok": True, "model": model}
        discovered = bridge.discover()
        return {"models": discovered[:MAX_MODELS], "total": len(discovered)}


class ModelConnections:
    def __init__(self, profiles):
        self.profiles = profiles
        self.legacy = ModelBridge()

    def catalog(self):
        result = {"configured": self.legacy.configured, "available": False}
        models, labels = [], {}
        if self.legacy.configured:
            try:
                models.extend(self.legacy.model_ids())
                result["available"] = True
            except OpenAIError as error:
                result["error"] = error.code
        try:
            for profile in self.profiles.read():
                linked_models = ModelBridge.from_profile(profile, profile_prefix(profile)).model_ids()
                models.extend(linked_models)
                labels.update((model, profile["name"]) for model in linked_models)
        except OpenAIError as error:
            result["error"] = error.code
        return models, labels, result

    def connection_for(self, model):
        suffix = model.removeprefix(PROFILE_MODEL_PREFIX)
        profile_id, separator, _ = suffix.partition("/")
        if suffix == model or not separator or not PROFILE_ID.fullmatch(profile_id):
            return self.legacy
        for profile in self.profiles.read():
            if profile["id"] == profile_id:
                return ModelBridge.from_profile(profile, profile_prefix(profile))
        raise OpenAIError("bridge_model_unavailable", 400)

    def pi_provider(self, model):
        return self.connection_for(model).pi_provider(model)

    def generate(self, instruction, source, *, model, **options):
        return self.connection_for(model).generate(instruction, source, model=model, **options)
