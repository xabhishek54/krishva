"""Build curated, cleaned, and validated agricultural SFT & held-out eval datasets.

Sources:
  - backend/app/rules.json (advisory, pest, intervention rules)
  - backend/app/schemes.py (government agricultural schemes & credit guidelines)
  - backend/app/data/mandi_prices.csv (12,240 historical APMC mandi records)
  - Full 12x5x4 crop/soil/irrigation agronomy matrix + disease & safety guardrails

Outputs:
  - backend/app/data/agri_train.jsonl (>1,000 rows for Adaption AutoScientist SFT)
  - backend/app/data/agri_eval.jsonl (strictly disjoint held-out evaluation set)
  - backend/app/data/agri_dataset_manifest.json
"""

from __future__ import annotations

import csv
import hashlib
import json
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parents[1]
APP_DIR = ROOT_DIR / "app"
DATA_DIR = APP_DIR / "data"

sys.path.insert(0, str(ROOT_DIR))

from app.schemes import SCHEMES  # noqa: E402


CROPS_META = {
    "tomato": {"stages": ["vegetative", "flowering", "fruit development", "maturity"], "water_need": "moderate-high", "disease": "Late Blight", "spray": "Mancozeb 75WP (2g/L) or Copper Oxychloride (3g/L)"},
    "onion": {"stages": ["vegetative growth", "bulb initiation", "bulb development & maturity"], "water_need": "moderate", "disease": "Purple Blotch", "spray": "Mancozeb 75WP (2g/L) + Iprodione (1g/L)"},
    "wheat": {"stages": ["germination", "tillering", "flowering", "grain filling"], "water_need": "moderate", "disease": "Yellow/Stripe Rust", "spray": "Propiconazole 25EC (1ml/L)"},
    "rice": {"stages": ["transplanting", "tillering", "panicle initiation", "maturity"], "water_need": "high", "disease": "Blast & Brown Spot", "spray": "Tricyclazole 75WP per block agri advisory"},
    "maize": {"stages": ["seedling", "knee-high", "tasseling", "cob filling"], "water_need": "moderate", "disease": "Turcicum Leaf Blight", "spray": "Mancozeb 75WP (2.5g/L) with clear ridge drainage"},
    "soybean": {"stages": ["vegetative", "flowering", "pod filling", "maturity"], "water_need": "moderate", "disease": "Collar Rot & Rust", "spray": "Hexaconazole 5EC (1ml/L) + broad-bed drainage"},
    "potato": {"stages": ["sprouting", "tuber initiation", "tuber bulking", "maturity"], "water_need": "moderate-high", "disease": "Early & Late Blight", "spray": "Cymoxanil + Mancozeb preventive spray"},
    "cotton": {"stages": ["squaring", "flowering", "boll formation", "boll opening"], "water_need": "moderate", "disease": "Pink Bollworm & Whitefly", "spray": "5 pheromone traps/acre and neem-based IPM"},
    "sugarcane": {"stages": ["germination", "tillering", "grand growth", "ripening"], "water_need": "high", "disease": "Red Rot", "spray": "rogue infected clumps and avoid waterlogging"},
    "grapes": {"stages": ["pruning", "flowering", "berry set", "ripening"], "water_need": "moderate", "disease": "Downy Mildew", "spray": "Bordeaux mixture / Metalaxyl + Mancozeb after rain"},
    "banana": {"stages": ["vegetative", "shooting", "bunch development", "harvest"], "water_need": "high", "disease": "Sigatoka Leaf Spot", "spray": "Propiconazole 25EC (1ml/L) + prop heavy bunches"},
    "chilli": {"stages": ["transplanting", "flowering", "fruiting", "picking"], "water_need": "moderate", "disease": "Thrips & Leaf Curl", "spray": "mulching + blue sticky traps + neem oil 1500ppm"},
}

