"""Saved Sotto assistants, instruction skills and manually invoked MCP tools."""

from copy import deepcopy
import http.client
from ipaddress import ip_address
import json
import os
from pathlib import Path
import re
import socket
import stat
from tempfile import NamedTemporaryFile
from threading import BoundedSemaphore, RLock
from time import monotonic
from urllib.parse import urlsplit
from uuid import uuid4


STATE_FILE = Path.home() / "Library/Application Support/Sotto/ai-profiles.json"
MAX_CONFIG_BYTES = 2 * 1024 * 1024
LIMITS = {"assistants": 16, "skills": 24, "connectors": 8}

STARTER_ASSISTANTS = [
    {
        "id": "general", "name": "通用助手", "nameEn": "General assistant", "icon": "sparkles",
        "description": "问问题、整理思路和处理文件", "descriptionEn": "Questions, ideas and files",
        "rules": "Answer in the user's language. Use attached files as evidence when relevant. State what information is missing when it affects the answer.",
        "skills": [],
    },
    {
        "id": "writer", "name": "写作助手", "nameEn": "Writing assistant", "icon": "pencil",
        "description": "起草、改写和润色", "descriptionEn": "Draft, rewrite and polish",
        "rules": "Help the user write for their intended audience. Preserve their meaning, voice and factual claims when editing. Match the requested format.",
        "skills": ["editing"],
    },
    {
        "id": "meeting", "name": "会议纪要", "nameEn": "Meeting notes", "icon": "notebook",
        "description": "从录音转写或笔记中提取结论", "descriptionEn": "Find decisions in transcripts and notes",
        "rules": "Work from the provided transcript or notes. Identify decisions, action items, owners, deadlines and open issues. Leave unconfirmed details unspecified.",
        "skills": ["summary"],
    },
    {
        "id": "data", "name": "数据助手", "nameEn": "Data assistant", "icon": "chart",
        "description": "分析表格并生成图表", "descriptionEn": "Analyze tables and create charts",
        "rules": "Use the available table tools for attached data. Report concrete results with units and relevant filters. Use a chart only when it answers the question or the user asks for one.",
        "skills": ["table-analysis"],
    },
    {
        "id": "research", "name": "资料梳理", "nameEn": "Research organizer", "icon": "search",
        "description": "对照附件、提炼证据和问题", "descriptionEn": "Compare documents and extract evidence",
        "rules": "Ground claims in attached material or user-provided text. Identify the source and relevant section for key points. Flag conflicting accounts and unanswered questions.",
        "skills": ["summary"],
    },
]

STARTER_SKILLS = [
    {
        "id": "editing", "name": "文本编辑", "nameEn": "Text editing",
        "description": "按受众和语气调整表达", "descriptionEn": "Adapt wording to audience and tone",
        "instructions": "Follow the requested degree of editing. Preserve proper names, technical terms and attributed statements. Use examples only if they serve the user's purpose.",
    },
    {
        "id": "summary", "name": "结构化摘要", "nameEn": "Structured summary",
        "description": "提炼重点和后续行动", "descriptionEn": "Extract key points and follow-up actions",
        "instructions": "Prioritize decisions and concrete next steps. Keep facts distinct from interpretation. Include a short source reference when the material supports one.",
    },
    {
        "id": "table-analysis", "name": "表格分析", "nameEn": "Table analysis",
        "description": "比较指标、计算与制图", "descriptionEn": "Compare metrics, calculate and visualize",
        "instructions": "Use the available table analysis tool for exact calculations. Check dates, labels and missing values. Use the attached data as the source of truth for figures.",
    },
]


def initial_config():
    return {
        "assistants": [dict(profile, builtIn=True) for profile in deepcopy(STARTER_ASSISTANTS)],
        "skills": [dict(skill, builtIn=True, enabled=True) for skill in deepcopy(STARTER_SKILLS)],
        "connectors": [],
    }


