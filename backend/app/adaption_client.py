"""Adaption Labs specialized agricultural advisory client & query router.

Routes domain-specific agronomic, pest/disease, soil/irrigation, crop-stage,
mandi net-realization, and government scheme questions to the Adaption-tuned
model (`ADAPTION_MODEL_ID`) when configured, with report loading for the
Agro Officer evaluation dashboard.
"""

from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Any, Optional

import httpx

DATA_DIR = Path(__file__).resolve().parent / "data"
TRAINING_REPORT_PATH = DATA_DIR / "adaption_training_report.json"
EVAL_REPORT_PATH = DATA_DIR / "adaption_eval_report.json"
MANIFEST_PATH = DATA_DIR / "agri_dataset_manifest.json"

AGRI_KEYWORDS = {
    "blight", "blotch", "rust", "pest", "fungicide", "mancozeb", "copper",
    "spray", "disease", "leaf", "spot", "insect", "bollworm", "thrips",
    "soil", "loam", "clay", "sandy", "black", "drip", "sprinkler", "flood",
    "rainfed", "irrigate", "irrigation", "drainage", "waterlogging", "sowing",
    "harvest", "curing", "stage", "flowering", "fruiting", "maturity",
    "tomato", "onion", "wheat", "rice", "paddy", "maize", "soybean", "potato",
    "cotton", "sugarcane", "grapes", "banana", "chilli", "yield", "fertilizer",
    "urea", "npk", "mandi", "quintal", "scheme", "pmfby", "pm-kisan", "kcc",
}


def get_adaption_config() -> dict[str, Any]:
    api_key = os.getenv("ADAPTION_API_KEY", "").strip()
    model_id = os.getenv("ADAPTION_MODEL_ID", "").strip()
    api_base = os.getenv("ADAPTION_API_BASE", "https://api.prod.adaptionlabs.ai").strip().rstrip("/")
    if api_base.endswith("/v1"):
        api_base = api_base[:-3]
    return {
        "configured": bool(api_key and model_id),
        "has_api_key": bool(api_key),
        "model_id": model_id or None,
        "api_base": api_base,
    }


def is_specialized_agri_query(question: str, feature: str = "voice_qa") -> bool:
    if feature == "agri_specialist":
        return True
    q_lower = question.lower()
    return any(kw in q_lower for kw in AGRI_KEYWORDS)


def query_adaption_model(
    system_prompt: str,
    user_prompt: str,
    timeout: float = 20.0,
) -> Optional[dict[str, Any]]:
    """Query the Adaption specialized agricultural model if credentials & model_id exist."""
    api_key = os.getenv("ADAPTION_API_KEY", "").strip()
    model_id = os.getenv("ADAPTION_MODEL_ID", "").strip()
    api_base = os.getenv("ADAPTION_API_BASE", "https://api.prod.adaptionlabs.ai").strip().rstrip("/")
    if api_base.endswith("/v1"):
        api_base = api_base[:-3]

    if not api_key or not model_id:
        return None

    started = time.perf_counter()
    try:
        from adaption import Adaption  # type: ignore

        client = Adaption(api_key=api_key, base_url=api_base, timeout=timeout)
        comp = client.chat.completions.create(
            model=model_id,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.2,
            max_tokens=240,
        )
        elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
        text = (comp.choices[0].message.content or "").strip()
        if not text:
            return None
        usage = comp.usage
        return {
            "answer": text,
            "model_name": model_id,
            "prompt_tokens": int(getattr(usage, "prompt_tokens", 0) or 0),
            "completion_tokens": int(getattr(usage, "completion_tokens", 0) or 0),
            "latency_ms": elapsed_ms,
            "raw": comp.model_dump() if hasattr(comp, "model_dump") else {},
        }
    except ImportError:
        resp = httpx.post(
            f"{api_base}/api/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": model_id,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                "temperature": 0.2,
                "max_tokens": 240,
            },
            timeout=timeout,
        )
        resp.raise_for_status()
        elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
        payload = resp.json()
        text = payload["choices"][0]["message"]["content"].strip()
        usage = payload.get("usage") or {}
        return {
            "answer": text,
            "model_name": model_id,
            "prompt_tokens": int(usage.get("prompt_tokens", 0)),
            "completion_tokens": int(usage.get("completion_tokens", 0)),
            "latency_ms": elapsed_ms,
            "raw": payload,
        }


def load_adaption_reports() -> dict[str, Any]:
    """Load dataset manifest, training recipe report, and held-out eval report."""
    def _read_json(path: Path) -> Optional[dict[str, Any]]:
        if not path.exists():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            return None

    return {
        "config": get_adaption_config(),
        "manifest": _read_json(MANIFEST_PATH),
        "training_report": _read_json(TRAINING_REPORT_PATH),
        "eval_report": _read_json(EVAL_REPORT_PATH),
    }
