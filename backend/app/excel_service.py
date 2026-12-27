import io
import re
from collections import OrderedDict
from pathlib import Path
import pandas as pd
from app.logger import log_event, mask_pii

def parse_and_filter_excel(file_bytes: bytes, filename: str, profile: dict) -> dict:
    try:
        df = pd.read_excel(io.BytesIO(file_bytes), dtype=str)
    except Exception as exc:
        log_event("FILE_UPLOAD_ERROR", f"filename={filename} error={exc}", level="ERROR")
        raise ValueError(f"Could not read Excel file '{filename}': {exc}")

    # Normalize column headers (strip accidental leading/trailing spaces)
    df.columns = [str(col).strip() for col in df.columns]
    df = df.dropna(how="all")

    required_cols = profile["required_columns"]
    missing_cols = [col for col in required_cols if col not in df.columns]
    if missing_cols:
        msg = f"Missing required column(s): {', '.join(missing_cols)}"
        log_event("VALIDATION_FAILED", f"profile={profile['id']} {msg}", level="ERROR")
        raise ValueError(msg)

    # Fast filtering by single project_code (with target_courses fallback)
    filter_col = profile.get("filter_column", "NAME OF PROJECT")
    if filter_col in df.columns:
        col_series = df[filter_col].fillna("").astype(str).str.strip().str.lower()
        project_code = profile.get("project_code")
        if project_code:
            df_filtered = df[col_series == project_code.strip().lower()].copy()
        elif profile.get("target_courses"):
            targets = {c.strip().lower() for c in profile["target_courses"]}
            df_filtered = df[col_series.isin(targets)].copy()
        else:
            df_filtered = df.copy()
    else:
        df_filtered = df.copy()

    # Keep ONLY required columns and replace NaN with empty strings
    df_filtered = df_filtered[required_cols].fillna("")

    # Normalize DURATION OF COURSE (e.g., "12MONTHS" -> "12")
    if "DURATION OF COURSE" in df_filtered.columns:
        df_filtered["DURATION OF COURSE"] = (
            df_filtered["DURATION OF COURSE"]
            .astype(str)
            .apply(lambda v: re.sub(r"\s*months?\b", "", v, flags=re.IGNORECASE).strip())
        )

    # Format structured date columns to DD-MM-YYYY (leaves Certificate "DATE" text untouched)
    for date_col in ("IssueDate", "DATE OF JOIN", "DATE OF BIRTH", "EXAM DATE"):
        if date_col in df_filtered.columns:
            parsed_dates = pd.to_datetime(
                df_filtered[date_col], format="mixed", dayfirst=True, errors="coerce"
            )
            df_filtered[date_col] = df_filtered[date_col].where(
                parsed_dates.isna(),
                parsed_dates.dt.strftime("%d-%m-%Y"),
            )

    records = []
    for idx, row in enumerate(df_filtered.to_dict(orient="records")):
        records.append({
            "_row_id": idx + 1,
            "_selected": True,
            **{k: str(v).strip() for k, v in row.items()},
        })

    sample_name = records.get("NAME OF STUDENT", "") if records else ""
    sample_masked = mask_pii(sample_name) if sample_name else "none"
    log_event(
        "FILE_UPLOADED",
        f"profile={profile['id']} file={filename} matched_rows={len(records)} sample_name={sample_masked}",
    )

    grouped_by = profile.get("grouped_by")
    total_students = (
        len({r.get(grouped_by, "") for r in records if r.get(grouped_by, "")})
        if grouped_by and records
        else len(records)
    )

    return {
        "profile_id": profile["id"],
        "doc_type": profile.get("doc_type", "certificate"),
        "columns": required_cols,
        "total_matched": len(records),
        "total_students": total_students,
        "rows": records,
    }

def group_rows_for_pdf(rows: list[dict], profile: dict) -> list[dict]:
    """
    For profiles with `grouped_by` (e.g., Mark Lists grouped by REG NUMBER),
    consolidates multiple subject rows per student into one page record with `_subjects`.
    For Certificate and Hall Ticket profiles, returns rows as-is.
    """
    group_key = profile.get("grouped_by")
    table_cfg = profile.get("layout", {}).get("table_frame")
    if not group_key or not table_cfg:
        return rows

    table_cols = [col_cfg["column"] for col_cfg in table_cfg.get("columns", [])]
    grouped: OrderedDict[str, dict] = OrderedDict()

    for row in rows:
        key_val = str(row.get(group_key, "")).strip()
        if not key_val:
            continue

        if key_val not in grouped:
            student_record = {k: v for k, v in row.items() if k not in table_cols}
            student_record["_subjects"] = []
            grouped[key_val] = student_record

        subject_entry = {col: str(row.get(col, "")).strip() for col in table_cols}
        if any(subject_entry.values()):
            grouped[key_val]["_subjects"].append(subject_entry)

    return list(grouped.values())

def export_final_proof(rows: list[dict], required_cols: list[str], output_path: Path) -> None:
    """Write the exact corrected & checked rows to Final_Proof_Data.xlsx."""
    clean_rows = [{col: row.get(col, "") for col in required_cols} for row in rows]
    df_out = pd.DataFrame(clean_rows, columns=required_cols)
    df_out.to_excel(output_path, index=False, engine="openpyxl")