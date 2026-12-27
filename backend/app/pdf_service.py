import io
import re
from pathlib import Path
from typing import Callable, Optional
from xml.sax.saxutils import escape

from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT, TA_RIGHT
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch, mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Frame, Paragraph

from app.config import BASE_DIR, USER_TEMPLATES_DIR
from app.logger import log_event

ALIGN_MAP = {
    "left": TA_LEFT,
    "center": TA_CENTER,
    "right": TA_RIGHT,
    "justify": TA_JUSTIFY,
}

_FONTS_REGISTERED = False
_FONT_REGULAR = "Helvetica"
_FONT_BOLD = "Helvetica-Bold"

def register_fonts() -> None:
    global _FONTS_REGISTERED, _FONT_REGULAR, _FONT_BOLD
    if _FONTS_REGISTERED:
        return
    fonts_dir = BASE_DIR / "assets" / "fonts"
    reg_path = fonts_dir / "DejaVuSans.ttf"
    bold_path = fonts_dir / "DejaVuSans-Bold.ttf"

    if reg_path.exists():
        pdfmetrics.registerFont(TTFont("DejaVuSans", str(reg_path)))
        _FONT_REGULAR = "DejaVuSans"
        if bold_path.exists():
            pdfmetrics.registerFont(TTFont("DejaVuSans-Bold", str(bold_path)))
            pdfmetrics.registerFontFamily("DejaVuSans", normal="DejaVuSans", bold="DejaVuSans-Bold")
            _FONT_BOLD = "DejaVuSans-Bold"
    _FONTS_REGISTERED = True

def to_points(value: float, unit: str) -> float:
    return value * inch if unit == "in" else value * mm

def resolve_page_dimensions(profile: dict, preset: dict) -> tuple[float, float]:
    width_pt = to_points(preset["width"], preset["unit"])
    height_pt = to_points(preset["height"], preset["unit"])

    orientation = (
        profile.get("overrides", {}).get("orientation")
        or profile.get("default_orientation", "portrait")
    ).lower()

    if orientation == "landscape" and width_pt < height_pt:
        width_pt, height_pt = height_pt, width_pt
    elif orientation == "portrait" and width_pt > height_pt:
        width_pt, height_pt = height_pt, width_pt

    return width_pt, height_pt

def resolve_template_path(profile: dict) -> Optional[Path]:
    override_img = profile.get("overrides", {}).get("template_image")
    if override_img:
        p = USER_TEMPLATES_DIR / override_img
        if p.exists():
            return p
    default_img = profile.get("default_template")
    if default_img:
        p = BASE_DIR / "assets" / "templates" / default_img
        if p.exists():
            return p
    return None

def render_certificate_page(
    c: canvas.Canvas,
    row: dict,
    row_index: int,
    profile: dict,
    preset: dict,
    include_background: bool,
) -> None:
    page_w, page_h = resolve_page_dimensions(profile, preset)
    offset_x = preset.get("offset_x_mm", 0.0) * mm
    offset_y = preset.get("offset_y_mm", 0.0) * mm

    # 1. Draw background stationery image ONLY during live preview
    if include_background:
        bg_path = resolve_template_path(profile)
        if bg_path:
            c.drawImage(str(bg_path), 0, 0, width=page_w, height=page_h, preserveAspectRatio=False)

    layout = profile["layout"]

    # 2. Standalone fields: REG NUMBER, SerialNo, IssueDate
    standalone_fields = (
        ("reg_number", "REG NUMBER"),
        ("serial_no", "SerialNo"),
        ("issue_date", "IssueDate"),
    )
    for field_key, row_key in standalone_fields:
        if field_key in layout:
            cfg = layout[field_key]
            val = str(row.get(row_key, "")).replace(" 00:00:00", "").strip()
            c.setFont(_FONT_REGULAR, cfg.get("font_size", 11))
            x = (cfg["x_mm"] * mm) + offset_x
            y = (cfg["y_mm"] * mm) + offset_y
            align = cfg.get("align", "left")
            if align == "right":
                c.drawRightString(x, y, val)
            elif align == "center":
                c.drawCentredString(x, y, val)
            else:
                c.drawString(x, y, val)

    # 3. Course-specific body paragraph with XML-escaped placeholders (supports spaces in column names)
    if "body_frame" in layout:
        bf = layout["body_frame"]
        safe_row = {
            k: escape(str(v).replace(" 00:00:00", "").strip())
            for k, v in row.items()
            if not k.startswith("_")
        }

        def _replace_placeholder(match: re.Match) -> str:
            key = match.group(1)
            if key not in safe_row:
                raise ValueError(f"Missing placeholder value '{key}' in row {row_index}")
            return safe_row[key]

        rendered_text = re.sub(r"\{([^}]+)\}", _replace_placeholder, bf["template"])

        style = ParagraphStyle(
            name="CertBody",
            fontName=_FONT_REGULAR,
            fontSize=bf.get("font_size", 14),
            leading=bf.get("leading", 22),
            alignment=ALIGN_MAP.get(bf.get("align", "justify"), TA_JUSTIFY),
        )
        para = Paragraph(rendered_text, style)
        frame = Frame(
            (bf["x_mm"] * mm) + offset_x,
            (bf["y_mm"] * mm) + offset_y,
            bf["width_mm"] * mm,
            bf["height_mm"] * mm,
            leftPadding=0,
            rightPadding=0,
            topPadding=0,
            bottomPadding=0,
            showBoundary=1 if include_background else 0,
        )
        frame.addFromList([para], c)

def generate_pdf_bytes(
    rows: list[dict],
    profile: dict,
    preset: dict,
    include_background: bool = False,
    progress_cb: Optional[Callable[[int, int], None]] = None,
) -> bytes:
    register_fonts()
    page_w, page_h = resolve_page_dimensions(profile, preset)
    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=(page_w, page_h))

    total = len(rows)
    for idx, row in enumerate(rows, start=1):
        try:
            render_certificate_page(c, row, idx, profile, preset, include_background)
            c.showPage()
        except Exception as exc:
            log_event(
                "PDF_RENDER_ERROR",
                f"profile={profile['id']} preset={preset['id']} row_index={idx} error={exc}",
                level="ERROR",
            )
            raise
        if progress_cb:
            progress_cb(idx, total)

    c.save()
    return buffer.getvalue()