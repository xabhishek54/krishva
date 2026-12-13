"""FastAPI routes for Prune AI Gateway, Adaption Agri Specialist, Financial Explanation,
and Measured AI Cost-Monitoring Dashboard.
"""

from __future__ import annotations

import json
import os
from datetime import datetime
from typing import Any, Optional

from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from app import auth, models, schemas
from app.adaption_client import load_adaption_reports
from app.ai_gateway import get_prune_config, route_ai_completion
from app.database import get_db

router = APIRouter(prefix="/api/v1/ai", tags=["ai"])

LANGUAGE_LABELS = {
    "english": "English",
    "hindi": "Hindi (हिन्दी)",
    "marathi": "Marathi (मराठी)",
    "bengali": "Bengali (বাংলা)",
    "odia": "Odia (ଓଡ଼ିଆ)",
}

BENCHMARK_SEEDS = [
    ("Should I irrigate my tomato crop at fruit development if 35mm rain is forecast tomorrow?", "voice_qa"),
    ("What preventive fungicide should I spray on tomato when humidity stays above 75% for 3 days?", "agri_specialist"),
    ("Which nearby APMC mandi gives higher net realization if Lasalgaon is Rs 2,500/qtl at 25km and Nashik is Rs 2,580/qtl at 65km?", "agri_specialist"),
    ("Am I eligible for PMFBY crop insurance and Kisan Credit Card at 4% interest?", "agri_specialist"),
    ("Explain my farm money health and why my coverage ratio dropped this season.", "financial_explain"),
    ("How do I prevent Purple Blotch in onion during monsoon humidity?", "agri_specialist"),
    ("What drainage steps are needed for soybean on black cotton soil during heavy rain?", "agri_specialist"),
    ("Why did my farm distress score increase to High risk?", "voice_qa"),
    ("When should I stop irrigating onion before harvest curing?", "agri_specialist"),
    ("What government subsidy supports drip irrigation setup for small farmers?", "agri_specialist"),
    ("How is safe borrowing limit calculated without a CIBIL score?", "financial_explain"),
    ("What should I check during wheat germination stage at day 20?", "agri_specialist"),
    ("Is it better to sell tomato immediately during a 20% price drop or check alternate mandis?", "voice_qa"),
    ("How do I spot Early and Late Blight on potato leaves?", "agri_specialist"),
    ("What support does Maharashtra Shetkari Sanman Nidhi provide?", "agri_specialist"),
    ("Should I pause drip irrigation when rain probability is above 60%?", "voice_qa"),
    ("How does multi-crop diversification lower my farm financial risk?", "financial_explain"),
    ("What is the recommended dosage of Mancozeb 75WP for tomato leaf protection?", "agri_specialist"),
    ("Can PM-AASHA help when mandi prices fall below MSP?", "agri_specialist"),
    ("Summarize today's urgent farm actions in simple language.", "intervention_phrasing"),
    ("What soil type suits cotton best under drip fertigation?", "agri_specialist"),
    ("How do I protect cured onions if rain is forecast in 24 hours?", "agri_specialist"),
    ("What is the interest rate and credit limit under KCC?", "agri_specialist"),
    ("Explain my alternative farm credit score factors.", "financial_explain"),
    ("What pest traps help monitor Pink Bollworm in cotton?", "agri_specialist"),
]


def _hydrate_farmer_context(
    db: Session,
    farmer: Optional[models.Farmer],
    client_context: Optional[dict[str, Any]],
) -> dict[str, Any]:
    ctx = dict(client_context or {})
    if farmer is None:
        return ctx

    if not ctx.get("farms"):
        farms = db.query(models.Farm).filter(models.Farm.farmer_id == farmer.id).all()
        ctx["farms"] = [
            {
                "id": f.id,
                "name": f.name,
                "district": f.district,
                "area": f.area,
                "soil_type": f.soil_type,
                "irrigation": f.irrigation,
            }
            for f in farms
        ]
        if not ctx.get("crops") and farms:
            farm_ids = [f.id for f in farms]
            crops = db.query(models.Crop).filter(models.Crop.farm_id.in_(farm_ids)).all()
            ctx["crops"] = [
                {
                    "crop_type": c.crop_type,
                    "sowing_date": str(c.sowing_date),
                    "farm_id": c.farm_id,
                }
                for c in crops
            ]

    if not ctx.get("distressData"):
        latest_distress = (
            db.query(models.DistressScore)
            .filter(models.DistressScore.farmer_id == farmer.id)
            .order_by(models.DistressScore.created_at.desc())
            .first()
        )
        if latest_distress:
            ctx["distressData"] = {
                "score": latest_distress.score,
                "risk_level": latest_distress.risk_level,
                "weather_component": latest_distress.weather_component,
                "market_component": latest_distress.market_component,
                "yield_component": latest_distress.yield_component,
                "financial_component": latest_distress.financial_component,
                "urgency_component": latest_distress.urgency_component,
            }

    if not ctx.get("advisories") and ctx.get("farms"):
        farm_ids = [f["id"] for f in ctx["farms"] if "id" in f]
        if farm_ids:
            advs = (
                db.query(models.Advisory)
                .filter(models.Advisory.farm_id.in_(farm_ids))
                .order_by(models.Advisory.created_at.desc())
                .limit(3)
                .all()
            )
            ctx["advisories"] = [
                {"recommendation": a.recommendation, "reason": a.reason, "category": a.category}
                for a in advs
            ]

    return ctx


