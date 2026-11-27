"""Read configured model catalogs and submit Sotto text tasks."""

from http.client import HTTPConnection, HTTPException, HTTPSConnection
from ipaddress import ip_address
import json
import re
from time import monotonic
from urllib.parse import urlencode, urlsplit

from openai_responses import MAX_RESPONSE_BYTES, OpenAIError, local_setting


MODEL_BRIDGE_PREFIX = "bridge/"
CHAT_COMPLETIONS = "chat-completions"
ANTHROPIC_MESSAGES = "anthropic-messages"
GEMINI_GENERATE_CONTENT = "gemini-generate-content"
NATIVE_PROVIDER_URLS = {
    ANTHROPIC_MESSAGES: "https://api.anthropic.com/v1",
    GEMINI_GENERATE_CONTENT: "https://generativelanguage.googleapis.com/v1beta",
}
NATIVE_MODEL_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")
GEMINI_SPECIAL_MODEL = re.compile(r"(?:^|-)(?:audio|image|live|tts|robotics|computer-use)(?:-|$)")
GEMINI_UNSUPPORTED_MODEL = re.compile(r"^(?:gemma-?[1-3]n?|nano-banana)(?:-|$)")
GEMINI_LEVEL_MODEL = re.compile(r"^(?:gemini-(?:3(?:\.\d+)?-(?:pro|flash)|[4-9](?:[.-]))|gemma-?4)")


def bridge_address(value):
    try:
        address = urlsplit(value)
        address.port
        if not address.hostname or address.username or address.password or address.query or address.fragment:
            return None
        if address.scheme == "https":
            return address
        if address.scheme == "http" and (address.hostname == "localhost" or ip_address(address.hostname).is_loopback):
            return address
    except ValueError:
        pass
    return None


def valid_model_id(model, protocol=CHAT_COMPLETIONS):
    if not isinstance(model, str) or not 0 < len(model) <= 240 or not model.isprintable():
        return False
    return protocol == CHAT_COMPLETIONS or bool(NATIVE_MODEL_ID.fullmatch(model))


def gemini_thinking_config(model):
    if model.startswith("gemini-2.5-pro"):
        return {"thinkingBudget": 128}
    if model.startswith("gemini-2.5-flash") and not GEMINI_SPECIAL_MODEL.search(model):
        return {"thinkingBudget": 0}
    if GEMINI_LEVEL_MODEL.match(model) or model in ("gemini-flash-latest", "gemini-flash-lite-latest"):
        return {"thinkingLevel": "LOW"}
    return None


def gemini_access_denied(response):
    # Gemini reports an invalid API key as HTTP 400 rather than 401.
    try:
        error = json.loads(response.read(16384))["error"]
        return any(detail.get("reason") in ("API_KEY_INVALID", "API_KEY_EXPIRED", "API_KEY_SERVICE_BLOCKED")
                   for detail in error.get("details", []) if isinstance(detail, dict))
    except (TypeError, KeyError, ValueError, AttributeError, RecursionError):
        return False


