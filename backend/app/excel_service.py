import io
import re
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

    # Filter rows by the profile's filter_column (default: NAME OF PROJECT)
    filter_col = profile.get("filter_column", "NAME OF PROJECT")
    target_courses = {c.strip().lower() for c in profile["target_courses"]}
    if filter_col in df.columns:
        course_series = df[filter_col].fillna("").astype(str).str.strip().str.lower()
        df_filtered = df[course_series.isin(target_courses)].copy()
    else:
        df_filtered = df.copy()

    # Keep ONLY required columns and replace NaN with empty strings
    df_filtered = df_filtered[required_cols].fillna("")

    # Normalize DURATION OF COURSE (e.g., "12MONTHS" -> "12") so "{DURATION OF COURSE} months" doesn't duplicate
    if "DURATION OF COURSE" in df_filtered.columns:
        df_filtered["DURATION OF COURSE"] = (
            df_filtered["DURATION OF COURSE"]
            .astype(str)
            .apply(lambda v: re.sub(r"\s*months?\b", "", v, flags=re.IGNORECASE).strip())
        )

    # Format date columns to DD-MM-YYYY if present
    for date_col in ("IssueDate", "DATE OF JOIN", "DATE OF BIRTH"):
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

    sample_name = (records[0].get("NAME OF STUDENT") or records[0].get("StudentName", "")) if records else ""
    sample_masked = mask_pii(sample_name) if sample_name else "none"
    log_event(
        "FILE_UPLOADED",
        f"profile={profile['id']} file={filename} matched_rows={len(records)} sample_name={sample_masked}",
    )

    return {
        "profile_id": profile["id"],
        "columns": required_cols,
        "total_matched": len(records),
        "rows": records,
    }

def export_final_proof(rows: list[dict], required_cols: list[str], output_path: Path) -> None:
    """Write the exact corrected & checked rows to Final_Proof_Data.xlsx."""
    clean_rows = [{col: row.get(col, "") for col in required_cols} for row in rows]
    df_out = pd.DataFrame(clean_rows, columns=required_cols)
    df_out.to_excel(output_path, index=False, engine="openpyxl")