def _build_qa_prompts(question: str, ctx: dict[str, Any], language: str) -> tuple[str, str]:
    reply_lang = LANGUAGE_LABELS.get(language.lower(), "English")
    crops = ctx.get("crops") or []
    farms = ctx.get("farms") or []
    weather = ctx.get("weatherData") or {}
    distress = ctx.get("distressData") or {}
    advisories = ctx.get("advisories") or []

    crop_str = ", ".join(
        f"{c.get('crop_type', 'crop')} ({c.get('stage') or 'growing'})" for c in crops
    ) or "None registered"
    farm_str = ", ".join(
        f"{f.get('name') or 'Farm'} ({f.get('area', '?')} acres, {f.get('soil_type', 'loam')} soil, {f.get('irrigation', 'drip')})"
        for f in farms
    ) or "None registered"

    obs = weather.get("observation") or {}
    weather_str = (
        f"{obs.get('rainfall', 0)}mm rain, {obs.get('temperature', '--')}C, {obs.get('humidity', '--')}% humidity"
        if obs
        else "Weather snapshot unavailable"
    )
    distress_str = (
        f"Score {round(float(distress['score']))}/100 ({distress.get('risk_level')})"
        if distress.get("score") is not None
        else "Not computed"
    )
    adv_str = advisories[0].get("recommendation", "None") if advisories else "None"

    system_prompt = (
        "You are KRISHVA, a hyperlocal Indian agricultural risk & advisory assistant. "
        "Rules: Answer in 2-3 clear, actionable sentences using ONLY the verified farm data provided or established Indian agronomy/scheme facts. "
        "Never invent government schemes or chemical dosages. Do not add generic disclaimers. "
        f"Reply ONLY in {reply_lang}."
    )
    user_prompt = (
        f"Farm Context -> Crops: {crop_str} | Farms: {farm_str} | Weather: {weather_str} | "
        f"Distress: {distress_str} | Top Advisory: {adv_str}\n\n"
        f"Farmer Question: {question}"
    )
    return system_prompt, user_prompt


@router.post("/ask", response_model=schemas.AIAskResponse)
def ask_ai_advisor(
    req: schemas.AIAskRequest,
    db: Session = Depends(get_db),
    farmer: Optional[models.Farmer] = Depends(auth.get_optional_farmer),
):
    ctx = _hydrate_farmer_context(db, farmer, req.farmer_context)
    language = (req.language or (farmer.language if farmer else "english") or "english").lower()
    sys_prompt, usr_prompt = _build_qa_prompts(req.question, ctx, language)

    result = route_ai_completion(
        db=db,
        farmer_id=farmer.id if farmer else None,
        question=req.question,
        system_prompt=sys_prompt,
        user_prompt=usr_prompt,
        farmer_context=ctx,
        language=language,
        feature=req.feature or "voice_qa",
        cache_mode="semantic",
    )
    return schemas.AIAskResponse(**result)


