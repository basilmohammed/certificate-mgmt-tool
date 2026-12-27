import io
import re
from pathlib import Path
from typing import Callable, Optional
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT, TA_RIGHT
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch, mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Frame, Paragraph, Table, TableStyle

from app.config import BASE_DIR, USER_TEMPLATES_DIR
from app.excel_service import group_rows_for_pdf
from app.logger import log_event

ALIGN_MAP = {
    "left": TA_LEFT,
    "center": TA_CENTER,
    "right": TA_RIGHT,
    "justify": TA_JUSTIFY,
}

TABLE_ALIGN_MAP = {
    "left": "LEFT",
    "center": "CENTER",
    "right": "RIGHT",
}

_FONTS_REGISTERED = False
_REGISTERED_FAMILIES: dict[str, tuple[str, str]] = {}

# Expected font files in backend/assets/fonts/
FONT_SPECS = {
    "DejaVuSans": ("DejaVuSans.ttf", "DejaVuSans-Bold.ttf"),
    "CormorantGaramond": ("CormorantGaramond-Regular.ttf", "CormorantGaramond-Bold.ttf"),
}

def register_fonts() -> None:
    global _FONTS_REGISTERED
    if _FONTS_REGISTERED:
        return

    fonts_dir = BASE_DIR / "assets" / "fonts"
    for family, (reg_file, bold_file) in FONT_SPECS.items():
        reg_path = fonts_dir / reg_file
        bold_path = fonts_dir / bold_file
        if reg_path.exists():
            pdfmetrics.registerFont(TTFont(family, str(reg_path)))
            bold_name = family
            if bold_path.exists():
                bold_name = f"{family}-Bold"
                pdfmetrics.registerFont(TTFont(bold_name, str(bold_path)))
                pdfmetrics.registerFontFamily(family, normal=family, bold=bold_name)
            _REGISTERED_FAMILIES[family] = (family, bold_name)

    _FONTS_REGISTERED = True

def resolve_font_pair(profile: dict) -> tuple[str, str]:
    """Return (regular_font_name, bold_font_name) for the profile, with safe fallbacks."""
    font_cfg = profile.get("font", {})
    for candidate in (font_cfg.get("family"), font_cfg.get("fallback"), "DejaVuSans"):
        if candidate and candidate in _REGISTERED_FAMILIES:
            return _REGISTERED_FAMILIES[candidate]
    return ("Helvetica", "Helvetica-Bold")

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

def _draw_aligned_text(c: canvas.Canvas, x: float, y: float, text: str, align: str) -> None:
    if align == "right":
        c.drawRightString(x, y, text)
    elif align == "center":
        c.drawCentredString(x, y, text)
    else:
        c.drawString(x, y, text)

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
    font_regular, font_bold = resolve_font_pair(profile)

    # 1. Draw background stationery image ONLY during 1-Record Live Preview
    if include_background:
        bg_path = resolve_template_path(profile)
        if bg_path:
            c.drawImage(str(bg_path), 0, 0, width=page_w, height=page_h, preserveAspectRatio=False)

    layout = profile.get("layout", {})

    # 2. Standalone coordinate-positioned fields (Certificates, Hall Tickets, Mark Lists)
    for field_cfg in layout.get("fields", []):
        col_name = field_cfg["column"]
        val = str(row.get(col_name, "")).replace(" 00:00:00", "").strip()
        font_name = font_bold if field_cfg.get("bold") else font_regular
        c.setFont(font_name, field_cfg.get("font_size", 11))
        x = (field_cfg["x_mm"] * mm) + offset_x
        y = (field_cfg["y_mm"] * mm) + offset_y
        _draw_aligned_text(c, x, y, val, field_cfg.get("align", "left"))

    # 3. Optional Hall Ticket photograph space (dashed guide in preview, blank on pre-printed stationery)
    if "photo_box" in layout:
        pb = layout["photo_box"]
        if include_background or pb.get("draw_in_final", False):
            px = (pb["x_mm"] * mm) + offset_x
            py = (pb["y_mm"] * mm) + offset_y
            pw = pb["width_mm"] * mm
            ph = pb["height_mm"] * mm
            c.saveState()
            c.setStrokeColor(colors.grey if include_background else colors.black)
            if include_background:
                c.setDash(3, 3)
            c.rect(px, py, pw, ph, stroke=1, fill=0)
            if include_background:
                c.setFont(font_regular, 8)
                c.setFillColor(colors.grey)
                c.drawCentredString(px + pw / 2, py + ph / 2, "PHOTO")
            c.restoreState()

    # 4. Certificate body paragraph with XML-escaped placeholders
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
            fontName=font_regular,
            fontSize=bf.get("font_size", 15),
            leading=bf.get("leading", 23),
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

    # 5. Mark List dynamic subject table (grows downward from y_mm)
    if "table_frame" in layout:
        tf = layout["table_frame"]
        cols_cfg = tf.get("columns", [])
        subjects = row.get("_subjects")
        if not subjects:
            # Fallback if single-row preview was called without pre-grouping
            subjects = [{col["column"]: str(row.get(col["column"], "")).strip() for col in cols_cfg}]

        table_data = [
            [str(subj.get(col["column"], "")).strip() for col in cols_cfg]
            for subj in subjects
        ]

        if table_data:
            col_widths = [col["width_mm"] * mm for col in cols_cfg]
            row_height = tf.get("row_height_mm", 8) * mm
            table = Table(table_data, colWidths=col_widths, rowHeights=[row_height] * len(table_data))

            style_cmds = [
                ("FONTNAME", (0, 0), (-1, -1), font_regular),
                ("FONTSIZE", (0, 0), (-1, -1), tf.get("font_size", 10)),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 2),
                ("RIGHTPADDING", (0, 0), (-1, -1), 2),
            ]
            for col_idx, col_cfg in enumerate(cols_cfg):
                t_align = TABLE_ALIGN_MAP.get(col_cfg.get("align", "left"), "LEFT")
                style_cmds.append(("ALIGN", (col_idx, 0), (col_idx, -1), t_align))

            if include_background or tf.get("show_borders", False):
                grid_color = colors.lightgrey if include_background else colors.black
                style_cmds.append(("GRID", (0, 0), (-1, -1), 0.5, grid_color))

            table.setStyle(TableStyle(style_cmds))
            _, table_h = table.wrapOn(c, sum(col_widths), page_h)
            tx = (tf["x_mm"] * mm) + offset_x
            ty_top = (tf["y_mm"] * mm) + offset_y
            table.drawOn(c, tx, ty_top - table_h)

def generate_pdf_bytes(
    rows: list[dict],
    profile: dict,
    preset: dict,
    include_background: bool = False,
    progress_cb: Optional[Callable[[int, int], None]] = None,
) -> bytes:
    register_fonts()
    grouped_rows = group_rows_for_pdf(rows, profile)
    page_w, page_h = resolve_page_dimensions(profile, preset)
    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=(page_w, page_h))

    total = len(grouped_rows)
    for idx, row in enumerate(grouped_rows, start=1):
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