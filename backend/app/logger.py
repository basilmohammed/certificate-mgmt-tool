import logging
import re
from datetime import datetime
from app.config import USER_LOGS_DIR

LOG_FILE = USER_LOGS_DIR / "diagnostic_log.txt"

_logger = logging.getLogger("cert_tool")
_logger.setLevel(logging.INFO)

def setup_logger() -> None:
    if not _logger.handlers:
        handler = logging.FileHandler(LOG_FILE, encoding="utf-8")
        formatter = logging.Formatter("%(asctime)s | %(levelname)s | %(message)s", datefmt="%Y-%m-%d %H:%M:%S")
        handler.setFormatter(formatter)
        _logger.addHandler(handler)

def mask_pii(value: str) -> str:
    """Mask names, phone numbers, or IDs while keeping length/shape recognizable."""
    text = str(value).strip()
    if not text:
        return ""
    if re.fullmatch(r"\+?\d[\d\s\-]{5,}", text):
        digits = re.sub(r"\D", "", text)
        return "*" * max(0, len(digits) - 4) + digits[-4:]
    parts = text.split()
    return " ".join(p + "*" * max(1, len(p) - 1) for p in parts)

def log_event(event: str, details: str = "", level: str = "INFO") -> None:
    setup_logger()
    message = f"[{event}] {details}".strip()
    if level.upper() == "ERROR":
        _logger.error(message)
    elif level.upper() == "WARNING":
        _logger.warning(message)
    else:
        _logger.info(message)