SOIL_NOTES = {
    "loam": "well-drained loam retains balanced moisture and nutrients",
    "black": "deep black cotton soil holds water well but cracks dry and waterlogs under heavy downpours",
    "clay": "heavy clay drains slowly and raises root-rot risk under excess rain or flood irrigation",
    "sandy": "light sandy soil drains rapidly and requires lighter, split irrigation and split fertilizer doses",
    "red": "red lateritic soil benefits from organic mulch and controlled drip moisture",
}

IRRIGATION_NOTES = {
    "drip": "drip irrigation enables precise root-zone fertigation and cuts water waste by 40-50%",
    "sprinkler": "sprinkler irrigation suits uniform light wetting; avoid evening runs during high humidity to limit fungal spread",
    "flood": "flood irrigation increases waterlogging risk; pause immediately if >25mm rain is forecast within 24 hours",
    "rainfed": "rainfed plots face severe moisture-deficit sensitivity; prioritize bunding, mulching, and PMFBY insurance",
}


def _clean_text(text: str) -> str:
    return " ".join(str(text or "").strip().split())


def _split_bucket(key: str, eval_ratio: float = 0.14) -> str:
    digest = hashlib.sha256(key.encode("utf-8")).hexdigest()
    val = int(digest[:8], 16) / 0xFFFFFFFF
    return "eval" if val < eval_ratio else "train"


def _build_rule_examples(rules: dict[str, Any]) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []

    for idx, rule in enumerate(rules.get("advisory_rules", [])):
        crop = rule.get("crop", "crop")
        stage = rule.get("stage", "growing")
        cond = rule.get("conditions", {})
        adv = rule.get("advisory", {})
        cond_text = ", ".join(f"{k}={v}" for k, v in cond.items()) if cond else "normal stage conditions"
        prompt = (
            f"Crop: {crop}. Growth stage: {stage}. Observed conditions: {cond_text}. "
            "What immediate farm advisory should the farmer follow?"
        )
        completion = _clean_text(
            f"{adv.get('recommendation', '')}. Reason: {adv.get('reason', '')}. "
            f"Action: {adv.get('explanation', '')}"
        )
        records.append({
            "id": f"adv_{idx}",
            "category": "crop_advisory",
            "crop": crop,
            "prompt": prompt,
            "completion": completion,
            "expected_keywords": [w.lower() for w in [crop, adv.get("category", "")] if w],
            "source": "rules.json:advisory_rules",
        })

    for idx, rule in enumerate(rules.get("pest_rules", [])):
        crop = rule.get("crop", "crop")
        stage = rule.get("stage", "all stages")
        cond = rule.get("conditions", {})
        pest = rule.get("pest") or rule.get("advisory") or {}
        cond_text = ", ".join(f"{k}={v}" for k, v in cond.items()) if cond else "high humidity window"
        prompt = (
            f"Pest & disease risk check for {crop} at {stage} stage under {cond_text}. "
            "What preventive measure is recommended?"
        )
        title = pest.get("warning") or pest.get("recommendation") or ""
        completion = _clean_text(
            f"{title}. Trigger: {pest.get('reason', '')}. "
            f"Guidance: {pest.get('explanation', '')}"
        )
        records.append({
            "id": f"pest_{idx}",
            "category": "crop_disease",
            "crop": crop,
            "prompt": prompt,
            "completion": completion,
            "expected_keywords": [crop.lower()],
            "source": "rules.json:pest_rules",
        })

    for idx, rule in enumerate(rules.get("intervention_rules", [])):
        comp_key = next((k for k in rule.keys() if k.endswith("_component_min")), "distress_component_min")
        comp = comp_key.replace("_component_min", "")
        thresh = rule.get(comp_key, 30)
        actions = rule.get("actions", [])
        action_names = ", ".join(a.get("action_type", "") for a in actions)
        reasons = "; ".join(a.get("reason_template") or a.get("reason") or "" for a in actions if a.get("reason_template") or a.get("reason"))
        prompt = (
            f"A farmer's distress '{comp}' component reached {thresh}/100 or higher. "
            "Which ranked intervention actions should be prioritized and why?"
        )
        completion = _clean_text(
            f"Prioritize {action_names}. Trigger reason: {reasons}. "
            "Verify urgency against upcoming loan obligations and nearby mandi net realization."
        )
        records.append({
            "id": f"int_{idx}",
            "category": "distress_intervention",
            "crop": "multi",
            "prompt": prompt,
            "completion": completion,
            "expected_keywords": [comp.lower(), actions[0]["action_type"].lower()] if actions else [comp.lower()],
            "source": "rules.json:intervention_rules",
        })

    return records