class ModelBridge:
    def __init__(self):
        self._key = local_setting("SOTTO_MODEL_BRIDGE_KEY")
        allowed = local_setting("SOTTO_MODEL_BRIDGE_MODELS") or ""
        self._allowed = {item.strip() for item in allowed.split(",") if item.strip()}
        self._address = bridge_address(local_setting("SOTTO_MODEL_BRIDGE_URL") or (
            "http://127.0.0.1:8080/api/v1" if self._key else ""
        ))
        self.prefix = MODEL_BRIDGE_PREFIX
        self._registered = ()
        self.protocol = CHAT_COMPLETIONS

    @classmethod
    def from_profile(cls, profile, prefix):
        bridge = cls.__new__(cls)
        bridge.protocol = profile.get("protocol", CHAT_COMPLETIONS)
        bridge._address = bridge_address(NATIVE_PROVIDER_URLS.get(bridge.protocol, profile["url"]))
        bridge._key = profile["key"] or None
        bridge._registered = profile["models"]
        bridge._allowed = set()
        bridge.prefix = prefix
        return bridge

    @property
    def configured(self):
        return self._address is not None

    @property
    def is_deepseek(self):
        return (self.protocol == CHAT_COMPLETIONS and self.configured and self._address.scheme == "https"
                and self._address.hostname == "api.deepseek.com" and self._address.port in (None, 443))

    def ensure_key(self):
        if self.protocol in NATIVE_PROVIDER_URLS and not self._key:
            raise OpenAIError("bridge_access_denied", 502)

    def request(self, suffix, *, timeout, payload=None):
        if not self.configured:
            raise OpenAIError("bridge_not_configured", 503)
        self.ensure_key()
        address = self._address
        transport = HTTPSConnection if address.scheme == "https" else HTTPConnection
        connection = transport(address.hostname, address.port, timeout=timeout)
        headers = {"Accept": "application/json"}
        if self.protocol == ANTHROPIC_MESSAGES:
            headers.update({"x-api-key": self._key, "anthropic-version": "2023-06-01"})
        elif self.protocol == GEMINI_GENERATE_CONTENT:
            headers["x-goog-api-key"] = self._key
        elif self._key:
            headers["Authorization"] = f"Bearer {self._key}"
        if payload is not None:
            headers["Content-Type"] = "application/json"
        try:
            connection.request("GET" if payload is None else "POST", address.path.rstrip("/") + suffix,
                               body=None if payload is None else json.dumps(payload).encode(), headers=headers)
            response = connection.getresponse()
            if response.status in (401, 403):
                raise OpenAIError("bridge_access_denied", 502)
            if response.status == 400 and self.protocol == GEMINI_GENERATE_CONTENT and gemini_access_denied(response):
                raise OpenAIError("bridge_access_denied", 502)
            if response.status in (408, 504):
                raise OpenAIError("bridge_timeout", 504)
            if payload is None and response.status in (404, 405):
                raise OpenAIError("bridge_discovery_unavailable", 502)
            if payload is not None and response.status == 404:
                raise OpenAIError("bridge_model_unavailable", 400)
            if response.status == 429:
                raise OpenAIError("bridge_rate_limited", 429)
            if response.status != 200:
                raise OpenAIError("bridge_unavailable", 503)
            body = response.read(MAX_RESPONSE_BYTES + 1)
        except TimeoutError:
            raise OpenAIError("bridge_timeout", 504) from None
        except (OSError, HTTPException, ValueError, UnicodeError):
            raise OpenAIError("bridge_unavailable", 503) from None
        finally:
            connection.close()
        try:
            if len(body) > MAX_RESPONSE_BYTES:
                raise ValueError("Oversized response")
            return json.loads(body)
        except (ValueError, RecursionError):
            raise OpenAIError("invalid_model_output", 502) from None

    def discover(self):
        if self.protocol in NATIVE_PROVIDER_URLS:
            return self.discover_native()
        data = self.request("/models", timeout=12 if self.is_deepseek else 3)
        entries = data.get("data") if isinstance(data, dict) else None
        if not isinstance(entries, list):
            raise OpenAIError("invalid_model_output", 502)
        available = {}
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            model = entry.get("id")
            if not valid_model_id(model):
                continue
            if self._allowed and model not in self._allowed:
                continue
            info = entry.get("info")
            meta = info.get("meta") if isinstance(info, dict) else None
            if isinstance(meta, dict) and meta.get("hidden") is True:
                continue
            available[model] = None
        return list(available)

    def discover_native(self):
        gemini = self.protocol == GEMINI_GENERATE_CONTENT
        page_size, cursor_key, entries_key = ("pageSize", "pageToken", "models") if gemini else ("limit", "after_id", "data")
        deadline = monotonic() + 12
        models, seen_cursors = {}, set()
        params = {page_size: 100}
        while True:
            timeout = deadline - monotonic()
            if timeout <= 0:
                raise OpenAIError("bridge_timeout", 504)
            page = self.request("/models?" + urlencode(params), timeout=timeout)
            entries = page.get(entries_key) if isinstance(page, dict) else None
            if not isinstance(entries, list):
                raise OpenAIError("invalid_model_output", 502)
            for entry in entries:
                if not isinstance(entry, dict):
                    continue
                model = entry.get("name" if gemini else "id")
                if gemini:
                    methods = entry.get("supportedGenerationMethods")
                    if (not isinstance(methods, list) or "generateContent" not in methods
                            or not isinstance(model, str) or not model.startswith("models/")):
                        continue
                    model = model.removeprefix("models/")
                    if GEMINI_SPECIAL_MODEL.search(model) or GEMINI_UNSUPPORTED_MODEL.search(model):
                        continue
                elif entry.get("lifecycle") == "retired":
                    continue
                if valid_model_id(model, self.protocol):
                    models[model] = None
            if gemini:
                cursor = page.get("nextPageToken")
                if cursor is None or cursor == "":
                    return list(models)
            elif page.get("has_more") is True:
                cursor = page.get("last_id")
            else:
                return list(models)
            if not isinstance(cursor, str) or not 0 < len(cursor) <= 2048 or cursor in seen_cursors:
                raise OpenAIError("invalid_model_output", 502)
            seen_cursors.add(cursor)
            params[cursor_key] = cursor

    def model_ids(self):
        return [self.prefix + model for model in self._registered or self.discover()]

    def upstream_model(self, model):
        if model not in self.model_ids():
            raise OpenAIError("bridge_model_unavailable", 400)
        return model.removeprefix(self.prefix)

    def pi_provider(self, model):
        model_id = self.upstream_model(model)
        self.ensure_key()
        return {"kind": "bridge", "id": model_id, "baseUrl": self._address.geturl().rstrip("/"),
                "apiKey": self._key, "deepseek": self.is_deepseek, "protocol": self.protocol,
                **({"thinkingConfig": gemini_thinking_config(model_id)} if self.protocol == GEMINI_GENERATE_CONTENT else {})}

    def check(self, model):
        # A fixed probe never includes a transcript, attachment or workspace data.
        max_tokens = 512 if self.protocol == GEMINI_GENERATE_CONTENT else 32
        self.complete("Respond with exactly OK.", "Connection check.", model=model, max_tokens=max_tokens, timeout=20)

    def generate(self, instruction, source, *, model, consent, max_tokens, timeout, schema=None):
        if consent is not True:
            raise OpenAIError("bridge_consent_required", 400)
        if schema is not None:
            instruction += " Reply with only one JSON object matching this schema: " + json.dumps(schema)
        text = self.complete(instruction, source, model=self.upstream_model(model), max_tokens=max_tokens, timeout=timeout)
        if schema is not None:
            fenced = re.fullmatch(r"```(?:json)?\s*([\s\S]*?)\s*```", text, re.IGNORECASE)
            if fenced:
                return fenced[1]
        return text

    def complete(self, instruction, source, *, model, max_tokens, timeout):
        if self.protocol == ANTHROPIC_MESSAGES:
            result = self.request("/messages", timeout=timeout, payload={
                "model": model, "system": instruction,
                "messages": [{"role": "user", "content": source}], "max_tokens": max_tokens,
            })
        elif self.protocol == GEMINI_GENERATE_CONTENT:
            generation_config = {"maxOutputTokens": max_tokens}
            thinking_config = gemini_thinking_config(model)
            if thinking_config:
                generation_config["thinkingConfig"] = thinking_config
            result = self.request(f"/models/{model}:generateContent", timeout=timeout, payload={
                "systemInstruction": {"parts": [{"text": instruction}]},
                "contents": [{"role": "user", "parts": [{"text": source}]}],
                "generationConfig": generation_config,
            })
        else:
            result = self.request("/chat/completions", timeout=timeout, payload={
                "model": model,
                "messages": [{"role": "system", "content": instruction}, {"role": "user", "content": source}],
                "stream": False, "max_tokens": max_tokens,
                **({"thinking": {"type": "disabled"}} if self.is_deepseek else {}),
            })
        try:
            if self.protocol == ANTHROPIC_MESSAGES:
                finish = result["stop_reason"] in ("end_turn", "stop_sequence")
                text = "".join(part["text"] for part in result["content"] if part["type"] == "text")
            elif self.protocol == GEMINI_GENERATE_CONTENT:
                candidate = result["candidates"][0]
                finish = candidate["finishReason"] == "STOP"
                text = "".join(part["text"] for part in candidate["content"]["parts"]
                               if "text" in part and part.get("thought") is not True)
            else:
                choice = result["choices"][0]
                finish = choice["finish_reason"] in (None, "stop")
                text = choice["message"]["content"]
            if not finish:
                raise ValueError("Incomplete response")
            if not isinstance(text, str) or not text.strip():
                raise ValueError("Empty response")
            return text.strip()
        except (KeyError, IndexError, TypeError, ValueError, AttributeError):
            raise OpenAIError("invalid_model_output", 502) from None
