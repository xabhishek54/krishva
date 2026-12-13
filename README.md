# 🌾 KRISHVA — Hyperlocal Farm Risk Intelligence & Early-Warning System

> *"See the farm risk early. Act before it becomes a crisis."*  
> **Built for HackOdisha** — An explainable, multilingual farm distress early-warning, market intelligence, and intervention platform for smallholder farmers and agriculture officers across India.
>
> 🌐 **Live App:** [https://yourkrishva.vercel.app/](https://yourkrishva.vercel.app/)  
> ⚙️ **Backend API:** [https://krishva-api.onrender.com/docs](https://krishva-api.onrender.com/docs)

**KRISHVA** unifies **hyperlocal weather analytics**, **ML yield & disease risk**, **APMC mandi net-realization economics**, **farm financial obligations**, **Adaption specialized agricultural intelligence**, and **Prune AI Gateway cost & Shield infrastructure** into a single actionable dashboard — accessible via voice and native-script UI across **5 Indian languages**: **English, Hindi (हिन्दी), Marathi (मराठी), Bengali (বাংলা), and Odia (ଓଡ଼ିଆ)**.

---

## 🚩 The Problem

Smallholder farmers make high-stakes operational and financial decisions using data that is **fragmented, generic, and disconnected from their actual farm finances**:

- **Siloed Signals:** Weather apps only show rain; mandi apps only show sticker prices; scheme portals sit isolated; bank/KCC loan deadlines aren't tied to crop cashflow.
- **Compounding Risk Goes Unseen:** Rainfall deficit alone, a price drop alone, or an upcoming loan due date alone does not cause a crisis — **rainfall deficit + expected yield loss + mandi price crash + an obligation coming due at the same time** does.
- **Hidden Logistics Losses:** Farmers often travel to the mandi with the highest headline price, only to earn *less* net profit after transport costs and market fees.
- **Language & Literacy Barriers:** Most agri-tech dashboards are English-only, heavy on jargon, fail on flaky rural networks, and lack voice-first interaction in regional languages like Odia, Bengali, Marathi, and Hindi.
- **Uncontrolled AI Cost & Hallucination Risk:** Naive LLM wrappers burn tokens on repeated farmer FAQs, expose apps to prompt-injection/PII leaks, and rely purely on generic foundation models instead of domain-tuned agricultural knowledge.

---

## 🧭 Our Approach

KRISHVA is designed around five engineering principles:

1. **Signal Fusion Over Single-Purpose Apps:** Fuse hyperlocal weather, crop stage, ML yield deviation, APMC market shocks, and debt obligations into a single **0–100 Farm Distress Risk Score** with transparent reason codes.
2. **Explainable Rules & Lightweight ML First:** Agronomic advisories, scheme eligibility, and risk calculations are deterministic or powered by interpretable `scikit-learn` models (`RandomForestRegressor`, `RandomForestClassifier`, `LogisticRegression`).
3. **Specialized Agricultural Intelligence (Adaption):** Curate KRISHVA's domain rules, crop/soil/disease guidelines, mandi economics, and scheme records into a clean SFT dataset + strictly disjoint held-out evaluation split (`agri_eval.jsonl`) for **Adaption Adaptive Data** & **AutoScientist**.
4. **Intelligent AI Infrastructure (Prune):** Route cloud LLM calls through **Prune** (`https://api.withprune.com`) with semantic caching (`X-Prune-Cache: semantic`), **Prune Shield** guardrails, and cryptographic `prune_metadata` receipt logging to measure actual savings per 100 AI requests.
5. **Optimize for Net Realization, Not Sticker Price:** Mandi comparisons deduct GPS-distance transport costs and market commissions per quintal so farmers know where they actually take home the most profit.

---

## 💡 The Solution & Key Features

### 1. Farm Distress Risk Engine (0–100 + Reason Codes)
Combines five normalized risk pillars — **Weather Shock**, **Expected Yield Loss**, **Market Price Drop**, **Financial Coverage Ratio**, and **Obligation Urgency** — into a single composite score (`Stable`, `Watch`, `Elevated`, `High`, `Critical`) with transparent component breakdowns.

### 2. 3-Stage AI Intervention Recommendation Engine
Turns a distress score into a ranked action checklist (`Suggested` → `In progress` → `Done` / `Dismissed`):
- **Stage 1 (Rule Engine):** Maps distress components via `rules.json` to candidate actions (`irrigation_advisory`, `crop_insurance_check`, `alternate_mandi`, `loan_rescheduling`, `pest_prevention`, `drainage_check`).
- **Stage 2 (ML Ranking):** A trained `RandomForestClassifier` ranks candidate actions by urgency and farm context.
- **Stage 3 (Prune-Routed Phrasing):** Surfaces ranked actions with plain-language phrasing (via Prune when configured, with template fallback).

### 3. Adaption Specialized Crop Advisory Pipeline
- **Curated Dataset & Disjoint Evaluation:** `backend/scripts/build_agri_dataset.py` builds `agri_train.jsonl` (**1,289** rows) and held-out `agri_eval.jsonl` (**209** rows, `0` prompt overlap) across crop advisories, disease triggers, soil/irrigation guides, mandi net realization, schemes, and grounding safety checks.
- **Adaptive Data & AutoScientist:** `backend/scripts/train_adaption_model.py` uploads the dataset to Adaption Labs and launches an `AutoScientist` Instruction SFT run (`Qwen/Qwen3.5-4B`), while `eval_adaption_vs_baseline.py` generates an evaluation report + expert validation CSV.

### 4. Prune AI Gateway, Shield & Measured Cost Dashboard
- **Centralized Backend Routing (`backend/app/ai_gateway.py`):** Routes farmer voice Q&A, AI financial explanations, and intervention phrasing through Prune + Gemini (`gemini-3.5-flash-lite`) with `X-Prune-Cache: semantic` and `prune.verify_receipt` cryptographic verification.
- **Prune Shield:** Pre-flight prompt-injection blocking + Aadhaar/PAN PII redaction (`[AADHAAR_REDACTED]`, `[PAN_REDACTED]`) plus upstream `X-Prune-Shield-Code` budget/rate-limit handling.
- **Agro Officer AI Ops & Cost Monitor (`🤖 AI Ops & Prune`):** Displays measured cost per 100 AI requests, semantic cache hit rate, Prune Shield guard events, a live 100-request benchmark runner, raw `prune_metadata` receipt inspection, and Adaption held-out evaluation results.

### 5. Hyperlocal Weather, Pest Alerts, MCDA Crop Advisor & Mandi Economics
- **Open-Meteo Weather & Rolling Pest Warnings:** Flags *Late Blight*, *Purple Blotch*, *Yellow Rust*, and *Damping-Off* from multi-day humidity/temperature persistence.
- **MCDA Crop Advisor:** Scores **12 crop varieties** against soil fit, irrigation compatibility, live weather, and mandi prices.
- **Smart APMC Mandi & Price-Crash Advisor:** Ranks mandis across India (including Cuttack, Nashik, Lasalgaon, Pune, Indore, Ludhiana) by net realization per quintal and flags ≥20% price crashes.
- **Alternative Credit & Government Schemes:** `LogisticRegression` farm credit assessment + curated matching for **PMFBY**, **PM-KISAN**, **e-NAM**, **KCC**, **NHM**, and state relief programs.
- **5-Language Voice & Offline PWA:** Native-script & numeral rendering across English, Hindi, Marathi, Bengali, and Odia with Service Worker + IndexedDB offline caching.

---

## 🌱 Adaption Track — Specialized Agricultural Intelligence

Instead of relying solely on a generic foundation model for domain-critical farm advice, KRISHVA builds a dedicated agricultural advisory pipeline on **Adaption Labs** (`adaption` SDK):

### What We Built
1. **Curated Domain Dataset (`backend/scripts/build_agri_dataset.py`):**
   - Compiled **1,498** cleaned, deduplicated instruction records from KRISHVA's agronomic rule engine (`rules.json`), 18 official central/state schemes (`schemes.py`), 12,240+ historical APMC mandi rows (`mandi_prices.csv`), a full `12 crops × 5 soils × 4 irrigation` matrix, weather-disease triggers, and anti-hallucination safety checks.
   - Partitioned deterministically into **`agri_train.jsonl` (1,289 rows)** and a strictly disjoint held-out **`agri_eval.jsonl` (209 rows, `0` prompt overlap)**.
2. **Adaptive Data & AutoScientist Training (`backend/scripts/train_adaption_model.py`):**
   - Uploaded the 1,289-row training split to Adaption Labs (`dataset_id: f2739684-204f-481d-8381-14220eb03dbe`) and launched an **AutoScientist** Instruction SFT experiment (`experiment_id: 856d5eed-c781-4418-aaf2-4fe3887c0fb2`, base model `Qwen/Qwen3.5-4B`, `max_iterations: 2`, `target_win_rate: 0.85`).
3. **Held-Out Evaluation & Expert Validation (`backend/scripts/eval_adaption_vs_baseline.py`):**
   - Evaluates unseen prompts in `agri_eval.jsonl` side-by-side against the Prune + Gemini baseline, outputting `adaption_eval_report.json` and `expert_validation_sheet.csv` for agronomist audit (`100%` safety pass rate on live 16-sample stratified eval).
4. **Live Specialist Routing (`backend/app/adaption_client.py`):**
   - Agronomic, pest/disease, soil/irrigation, mandi net-realization, and scheme questions route automatically to Adaption (`gemma-4-26b-a4b-it` / fine-tuned `ADAPTION_MODEL_ID`) hydrated with the farmer's live crop, weather, and distress context.

---

## ⚡ Prune Track — Intelligent AI Infrastructure & Cost Telemetry

Every cloud LLM call in KRISHVA is routed through **Prune** (`https://api.withprune.com`, `prune-sdk`), turning raw LLM usage into an observable, cached, and guardrail-protected layer:

### Responsibility Routing
| KRISHVA Feature | Route / Model Strategy | Prune Capabilities Used |
|---|---|---|
| **General Farmer Voice & Chat Q&A** | Prune Gateway → `gemini-3.5-flash-lite` | `X-Prune-Cache: semantic`, Prune Shield, signed `prune_metadata` |
| **Complex Agronomic / Disease Q&A** | Adaption Specialist (`gemma-4-26b-a4b-it`) | Domain-specific routing with Prune fallback |
| **AI Financial & Credit Explanation** | Prune Gateway → `gemini-3.5-flash-lite` | Semantic caching + PII protection |
| **Intervention Stage-3 Phrasing** | Prune Gateway → `gemini-3.5-flash-lite` | Cached plain-language phrasing in farmer's language |
| **Prompt & PII Security** | **Prune Shield** + Pre-flight Guard | Blocks prompt-injection attacks (`prompt_leak_blocked`), redacts Aadhaar/PAN, handles `X-Prune-Shield-Code` |

### Measured Cost & Receipt Dashboard (`🤖 AI Ops & Prune`)
- **Cryptographic Receipt Verification:** `backend/app/ai_gateway.py` parses live `prune_metadata` (`cost_with_prune_usd`, `cost_without_prune_usd`, `cost_saved_usd`, `cache_hit`, `latency_ms`), verifies Ed25519 signatures via `prune.verify_receipt`, and logs every call to `ai_telemetry_logs`.
- **100-Request Benchmark Runner:** Inside the **Agro Officer → 🤖 AI Ops & Prune** tab (`frontend/src/AIOpsDashboard.tsx`), judges can trigger `POST /api/v1/ai/benchmark-100` to execute a reproducible 100-call workload and inspect **measured savings per 100 AI requests**, semantic cache hit rate, Shield blocks, and raw `prune_metadata` JSON receipts.

---

## 🏗️ Technical Architecture & Implementation

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    Frontend (React 19 + TypeScript + Vite PWA)          │
│   Farmer Views (Home, Crop, Market, Yield, Finance, Alerts, Support)    │
│   Officer Views (Priority Triage, Leaflet Map, AI Ops & Prune Savings)  │
│   Offline Layer (Service Worker + IndexedDB) · Voice & 5-Lang i18n      │
└────────────────────────────────────┬────────────────────────────────────┘
                                     │ REST (JSON + JWT)
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                        FastAPI Backend (Python 3.11)                    │
│                                                                         │
│  ┌────────────────────┐  ┌─────────────────────┐  ┌──────────────────┐  │
│  │ Distress & Advisory│  │ ML & Economics      │  │ AI Gateway       │  │
│  │ • distress.py      │  │ • yield_model.py    │  │ • ai_gateway.py  │  │
│  │ • advisory.py      │  │ • intervention.py   │  │ • adaption_      │  │
│  │ • schemes.py       │  │ • credit.py         │  │   client.py      │  │
│  │ • rules.json       │  │ • mandi.py          │  │ • ai_routes.py   │  │
│  └─────────┬──────────┘  └──────────┬──────────┘  └────────┬─────────┘  │
└────────────┼────────────────────────┼──────────────────────┼────────────┘
             │                        │                      │
             ▼                        ▼                      ▼
┌──────────────────────┐   ┌────────────────────┐   ┌─────────────────────┐
│ SQLite / PostgreSQL  │   │ External & Curated │   │ Prune & Adaption    │
│ (SQLAlchemy ORM +    │   │ • Open-Meteo API   │   │ • Prune Gateway     │
│  AITelemetryLog)     │   │ • Agmarknet CSV    │   │   (Gemini + Shield) │
│                      │   │ • gTTS/Piper/Vosk  │   │ • Adaption Labs     │
└──────────────────────┘   └────────────────────┘   └─────────────────────┘
```

### Tech Stack
- **Tech Stack — Backend:** Python 3.10+, FastAPI, SQLAlchemy ORM, Pydantic, SQLite / PostgreSQL, `python-jose` (JWT), `passlib` (bcrypt), `httpx`, `prune-sdk`, `adaption`
- **Machine Learning & Data:** `scikit-learn`, `pandas`, `numpy`, Adaption Labs (`Adaptive Data` + `AutoScientist`)
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, TanStack React Query, `idb`, `leaflet` & `react-leaflet`, `recharts`, `lucide-react`
- **Voice & Localization:** Prune + Google Gemini (`gemini-3.5-flash-lite`), Web Speech API, `gTTS`, `piper-tts`, `vosk`, server-side translation proxy
- **Deployment Configs:** `render.yaml` (`krishva-api`) & `frontend/vercel.json`

---

## 🚀 Quick Start Guide

### Prerequisites
- **Python 3.10+**
- **Node.js 18+** & npm

### 1. Start the Backend (FastAPI)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate        # On Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env             # Add PRUNE_API_KEY / ADAPTION_API_KEY if using live cloud routes
uvicorn app.main:app --reload --port 8000
```

> **Automatic Startup Seeding:** On first launch, the backend initializes `krishva.db`, applies migrations, seeds APMC mandis and government schemes, warms up the yield ML model, and populates demo Farmer and Agro Officer profiles automatically.

- Backend API: `http://localhost:8000`
- Swagger Docs: `http://localhost:8000/docs`

### 2. Start the Frontend (React + Vite)

```bash
cd frontend
npm install
npm run dev
```

- Web App / PWA: `http://localhost:5173`

---

## 🔑 Demo Login Credentials

Use the **one-click demo login buttons** on the login screen, or sign in manually:

| Role | Phone Number | Password |
|---|---|---|
| **Farmer Account** | `9876543210` | `farmer123` |
| **Agro Officer Account** | `9000000000` | `officer123` |

---

## 🧪 Adaption Dataset, Testing & Benchmarks

### 1. Build & Evaluate Adaption Agricultural Dataset
```bash
python backend/scripts/build_agri_dataset.py
python backend/scripts/train_adaption_model.py --dry-run   # Remove --dry-run once ADAPTION_API_KEY is set
python backend/scripts/eval_adaption_vs_baseline.py        # Pass --live once ADAPTION_MODEL_ID is set
```

### 2. Backend & Frontend Tests
```bash
# Backend AI Gateway, Prune Shield & Intervention checks
backend/.venv/bin/python -m unittest backend/tests/test_ai_gateway.py -v
PYTHONPATH=backend backend/.venv/bin/python backend/tests/test_intervention.py

# Frontend Vitest & production build
cd frontend
npm run test
npm run build
```

---

## 📁 Repository Structure

```text
krishva/
├── backend/
│   ├── app/
│   │   ├── main.py                     # FastAPI endpoints & startup seeding
│   │   ├── models.py / schemas.py      # SQLAlchemy ORM models (incl. AITelemetryLog)
│   │   ├── ai_gateway.py               # Prune AI Gateway, Shield & receipt verification
│   │   ├── adaption_client.py          # Adaption specialized agri-model router & eval loader
│   │   ├── ai_routes.py                # /api/v1/ai/{ask,explain-finance,metrics,benchmark-100}
│   │   ├── distress.py                 # 5-component Farm Distress Risk Engine
│   │   ├── intervention.py             # 3-stage Rule + RandomForest + Prune Engine
│   │   ├── yield_model.py              # RandomForestRegressor yield deviation predictor
│   │   ├── credit.py                   # LogisticRegression alternative credit assessment
│   │   ├── advisory.py                 # Rule-based agronomic & pest alert engine
│   │   ├── mandi.py / agmarknet.py     # APMC net-realization & price-crash engine
│   │   ├── schemes.py                  # Government scheme matcher
│   │   ├── weather.py                  # Open-Meteo hyperlocal weather provider
│   │   ├── voice.py / voice_routes.py  # TTS/STT routes with LRU audio cache
│   │   ├── translate_routes.py         # Server-side regional translation proxy
│   │   ├── rules.json                  # Agronomic, pest & intervention rule definitions
│   │   └── data/                       # mandi_prices.csv, agri_{train,eval}.jsonl, reports
│   ├── scripts/                        # build_agri_dataset.py, train_adaption_model.py, eval_*.py
│   ├── tests/                          # Backend tests
│   └── requirements.txt
├── frontend/
│   ├── public/                         # manifest.json & sw.js (PWA offline cache)
│   ├── src/
│   │   ├── App.tsx                     # Farmer & Officer portal + MCDA Crop Advisor
│   │   ├── AIOpsDashboard.tsx          # Prune cost savings, Shield & Adaption eval dashboard
│   │   ├── CommunityMap.tsx            # Leaflet geospatial risk view
│   │   ├── voice.ts                    # Prune/Adaption gateway client & Web Speech synthesis
│   │   ├── i18n.ts                     # Native script digits & Indian currency formatter
│   │   └── translate.ts / translations.ts # 5-language dictionary & proxy client
│   └── package.json
├── render.yaml
└── README.md