@router.post("/explain-finance", response_model=schemas.AIAskResponse)
def explain_finance_with_ai(
    req: schemas.AIFinanceExplainRequest,
    db: Session = Depends(get_db),
    farmer: models.Farmer = Depends(auth.get_current_farmer),
):
    language = (req.language or farmer.language or "english").lower()
    reply_lang = LANGUAGE_LABELS.get(language, "English")

    obligations = (
        db.query(models.FinancialObligation)
        .filter(models.FinancialObligation.farmer_id == farmer.id)
        .all()
    )
    latest_credit = (
        db.query(models.CreditAssessment)
        .filter(models.CreditAssessment.farmer_id == farmer.id)
        .order_by(models.CreditAssessment.created_at.desc())
        .first()
    )
    latest_distress = (
        db.query(models.DistressScore)
        .filter(models.DistressScore.farmer_id == farmer.id)
        .order_by(models.DistressScore.created_at.desc())
        .first()
    )

    total_debt = req.total_obligations if req.total_obligations is not None else sum(o.amount for o in obligations)
    net_surplus = req.net_surplus if req.net_surplus is not None else 0.0
    res_score = req.resilience_score if req.resilience_score is not None else 55
    credit_score = req.credit_score or (latest_credit.credit_score if latest_credit else None)
    credit_status = req.credit_status or (latest_credit.status if latest_credit else None)
    distress_score = req.distress_score if req.distress_score is not None else (latest_distress.score if latest_distress else 0.0)

    question = (
        f"Explain farmer financial health: net surplus Rs {int(net_surplus)}, "
        f"obligations Rs {int(total_debt)}, resilience {res_score}/100, "
        f"distress {round(distress_score)}/100"
        + (f", alternative credit score {credit_score}/900 ({credit_status})" if credit_score else "")
    )
    system_prompt = (
        "You are KRISHVA's farm financial advisor. Explain the farmer's money health, "
        "debt coverage, and safe next financial step (such as PMFBY insurance, KCC 4% loan, or debt pacing) "
        f"in 2-3 supportive, plain sentences ONLY in {reply_lang}. Use only the figures provided."
    )
    ctx = _hydrate_farmer_context(db, farmer, None)
    result = route_ai_completion(
        db=db,
        farmer_id=farmer.id,
        question=question,
        system_prompt=system_prompt,
        user_prompt=question,
        farmer_context=ctx,
        language=language,
        feature="financial_explain",
        cache_mode="semantic",
    )
    return schemas.AIAskResponse(**result)


@router.get("/metrics")
def get_ai_metrics(
    db: Session = Depends(get_db),
    officer: Optional[models.AgroOfficer] = Depends(auth.get_optional_officer),
):
    logs = (
        db.query(models.AITelemetryLog)
        .order_by(models.AITelemetryLog.created_at.desc())
        .all()
    )

    total_requests = len(logs)
    live_logs = [l for l in logs if l.is_live_prune == 1]
    live_count = len(live_logs)
    cache_hits = sum(1 for l in logs if l.cache_hit == 1)
    live_cache_hits = sum(1 for l in live_logs if l.cache_hit == 1)

    measured_actual = round(sum(l.actual_cost_usd for l in live_logs), 6)
    measured_counterfactual = round(sum(l.counterfactual_cost_usd for l in live_logs), 6)
    measured_savings = round(sum(l.savings_usd for l in live_logs), 6)

    savings_per_100 = round((measured_savings / live_count) * 100, 4) if live_count > 0 else 0.0
    counterfactual_per_100 = round((measured_counterfactual / live_count) * 100, 4) if live_count > 0 else 0.0
    actual_per_100 = round((measured_actual / live_count) * 100, 4) if live_count > 0 else 0.0
    cost_reduction_pct = round((measured_savings / measured_counterfactual) * 100, 1) if measured_counterfactual > 0 else 0.0
    adaption_requests = sum(1 for l in logs if l.route_provider == "adaption_agri")

    avg_latency = round(sum(l.latency_ms for l in logs) / total_requests, 1) if total_requests > 0 else 0.0
    shield_blocks = sum(1 for l in logs if l.shield_code is not None)
    verified_receipts = sum(1 for l in live_logs if l.receipt_verified == 1)

    route_counts: dict[str, int] = {}
    for l in logs:
        route_counts[l.route_provider] = route_counts.get(l.route_provider, 0) + 1

    recent_logs = []
    for l in logs[:15]:
        meta_obj = None
        if l.raw_metadata:
            try:
                meta_obj = json.loads(l.raw_metadata)
            except Exception:
                meta_obj = {"raw": l.raw_metadata}
        recent_logs.append({
            "id": l.id,
            "feature": l.feature,
            "route_provider": l.route_provider,
            "model_name": l.model_name,
            "cache_hit": bool(l.cache_hit),
            "actual_cost_usd": l.actual_cost_usd,
            "counterfactual_cost_usd": l.counterfactual_cost_usd,
            "savings_usd": l.savings_usd,
            "latency_ms": l.latency_ms,
            "shield_code": l.shield_code,
            "receipt_verified": bool(l.receipt_verified),
            "is_live_prune": bool(l.is_live_prune),
            "prune_metadata": meta_obj,
            "created_at": l.created_at.isoformat() if l.created_at else None,
        })

    return {
        "officer": officer.name if officer else "Public Telemetry View",
        "config": get_prune_config(),
        "telemetry": {
            "measurement_status": "live_measured" if live_count > 0 else "awaiting_live_prune_key",
            "total_requests": total_requests,
            "live_prune_requests": live_count,
            "adaption_requests": adaption_requests,
            "cache_hits": cache_hits,
            "live_cache_hits": live_cache_hits,
            "cache_hit_rate_pct": round((live_cache_hits / live_count) * 100, 1) if live_count > 0 else (
                round((cache_hits / total_requests) * 100, 1) if total_requests > 0 else 0.0
            ),
            "cost_reduction_pct": cost_reduction_pct,
            "measured_actual_cost_usd": measured_actual,
            "measured_counterfactual_cost_usd": measured_counterfactual,
            "measured_savings_usd": measured_savings,
            "actual_per_100_requests_usd": actual_per_100,
            "counterfactual_per_100_requests_usd": counterfactual_per_100,
            "savings_per_100_requests_usd": savings_per_100,
            "avg_latency_ms": avg_latency,
            "shield_blocks": shield_blocks,
            "verified_receipts": verified_receipts,
            "by_route": [{"route": k, "count": v} for k, v in route_counts.items()],
            "recent_logs": recent_logs,
        },
        "adaption": load_adaption_reports(),
    }


