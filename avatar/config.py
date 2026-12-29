"""Ustawienia usługi avatara. Postacie, styl odpowiedzi i wymowa — konfiguracja.yaml."""
import os
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = Path(__file__).resolve().parent / "web"
VOICES_DIR = ROOT / "data" / "voices"  # głosy Piper: pl_PL-<nazwa>-medium.onnx
WHISPER_MODEL = os.environ.get("RB_WHISPER_MODEL", "mlx-community/whisper-large-v3-turbo")

AGENT_URL = os.environ.get("RB_AGENT_URL", "http://127.0.0.1:8770")
BASE = os.environ.get("RB_BAZA", "releaseboss")  # o której bazie wiedzy rozmawia avatar

_config = yaml.safe_load((Path(__file__).parent / "konfiguracja.yaml").read_text(encoding="utf-8"))
AVATARS: dict[str, dict] = _config["postacie"]
SPOKEN: str = _config["mowa"]
EMOTIONS: str = _config["emocje"]
VOCABULARY: str = _config["slownictwo"]
PRONUNCIATION: dict[str, str] = _config["wymowa"]