def text_field(item, field, limit, *, required=False):
    value = item.get(field, "")
    if not isinstance(value, str) or len(value) > limit or (required and not value.strip()):
        raise ValueError(f"Invalid {field} (maximum {limit} characters).")
    return value.strip()


def enabled_field(item, default):
    value = item.get("enabled", default)
    if not isinstance(value, bool):
        raise ValueError("Enabled must be a boolean.")
    return value


def endpoint(value):
    if not isinstance(value, str) or len(value) > 512 or not value.isascii():
        raise ValueError("Enter a loopback HTTP or public HTTPS MCP endpoint.")
    value = value.strip()
    try:
        parsed = urlsplit(value)
        port = parsed.port
    except ValueError:
        raise ValueError("Enter a loopback HTTP or public HTTPS MCP endpoint.") from None
    local = parsed.hostname in ("127.0.0.1", "::1", "localhost")
    if (not value.isprintable() or " " in value or "\\" in value or "?" in value or "#" in value
            or not parsed.hostname or "%" in parsed.netloc or parsed.username is not None
            or port == 0 or parsed.scheme not in ("https", "http") or parsed.scheme == "http" and not local):
        raise ValueError("Enter a loopback HTTP or public HTTPS MCP endpoint without credentials or query parameters.")
    return parsed


