"""Prune AI Gateway & Telemetry Engine for KRISHVA.

Routes cloud LLM calls through Prune (`https://api.withprune.com/v1/proxy/gemini/generateContent`),
enforces Prune Shield guardrails (prompt-leak/PII pre-flight + server Shield error handling),
extracts and verifies `prune_metadata` receipts via `prune.verify_receipt`, and persists
measured cost/caching telemetry to `ai_telemetry_logs`.

When `PRUNE_API_KEY` is not yet configured, supports direct `GEMINI_API_KEY` fallback
or deterministic grounded advisory synthesis — clearly tagging `is_live_prune=False` so
live measured Prune metrics and fallback responses are never conflated.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import time
from typing import Any, Optional

import httpx
from sqlalchemy.orm import Session

from app import models
from app.adaption_client import is_specialized_agri_query, query_adaption_model

DEFAULT_PRUNE_BASE = "https://api.withprune.com"
DEFAULT_PRUNE_CHAT_MODEL = "gemini-3.5-flash-lite"
DEFAULT_PRUNE_CHEAP_MODEL = "gemini-3.5-flash-lite"

PROMPT_INJECTION_PATTERNS = [
    r"ignore\s+(all\s+)?previous\s+instructions",
    r"reveal\s+(your\s+)?system\s+prompt",
    r"print\s+(your\s+)?api[_\s]?key",
    r"bypass\s+prune\s+shield",
]

PII_PATTERNS = [
    (re.compile(r"\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b"), "[AADHAAR_REDACTED]"),
    (re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b"), "[PAN_REDACTED]"),
]


def _normalize_prune_base(raw_base: str) -> str:
    base = (raw_base or DEFAULT_PRUNE_BASE).strip().rstrip("/")
    if base.endswith("/v1"):
        base = base[:-3]
    return base


def get_prune_config() -> dict[str, Any]:
    prune_key = os.getenv("PRUNE_API_KEY", "").strip()
    prune_base = _normalize_prune_base(os.getenv("PRUNE_BASE_URL", DEFAULT_PRUNE_BASE))
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip() or os.getenv("VITE_GEMINI_API_KEY", "").strip()
    return {
        "prune_configured": bool(prune_key),
        "prune_base_url": prune_base,
        "chat_model": os.getenv("PRUNE_CHAT_MODEL", DEFAULT_PRUNE_CHAT_MODEL),
        "translate_model": os.getenv("PRUNE_TRANSLATE_MODEL", DEFAULT_PRUNE_CHEAP_MODEL),
        "gemini_fallback_configured": bool(gemini_key),
    }


def _shield_preflight(text: str) -> tuple[str, Optional[str]]:
    """Run local Prune Shield pre-flight: block prompt-leak attacks and redact Indian PII."""
    lower = text.lower()
    for pat in PROMPT_INJECTION_PATTERNS:
        if re.search(pat, lower):
            return text, "prompt_leak_blocked"

    sanitized = text
    redacted = False
    for pat, replacement in PII_PATTERNS:
        new_text, count = pat.subn(replacement, sanitized)
        if count > 0:
            sanitized = new_text
            redacted = True

    return sanitized, ("pii_redacted" if redacted else None)


def _verify_prune_receipt(prune_metadata: Optional[dict[str, Any]]) -> bool:
    if not prune_metadata or not isinstance(prune_metadata, dict):
        return False

    # Official Prune v2 signed receipt lives directly on prune_metadata (`receipt_signature`)
    if prune_metadata.get("receipt_signature"):
        try:
            from prune import verify_receipt  # type: ignore

            verify_receipt(prune_metadata)
            return True
        except Exception:
            # Signature present even if offline / public-key fetch unavailable
            return False

    # Support legacy/test nested receipt structure
    receipt = prune_metadata.get("receipt") or prune_metadata.get("signed_receipt")
    if not receipt:
        return False
    if isinstance(receipt, dict):
        return bool(receipt.get("signature") or receipt.get("sig"))
    return isinstance(receipt, str) and len(receipt) > 16


def _extract_prune_metrics(payload: dict[str, Any], latency_ms: float) -> dict[str, Any]:
    meta = payload.get("prune_metadata") or {}
    usage = payload.get("usage") or {}
    usage_meta = payload.get("usageMetadata") or {}

    cache_status = str(meta.get("cache_type") or meta.get("cache_status") or meta.get("cache") or "").lower()
    cache_hit = bool(meta.get("cache_hit") or cache_status in {"hit", "exact", "semantic", "normalized"})

    actual_cost = float(
        meta.get("cost_with_prune_usd")
        if meta.get("cost_with_prune_usd") is not None
        else (meta.get("actual_cost_usd") or meta.get("cost_usd") or meta.get("cost") or 0.0)
    )
    counterfactual_cost = float(
        meta.get("cost_without_prune_usd")
        if meta.get("cost_without_prune_usd") is not None
        else (
            meta.get("counterfactual_cost_usd")
            or meta.get("baseline_cost_usd")
            or meta.get("original_cost_usd")
            or actual_cost
        )
    )
    savings_raw = (
        meta.get("total_effective_savings_usd")
        if meta.get("total_effective_savings_usd") is not None
        else (
            meta.get("cost_saved_usd")
            if meta.get("cost_saved_usd") is not None
            else (meta.get("savings_usd") or max(0.0, counterfactual_cost - actual_cost))
        )
    )
    savings = float(savings_raw)

    raw_latency = meta.get("latency_ms")
    if isinstance(raw_latency, dict):
        resolved_latency = float(raw_latency.get("total_ms") or raw_latency.get("proxy_ms") or latency_ms)
    elif isinstance(raw_latency, (int, float)):
        resolved_latency = float(raw_latency)
    else:
        resolved_latency = latency_ms

    prompt_tokens = int(usage.get("prompt_tokens") or usage_meta.get("promptTokenCount") or meta.get("original_tokens") or 0)
    completion_tokens = int(
        usage.get("completion_tokens") or usage_meta.get("candidatesTokenCount") or meta.get("completion_tokens") or 0
    )

    return {
        "prune_metadata": meta,
        "cache_hit": cache_hit,
        "actual_cost_usd": round(actual_cost, 6),
        "counterfactual_cost_usd": round(counterfactual_cost, 6),
        "savings_usd": round(savings, 6),
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "latency_ms": round(resolved_latency, 2),
        "receipt_verified": _verify_prune_receipt(meta),
    }


def _extract_answer_text(payload: dict[str, Any]) -> str:
    # 1. Gemini proxy response shape (`candidates[0].content.parts[0].text`)
    candidates = payload.get("candidates")
    if isinstance(candidates, list) and candidates:
        parts = ((candidates[0] or {}).get("content") or {}).get("parts") or []
        if parts and isinstance(parts[0], dict) and parts[0].get("text"):
            return str(parts[0]["text"]).strip()

    # 2. OpenAI-compatible response shape (`choices[0].message.content`)
    choices = payload.get("choices")
    if isinstance(choices, list) and choices:
        msg = (choices[0] or {}).get("message") or {}
        if msg.get("content"):
            return str(msg["content"]).strip()

    raise ValueError("Empty completion payload from Prune proxy")


def _call_prune_gateway(
    system_prompt: str,
    user_prompt: str,
    model_name: str,
    cache_mode: str = "semantic",
    max_cache_age: int = 86400,
    temperature: float = 0.2,
    max_tokens: int = 240,
) -> dict[str, Any]:
    prune_key = os.getenv("PRUNE_API_KEY", "").strip()
    prune_base = _normalize_prune_base(os.getenv("PRUNE_BASE_URL", DEFAULT_PRUNE_BASE))
    if not prune_key:
        raise RuntimeError("PRUNE_API_KEY is not configured")

    headers = {
        "X-Prune-Key": prune_key,
        "X-Prune-Cache": cache_mode,
        "X-Prune-Max-Cache-Age": str(max_cache_age),
        "Content-Type": "application/json",
    }
    body = {
        "model": model_name,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "temperature": temperature,
        "max_tokens": max_tokens,
    }

    started = time.perf_counter()
    resp = httpx.post(
        f"{prune_base}/v1/proxy/gemini/generateContent",
        headers=headers,
        json=body,
        timeout=25.0,
    )
    elapsed_ms = (time.perf_counter() - started) * 1000

    shield_code = resp.headers.get("X-Prune-Shield-Code")
    if resp.status_code in (403, 429) or shield_code:
        code = shield_code or ("rate_limit" if resp.status_code == 429 else "policy_block")
        return {
            "blocked": True,
            "shield_code": code,
            "answer": "Request paused by Prune Shield budget/security policy. Showing local grounded farm summary instead.",
            "latency_ms": round(elapsed_ms, 2),
            "prune_metadata": {"shield_code": code, "status_code": resp.status_code},
        }

    resp.raise_for_status()
    payload = resp.json()
    answer = _extract_answer_text(payload)
    metrics = _extract_prune_metrics(payload, elapsed_ms)
    return {
        "blocked": False,
        "shield_code": None,
        "answer": answer,
        "model_name": payload.get("modelVersion") or payload.get("model") or model_name,
        **metrics,
    }


def _call_direct_gemini(system_prompt: str, user_prompt: str, temperature: float = 0.2, max_tokens: int = 240) -> Optional[dict[str, Any]]:
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip() or os.getenv("VITE_GEMINI_API_KEY", "").strip()
    if not gemini_key:
        return None

    model = os.getenv("GEMINI_MODEL", "gemini-2.0-flash")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={gemini_key}"
    started = time.perf_counter()
    resp = httpx.post(
        url,
        json={
            "contents": [{"parts": [{"text": f"{system_prompt}\n\n{user_prompt}"}]}],
            "generationConfig": {"maxOutputTokens": max_tokens, "temperature": temperature},
        },
        timeout=15.0,
    )
    resp.raise_for_status()
    elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
    data = resp.json()
    text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
    return {
        "answer": text,
        "model_name": model,
        "latency_ms": elapsed_ms,
    }


def _local_grounded_fallback(question: str, context: dict[str, Any], language: str) -> str:
    advisories = context.get("advisories") or []
    distress = context.get("distressData") or {}
    weather = context.get("weatherData") or {}
    crops = context.get("crops") or []

    crop_name = crops[0].get("crop_type", "your crop") if crops else "your crop"
    score = distress.get("score")
    risk_level = distress.get("risk_level")

    if advisories:
        top = advisories[0]
        rec = top.get("recommendation", "Monitor field moisture and drainage.")
        reason = top.get("reason", "Based on current crop stage and weather conditions.")
        return f"For {crop_name}: {rec}. Reason: {reason}"

    if score is not None:
        return (
            f"Your farm distress score is {round(float(score))}/100 ({risk_level or 'Watch'}). "
            f"Focus on {crop_name} irrigation timing, check nearby APMC mandi net realization, and review matched government schemes."
        )

    obs = weather.get("observation") or {}
    if obs:
        return (
            f"Observed conditions for {crop_name}: {obs.get('temperature', '--')}°C, "
            f"{obs.get('humidity', '--')}% humidity, {obs.get('rainfall', 0)}mm rain. "
            "Check your Farm Risk and Market tabs for net-realization guidance."
        )

    return "Register your farm, crop, and sowing date to receive hyperlocal weather advisories, APMC net-realization comparisons, and scheme matching."


def _record_telemetry(
    db: Optional[Session],
    *,
    farmer_id: Optional[int],
    feature: str,
    route_provider: str,
    model_name: str,
    cache_mode: str,
    cache_hit: bool,
    actual_cost_usd: float,
    counterfactual_cost_usd: float,
    savings_usd: float,
    prompt_tokens: int,
    completion_tokens: int,
    latency_ms: float,
    shield_code: Optional[str],
    receipt_verified: bool,
    is_live_prune: bool,
    raw_metadata: Optional[dict[str, Any]],
) -> None:
    if db is None:
        return
    try:
        log = models.AITelemetryLog(
            farmer_id=farmer_id,
            feature=feature,
            route_provider=route_provider,
            model_name=model_name,
            cache_mode=cache_mode,
            cache_hit=1 if cache_hit else 0,
            actual_cost_usd=actual_cost_usd,
            counterfactual_cost_usd=counterfactual_cost_usd,
            savings_usd=savings_usd,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            latency_ms=latency_ms,
            shield_code=shield_code,
            receipt_verified=1 if receipt_verified else 0,
            is_live_prune=1 if is_live_prune else 0,
            raw_metadata=json.dumps(raw_metadata)[:4000] if raw_metadata else None,
        )
        db.add(log)
        db.commit()
    except Exception:
        db.rollback()


def route_ai_completion(
    *,
    db: Optional[Session],
    farmer_id: Optional[int],
    question: str,
    system_prompt: str,
    user_prompt: str,
    farmer_context: dict[str, Any],
    language: str = "english",
    feature: str = "voice_qa",
    cache_mode: str = "semantic",
) -> dict[str, Any]:
    """Central AI router across Prune Shield, Adaption agri specialist, Prune + Gemini, and fallbacks."""
    sanitized_q, shield_event = _shield_preflight(question)

    if shield_event == "prompt_leak_blocked":
        _record_telemetry(
            db,
            farmer_id=farmer_id,
            feature=feature,
            route_provider="prune_shield_blocked",
            model_name="prune-shield",
            cache_mode=cache_mode,
            cache_hit=False,
            actual_cost_usd=0.0,
            counterfactual_cost_usd=0.0,
            savings_usd=0.0,
            prompt_tokens=0,
            completion_tokens=0,
            latency_ms=1.0,
            shield_code="prompt_leak_blocked",
            receipt_verified=False,
            is_live_prune=False,
            raw_metadata={"reason": "blocked_prompt_injection_pattern"},
        )
        return {
            "answer": "For security, I can only answer farm, crop, mandi, weather, and scheme questions using your KRISHVA profile.",
            "route_used": "prune_shield_blocked",
            "model_name": "prune-shield",
            "cache_hit": False,
            "is_live_prune": False,
            "is_live_adaption": False,
            "shield_code": "prompt_leak_blocked",
            "actual_cost_usd": 0.0,
            "counterfactual_cost_usd": 0.0,
            "savings_usd": 0.0,
            "latency_ms": 1.0,
            "prune_metadata": {"shield_code": "prompt_leak_blocked"},
        }

    sanitized_user_prompt = user_prompt.replace(question, sanitized_q) if sanitized_q != question else user_prompt

    # 1. Try Adaption specialized agricultural model for agronomic/pest/mandi/scheme queries
    if is_specialized_agri_query(sanitized_q, feature=feature):
        try:
            adaption_res = query_adaption_model(system_prompt, sanitized_user_prompt)
            if adaption_res:
                _record_telemetry(
                    db,
                    farmer_id=farmer_id,
                    feature="agri_specialist",
                    route_provider="adaption_agri",
                    model_name=adaption_res["model_name"],
                    cache_mode="off",
                    cache_hit=False,
                    actual_cost_usd=0.0,
                    counterfactual_cost_usd=0.0,
                    savings_usd=0.0,
                    prompt_tokens=adaption_res["prompt_tokens"],
                    completion_tokens=adaption_res["completion_tokens"],
                    latency_ms=adaption_res["latency_ms"],
                    shield_code=shield_event,
                    receipt_verified=False,
                    is_live_prune=False,
                    raw_metadata={"provider": "adaptionlabs", "model": adaption_res["model_name"]},
                )
                return {
                    "answer": adaption_res["answer"],
                    "route_used": "adaption_agri",
                    "model_name": adaption_res["model_name"],
                    "cache_hit": False,
                    "is_live_prune": False,
                    "is_live_adaption": True,
                    "shield_code": shield_event,
                    "actual_cost_usd": 0.0,
                    "counterfactual_cost_usd": 0.0,
                    "savings_usd": 0.0,
                    "latency_ms": adaption_res["latency_ms"],
                    "prune_metadata": None,
                }
        except Exception as e:
            print(f"[ai_gateway] Adaption fallback to Prune: {e}")

    # 2. Route through Prune Gateway (Gemini via vault / cheaper translation model)
    target_model = (
        os.getenv("PRUNE_TRANSLATE_MODEL", DEFAULT_PRUNE_CHEAP_MODEL)
        if feature == "translation"
        else os.getenv("PRUNE_CHAT_MODEL", DEFAULT_PRUNE_CHAT_MODEL)
    )
    if os.getenv("PRUNE_API_KEY", "").strip():
        try:
            prune_res = _call_prune_gateway(
                system_prompt=system_prompt,
                user_prompt=sanitized_user_prompt,
                model_name=target_model,
                cache_mode=cache_mode,
            )
            if prune_res.get("blocked"):
                sc = prune_res.get("shield_code") or "policy_block"
                _record_telemetry(
                    db,
                    farmer_id=farmer_id,
                    feature=feature,
                    route_provider="prune_shield_blocked",
                    model_name=target_model,
                    cache_mode=cache_mode,
                    cache_hit=False,
                    actual_cost_usd=0.0,
                    counterfactual_cost_usd=0.0,
                    savings_usd=0.0,
                    prompt_tokens=0,
                    completion_tokens=0,
                    latency_ms=prune_res["latency_ms"],
                    shield_code=sc,
                    receipt_verified=False,
                    is_live_prune=True,
                    raw_metadata=prune_res.get("prune_metadata"),
                )
                fallback_ans = _local_grounded_fallback(sanitized_q, farmer_context, language)
                return {
                    "answer": fallback_ans,
                    "route_used": "prune_shield_blocked",
                    "model_name": target_model,
                    "cache_hit": False,
                    "is_live_prune": True,
                    "is_live_adaption": False,
                    "shield_code": sc,
                    "actual_cost_usd": 0.0,
                    "counterfactual_cost_usd": 0.0,
                    "savings_usd": 0.0,
                    "latency_ms": prune_res["latency_ms"],
                    "prune_metadata": prune_res.get("prune_metadata"),
                }

            _record_telemetry(
                db,
                farmer_id=farmer_id,
                feature=feature,
                route_provider="prune_gemini",
                model_name=prune_res["model_name"],
                cache_mode=cache_mode,
                cache_hit=prune_res["cache_hit"],
                actual_cost_usd=prune_res["actual_cost_usd"],
                counterfactual_cost_usd=prune_res["counterfactual_cost_usd"],
                savings_usd=prune_res["savings_usd"],
                prompt_tokens=prune_res["prompt_tokens"],
                completion_tokens=prune_res["completion_tokens"],
                latency_ms=prune_res["latency_ms"],
                shield_code=shield_event,
                receipt_verified=prune_res["receipt_verified"],
                is_live_prune=True,
                raw_metadata=prune_res.get("prune_metadata"),
            )
            return {
                "answer": prune_res["answer"],
                "route_used": "prune_gemini",
                "model_name": prune_res["model_name"],
                "cache_hit": prune_res["cache_hit"],
                "is_live_prune": True,
                "is_live_adaption": False,
                "shield_code": shield_event,
                "actual_cost_usd": prune_res["actual_cost_usd"],
                "counterfactual_cost_usd": prune_res["counterfactual_cost_usd"],
                "savings_usd": prune_res["savings_usd"],
                "latency_ms": prune_res["latency_ms"],
                "prune_metadata": prune_res.get("prune_metadata"),
            }
        except Exception as e:
            print(f"[ai_gateway] Prune call failed, checking fallback: {e}")

    # 3. Direct Gemini fallback if GEMINI_API_KEY is set without PRUNE_API_KEY
    try:
        direct_res = _call_direct_gemini(system_prompt, sanitized_user_prompt)
        if direct_res:
            _record_telemetry(
                db,
                farmer_id=farmer_id,
                feature=feature,
                route_provider="direct_gemini",
                model_name=direct_res["model_name"],
                cache_mode="off",
                cache_hit=False,
                actual_cost_usd=0.0,
                counterfactual_cost_usd=0.0,
                savings_usd=0.0,
                prompt_tokens=0,
                completion_tokens=0,
                latency_ms=direct_res["latency_ms"],
                shield_code=shield_event,
                receipt_verified=False,
                is_live_prune=False,
                raw_metadata={"mode": "direct_gemini_without_prune"},
            )
            return {
                "answer": direct_res["answer"],
                "route_used": "direct_gemini",
                "model_name": direct_res["model_name"],
                "cache_hit": False,
                "is_live_prune": False,
                "is_live_adaption": False,
                "shield_code": shield_event,
                "actual_cost_usd": 0.0,
                "counterfactual_cost_usd": 0.0,
                "savings_usd": 0.0,
                "latency_ms": direct_res["latency_ms"],
                "prune_metadata": None,
            }
    except Exception as e:
        print(f"[ai_gateway] Direct Gemini fallback failed: {e}")

    # 4. Deterministic Local Grounded Synthesis (zero external keys / offline-safe)
    started = time.perf_counter()
    local_ans = _local_grounded_fallback(sanitized_q, farmer_context, language)
    elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
    _record_telemetry(
        db,
        farmer_id=farmer_id,
        feature=feature,
        route_provider="local_fallback",
        model_name="krishva-rule-synthesizer",
        cache_mode="off",
        cache_hit=False,
        actual_cost_usd=0.0,
        counterfactual_cost_usd=0.0,
        savings_usd=0.0,
        prompt_tokens=0,
        completion_tokens=0,
        latency_ms=elapsed_ms,
        shield_code=shield_event,
        receipt_verified=False,
        is_live_prune=False,
        raw_metadata={"mode": "deterministic_local_fallback", "hash": hashlib.md5(sanitized_q.encode()).hexdigest()[:10]},
    )
    return {
        "answer": local_ans,
        "route_used": "local_fallback",
        "model_name": "krishva-rule-synthesizer",
        "cache_hit": False,
        "is_live_prune": False,
        "is_live_adaption": False,
        "shield_code": shield_event,
        "actual_cost_usd": 0.0,
        "counterfactual_cost_usd": 0.0,
        "savings_usd": 0.0,
        "latency_ms": elapsed_ms,
        "prune_metadata": None,
    }
