"""Train KRISHVA's specialized agricultural advisory model using Adaption Labs SDK.

Uses the official `adaption` Python SDK (`https://api.prod.adaptionlabs.ai`):
  1. Upload curated SFT dataset (`backend/app/data/agri_train.jsonl`)
  2. Run Adaptive Data optimization (`datasets.adapt`) & wait for completion
  3. Launch AutoScientist (`training_method="instruction"`) on the adapted dataset
  4. Save experiment/model ID & metrics to `backend/app/data/adaption_training_report.json`

Usage:
  python backend/scripts/train_adaption_model.py
  python backend/scripts/train_adaption_model.py --dry-run
"""

from __future__ import annotations

import argparse
import json
import os
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT_DIR / "app" / "data"
TRAIN_PATH = DATA_DIR / "agri_train.jsonl"
MANIFEST_PATH = DATA_DIR / "agri_dataset_manifest.json"
REPORT_PATH = DATA_DIR / "adaption_training_report.json"


def _load_local_env() -> None:
    env_path = ROOT_DIR / ".env"
    if not env_path.exists():
        return
    for raw in env_path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k, v = k.strip(), v.strip().strip('"').strip("'")
        if k and k not in os.environ:
            os.environ[k] = v


_load_local_env()

_raw_base = os.getenv("ADAPTION_API_BASE", "https://api.prod.adaptionlabs.ai").strip().rstrip("/")
if _raw_base.endswith("/v1"):
    _raw_base = _raw_base[:-3]
ADAPTION_API_BASE = _raw_base


def _load_train_rows(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def run_adaption_pipeline(
    api_key: str,
    model: str = "Qwen/Qwen3.5-4B",
    max_iterations: int = 2,
    target_win_rate: float = 0.85,
    augmentation_domain_rows: int = 80,
    dry_run: bool = False,
    wait_for_training: bool = False,
) -> dict[str, Any]:
    if not TRAIN_PATH.exists():
        raise FileNotFoundError(f"Training dataset not found at {TRAIN_PATH}. Run build_agri_dataset.py first.")

    rows = _load_train_rows(TRAIN_PATH)
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8")) if MANIFEST_PATH.exists() else {}

    if dry_run or not api_key:
        report = {
            "status": "dry_run_ready" if dry_run else "awaiting_api_key",
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "api_base": ADAPTION_API_BASE,
            "training_method": "instruction",
            "base_model": model,
            "train_rows": len(rows),
            "eval_rows": manifest.get("eval_count", 0),
            "planned_steps": [
                "client.datasets.upload_file(..., processing_mode='raw', column_mapping={'prompt':'prompt','completion':'completion'})",
                "client.datasets.adapt(dataset_id, training_type='instruction_dataset', ...)",
                f"client.autoscientist.create(dataset_id=dataset_id, model='{model}', training_method='instruction', max_iterations={max_iterations}, target_win_rate={target_win_rate}, augmentation_domain_rows={augmentation_domain_rows})",
            ],
            "model_id": os.getenv("ADAPTION_MODEL_ID") or None,
            "note": "Set ADAPTION_API_KEY and re-run without --dry-run to execute Adaptive Data + AutoScientist on Adaption Labs.",
        }
        REPORT_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
        return report

    from adaption import Adaption  # type: ignore

    client = Adaption(api_key=api_key, base_url=ADAPTION_API_BASE)

    # 1. Upload curated SFT dataset (raw with column mapping -> then adapt cleanly)
    upload_res = client.datasets.upload_file(
        TRAIN_PATH,
        name=f"krishva-agri-sft-{int(time.time())}",
        processing_mode="raw",
        column_mapping={"prompt": "prompt", "completion": "completion"},
    )
    dataset_id = upload_res.dataset_id
    ds_status = client.datasets.wait_for_completion(dataset_id, timeout=300.0)

    # 2. Run Adaptive Data optimization on the uploaded dataset
    adapt_estimate = None
    adapt_res = None
    try:
        adapt_estimate = client.datasets.adapt(
            dataset_id,
            column_mapping={"prompt": "prompt", "completion": "completion"},
            training_type="instruction_dataset",
            estimate=True,
        ).model_dump()
    except Exception as e:
        adapt_estimate = {"error": str(e)}

    try:
        adapt_res_obj = client.datasets.adapt(
            dataset_id,
            column_mapping={"prompt": "prompt", "completion": "completion"},
            training_type="instruction_dataset",
            brand_controls={
                "response_length": "concise",
                "blueprint_prompt": "Answer Indian farmers in 2-3 factual, actionable sentences grounded strictly in verified agronomy, mandi net realization, and official schemes.",
            },
        )
        adapt_res = adapt_res_obj.model_dump()
        ds_status = client.datasets.wait_for_completion(dataset_id, timeout=600.0)
    except Exception as e:
        adapt_res = {"warning": f"adapt fallback to raw dataset: {e}"}

    # 3. Launch AutoScientist run
    as_run = client.autoscientist.create(
        dataset_id=dataset_id,
        model=model,
        training_method="instruction",
        data_format="instruction",
        column_mapping={"prompt": "prompt", "completion": "completion"},
        max_iterations=max_iterations,
        target_win_rate=target_win_rate,
        augmentation_domain_rows=augmentation_domain_rows,
    )

    if wait_for_training:
        as_run = client.autoscientist.wait_for_completion(as_run.id, timeout=1800.0)
    else:
        # Poll briefly to capture initial active status
        time.sleep(3)
        try:
            as_run = client.autoscientist.get(as_run.id)
        except Exception:
            pass

    as_dict = as_run.model_dump()
    model_id = (
        as_dict.get("best_model_id")
        or as_dict.get("output_model_id")
        or as_dict.get("model_id")
        or as_dict.get("served_model_id")
        or os.getenv("ADAPTION_MODEL_ID")
    )

    report = {
        "status": as_dict.get("status", "submitted"),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "api_base": ADAPTION_API_BASE,
        "dataset_id": dataset_id,
        "dataset_status": ds_status.model_dump() if hasattr(ds_status, "model_dump") else str(ds_status),
        "adapt_estimate": adapt_estimate,
        "adapt_result": adapt_res,
        "experiment_id": as_run.id,
        "training_method": "instruction",
        "base_model": model,
        "train_rows": len(rows),
        "model_id": model_id,
        "autoscientist_run": as_dict,
    }
    REPORT_PATH.write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description="Train KRISHVA specialized agri model via Adaption.")
    parser.add_argument("--dry-run", action="store_true", help="Validate dataset & write dry-run report without API calls.")
    parser.add_argument("--model", type=str, default="Qwen/Qwen3.5-4B")
    parser.add_argument("--max-iterations", type=int, default=2)
    parser.add_argument("--target-win-rate", type=float, default=0.85)
    parser.add_argument("--wait", action="store_true", help="Block until AutoScientist completes.")
    args = parser.parse_args()

    api_key = os.getenv("ADAPTION_API_KEY", "").strip()
    report = run_adaption_pipeline(
        api_key=api_key,
        model=args.model,
        max_iterations=args.max_iterations,
        target_win_rate=args.target_win_rate,
        dry_run=args.dry_run,
        wait_for_training=args.wait,
    )
    print(json.dumps(report, indent=2, default=str))


if __name__ == "__main__":
    main()