class MCPConnection:
    protocols = ("2025-11-25", "2025-06-18", "2025-03-26")
    max_body_bytes = 128 * 1024

    def __init__(self, url):
        self.address = endpoint(url)
        self.deadline = monotonic() + 12
        self.session = None
        self.protocol = None
        self.request_id = 0
        self.ip = self.resolve_ip()

    def resolve_ip(self):
        hostname = self.address.hostname
        if hostname in ("127.0.0.1", "::1"):
            return hostname
        if hostname == "localhost":
            return "127.0.0.1"
        try:
            addresses = socket.getaddrinfo(hostname, self.address.port or 443, type=socket.SOCK_STREAM)
        except OSError:
            raise ValueError("The MCP hostname could not be resolved.") from None
        for _, _, _, _, address in addresses:
            ip = ip_address(address[0])
            if ip.is_global and not ip.is_multicast:
                return str(ip)
        raise ValueError("The HTTPS MCP endpoint must resolve to a public address.")

    def remaining(self):
        seconds = self.deadline - monotonic()
        if seconds <= 0:
            raise ValueError("The MCP request timed out.")
        return seconds

    def exchange(self, method, message=None):
        secure = self.address.scheme == "https"
        connection_class = http.client.HTTPSConnection if secure else http.client.HTTPConnection
        conn = connection_class(self.address.hostname, self.address.port, timeout=self.remaining())
        # Pin the validated address while preserving the TLS hostname and HTTP Host header.
        conn._create_connection = lambda _address, timeout, source_address: socket.create_connection(
            (self.ip, conn.port), timeout, source_address,
        )
        headers = {"Accept": "application/json, text/event-stream", "Content-Type": "application/json"}
        if self.protocol:
            headers["MCP-Protocol-Version"] = self.protocol
        if self.session:
            headers["Mcp-Session-Id"] = self.session
        body = None if message is None else json.dumps(message, allow_nan=False)
        try:
            conn.request(method, self.address.path or "/", body=body, headers=headers)
            sock = conn.sock
            with conn.getresponse() as response:
                if method == "DELETE":
                    return None
                if response.status in (401, 403):
                    raise ValueError("The MCP endpoint denied access or requires authentication.")
                if response.status not in (200, 202, 204):
                    raise ValueError(f"The MCP endpoint returned HTTP {response.status}.")
                if "id" not in message:
                    return None
                session = response.getheader("Mcp-Session-Id")
                if session and not re.fullmatch(r"[!-~]{1,1024}", session):
                    raise ValueError("The MCP endpoint returned an invalid session ID.")
                if session:
                    self.session = session
                return self.read_response(response, sock, message["id"])
        except (OSError, http.client.HTTPException):
            raise ValueError("The MCP endpoint could not be reached or timed out.") from None
        finally:
            conn.close()

    def read_response(self, response, sock, request_id):
        content_type = response.getheader("Content-Type", "").partition(";")[0].strip().lower()
        if content_type not in ("application/json", "text/event-stream"):
            raise ValueError("The response is not an MCP Streamable HTTP message.")
        data = bytearray()
        total = 0
        event = []
        while True:
            timeout = self.remaining()
            if sock is not None:
                sock.settimeout(timeout)
            chunk = response.read1(8192)
            if not chunk:
                break
            total += len(chunk)
            if total > self.max_body_bytes:
                raise ValueError("The MCP response exceeded 128 KB.")
            data.extend(chunk)
            if content_type == "text/event-stream":
                while b"\n" in data:
                    line, _, rest = data.partition(b"\n")
                    data = rest
                    line = line.removesuffix(b"\r")
                    if line.startswith(b"data:"):
                        event.append(line[5:].removeprefix(b" "))
                    elif not line and event:
                        message = self.decode(b"\n".join(event))
                        if message.get("id") == request_id:
                            return message
                        event.clear()
        if content_type == "application/json":
            message = self.decode(data)
            if message.get("id") == request_id:
                return message
        raise ValueError("The MCP endpoint did not answer the request.")

    @staticmethod
    def decode(body):
        try:
            message = json.loads(body, parse_constant=MCPConnection.invalid_number)
        except (ValueError, UnicodeError, RecursionError):
            raise ValueError("The MCP endpoint returned invalid JSON.") from None
        if not isinstance(message, dict) or message.get("jsonrpc") != "2.0":
            raise ValueError("The endpoint did not return an MCP JSON-RPC message.")
        return message

    @staticmethod
    def invalid_number(_value):
        raise ValueError("Invalid JSON number")

    def request(self, method, params):
        self.request_id += 1
        response = self.exchange("POST", {
            "jsonrpc": "2.0", "id": self.request_id, "method": method, "params": params,
        })
        if "error" in response or not isinstance(response.get("result"), dict):
            raise ValueError(f"The MCP endpoint rejected {method}.")
        return response["result"]

    def open(self):
        info = self.request("initialize", {
            "protocolVersion": self.protocols[0], "capabilities": {},
            "clientInfo": {"name": "Sotto", "version": "1.0"},
        })
        self.protocol = info.get("protocolVersion")
        if self.protocol not in self.protocols:
            raise ValueError("The MCP endpoint uses an unsupported protocol version.")
        self.exchange("POST", {"jsonrpc": "2.0", "method": "notifications/initialized"})
        capabilities = info.get("capabilities")
        return isinstance(capabilities, dict) and "tools" in capabilities

    def close(self):
        if self.session and self.deadline - monotonic() > .2:
            self.deadline = min(self.deadline, monotonic() + .5)
            try:
                self.exchange("DELETE")
            except ValueError:
                pass

    def discover(self):
        tools = []
        names = set()
        params = {}
        for _ in range(5):
            result = self.request("tools/list", params)
            page = result.get("tools")
            if not isinstance(page, list):
                raise ValueError("The MCP endpoint returned an invalid tool list.")
            for tool in page:
                if not isinstance(tool, dict) or not isinstance(tool.get("name"), str):
                    continue
                name = tool["name"]
                if not re.fullmatch(r"[A-Za-z0-9_.-]{1,128}", name):
                    continue
                if name in names:
                    raise ValueError("The MCP endpoint returned duplicate tool names.")
                names.add(name)
                description = tool.get("description")
                hints = tool.get("annotations")
                schema = tool.get("inputSchema")
                tools.append({
                    "name": name,
                    "description": description[:500] if isinstance(description, str) else "",
                    "readOnly": isinstance(hints, dict) and hints.get("readOnlyHint") is True,
                    "inputSchema": schema if isinstance(schema, dict) and len(json.dumps(schema)) <= 4096 else {},
                })
                if len(tools) == 40:
                    return tools
            cursor = result.get("nextCursor")
            if not isinstance(cursor, str) or not cursor or len(cursor) > 1024:
                break
            params = {"cursor": cursor}
        return tools


