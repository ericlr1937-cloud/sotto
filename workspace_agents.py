"""Run allowlisted local Agent Client Protocol adapters for text chat."""

import json
import os
from pathlib import Path
import platform
import select
import shutil
import signal
import stat
import subprocess
import tempfile
import threading
import time

from assistant_chat import selected_messages, worker_installed
from openai_responses import OpenAIError, local_setting


AGENTS = {
    "codex": ("Codex", "codex-acp", ()),
    "claude": ("Claude Code", "claude-agent-acp", ()),
    "gemini": ("Gemini CLI", "gemini", ("--acp",)),
    "hermes": ("Hermes Agent", "hermes", ("acp",)),
}
SANDBOX = Path("/usr/bin/sandbox-exec")
AION_RUNTIME = Path("/Applications/AionUi.app/Contents/Resources/bundled-aioncore")
TURN_LIMIT = 110
HANDSHAKE_LIMIT = 25
MAX_LINE = 512 * 1024
MAX_ANSWER = 20_000
ACTIVE_TURN = threading.Lock()


class AgentError(Exception):
    pass


def tool_path():
    return os.pathsep.join(map(str, (
        Path.home() / ".local/bin", Path.home() / ".cargo/bin",
        "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin",
    )))


def launch_command(agent):
    if agent not in AGENTS or platform.system() != "Darwin" or not SANDBOX.is_file():
        return None
    _, program, flags = AGENTS[agent]
    executable = shutil.which(program, path=tool_path())
    if not executable and agent in {"codex", "claude"}:
        runtime = f"darwin-{platform.machine().replace('x86_64', 'x64')}"
        bundled = (AION_RUNTIME / runtime / "managed-resources" / "acp" / program).glob(
            f"*/{runtime}/node_modules/.bin/{program}"
        )
        executable = next((str(path) for path in sorted(bundled, reverse=True)
                           if path.is_file() and os.access(path, os.X_OK)), None)
    if executable and agent in {"codex", "claude", "gemini"} and not shutil.which("node", path=tool_path()):
        return None
    return [executable, *flags] if executable else None


def list_agents():
    pi_ready = bool(shutil.which("node", path=tool_path())) and worker_installed()
    agents = [{
        "id": "pi", "name": "Pi", "protocol": "built-in", "available": pi_ready,
        "detail": "使用在 AI 配置中选定的模型",
        "detailEn": "Uses the model selected in AI configuration",
    }]
    for agent, (name, program, _) in AGENTS.items():
        available = bool(launch_command(agent))
        agents.append({
            "id": agent, "name": name, "protocol": "ACP", "available": available,
            "detail": "已发现本机适配器 · 建立会话时检查凭据" if available else "本机缺少可运行的适配器",
            "detailEn": "Local adapter found · credentials checked on send" if available
            else "No supported local adapter found",
            "command": program,
        })
    return agents


