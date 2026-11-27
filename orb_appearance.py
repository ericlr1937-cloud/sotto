"""Store the orb appearance shared by Sotto's browser and Mac companion."""

import json
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from threading import Lock


STATE_FILE = Path.home() / "Library/Application Support/Sotto/orb-appearance.json"
DEFAULT_APPEARANCE = {
    "material": "particles-orb",
    "size": 110,
    "response": 20,
    "color": "#a58cff",
    "density": "medium",
    "motion": True,
}
MATERIALS = ("particles-orb", "siri-sheet", "aura-field", "galaxy-orb", "grain-orb", "coral", "pearl", "wave")


def validate_patch(data):
    if not isinstance(data, dict) or not data or data.keys() - DEFAULT_APPEARANCE.keys():
        raise ValueError("orb_invalid_appearance")
    validators = {
        "material": lambda value: value in MATERIALS,
        "size": lambda value: type(value) is int and 90 <= value <= 120 and value % 5 == 0,
        "response": lambda value: type(value) is int and 0 <= value <= 35,
        "color": lambda value: isinstance(value, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", value),
        "density": lambda value: value in ("low", "medium", "high"),
        "motion": lambda value: type(value) is bool,
    }
    if any(not validators[field](value) for field, value in data.items()):
        raise ValueError("orb_invalid_appearance")
    return {**data, "color": data["color"].lower()} if "color" in data else data


class OrbAppearance:
    def __init__(self):
        self.path = Path(os.environ.get("SOTTO_ORB_STATE", STATE_FILE))
        self.lock = Lock()

    def read(self):
        try:
            saved = validate_patch(json.loads(self.path.read_text(encoding="utf-8")))
        except (FileNotFoundError, ValueError):
            saved = {}
        return {"appearance": {**DEFAULT_APPEARANCE, **saved}, "configured": bool(saved)}

    def update(self, data):
        patch = validate_patch(data)
        with self.lock:
            appearance = {**self.read()["appearance"], **patch}
            self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            temporary = None
            try:
                with NamedTemporaryFile("w", encoding="utf-8", dir=self.path.parent,
                                        prefix=".orb-appearance-", delete=False) as file:
                    temporary = Path(file.name)
                    json.dump(appearance, file)
                os.replace(temporary, self.path)
            finally:
                if temporary is not None:
                    temporary.unlink(missing_ok=True)
        return {"appearance": appearance, "configured": True}