class WorkspaceProfiles:
    def __init__(self, path=STATE_FILE):
        self.path = Path(path)
        self.lock = RLock()
        self.connections = BoundedSemaphore(3)

    def get_config(self):
        with self.lock:
            try:
                fd = os.open(self.path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            except FileNotFoundError:
                return initial_config()
            except OSError:
                raise ValueError("AI workspace settings could not be read.") from None
            try:
                with os.fdopen(fd, "rb") as file:
                    info = os.fstat(file.fileno())
                    if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                            or info.st_mode & 0o077 or info.st_size > MAX_CONFIG_BYTES):
                        raise ValueError
                    config = json.load(file)
                if not isinstance(config, dict):
                    raise ValueError
                for name, limit in LIMITS.items():
                    if not isinstance(config.get(name), list) or len(config[name]) > limit:
                        raise ValueError
                    if any(not isinstance(item, dict) or not isinstance(item.get("id"), str) for item in config[name]):
                        raise ValueError
                return config
            except (OSError, ValueError, RecursionError):
                raise ValueError("AI workspace settings could not be read.") from None

    def write(self, config):
        temp = None
        try:
            serialized = json.dumps(config, ensure_ascii=False, allow_nan=False)
            if len(serialized.encode("utf-8")) > MAX_CONFIG_BYTES:
                raise ValueError("AI workspace settings exceed the storage limit.")
            self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            with NamedTemporaryFile("w", encoding="utf-8", prefix=".ai-profiles-",
                                    dir=self.path.parent, delete=False) as file:
                temp = Path(file.name)
                file.write(serialized)
                file.flush()
                os.fsync(file.fileno())
            os.replace(temp, self.path)
        except OSError:
            raise ValueError("AI workspace settings could not be saved.") from None
        except (UnicodeError, RecursionError):
            raise ValueError("AI workspace settings contain unsupported characters.") from None
        finally:
            if temp:
                temp.unlink(missing_ok=True)

    @staticmethod
    def find(entries, item_id):
        record = next((entry for entry in entries if entry["id"] == item_id), None)
        if record is None:
            raise ValueError("This AI workspace item no longer exists.")
        return record

    @staticmethod
    def clean_item(category, item, current, config):
        current = current or {}
        item = current | item
        cleaned = {"id": current.get("id") or uuid4().hex, "name": text_field(item, "name", 60, required=True)}
        if category == "connectors":
            url = endpoint(item.get("url")).geturl()
            unchanged = current.get("url") == url
            return cleaned | {"url": url, "enabled": enabled_field(item, True),
                              "tools": current["tools"] if unchanged else [],
                              "status": current["status"] if unchanged else "untested",
                              "error": current.get("error", "") if unchanged else ""}
        cleaned |= {
            "nameEn": text_field(item, "nameEn", 60),
            "description": text_field(item, "description", 240),
            "descriptionEn": text_field(item, "descriptionEn", 240),
            "builtIn": current.get("builtIn", False),
        }
        if category == "skills":
            return cleaned | {"instructions": text_field(item, "instructions", 6000, required=True),
                              "enabled": enabled_field(item, True)}
        selected = item.get("skills", [])
        known = {skill["id"] for skill in config["skills"]}
        if (not isinstance(selected, list) or len(selected) > 8
                or any(not isinstance(skill_id, str) or skill_id not in known for skill_id in selected)):
            raise ValueError("Select up to eight existing skills.")
        return cleaned | {"rules": text_field(item, "rules", 4000), "skills": list(dict.fromkeys(selected)),
                          "icon": text_field(item, "icon", 24) or "sparkles"}

    def manage_config(self, data):
        action = data.get("action")
        if action in ("test-connector", "call-tool"):
            return self.run_mcp(action, data)
        if not isinstance(action, str):
            raise ValueError("Unknown AI workspace action.")
        operation, _, singular = action.partition("-")
        category = singular + "s"
        if operation not in ("save", "delete") or category not in LIMITS:
            raise ValueError("Unknown AI workspace action.")
        with self.lock:
            config = self.get_config()
            entries = config[category]
            if operation == "delete":
                item = self.find(entries, data.get("id"))
                if item.get("builtIn"):
                    raise ValueError("Built-in items cannot be removed.")
                entries.remove(item)
                if category == "skills":
                    for assistant in config["assistants"]:
                        if item["id"] in assistant["skills"]:
                            assistant["skills"].remove(item["id"])
            else:
                item = data.get("item")
                if not isinstance(item, dict):
                    raise ValueError("Missing AI workspace settings.")
                item_id = data.get("id") or item.get("id")
                current = self.find(entries, item_id) if item_id else None
                cleaned = self.clean_item(category, item, current, config)
                if current:
                    entries[entries.index(current)] = cleaned
                elif len(entries) < LIMITS[category]:
                    entries.append(cleaned)
                else:
                    raise ValueError(f"The limit for {category} is {LIMITS[category]}.")
            self.write(config)
            return config

    def assistant_context(self, assistant_id):
        if not assistant_id:
            return ""
        config = self.get_config()
        profile = self.find(config["assistants"], assistant_id)
        sections = [profile["rules"]] if profile["rules"] else []
        for skill in config["skills"]:
            if skill["id"] in profile["skills"] and skill["enabled"]:
                sections.append(f"Skill: {skill['nameEn'] or skill['name']}\n{skill['instructions']}")
        return "\n\n".join(sections)

    def run_mcp(self, action, data):
        item_id = data.get("id")
        connector = self.find(self.get_config()["connectors"], item_id)
        testing = action == "test-connector"
        tool_name = data.get("tool")
        arguments = data.get("arguments", {})
        if not testing:
            if not connector["enabled"] or connector["status"] != "connected":
                raise ValueError("Enable and test the MCP endpoint before calling tools.")
            if not any(tool["name"] == tool_name and tool["readOnly"] for tool in connector["tools"]):
                raise ValueError("This tool is not listed as read-only.")
            try:
                if not isinstance(arguments, dict) or len(json.dumps(arguments, allow_nan=False)) > 8192:
                    raise ValueError
            except (ValueError, RecursionError):
                raise ValueError("Tool arguments must be an object no larger than 8 KB.") from None
        if not self.connections.acquire(blocking=False):
            raise ValueError("Too many MCP requests are in progress.")
        session = None
        try:
            session = MCPConnection(connector["url"])
            has_tools = session.open()
            tools = session.discover() if has_tools else []
            if not testing:
                if not any(tool["name"] == tool_name and tool["readOnly"] for tool in tools):
                    raise ValueError("The tool is no longer listed as read-only. Test the endpoint again.")
                current = self.find(self.get_config()["connectors"], item_id)
                if current["url"] != connector["url"] or not current["enabled"] or current["status"] != "connected":
                    raise ValueError("The MCP endpoint configuration changed. Try again.")
                return {"result": session.request("tools/call", {"name": tool_name, "arguments": arguments})}
            status, error = "connected", ""
        except ValueError as failure:
            if not testing:
                raise
            status, error, tools = "error", str(failure), []
        finally:
            if session:
                session.close()
            self.connections.release()
        with self.lock:
            config = self.get_config()
            current = self.find(config["connectors"], item_id)
            if current["url"] != connector["url"]:
                raise ValueError("The MCP endpoint configuration changed. Try again.")
            current.update(status=status, error=error, tools=tools)
            self.write(config)
            return config


_profiles = WorkspaceProfiles()
get_config = _profiles.get_config
manage_config = _profiles.manage_config
assistant_context = _profiles.assistant_context