def copy_local_auth(source, destination):
    """Seed transient CLI credentials without changing the original login."""
    try:
        fd = os.open(source, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError:
        return
    with os.fdopen(fd, "rb") as auth:
        info = os.fstat(auth.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or not 0 < info.st_size <= MAX_LINE:
            return
        content = auth.read(MAX_LINE + 1)
        if len(content) > MAX_LINE:
            return
    fd = os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as target:
        target.write(content)


def session_environment(agent, state):
    source_home = Path.home()
    auth_dir = state / {"codex": ".codex", "claude": ".claude", "gemini": ".gemini", "hermes": ".hermes"}[agent]
    auth_dir.mkdir(mode=0o700)
    env = {
        "HOME": str(state), "XDG_CONFIG_HOME": str(state / "config"),
        "XDG_DATA_HOME": str(state / "data"), "XDG_CACHE_HOME": str(state / "cache"),
        "TMPDIR": str(state), "PATH": tool_path(), "LANG": "en_US.UTF-8",
        "NO_COLOR": "1", "CI": "1",
    }
    api_vars = {
        "codex": ("CODEX_API_KEY", "OPENAI_API_KEY"),
        "claude": ("ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"),
        "gemini": ("GEMINI_API_KEY", "GOOGLE_API_KEY"),
        "hermes": ("NOUS_API_KEY", "OPENROUTER_API_KEY"),
    }[agent]
    env.update({name: os.environ[name] for name in api_vars if os.environ.get(name)})
    if agent == "codex" and not any(name in env for name in api_vars):
        if key := local_setting("OPENAI_API_KEY"):
            env["OPENAI_API_KEY"] = key
    credential_file = {
        "codex": "auth.json", "claude": ".credentials.json", "gemini": "oauth_creds.json", "hermes": "auth.json",
    }[agent]
    if not any(name in env for name in api_vars):
        copy_local_auth(source_home / auth_dir.name / credential_file, auth_dir / credential_file)
    if agent == "codex":
        env["CODEX_HOME"] = str(auth_dir)
        (auth_dir / "config.toml").write_text(
            'approval_policy = "untrusted"\nsandbox_mode = "read-only"\n'
            'web_search = "disabled"\ncli_auth_credentials_store = "file"\n[history]\npersistence = "none"\n',
            encoding="utf-8",
        )
    elif agent == "claude":
        env.update({"CLAUDE_CONFIG_DIR": str(auth_dir), "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1"})
    elif agent == "gemini":
        env.update({"GEMINI_CLI_HOME": str(state), "GEMINI_FORCE_FILE_STORAGE": "true", "NO_BROWSER": "true"})
        auth_type = "gemini-api-key" if any(name in env for name in api_vars) else "oauth-personal"
        policies = auth_dir / "policies"
        policies.mkdir()
        (policies / "deny.toml").write_text('[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 999\n', encoding="utf-8")
        settings = auth_dir / "settings.json"
        settings.write_text(json.dumps({
            "security": {"auth": {"selectedType": auth_type}, "disableYoloMode": True},
            "tools": {"core": ["sotto_no_tools"]}, "mcpServers": {},
            "hooksConfig": {"enabled": False}, "general": {"enableAutoUpdate": False},
            "telemetry": {"enabled": False}, "context": {"fileName": "SOTTO_NO_CONTEXT_FILE"},
        }), encoding="utf-8")
    else:
        env.update({"HERMES_HOME": str(auth_dir), "HERMES_DISABLE_LAZY_INSTALLS": "1"})
        # JSON is valid YAML. The isolated profile starts without any MCP servers, hooks, or agent tools.
        (auth_dir / "config.yaml").write_text(json.dumps({
            "platform_toolsets": {"acp": ["sotto_no_tools"]}, "mcp_servers": {},
            "agent": {"disabled_toolsets": ["hermes-acp"]}, "security": {"allow_lazy_installs": False},
            "memory": {"memory_enabled": False, "user_profile_enabled": False},
        }), encoding="utf-8")
    return env


def macos_command(command, state, workspace, agent):
    executable = Path(command[0]).resolve()
    install = (next((part for part in executable.parents if part.name == "node_modules"), executable.parent))
    # An AionUi adapter can load a platform package beside its own scoped npm package.
    if AION_RUNTIME in executable.parents:
        install = next(part for part in executable.parents if part.name == "node_modules")
    elif agent == "hermes":
        install = executable.parent.parent
    if install == Path.home() or install in Path.home().parents:
        raise AgentError("assistant_agent_unavailable")

    install_rule = f"(subpath {json.dumps(str(install), ensure_ascii=False)})"
    runtime = shutil.which("node", path=tool_path()) if agent != "hermes" else str(executable.parent / "python")
    process_paths = [Path(runtime).resolve()]
    if agent == "hermes" and "Python.framework" in process_paths[0].parts:
        process_paths.append(process_paths[0].parent.parent / "Resources/Python.app/Contents/MacOS/Python")
    runtime_rules = " ".join(f"(literal {json.dumps(str(path), ensure_ascii=False)})" for path in process_paths)
    profile = f"""(version 1)
    (allow default)
    (deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/Applications")
        (subpath "/private/var/folders") (subpath "/private/tmp") (subpath "/Library"))
    (deny file-write*)
    (allow file-read-data (subpath (param "STATE")) (subpath (param "WORKSPACE")) {install_rule}
        (subpath "/Library/Apple/System/Library"))
    (allow file-write* (subpath (param "STATE")) (subpath (param "WORKSPACE")) (literal "/dev/null"))
    (deny process-exec)
    (allow process-exec (literal "/usr/bin/env") {runtime_rules} {install_rule})
    (deny network-outbound (remote ip "localhost:*"))
    """
    return [str(SANDBOX), "-D", f"STATE={state}", "-D", f"WORKSPACE={workspace}", "-p", profile, *command]


class ACP:
    def __init__(self, process):
        self.process = process
        self.sequence = 0
        self.buffer = bytearray()
        self.permission_denied = False
        os.set_blocking(process.stdin.fileno(), False)

    def write(self, message, deadline):
        payload = memoryview((json.dumps({"jsonrpc": "2.0", **message}, ensure_ascii=True) + "\n").encode("ascii"))
        while payload:
            remaining = deadline - time.monotonic()
            if remaining <= 0 or not select.select([], [self.process.stdin], [], remaining)[1]:
                raise AgentError("assistant_timeout")
            payload = payload[os.write(self.process.stdin.fileno(), payload):]

    def events(self, deadline):
        while (remaining := deadline - time.monotonic()) > 0:
            newline = self.buffer.find(b"\n")
            if newline != -1:
                if newline > MAX_LINE:
                    raise AgentError("assistant_agent_unavailable")
                line = self.buffer[:newline]
                del self.buffer[:newline + 1]
                if payload := line.strip():
                    event = json.loads(payload)
                    if not isinstance(event, dict) or event.get("jsonrpc") != "2.0":
                        raise AgentError("assistant_agent_unavailable")
                    yield event
                continue
            if len(self.buffer) > MAX_LINE:
                raise AgentError("assistant_agent_unavailable")
            if not select.select([self.process.stdout], [], [], min(remaining, 8))[0]:
                yield None
                continue
            chunk = self.process.stdout.read1(8192)
            if not chunk:
                raise AgentError("assistant_agent_unavailable")
            self.buffer.extend(chunk)
        raise AgentError("assistant_timeout")

    def request(self, method, params, deadline):
        self.sequence += 1
        request_id = self.sequence
        self.write({"id": request_id, "method": method, "params": params}, deadline)
        for event in self.events(deadline):
            if event is None:
                yield None
            elif "method" in event and "id" in event:
                if event["method"] == "session/request_permission":
                    self.permission_denied = True
                    options = event.get("params", {}).get("options", [])
                    reject = next((option["optionId"] for option in options if isinstance(option, dict)
                                   and option.get("kind") == "reject_once" and isinstance(option.get("optionId"), str)), None)
                    outcome = {"outcome": "selected", "optionId": reject} if reject else {"outcome": "cancelled"}
                    self.write({"id": event["id"], "result": {"outcome": outcome}}, deadline)
                else:
                    self.write({"id": event["id"], "error": {"code": -32601, "message": "Method not available"}}, deadline)
            elif event.get("id") == request_id:
                if error := event.get("error"):
                    details = error.get("data", {})
                    message = f"{error.get('message', '')} {details}".lower()
                    if error.get("code") in (-32000, 401, 403) or any(term in message for term in (
                        "authenticat", "invalid api key", "not logged in", "login required", "credentials",
                        "no provider", "no api key", "api key required",
                    )):
                        raise AgentError("assistant_agent_auth_required")
                    raise AgentError("assistant_agent_permission_denied" if self.permission_denied else "assistant_agent_unavailable")
                result = event.get("result")
                if not isinstance(result, dict):
                    raise AgentError("assistant_agent_unavailable")
                yield result
                return
            elif event.get("method") == "session/update":
                yield event

    def handshake(self, method, params):
        for response in self.request(method, params, time.monotonic() + HANDSHAKE_LIMIT):
            if response is not None and response.get("method") != "session/update":
                return response


def stop_process(process):
    # The child may have launched its SDK even after the transport exits.
    try:
        os.killpg(process.pid, signal.SIGTERM)
        process.wait(timeout=0.5)
    except (ProcessLookupError, PermissionError, subprocess.TimeoutExpired):
        pass
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    except PermissionError:
        if process.poll() is None:
            process.kill()
    process.wait()
    process.stdin.close()
    process.stdout.close()


def run_turn(command, agent, messages):
    with tempfile.TemporaryDirectory(prefix="sotto-acp-") as temp_dir:
        parent = Path(temp_dir).resolve()
        state = parent / "state"
        workspace = parent / "workspace"
        state.mkdir(mode=0o700)
        workspace.mkdir(mode=0o700)
        env = session_environment(agent, state)
        process = subprocess.Popen(
            macos_command(command, state, workspace, agent), cwd=workspace, env=env,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, start_new_session=True,
        )
        try:
            acp = ACP(process)
            initialized = acp.handshake("initialize", {
                "protocolVersion": 1, "clientCapabilities": {},
                "clientInfo": {"name": "sotto", "version": "1.0.0"},
            })
            if initialized.get("protocolVersion") != 1:
                raise AgentError("assistant_agent_unavailable")
            params = {"cwd": str(workspace), "mcpServers": []}
            if agent == "claude":
                params["_meta"] = {"disableBuiltInTools": True}
            session = acp.handshake("session/new", params)
            session_id = session.get("sessionId")
            if not isinstance(session_id, str) or not session_id:
                raise AgentError("assistant_agent_unavailable")
            current = "User message:\n" + messages[-1]["text"]
            history = [{"role": message["role"], "text": message["text"]} for message in messages[:-1]]
            prompt = [{"type": "text", "text": current}]
            if history:
                prompt.insert(0, {"type": "text", "text": "Prior messages in this conversation (JSON):\n" + json.dumps(history, ensure_ascii=False)})
            text = ""
            for event in acp.request("session/prompt", {"sessionId": session_id, "prompt": prompt}, time.monotonic() + TURN_LIMIT):
                if event is None:
                    yield {"type": "keepalive"}
                elif event.get("method") == "session/update":
                    update_params = event.get("params", {})
                    update = update_params.get("update", {})
                    if update_params.get("sessionId") != session_id or update.get("sessionUpdate") != "agent_message_chunk":
                        continue
                    content = update.get("content", {})
                    if content.get("type") == "text" and isinstance(content.get("text"), str):
                        delta = content["text"].encode("utf-8", errors="replace").decode("utf-8")[:MAX_ANSWER - len(text)]
                        if delta:
                            text += delta
                            yield {"type": "delta", "text": delta}
                else:
                    if event.get("stopReason") in {"refusal", "cancelled"} and acp.permission_denied:
                        raise AgentError("assistant_agent_permission_denied")
                    if not text.strip():
                        raise AgentError("assistant_empty_response")
                    yield {"type": "done", "text": text, "model": AGENTS[agent][0]}
        finally:
            stop_process(process)


def stream_agent_turn(data):
    try:
        agent = data.get("agent")
        if not isinstance(agent, str) or agent not in AGENTS:
            raise AgentError("assistant_agent_unavailable")
        if data.get("agentConsent") is not True:
            raise AgentError("assistant_agent_consent_required")
        command = launch_command(agent)
        if not command:
            raise AgentError("assistant_agent_unavailable")
        messages, attachments = selected_messages(data)
        if attachments:
            raise AgentError("assistant_agent_attachments_unsupported")
        if not ACTIVE_TURN.acquire(blocking=False):
            raise AgentError("assistant_agent_busy")
        try:
            yield from run_turn(command, agent, messages)
        finally:
            ACTIVE_TURN.release()
    except OpenAIError as error:
        yield {"type": "error", "error": error.code}
    except AgentError as error:
        yield {"type": "error", "error": str(error)}
    except (OSError, ValueError, AttributeError, TypeError):
        yield {"type": "error", "error": "assistant_agent_unavailable"}
