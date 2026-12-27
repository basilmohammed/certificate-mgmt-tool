import json
import shutil
from copy import deepcopy
from pathlib import Path
from platformdirs import user_data_dir

APP_NAME = "CertificateManagementTool"
BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(user_data_dir(APP_NAME, appauthor=False))

USER_CONFIG_DIR = DATA_DIR / "config"
USER_TEMPLATES_DIR = DATA_DIR / "templates"
USER_LOGS_DIR = DATA_DIR / "logs"

def init_workspace_storage() -> None:
    """Ensure writable user data folders and seed default JSON configs exist."""
    for folder in (USER_CONFIG_DIR, USER_TEMPLATES_DIR, USER_LOGS_DIR):
        folder.mkdir(parents=True, exist_ok=True)

    for filename in ("profiles.json", "settings.json"):
        target = USER_CONFIG_DIR / filename
        if not target.exists():
            shutil.copy2(BASE_DIR / "config" / filename, target)

def load_json(filename: str) -> dict:
    with open(USER_CONFIG_DIR / filename, "r", encoding="utf-8") as f:
        return json.load(f)

def save_json(filename: str, data: dict) -> None:
    target = USER_CONFIG_DIR / filename
    tmp = target.with_suffix(".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    tmp.replace(target)

def get_resolved_profiles() -> list[dict]:
    """Merge each profile with its doc_type_defaults and inject council_title."""
    data = load_json("profiles.json")
    defaults_map = data.get("doc_type_defaults", {})
    resolved = []
    for prof in data.get("profiles", []):
        base = deepcopy(defaults_map.get(prof["doc_type"], {}))
        merged = {**base, **prof}
        if "council_title" in prof and "body_frame" in merged.get("layout", {}):
            merged["layout"]["body_frame"]["template"] = (
                merged["layout"]["body_frame"]["template"]
                .replace("{COUNCIL_TITLE}", prof["council_title"])
            )
        resolved.append(merged)
    return resolved