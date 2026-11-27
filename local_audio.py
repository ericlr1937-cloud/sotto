"""Report the local Mac's current Core Audio input and output names."""

import json
import subprocess
import sys
import threading
import time


class LocalAudioStatus:
    def __init__(self):
        self.lock = threading.Lock()
        self.checked = float("-inf")
        self.devices = {}

    def current(self):
        if sys.platform != "darwin":
            return {}
        with self.lock:
            if time.monotonic() - self.checked >= 2:
                self.devices = self.read_defaults()
                self.checked = time.monotonic()
            return self.devices

    @staticmethod
    def read_defaults():
        try:
            report = subprocess.run(
                ["/usr/sbin/system_profiler", "-json", "SPAudioDataType"],
                capture_output=True, check=True, timeout=3,
            )
            devices = [device for category in json.loads(report.stdout)["SPAudioDataType"]
                       for device in category.get("_items", [])]
            return {
                kind + "Label": next((device["_name"] for device in devices
                                      if device.get(f"coreaudio_default_audio_{kind}_device") == "spaudio_yes"), "")
                for kind in ("input", "output")
            }
        except (OSError, subprocess.SubprocessError, KeyError, ValueError, TypeError):
            return {}