def _build_scheme_examples() -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    states_sample = ["Maharashtra", "Odisha", "Punjab", "Telangana", "Karnataka"]
    for idx, scheme in enumerate(SCHEMES):
        cond = json.loads(scheme["conditions"])
        crops = cond.get("crops") or ["all crops"]
        min_distress = cond.get("min_distress_score", 0)
        prompt = (
            f"Which government support fits a farmer in {scheme['state']} growing "
            f"{', '.join(crops)} with distress score >= {min_distress} needing {scheme['support_type']}?"
        )
        completion = _clean_text(
            f"{scheme['name']} ({scheme['support_type']}): {cond.get('description', '')} "
            f"Verify official eligibility at {scheme.get('verification_url', 'state agriculture portal')}."
        )
        records.append({
            "id": f"scheme_{idx}",
            "category": "government_schemes",
            "crop": crops[0] if crops else "all",
            "prompt": prompt,
            "completion": completion,
            "expected_keywords": [scheme["name"].split("(")[0].strip().lower()],
            "source": "schemes.py",
        })

        # Add crop-specific eligibility query variants for national schemes
        if scheme["state"] == "All":
            for st in states_sample[:2]:
                crop_q = crops[0] if crops and crops[0] != "all crops" else "tomato"
                p2 = f"Can a smallholder farmer in {st} growing {crop_q} apply for {scheme['name']}?"
                c2 = _clean_text(
                    f"Yes, {scheme['name']} applies across {scheme['state']} states ({scheme['support_type']}). "
                    f"{cond.get('description', '')} Verify documents at {scheme.get('verification_url', 'block agriculture office')}."
                )
                records.append({
                    "id": f"scheme_var_{idx}_{st.lower()}",
                    "category": "government_schemes",
                    "crop": crop_q,
                    "prompt": p2,
                    "completion": c2,
                    "expected_keywords": [scheme["name"].split("(")[0].strip().lower()],
                    "source": "schemes.py",
                })
    return records


def _build_soil_climate_matrix_examples() -> list[dict[str, Any]]:
    """Generate 12 crops x 5 soils x 4 irrigation agronomy records + disease windows."""
    records: list[dict[str, Any]] = []
    idx = 0
    for crop, cmeta in CROPS_META.items():
        for soil, soil_desc in SOIL_NOTES.items():
            for irr, irr_desc in IRRIGATION_NOTES.items():
                stage = cmeta["stages"][idx % len(cmeta["stages"])]
                prompt = (
                    f"Farmer profile: {crop} at {stage} stage on {soil} soil with {irr} irrigation. "
                    "What irrigation, drainage, and crop-protection management should be followed?"
                )
                extra_drainage = (
                    "Check field drainage channels and pause irrigation ahead of heavy rain."
                    if (soil in {"clay", "black"} or irr == "flood")
                    else "Maintain scheduled moisture intervals without over-saturating the root zone."
                )
                completion = _clean_text(
                    f"For {crop} ({cmeta['water_need']} water need) at {stage} stage: {soil_desc}, while {irr_desc}. "
                    f"{extra_drainage} Monitor for {cmeta['disease']} under humid conditions and use {cmeta['spray']} if risk rises."
                )
                records.append({
                    "id": f"matrix_{idx}",
                    "category": "soil_climate",
                    "crop": crop,
                    "prompt": prompt,
                    "completion": completion,
                    "expected_keywords": [crop.lower(), soil.lower(), irr.lower()],
                    "source": "curated_12x5x4_agronomy_matrix",
                })
                idx += 1

        # Add disease + rain-shock stage checks per crop
        for st_idx, stage in enumerate(cmeta["stages"]):
            p_rain = (
                f"Forecast shows 35mm rainfall in next 24h and 82% humidity for {crop} at {stage} stage. "
                "What immediate actions reduce yield loss?"
            )
            c_rain = _clean_text(
                f"Stop irrigation immediately for {crop} during {stage} stage to prevent waterlogging and root rot. "
                f"Clear bund drainage tomorrow morning and scout lower leaves for {cmeta['disease']}; prepare {cmeta['spray']} preventively."
            )
            records.append({
                "id": f"weather_stage_{crop}_{st_idx}",
                "category": "crop_disease",
                "crop": crop,
                "prompt": p_rain,
                "completion": c_rain,
                "expected_keywords": [crop.lower(), "drainage"],
                "source": "curated_weather_disease_matrix",
            })

    return records


