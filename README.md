# 🌾 KrishiRakshak (कृषिरक्षक) — Hyperlocal Farm Risk Intelligence & Early-Warning System

> *"See the farm risk early. Act before it becomes a crisis."*  
> **Built for HackOdisha** — An explainable, multilingual farm distress early-warning, market intelligence, and intervention platform for smallholder farmers and agriculture officers across India.

KrishiRakshak unifies **hyperlocal weather analytics**, **ML yield & disease risk**, **APMC mandi net-realization economics**, and **farm financial obligations** into a single actionable dashboard — accessible via voice and native-script UI across **5 Indian languages**: **English, Hindi (हिन्दी), Marathi (मराठी), Bengali (বাংলা), and Odia (ଓଡ଼ିଆ)**.

---

## 🚩 The Problem

Smallholder farmers make high-stakes operational and financial decisions using data that is **fragmented, generic, and disconnected from their actual farm finances**:

- **Siloed Signals:** Weather apps only show rain; mandi apps only show sticker prices; scheme portals sit isolated; bank/KCC loan deadlines aren't tied to crop cashflow.
- **Compounding Risk Goes Unseen:** Rainfall deficit alone, a price drop alone, or a loan due date alone does not cause a crisis — **rainfall deficit + expected yield loss + mandi price crash + an obligation coming due at the same time** does.
- **Hidden Logistics Losses:** Farmers often travel to the mandi with the highest headline price, only to earn *less* net profit after transport costs and market fees.
- **Language & Literacy Barriers:** Most agri-tech dashboards are English-only, heavy on jargon, fail on flaky rural networks, and lack voice-first interaction in regional languages like Odia, Bengali, Marathi, and Hindi.
- **Reactive Governance:** Agriculture officers lack a prioritized, evidence-backed view of which farmers are heading toward distress *before* crop loss or default happens.

---

## 🧭 Our Approach

KrishiRakshak is designed around four engineering principles:

1. **Signal Fusion Over Single-Purpose Apps:** Instead of building another weather widget or chatbot, we fuse weather forecasts, crop stage, ML yield deviation, market price shocks, and debt obligations into a single **0–100 Farm Distress Risk Score** with transparent reason codes.
2. **Explainable Rules & Lightweight ML First, LLM Only for Phrasing:** Agronomic advisories, scheme eligibility, and risk calculations are deterministic or powered by interpretable `scikit-learn` models (`RandomForestRegressor`, `RandomForestClassifier`, `LogisticRegression`). Google Gemini is used strictly for farm-grounded voice Q&A and plain-language phrasing — never to hallucinate eligibility or financial numbers.
3. **Optimize for Net Realization, Not Sticker Price:** Mandi comparisons deduct GPS-distance transport costs and market commissions per quintal so farmers know where they actually take home the most money.
4. **One Intelligence Layer, Two Interfaces (Offline-Ready):** The same backend powers a **mobile-first Farmer PWA** (with IndexedDB offline caching and voice playback) and an **Agro Officer Triage Dashboard** (with locality heatmaps and intervention dispatch).

---

## 💡 The Solution & Key Features

### 1. Farm Distress Risk Engine (0–100 + Reason Codes)
Combines five normalized risk pillars — **Weather Shock**, **Expected Yield Loss**, **Market Price Drop**, **Financial Coverage Ratio**, and **Obligation Urgency** — into a single composite score (`Stable`, `Watch`, `Elevated`, `High`, `Critical`). Every score stores its component breakdown so the farmer and officer always see *why* risk rose.

### 2. 3-Stage AI Intervention Recommendation Engine
Turns a distress score into a ranked action checklist (`Suggested` → `In progress` → `Done` / `Dismissed`):
- **Stage 1 (Rule Engine):** Maps distress components via `rules.json` to candidate actions (e.g., `irrigation_advisory`, `crop_insurance_check`, `alternate_mandi`, `loan_rescheduling`, `pest_prevention`, `drainage_check`).
- **Stage 2 (ML Ranking):** A trained `RandomForestClassifier` ranks candidate actions by urgency and farm context.
- **Stage 3 (Plain-Language Delivery):** Surfaces ranked actions with confidence badges and localized phrasing.

### 3. Hyperlocal Weather, Pest Alerts & MCDA Crop Advisor
- **Open-Meteo Weather Integration:** Resolves village/block/district coordinates for current observations and 7-day forecasts.
- **Disease & Pest Early Warning:** Evaluates rolling multi-day humidity, rainfall, and temperature windows against crop growth stage (derived dynamically from sowing date) to flag risks like *Late Blight* or *Purple Blotch*.
- **MCDA Crop Advisor:** Runs Multi-Criteria Decision Analysis across **12 crop varieties** (tomato, wheat, onion, rice, maize, soybean, grapes, banana, sugarcane, cotton, potato, chilli) scoring soil fit, irrigation compatibility, weather score, and market outlook.

