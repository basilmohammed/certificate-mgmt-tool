import asyncio
import json
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from app.config import DATA_DIR
from app.excel_service import export_final_proof
from app.logger import log_event
from app.pdf_service import generate_pdf_bytes

JOBS_DIR = DATA_DIR / "jobs"
JOBS_DIR.mkdir(parents=True, exist_ok=True)

_executor = ThreadPoolExecutor(max_workers=2)
_jobs: dict[str, dict[str, Any]] = {}

def create_job() -> str:
    job_id = str(uuid.uuid4())
    _jobs[job_id] = {
        "job_id": job_id,
        "status": "pending",       # pending | running | completed | failed
        "percentage": 0,
        "stage": "Queued",
        "message": "Job queued...",
        "zip_path": None,
        "error": None,
    }
    return job_id

def get_job(job_id: str) -> dict[str, Any] | None:
    return _jobs.get(job_id)

def _update_job(job_id: str, **kwargs: Any) -> None:
    if job_id in _jobs:
        _jobs[job_id].update(kwargs)

def _run_batch_sync(job_id: str, rows: list[dict], profile: dict, preset: dict) -> None:
    job_folder = JOBS_DIR / job_id
    job_folder.mkdir(parents=True, exist_ok=True)

    pdf_path = job_folder / f"{profile['id']}_print_ready.pdf"
    excel_path = job_folder / "Final_Proof_Data.xlsx"
    zip_path = job_folder / f"{profile['id']}_batch.zip"

    try:
        _update_job(job_id, status="running", percentage=1, stage="Generating PDF", message="Starting PDF rendering...")
        log_event("PDF_STARTED", f"job_id={job_id} profile={profile['id']} rows={len(rows)}")

        # 1. 0% - 85%: Matter-only PDF generation (include_background=False)
        def on_pdf_progress(completed: int, total: int) -> None:
            pct = int((completed / max(total, 1)) * 85)
            _update_job(
                job_id,
                percentage=pct,
                stage="Generating PDF",
                message=f"Rendered {completed} of {total} certificates...",
            )

        pdf_bytes = generate_pdf_bytes(
            rows=rows,
            profile=profile,
            preset=preset,
            include_background=False,
            progress_cb=on_pdf_progress,
        )
        pdf_path.write_bytes(pdf_bytes)

        # 2. 85% - 95%: Final Proof Excel export
        _update_job(job_id, percentage=88, stage="Exporting Final Proof", message="Creating Final_Proof_Data.xlsx...")
        export_final_proof(rows, profile["required_columns"], excel_path)

        # 3. 95% - 100%: ZIP archive packaging
        _update_job(job_id, percentage=95, stage="Packaging ZIP", message="Compressing deliverables into .zip...")
        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.write(pdf_path, arcname=pdf_path.name)
            zf.write(excel_path, arcname=excel_path.name)

        log_event("ZIP_CREATED", f"job_id={job_id} zip={zip_path.name}")
        _update_job(
            job_id,
            status="completed",
            percentage=100,
            stage="Completed",
            message="Batch ready for download.",
            zip_path=str(zip_path),
        )
    except Exception as exc:
        log_event("JOB_FAILED", f"job_id={job_id} error={exc}", level="ERROR")
        _update_job(
            job_id,
            status="failed",
            stage="Failed",
            message=str(exc),
            error=str(exc),
        )

async def start_batch_job(job_id: str, rows: list[dict], profile: dict, preset: dict) -> None:
    loop = asyncio.get_running_loop()
    await loop.run_in_executor(_executor, _run_batch_sync, job_id, rows, profile, preset)

async def stream_job_events(job_id: str):
    """Async generator for Server-Sent Events (SSE)."""
    last_snapshot = None
    while True:
        job = get_job(job_id)
        if not job:
            yield {"event": "error", "data": json.dumps({"message": "Job not found"})}
            break

        payload = {
            "job_id": job["job_id"],
            "status": job["status"],
            "percentage": job["percentage"],
            "stage": job["stage"],
            "message": job["message"],
        }
        snapshot = json.dumps(payload)
        if snapshot != last_snapshot:
            yield {"event": "progress", "data": snapshot}
            last_snapshot = snapshot

        if job["status"] in ("completed", "failed"):
            break

        await asyncio.sleep(0.25)