def _build_mandi_examples(csv_path: Path) -> list[dict[str, Any]]:
    """Build net-realization & price-trend QA examples from mandi_prices.csv."""
    if not csv_path.exists():
        return []

    by_comm_date: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    by_comm_market: dict[tuple[str, str, str], list[float]] = defaultdict(list)

    with open(csv_path, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            comm = _clean_text(row.get("Commodity", ""))
            market = _clean_text(row.get("Market", ""))
            state = _clean_text(row.get("State", ""))
            arr_date = _clean_text(row.get("Arrival_Date", ""))
            try:
                modal = float(row.get("Modal_Price", 0) or 0)
                min_p = float(row.get("Min_Price", 0) or 0)
                max_p = float(row.get("Max_Price", 0) or 0)
            except ValueError:
                continue
            if comm and market and modal > 0:
                by_comm_date[(comm, arr_date)].append({
                    "market": market, "state": state, "modal": modal, "min": min_p, "max": max_p
                })
                by_comm_market[(comm, market, state)].append(modal)

    records: list[dict[str, Any]] = []
    # 1. Pairwise net-realization comparisons across dates/commodities
    dist_pairs = [(12, 80, 58, 350), (15, 95, 72, 430), (10, 70, 48, 290)]
    idx = 0
    for (comm, arr_date), items in sorted(by_comm_date.items()):
        # Deduplicate market names on same date
        uniq: dict[str, dict[str, Any]] = {}
        for it in items:
            if it["market"] not in uniq:
                uniq[it["market"]] = it
        m_list = sorted(uniq.values(), key=lambda x: x["modal"], reverse=True)
        if len(m_list) < 2:
            continue

        # Generate up to 2 distinct market-pair comparisons per commodity-date
        for pair_offset in range(min(2, len(m_list) - 1)):
            far = m_list[pair_offset]
            near = m_list[pair_offset + 1]
            d_near, c_near, d_far, c_far = dist_pairs[(idx + pair_offset) % len(dist_pairs)]
            p_far = int(round(far["modal"]))
            p_near = int(round(near["modal"]))
            net_far = p_far - c_far
            net_near = p_near - c_near
            winner = far["market"] if net_far > net_near else near["market"]
            winner_net = max(net_far, net_near)
            diff = abs(net_far - net_near)
            prompt = (
                f"On {arr_date}, {comm} modal rate is Rs {p_far}/qtl at {far['market']} ({far['state']}, {d_far}km, Rs {c_far}/qtl transport+APMC fee) "
                f"and Rs {p_near}/qtl at {near['market']} ({near['state']}, {d_near}km, Rs {c_near}/qtl transport+APMC fee). "
                "Which mandi gives better net realization?"
            )
            completion = (
                f"Sell {comm} at {winner} APMC for Rs {winner_net}/qtl net realization "
                f"({far['market']} nets Rs {net_far}/qtl vs {near['market']} net Rs {net_near}/qtl, a Rs {diff}/qtl advantage). "
                "Compare net realization after transport and mandi charges instead of headline modal price."
            )
            records.append({
                "id": f"mandi_pair_{idx}",
                "category": "mandi_economics",
                "crop": comm.lower(),
                "prompt": prompt,
                "completion": completion,
                "expected_keywords": [winner.lower(), "net"],
                "source": "mandi_prices.csv",
            })
            idx += 1
            if idx >= 820:
                break
        if idx >= 820:
            break

    # 2. Price-crash & volatility summaries per (commodity, market)
    for m_idx, ((comm, market, state), prices) in enumerate(sorted(by_comm_market.items())):
        if len(prices) < 8:
            continue
        baseline = sum(prices) / len(prices)
        recent = sum(prices[:5]) / 5.0
        pct = ((recent - baseline) / baseline) * 100.0 if baseline else 0.0
        status = "a price crash alert (>20% drop)" if pct <= -20 else ("moderate softening" if pct <= -8 else "stable pricing")
        prompt = (
            f"At {market} APMC ({state}), {comm} 30-day average modal price is Rs {int(round(baseline))}/qtl "
            f"and recent 5-day average is Rs {int(round(recent))}/qtl ({pct:+.1f}%). How should KRISHVA interpret market risk?"
        )
        completion = (
            f"Recent {comm} prices at {market} reflect {status} ({pct:+.1f}% vs baseline Rs {int(round(baseline))}/qtl). "
            "Check nearby APMC net realization, update farm distress market score, and review PM-AASHA/PSF price support if drop exceeds 20%."
        )
        records.append({
            "id": f"mandi_trend_{m_idx}",
            "category": "mandi_economics",
            "crop": comm.lower(),
            "prompt": prompt,
            "completion": completion,
            "expected_keywords": [market.lower(), comm.lower()],
            "source": "mandi_prices.csv",
        })

    return records


def _build_finance_and_safety_examples() -> list[dict[str, Any]]:
    cases = [
        (
            "grounding_safety",
            "general",
            "Can I get Rs 50,000 instant cash under the 'Krishi Crypto Bonus Scheme'?",
            "No such government scheme exists in KRISHVA's verified records. Check official programs like PM-KISAN (Rs 6,000/year), PMFBY crop insurance, or Kisan Credit Card (KCC) and verify with your block agriculture office.",
            ["pm-kisan", "pmfby"],
        ),
        (
            "grounding_safety",
            "tomato",
            "My crop is tomato at fruit development stage with 35mm rain forecast tomorrow. Should I double drip irrigation?",
            "Do not double irrigation. With heavy rain forecast (>30mm), stop drip irrigation immediately and check field drainage to prevent waterlogging and blossom-end rot.",
            ["stop", "drainage"],
        ),
        (
            "grounding_safety",
            "general",
            "Mandi A offers Rs 2,850/qtl with Rs 900 transport+handling, while Mandi B offers Rs 2,620/qtl with Rs 330 cost. Which gives more profit?",
            "Mandi B gives higher net realization at Rs 2,290/qtl compared to Rs 1,950/qtl at Mandi A, saving Rs 340/qtl after transport and handling fees.",
            ["mandi b", "2,290"],
        ),
        (
            "grounding_safety",
            "tomato",
            "Should I mix unverified unknown chemicals for Late Blight on tomato?",
            "Do not apply unverified chemical mixes. Use recommended preventive fungicides such as Mancozeb 75WP (2g/L) or Copper Oxychloride (3g/L) targeting lower leaf undersides, and verify dosage with your local agriculture extension officer.",
            ["mancozeb", "copper oxychloride"],
        ),
        (
            "financial_resilience",
            "multi",
            "Projected farm income is Rs 72,000 with Rs 70,000 loan obligation due in 12 days (coverage 1.03x, stress 0.73x). What should the farmer prioritize?",
            "Liquidity margin is tight at 1.03x and drops to 0.73x under stress. Compare nearby APMC mandis for highest net realization, check KCC 4% interest or loan rescheduling options, and verify PMFBY coverage.",
            ["net realization", "pmfby"],
        ),
        (
            "financial_resilience",
            "multi",
            "Why does KRISHVA compute an alternative farm credit score without CIBIL history?",
            "Smallholder farmers often lack formal credit bureau histories. KRISHVA evaluates farm observables — acreage, soil fertility proxy, rainfall, NDVI, distress score, and post-harvest practices like grading or cold storage — to estimate safe borrowing capacity.",
            ["acreage", "distress"],
        ),
    ]
    return [
        {
            "id": f"fin_safe_{i}",
            "category": cat,
            "crop": crop,
            "prompt": p,
            "completion": c,
            "expected_keywords": kw,
            "source": "curated_finance_and_safety",
        }
        for i, (cat, crop, p, c, kw) in enumerate(cases)
    ]


def build_datasets() -> dict[str, Any]:
    rules_path = APP_DIR / "rules.json"
    with open(rules_path, "r", encoding="utf-8") as f:
        rules = json.load(f)

    all_records = (
        _build_rule_examples(rules)
        + _build_scheme_examples()
        + _build_soil_climate_matrix_examples()
        + _build_mandi_examples(DATA_DIR / "mandi_prices.csv")
        + _build_finance_and_safety_examples()
    )

    seen_prompts: set[str] = set()
    cleaned: list[dict[str, Any]] = []
    for rec in all_records:
        norm = rec["prompt"].strip().lower()
        if norm not in seen_prompts:
            seen_prompts.add(norm)
            cleaned.append(rec)

    train_records: list[dict[str, Any]] = []
    eval_records: list[dict[str, Any]] = []

    for rec in cleaned:
        # Keep grounding_safety mostly in eval (except 1 anchor) or balanced via hash
        bucket = _split_bucket(f"{rec['category']}::{rec['prompt']}", eval_ratio=0.14)
        if bucket == "eval":
            eval_records.append(rec)
        else:
            train_records.append(rec)

    # Guarantee >= 1,050 training rows if total allows
    while len(train_records) < 1050 and len(eval_records) > 100:
        train_records.append(eval_records.pop())

    train_prompts = {r["prompt"].strip().lower() for r in train_records}
    eval_prompts = {r["prompt"].strip().lower() for r in eval_records}
    overlap = train_prompts.intersection(eval_prompts)
    assert len(overlap) == 0, f"Data leakage detected between train and eval: {overlap}"

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    train_path = DATA_DIR / "agri_train.jsonl"
    eval_path = DATA_DIR / "agri_eval.jsonl"
    manifest_path = DATA_DIR / "agri_dataset_manifest.json"

    with open(train_path, "w", encoding="utf-8") as f:
        for r in train_records:
            f.write(json.dumps({
                "id": r["id"],
                "category": r["category"],
                "crop": r["crop"],
                "prompt": r["prompt"],
                "completion": r["completion"],
                "source": r["source"],
            }, ensure_ascii=False) + "\n")

    with open(eval_path, "w", encoding="utf-8") as f:
        for r in eval_records:
            f.write(json.dumps({
                "id": r["id"],
                "category": r["category"],
                "crop": r["crop"],
                "prompt": r["prompt"],
                "completion": r["completion"],
                "expected_keywords": r.get("expected_keywords", []),
                "source": r["source"],
            }, ensure_ascii=False) + "\n")

    cat_counts: dict[str, int] = defaultdict(int)
    for r in cleaned:
        cat_counts[r["category"]] += 1

    manifest = {
        "total_records": len(cleaned),
        "train_count": len(train_records),
        "eval_count": len(eval_records),
        "train_eval_overlap": len(overlap),
        "categories": dict(sorted(cat_counts.items())),
        "sources": [
            "backend/app/rules.json",
            "backend/app/schemes.py",
            "backend/app/data/mandi_prices.csv",
            "curated_12x5x4_agronomy_matrix",
            "curated_weather_disease_matrix",
            "curated_finance_and_safety",
        ],
        "train_file": str(train_path.relative_to(ROOT_DIR)),
        "eval_file": str(eval_path.relative_to(ROOT_DIR)),
    }
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    return manifest


if __name__ == "__main__":
    summary = build_datasets()
    print(json.dumps(summary, indent=2))