### 4. Smart APMC Mandi Net-Realization & Price-Crash Advisor
- Compares nearby APMC mandis (across Maharashtra, Odisha/Cuttack, MP, Punjab, etc.) by **net realization per quintal** after deducting distance-based transport and handling charges.
- Plots **30/60/90-day price history** charts and raises **Price-Crash Alerts** when 7-day average prices drop sharply against the 30-day baseline.

### 5. Farm Financial Health & Alternative Credit Assessment
- Projects harvest revenue vs. cultivation costs and upcoming loan/KCC obligations to compute cash-flow coverage and safe borrowing capacity.
- Includes a `LogisticRegression` alternative credit model trained on farm observables (land acreage, soil nitrogen proxy, rainfall, NDVI, post-harvest practices) for farmers without formal CIBIL histories.

### 6. Government Scheme Matcher
Curates central and state programs (e.g., **PMFBY**, **PM-KISAN**, **e-NAM**, **KCC**, **NHM**) and filters/ranks them against the farmer's crop, state, and distress score with direct verification URLs.

### 7. Voice AI & 5-Language Native Localization
- **Conversational Voice Q&A:** Uses Gemini AI (`gemini-3.1-flash-lite`) grounded in the farmer's live crop, weather, and distress data, with graceful local fallback when no API key is configured.
- **Multilingual Speech & Translation:** Supports Web Speech API + backend `gTTS` / `Piper` / `Vosk` pipelines (`voice.py`) with in-memory LRU caching, plus a server-side translation proxy (`/api/v1/translate`) with cache.
- **Native Script & Numeral Rendering:** Full UI, Indian rupee grouping (`lakh`/`crore`), and native numerals (`०१२३...`, `০১২৩...`, `୦୧୨୩...`) across **English, Hindi, Marathi, Bengali, and Odia**.

### 8. Agro Officer Dashboard, Community Risk Map & Offline PWA
- **Officer View:** Locality farmer triage sorted by distress severity, interactive Leaflet risk map, and direct scheme/intervention dispatch.
- **Offline PWA:** Service Worker (`sw.js`) + IndexedDB (`idb`) caches advisories, weather, distress scores, and mandi comparisons for low-connectivity rural access.

---

## 🏗️ Technical Architecture & Implementation

### High-Level Architecture

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    Frontend (React 19 + TypeScript + Vite PWA)          │
│   Farmer Views (Home, Crop, Market, Yield, Finance, Alerts, Support)    │
│   Officer Views (Priority Triage, Leaflet Risk Map, Scheme Dispatch)    │
│   Offline Layer (Service Worker + IndexedDB) · Voice & 5-Lang i18n      │
└────────────────────────────────────┬────────────────────────────────────┘
                                     │ REST (JSON + JWT)
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                        FastAPI Backend (Python 3.11)                    │
│                                                                         │
│  ┌────────────────────┐  ┌─────────────────────┐  ┌──────────────────┐  │
│  │ Distress & Advisory│  │ ML & Economics      │  │ Language & Voice │  │
│  │ • distress.py      │  │ • yield_model.py    │  │ • translate_     │  │
│  │ • advisory.py      │  │ • intervention.py   │  │   routes.py      │  │
│  │ • schemes.py       │  │ • credit.py         │  │ • voice.py       │  │
│  │ • rules.json       │  │ • mandi.py          │  │ • voice_routes.py│  │
│  └─────────┬──────────┘  └──────────┬──────────┘  └────────┬─────────┘  │
└────────────┼────────────────────────┼──────────────────────┼────────────┘
             │                        │                      │
             ▼                        ▼                      ▼
