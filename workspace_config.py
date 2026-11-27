"""Keep writable provider settings outside a packaged Sotto app."""

from pathlib import Path


WORKSPACE = Path(__file__).resolve().parent
APP_SUPPORT = Path.home() / "Library" / "Application Support" / "Sotto"
PACKAGED = (WORKSPACE.name, WORKSPACE.parent.name, WORKSPACE.parent.parent.name) == (
    "Workspace", "Resources", "Contents",
)


def config_path(name):
    return (APP_SUPPORT if PACKAGED else WORKSPACE) / name