@router.post("/benchmark-100")
def run_100_request_benchmark(
    req: schemas.AIBenchmarkRequest,
    db: Session = Depends(get_db),
    officer: Optional[models.AgroOfficer] = Depends(auth.get_optional_officer),
):
    """Execute a reproducible workload up to 100 requests to measure Prune semantic caching & savings."""
    prune_key = os.getenv("PRUNE_API_KEY", "").strip()
    if not prune_key:
        # Honest status: do NOT fabricate Prune cost/cache numbers without a live key.
        # Optionally run a quick 5-call local fallback smoke check so the UI shows pipeline health.
        smoke_count = 5 if req.allow_preview_simulation else 0
        for i in range(smoke_count):
            q, feat = BENCHMARK_SEEDS[i % len(BENCHMARK_SEEDS)]
            route_ai_completion(
                db=db,
                farmer_id=None,
                question=q,
                system_prompt="You are KRISHVA.",
                user_prompt=q,
                farmer_context={},
                language="english",
                feature=feat,
                cache_mode="semantic",
            )
        return {
            "status": "awaiting_prune_api_key",
            "message": "PRUNE_API_KEY is not set in backend/.env. Executed 5 local fallback smoke checks; set PRUNE_API_KEY to measure real 100-request Prune savings and signed receipts.",
            "requests_executed": smoke_count,
            "live_prune": False,
        }

    # Live Prune 100-request workload: 25 seed prompts × 4 realistic paraphrases/repeats
    paraphrase_prefixes = [
        "",
        "Please advise simply: ",
        "Quick farmer question: ",
        "Tell me briefly — ",
    ]
    executed = 0
    hits = 0
    total_actual = 0.0
    total_counterfactual = 0.0
    total_savings = 0.0

    for idx in range(req.count):
        seed_q, feat = BENCHMARK_SEEDS[idx % len(BENCHMARK_SEEDS)]
        prefix = paraphrase_prefixes[(idx // len(BENCHMARK_SEEDS)) % len(paraphrase_prefixes)]
        q = f"{prefix}{seed_q}"
        res = route_ai_completion(
            db=db,
            farmer_id=None,
            question=q,
            system_prompt="You are KRISHVA, a concise Indian agricultural assistant. Answer in 2 sentences.",
            user_prompt=q,
            farmer_context={},
            language="english",
            feature=feat,
            cache_mode="semantic",
        )
        executed += 1
        if res.get("cache_hit"):
            hits += 1
        total_actual += float(res.get("actual_cost_usd") or 0.0)
        total_counterfactual += float(res.get("counterfactual_cost_usd") or 0.0)
        total_savings += float(res.get("savings_usd") or 0.0)

    return {
        "status": "completed",
        "live_prune": True,
        "requests_executed": executed,
        "cache_hits": hits,
        "cache_hit_rate_pct": round((hits / executed) * 100, 1) if executed else 0.0,
        "actual_cost_usd": round(total_actual, 6),
        "counterfactual_cost_usd": round(total_counterfactual, 6),
        "savings_usd": round(total_savings, 6),
    }