┌──────────────────────┐   ┌────────────────────┐   ┌─────────────────────┐
│ SQLite / PostgreSQL  │   │ External & Curated │   │ Speech & LLM        │
│ (SQLAlchemy ORM +    │   │ • Open-Meteo API   │   │ • Google Gemini     │
│  auto-migrations)    │   │ • Agmarknet CSV    │   │ • gTTS / Piper/Vosk │
└──────────────────────┘   └────────────────────┘   └─────────────────────┘
```

### ML & Algorithmic Pipeline

| Module | File | Technique / Model | Purpose |
|---|---|---|---|
| **Distress Risk Engine** | `backend/app/distress.py` | 5-component weighted & area-discounted risk scoring | Computes 0–100 farm distress score & component reason codes |
| **Yield Deviation Model** | `backend/app/yield_model.py` | `RandomForestRegressor` (`yield_model.pkl`) | Predicts % yield deviation from crop, soil, irrigation, rainfall & temp deviation |
| **Intervention Engine** | `backend/app/intervention.py` | Hybrid: `rules.json` → `RandomForestClassifier` (`intervention_model.pkl`) | Maps distress drivers to candidate actions and ranks them with confidence |
| **Alternative Credit Model** | `backend/app/credit.py` | `LogisticRegression` + `StandardScaler` + capacity ratio math | Evaluates farm resilience & safe borrowing limit without CIBIL dependency |
| **Mandi Net Realization** | `backend/app/mandi.py` | Haversine distance + transport/fee deduction + 7d/30d baseline delta | Ranks APMC mandis by take-home profit and flags price crashes |
| **Agronomic & Pest Rules** | `backend/app/advisory.py` | Deterministic rolling-window condition matcher (`rules.json`) | Generates irrigation, drainage, and disease/pest alerts per crop stage |
| **MCDA Crop Advisor** | `frontend/src/App.tsx` | Multi-Criteria Decision Analysis scoring matrix | Ranks 12 crops by soil, irrigation, live weather, and market prices |

### Tech Stack

- **Backend:** Python 3.10+, FastAPI, SQLAlchemy ORM, Pydantic, SQLite (local zero-config) / PostgreSQL (production via Supabase), `python-jose` (JWT), `passlib` (bcrypt), `httpx`
- **Machine Learning & Data:** `scikit-learn`, `pandas`, `numpy`
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, TanStack React Query, `idb` (IndexedDB), `leaflet` & `react-leaflet`, `recharts`, `lucide-react`
- **Voice & Localization:** Google Gemini (`gemini-3.1-flash-lite`), Web Speech API, `gTTS`, `piper-tts`, `vosk`, server-side translation proxy
- **Deployment Configs:** `render.yaml` (FastAPI on Render) & `frontend/vercel.json` (SPA on Vercel)

---

## 🚀 Quick Start Guide

### Prerequisites
- **Python 3.10+**
- **Node.js 18+** & npm

### 1. Clone the Repository

```bash
git clone https://github.com/xabhishek54/krishi-rakshak.git
cd krishi-rakshak
```

### 2. Start the Backend (FastAPI)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate        # On Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

> **Automatic Startup Seeding:** On first launch, the backend initializes `krishirakshak.db`, applies migrations, seeds APMC mandis and government schemes, warms up the yield ML model, and populates rich demo Farmer and Agro Officer profiles automatically.

- Backend API: `http://localhost:8000`
- Interactive Swagger Docs: `http://localhost:8000/docs`

### 3. Start the Frontend (React + Vite)

Open a new terminal in the project root:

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

## ⚙️ Environment Variables (Optional)

### Backend (`backend/.env`)
```env
DATABASE_URL=sqlite:///./krishirakshak.db
SECRET_KEY=your_custom_secret_key_here
PORT=8000
```

### Frontend (`frontend/.env`)
```env
VITE_API_BASE_URL=http://localhost:8000
VITE_GEMINI_API_KEY=your_gemini_api_key_here
```

> *If `VITE_GEMINI_API_KEY` is omitted, the voice assistant gracefully falls back to local advisory synthesis and Web Speech playback.*

---

## 🧪 Testing & Verification

### Backend Tests (Pytest)
```bash
cd backend
python -m pytest tests/
```

### Frontend Tests & Production Build
```bash
cd frontend
npm run test     # Runs Vitest suite (i18n digit localization, currency & translation checks)
npm run build    # Type-checks with TypeScript and builds Vite bundle
```

---

## 📁 Repository Structure

```text
krishva/
├── backend/
│   ├── app/
│   │   ├── main.py                     # FastAPI endpoints & background startup seeding
│   │   ├── models.py / schemas.py      # SQLAlchemy ORM models & Pydantic contracts
│   │   ├── distress.py                 # 5-component Farm Distress Risk Engine
│   │   ├── intervention.py             # 3-stage Rule + RandomForest Intervention Engine
│   │   ├── yield_model.py              # RandomForestRegressor yield deviation predictor
│   │   ├── credit.py                   # LogisticRegression alternative credit assessment
│   │   ├── advisory.py                 # Rule-based agronomic & pest alert engine
│   │   ├── mandi.py / agmarknet.py     # APMC net-realization & price-crash engine
│   │   ├── schemes.py                  # Government scheme matcher
│   │   ├── weather.py                  # Open-Meteo hyperlocal weather provider
│   │   ├── voice.py / voice_routes.py  # TTS/STT routes with LRU audio cache
│   │   ├── translate_routes.py         # Server-side regional translation proxy
│   │   └── rules.json                  # Agronomic, pest & intervention rule definitions
│   ├── tests/                          # Pytest test suite
│   ├── seed_demo.py                    # Demo farmer & agro officer data seeder
│   └── requirements.txt
├── frontend/
│   ├── public/
│   │   ├── manifest.json               # PWA manifest
│   │   └── sw.js                       # Service Worker + IndexedDB offline cache
│   ├── src/
│   │   ├── App.tsx                     # Farmer & Officer dashboard + MCDA Crop Advisor
│   │   ├── CommunityMap.tsx            # Leaflet geospatial risk view
│   │   ├── MapPicker.tsx               # Farm location selector
│   │   ├── voice.ts                    # Gemini grounded Q&A & Web Speech synthesis
│   │   ├── i18n.ts                     # Native script digits & Indian currency formatter
│   │   ├── translate.ts / translations.ts # 5-language dictionary & proxy client
│   │   └── i18n.test.ts                # Vitest localization tests
│   ├── vercel.json
│   └── package.json
├── render.yaml                         # Render deployment config for backend
└── README.md
```
