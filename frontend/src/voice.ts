/**
 * Voice playback for KRISHVA.
 *
 * Architecture (per features.md §16):
 *   Advisory text (structured fact) → translateText() → speakText() via Web Speech API
 *
 * For conversational voice (per features.md §17):
 *   User speech → SpeechRecognition → question text → Gemini API → answer text → speakText()
 *
 * The Gemini API call includes the farmer's full context (crops, weather, distress score,
 * advisories) so it can give accurate, data-grounded answers — not hallucinations.
 */

import { translateText } from './translate';

const DEFAULT_VOICE_API_BASE = 'http://localhost:8000';
let activeAudio: HTMLAudioElement | null = null;

export function getVoiceApiBase(): string {
  const base = import.meta.env.VITE_API_BASE_URL || DEFAULT_VOICE_API_BASE;
  return String(base).replace(/\/$/, '');
}

export function hasWebSpeechSupport(): boolean {
  if (typeof window === 'undefined') return false;
  const speech = (window as any).speechSynthesis;
  return !!(speech && typeof speech.speak === 'function' && typeof (window as any).SpeechSynthesisUtterance !== 'undefined');
}

// ─── Gemini Configuration ───────────────────────────────────────────────────
export const GEMINI_API_KEY = import.meta.env.VITE_GEMINI_API_KEY || '';
export const GEMINI_MODEL   = 'gemini-3.1-flash-lite';
export const GEMINI_ENDPOINT = GEMINI_API_KEY
  ? `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`
  : '';
// ────────────────────────────────────────────────────────────────────────────

// BCP-47 locale map for Web Speech API voice matching
const LOCALE_MAP: Record<string, string> = {
  english: 'en-IN',
  hindi: 'hi-IN',
  marathi: 'mr-IN',
  bengali: 'bn-IN',
  odia: 'or-IN',
};



/** Wait for browser voices to load (required on Chrome) */
function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    const voices = speechSynthesis.getVoices();
    if (voices.length > 0) return resolve(voices);
    speechSynthesis.addEventListener('voiceschanged', () => {
      resolve(speechSynthesis.getVoices());
    }, { once: true });
    // Fallback if event never fires
    setTimeout(() => resolve(speechSynthesis.getVoices()), 1500);
  });
}

/** Pick the same assistant-like voice consistently for a locale */
export function pickVoice(voices: SpeechSynthesisVoice[], locale: string): SpeechSynthesisVoice | null {
  const normalizedLocale = locale.toLowerCase();
  const lang = normalizedLocale.split('-')[0];

  const sorted = [...voices].sort((a, b) => {
    const aScore = Number(a.default) + Number(a.localService) * 2;
    const bScore = Number(b.default) + Number(b.localService) * 2;
    if (bScore !== aScore) return bScore - aScore;
    return a.name.localeCompare(b.name);
  });

  const exact = sorted.find(v => v.lang.toLowerCase() === normalizedLocale);
  if (exact) return exact;

  const sameLanguage = sorted.find(v => v.lang.toLowerCase().startsWith(lang));
  if (sameLanguage) return sameLanguage;

  const englishFallback = sorted.find(v => v.lang.toLowerCase().startsWith('en'));
  if (englishFallback) return englishFallback;

  return sorted[0] || null;
}

/** Determine whether a crop is in a sell-ready phase. */
export function isCropMarketReady(stage?: string | null): boolean {
  if (!stage) return false;

  const normalized = stage.toLowerCase().replace(/[_-]+/g, ' ').trim();
  if (!normalized) return false;

  const readyPatterns = [
    'maturity',
    'mature',
    'harvest',
    'ready to sell',
    'sale ready',
    'bulb development & maturity',
    'bulb development',
  ];

  const notReadyPatterns = [
    'vegetative',
    'flowering',
    'seedling',
    'tillering',
    'jointing',
    'crown root initiation',
    'bulb initiation',
    'yield formation',
    'milking',
    'fruit development',
  ];

  if (readyPatterns.some((pattern) => normalized.includes(pattern))) return true;
  if (notReadyPatterns.some((pattern) => normalized.includes(pattern))) return false;
  return false;
}

/** Speak text in the given language using Backend Piper/gTTS with browser fallback. */
export async function speakText(
  text: string,
  language: string,
  onError?: (msg: string) => void
): Promise<() => void> {
  stopSpeech();

  if (!text || !text.trim()) return () => {};

  const cleaned = text.replace(/\s+/g, ' ').trim();
  const isNativeScript = /[\u0900-\u097F\u0980-\u09FF\u0B00-\u0B7F]/.test(cleaned);
  const translated = (language === 'english' || isNativeScript)
    ? cleaned
    : await translateText(cleaned, language);

  // 1. Try Backend Voice API (/api/v1/voice/speak) -> Piper / gTTS audio
  const backendUrl = `${getVoiceApiBase()}/api/v1/voice/speak`;
  try {
    const response = await fetch(backendUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: translated, language }),
    });

    if (response.ok) {
      const blob = await response.blob();
      const audio = new Audio(URL.createObjectURL(blob));
      audio.playbackRate = 1.18;
      activeAudio = audio;
      audio.onended = () => { activeAudio = null; };
      audio.onerror = () => { activeAudio = null; };
      audio.play().catch((err) => {
        if (err.name !== 'AbortError' && onError) {
          onError(`Audio playback error: ${err.message}`);
        }
      });

      return () => {
        if (activeAudio) {
          activeAudio.pause();
          activeAudio.currentTime = 0;
          activeAudio = null;
        }
      };
    }
  } catch {
    // Fall through to browser Speech Synthesis / Fallback Audio Stream if backend unavailable
  }

  // 2. Browser Native Web Speech API Fallback
  const langCodeMap: Record<string, string> = {
    english: 'en', hindi: 'hi', marathi: 'mr', bengali: 'bn', odia: 'or',
  };
  const locale = LOCALE_MAP[language] || 'en-IN';
  const langCode = langCodeMap[language] || 'en';

  if (hasWebSpeechSupport()) {
    try {
      const voices = await loadVoices();
      const voice = pickVoice(voices, locale);

      const utterance = new SpeechSynthesisUtterance(translated);
      utterance.lang = locale;
      if (voice) utterance.voice = voice;
      utterance.rate = 1.15;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;

      window.speechSynthesis.speak(utterance);
      return () => { stopSpeech(); };
    } catch {
      // Fall through to Audio Stream
    }
  }

  // 3. Direct Audio Stream Fallback
  try {
    const encoded = encodeURIComponent(translated.slice(0, 200));
    const audioUrl = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encoded}&tl=${langCode}&client=tw-ob`;
    const audio = new Audio(audioUrl);
    audio.playbackRate = 1.18;
    activeAudio = audio;
    audio.onended = () => { activeAudio = null; };
    audio.onerror = () => { activeAudio = null; };
    audio.play().catch((err) => {
      if (onError) onError(`Audio playback blocked: ${err.message}`);
    });

    return () => {
      if (activeAudio) {
        activeAudio.pause();
        activeAudio.currentTime = 0;
        activeAudio = null;
      }
    };
  } catch (err: any) {
    if (onError) onError(`Audio error: ${err.message}`);
    return () => {};
  }
}

/**
 * Like speakText but returns a Promise that resolves only AFTER audio finishes.
 * Uses event callbacks (onended / utterance.onend) — no polling, no race conditions.
 * Safe fallback: always resolves after 20s max.
 */
export async function speakTextAndWait(
  text: string,
  language: string,
  onError?: (msg: string) => void
): Promise<void> {
  stopSpeech();

  if (!text || !text.trim()) return;

  const cleaned = text.replace(/\s+/g, ' ').trim();
  const isNativeScript = /[\u0900-\u097F\u0980-\u09FF\u0B00-\u0B7F]/.test(cleaned);
  const translated = (language === 'english' || isNativeScript)
    ? cleaned
    : await translateText(cleaned, language);

  return new Promise<void>((resolve) => {
    let settled = false;
    const done = () => { if (!settled) { settled = true; resolve(); } };
    const maxTimer = setTimeout(done, 20000); // absolute safety net

    const finish = () => { clearTimeout(maxTimer); done(); };

    // 1. Try Backend API
    const backendUrl = `${getVoiceApiBase()}/api/v1/voice/speak`;
    fetch(backendUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: translated, language }),
    }).then(async (response) => {
      if (!response.ok) throw new Error('backend_fail');
      const blob = await response.blob();
      const audio = new Audio(URL.createObjectURL(blob));
      audio.playbackRate = 1.18;
      activeAudio = audio;
      audio.onended = () => { activeAudio = null; finish(); };
      audio.onerror = () => { activeAudio = null; finish(); };
      audio.play().catch((err) => {
        if (err.name !== 'AbortError' && onError) onError(`Audio error: ${err.message}`);
        finish();
      });
    }).catch(() => {
      // Backend failed — try browser TTS
      const langCodeMap: Record<string, string> = {
        english: 'en', hindi: 'hi', marathi: 'mr', bengali: 'bn', odia: 'or',
      };
      const locale = LOCALE_MAP[language] || 'en-IN';
      const langCode = langCodeMap[language] || 'en';

      if (hasWebSpeechSupport()) {
        loadVoices().then((voices) => {
          const voice = pickVoice(voices, locale);
          const utterance = new SpeechSynthesisUtterance(translated);
          utterance.lang = locale;
          if (voice) utterance.voice = voice;
          utterance.rate = 1.15;
          utterance.pitch = 1.0;
          utterance.volume = 1.0;
          utterance.onend = finish;
          utterance.onerror = finish;
          window.speechSynthesis.speak(utterance);
        }).catch(finish);
      } else {
        // Fallback stream
        const encoded = encodeURIComponent(translated.slice(0, 200));
        const audioUrl = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encoded}&tl=${langCode}&client=tw-ob`;
        const audio = new Audio(audioUrl);
        audio.playbackRate = 1.18;
        activeAudio = audio;
        audio.onended = () => { activeAudio = null; finish(); };
        audio.onerror = () => { activeAudio = null; finish(); };
        audio.play().catch(() => finish());
      }
    });
  });
}

/** Stop any current speech */
export function stopSpeech(): void {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function isSpeaking(): boolean {
  if (typeof window === 'undefined') return !!(activeAudio && !activeAudio.paused);
  const isSpeech = 'speechSynthesis' in window && window.speechSynthesis.speaking;
  return isSpeech || !!(activeAudio && !activeAudio.paused);
}

/** Returns true if a backend HTMLAudioElement is currently playing. */
export function activeAudioPlaying(): boolean {
  return !!(activeAudio && !activeAudio.paused && !activeAudio.ended);
}

/**
 * Build the advisory speech text for the current page context.
 * Explains the active tab's practical content clearly to a farmer.
 */
export function buildVoiceText(opts: {
  activeTab: string;
  advisories: any[];
  distressData: any;
  mandiPrices: any[];
  schemes: any[];
  selectedCrop: any;
  language: string;
  weatherData?: any;
  farms?: any[];
  allCrops?: any[];
  cashFlow?: any[];
  marketSuggestions?: any[];
  cropEvalSummaryText?: string;
  financialSummaryText?: string;
}): string {
  const { activeTab, advisories, distressData, mandiPrices, schemes, selectedCrop, language, weatherData, farms = [], allCrops = [], cashFlow = [], marketSuggestions = [], cropEvalSummaryText, financialSummaryText } = opts;
  const lang = (language || 'english').toLowerCase();

  switch (activeTab) {
    case 'home': {
      const activeCount = advisories.filter(a => !!a && !!a.recommendation).length;
      const isRain = (weatherData?.observation?.rainfall ?? 0) > 10;

      const topMandi = mandiPrices[0];
      const topPrice = topMandi ? (topMandi.sticker_price ?? topMandi.modal_price ?? topMandi.net_return ?? topMandi.price ?? 2620) : 2620;
      const currentDistrict = farms[0]?.district || 'Local';
      const cropName = selectedCrop?.crop_type ? (selectedCrop.crop_type.charAt(0).toUpperCase() + selectedCrop.crop_type.slice(1)) : 'Crop';
      const mandiName = topMandi?.mandi_name || `${currentDistrict} APMC`;

      if (lang === 'hindi') {
        return `आज का कृषि सारांश। आपके खेत की स्थिति स्वस्थ और सुरक्षित है। ${isRain ? 'आज भारी बारिश की संभावना है' : 'मौसम कृषि कार्य के लिए अनुकूल है'}। ${cropName} का मंडी भाव ₹${topPrice} प्रति क्विंटल है। आपके पास आज ${activeCount} कार्य लंबित हैं।`;
      }
      if (lang === 'marathi') {
        return `आजचा शेती सारांश. आपल्या शेताची परिस्थिती निरोगी आणि सुरक्षित आहे. ${isRain ? 'आज जोरदार पावसाची शक्यता आहे' : 'हवामान शेतकामासाठी अनुकूल आहे'}. ${cropName} चा बाजारभाव ₹${topPrice} प्रति क्विंटल आहे. आपल्याकडे आज ${activeCount} कामे प्रलंबित आहेत.`;
      }
      if (lang === 'bengali') {
        return `আজকের খামার সারাংশ। আপনার খামারের অবস্থা ভালো ও সুরক্ষিত। ${isRain ? 'আজ ভারী বৃষ্টির সম্ভাবনা রয়েছে' : 'আবহাওয়া কাজের জন্য অনুকূল'}। ${cropName}-এর মান্ডি দর ₹${topPrice} প্রতি কুইন্টাল। আপনার ${activeCount}টি কাজ বাকী আছে।`;
      }
      if (lang === 'odia') {
        return `ଆଜିର କୃଷି ସାରାଂଶ। ଆପଣଙ୍କ ଜମି ସ୍ଥିତି ସୁସ୍ଥ ଓ ନିରାପଦ। ${isRain ? 'ଆଜି ପ୍ରବଳ ବର୍ଷାର ସମ୍ଭାବନା ଅଛି' : 'ପାଣିପାଗ କାମ ପାଇଁ ଅନୁକୂଳ'}। ${cropName} ର ମଣ୍ଡି ଦର ₹${topPrice} ପ୍ରତି କ୍ୱିଣ୍ଟାଲ। ଆପଣଙ୍କର ${activeCount}ଟି କାର୍ଯ୍ୟ ବାକି ଅଛି।`;
      }

      return `Today's farm summary. Your farms are in a healthy, stable condition. ${isRain ? 'Heavy rain is expected today' : 'Weather is clear for fieldwork'}. Mandi rate for ${cropName} is ${topPrice} rupees per quintal at ${mandiName}. You have ${activeCount} pending action item${activeCount > 1 ? 's' : ''} recommended for today.`;
    }

    case 'yield':
    case 'crop': {
      const cropName = selectedCrop?.crop_type ? (selectedCrop.crop_type.charAt(0).toUpperCase() + selectedCrop.crop_type.slice(1)) : 'Crop';

      if (cropEvalSummaryText) {
        return cropEvalSummaryText;
      }

      const farmName = farms[0]?.name || farms[0]?.district || 'Main Farm';
      const soil = farms[0]?.soil_type || 'loam';
      const irrig = farms[0]?.irrigation || 'drip';
      const area = farms[0]?.area || 2.5;

      return `${cropName} Suitability & Farm Summary. For ${farmName} with ${soil} soil and ${irrig} irrigation, growing ${cropName} yields about 25 quintals per acre across ${area} acres. Recommended practice is drip irrigation.`;
    }

    case 'market': {
      const sellReadySuggestions = (marketSuggestions || []).filter((item: any) => isCropMarketReady(item?.crop?.stage));

      if (sellReadySuggestions.length > 0) {
        const top = sellReadySuggestions.slice(0, 2);
        const summary = top.map((item: any) => {
          const cropName = item.crop?.crop_type || 'crop';
          const farmName = item.farm?.name || item.farm?.district || 'farm';
          const mandiName = item.mandi?.mandi_name || 'nearest mandi';
          const netReturn = Math.round(item.mandi?.net_return || 0);
          return `${cropName} from ${farmName} is best sold at ${mandiName} for about ${netReturn} rupees per quintal.`;
        }).join(' ');
        return `Where should I sell each crop? Live recommendation: ${summary}`;
      }

      const best = mandiPrices[0];
      const cropName = selectedCrop?.crop_type ? (selectedCrop.crop_type.charAt(0).toUpperCase() + selectedCrop.crop_type.slice(1)) : 'Tomato';
      const farm = farms?.[0];
      const farmName = farm?.name || 'Main Farm';
      const districtName = farm?.district || 'Nashik';

      if (selectedCrop && !isCropMarketReady(selectedCrop.stage)) {
        return `Where should I sell each crop? No crop is ready to sell right now. Focus on crop care and wait for maturity before marketing.`;
      }

      if (!best) {
        return `Market Intelligence for ${cropName}. Checking nearest APMC mandis for optimal pricing.`;
      }

      const bestNet = Math.round(best.net_return || ((best.sticker_price || 2620) - (best.transport_cost || 190) - (best.other_fees || 50)));

      return `Where should I sell each crop? For your ${cropName} harvest at ${farmName} in ${districtName}, ${best.mandi_name} offers the highest net return of ${bestNet} rupees per quintal after transport and fees.`;
    }

    case 'financial': {
      if (financialSummaryText) {
        return financialSummaryText;
      }
      const totalRev = allCrops.reduce((acc: number, c: any) => acc + ((c.expected_yield_quintals || 25) * (c.target_mandi_price || 2200)), 0);
      const totalCost = allCrops.reduce((acc: number, c: any) => acc + (c.production_cost || 12000), 0);
      const netLeft = totalRev - totalCost;
      const obligationsArr = Array.isArray(cashFlow) ? cashFlow : ((cashFlow as any)?.obligations || []);
      const totalDebt = obligationsArr.reduce((acc: number, o: any) => acc + (o?.amount || 0), 0);

      const parts: string[] = [`Farm Money Health Summary.`];
      if (netLeft > 100000) parts.push(`Your farm is performing strongly with an excellent profit surplus of ${Math.abs(netLeft)} rupees.`);
      else if (netLeft > 0) parts.push(`Your farm is earning a healthy income surplus of ${Math.abs(netLeft)} rupees above costs.`);
      else if (netLeft === 0) parts.push(`Your harvest income currently breaks even with cultivation expenses.`);
      else parts.push(`Your farm operates at a net loss of ${Math.abs(netLeft)} rupees this season.`);

      if (totalDebt > 0) {
        if (netLeft > 0 && totalDebt > netLeft) parts.push(`Upcoming payments due of ${totalDebt} rupees exceed your profit surplus.`);
        else parts.push(`You have ${totalDebt} rupees in upcoming payments due.`);
      } else {
        parts.push(`Your farm is debt free with zero upcoming payment obligations.`);
      }

      if (allCrops.length === 1) parts.push(`Planting a single crop increases market risk.`);
      else if (allCrops.length >= 2) parts.push(`Your multi-crop portfolio of ${allCrops.length} crops helps spread market risk.`);

      return parts.join(' ');
    }

    case 'support': {
      const recSchemes = schemes.filter((s: any) => s.is_recommended && s.category !== 'loan').length;
      const recLoans = schemes.filter((s: any) => s.is_recommended && s.category === 'loan').length;
      if (lang === 'hindi') return `सरकारी सहायता मंच। आपके लिए ${recSchemes} सरकारी योजनाएं और ${recLoans} कृषि ऋण विकल्प उपलब्ध हैं।`;
      if (lang === 'marathi') return `सरकारी मदत व्यासपीठ. आपल्यासाठी ${recSchemes} सरकारी योजना आणि ${recLoans} कृषी कर्ज पर्याय उपलब्ध आहेत.`;
      if (lang === 'bengali') return `সরকারি সহায়তা প্ল্যাটফর্ম। আপনার জন্য ${recSchemes}টি সরকারি প্রকল্প এবং ${recLoans}টি কৃষি ঋণ বিকল্প উপলব্ধ।`;
      if (lang === 'odia') return `ସରକାରୀ ସହାୟତା ପ୍ଲାଟଫର୍ମ। ଆପଣଙ୍କ ପାଇଁ ${recSchemes}ଟି ସରକାରୀ ଯୋଜନା ଓ ${recLoans}ଟି କୃଷି ଋଣ ବିକଳ୍ପ ଉପଲବ୍ଧ।`;
      return `Government Support Platform. You have ${recSchemes} matched government schemes and ${recLoans} subsidized credit loan options.`;
    }

    case 'alerts':
    case 'risk-detail': {
      const score = distressData?.score ?? 35;
      return `Risk Monitoring. Your overall farm distress score is ${score} percent.`;
    }

    default: {
      if (lang === 'hindi') return 'कृषवा में आपका स्वागत है।';
      if (lang === 'marathi') return 'कृषवा मध्ये आपले स्वागत आहे.';
      if (lang === 'bengali') return 'কৃষভা-তে আপনাকে স্বাগতম।';
      if (lang === 'odia') return 'କୃଷଭାକୁ ଆପଣଙ୍କୁ ସ୍ୱାଗତ।';
      return 'Welcome to KRISHVA, your intelligent multi-lingual farm advisory assistant.';
    }
  }
}

/**
 * Ask KRISHVA AI Advisor via the backend Prune + Adaption AI Gateway (`/api/v1/ai/ask`).
 * Falls back to direct Gemini (if VITE_GEMINI_API_KEY is set) or local grounded synthesis
 * when the backend is unreachable/offline.
 */
export async function askGemini(opts: {
  question: string;
  farmerContext: {
    crops: any[];
    farms: any[];
    weatherData: any;
    distressData: any;
    advisories: any[];
    language: string;
  };
}): Promise<string> {
  const { question, farmerContext } = opts;

  // 1. Primary path: Backend Prune + Adaption AI Gateway
  try {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    const compactContext = {
      language: farmerContext.language || 'english',
      crops: (farmerContext.crops || []).slice(0, 10),
      farms: (farmerContext.farms || []).slice(0, 10),
      weatherData: farmerContext.weatherData || null,
      distressData: farmerContext.distressData || null,
      advisories: (farmerContext.advisories || []).slice(0, 5),
    };
    const gwResp = await fetch(`${getVoiceApiBase()}/api/v1/ai/ask`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        question,
        language: farmerContext.language || 'english',
        feature: 'voice_qa',
        farmer_context: compactContext,
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (gwResp.ok) {
      const gwData = await gwResp.json();
      if (gwData?.answer) {
        return String(gwData.answer).trim();
      }
    } else {
      console.warn('Backend AI gateway returned status:', gwResp.status);
    }
  } catch (err) {
    console.warn('Backend AI gateway unavailable, checking fallback:', err);
  }

  // 2. Optional direct Gemini fallback if VITE_GEMINI_API_KEY is configured and backend is unreachable
  if (GEMINI_ENDPOINT) {
    const cropList = farmerContext.crops.length > 0
      ? farmerContext.crops.map(c =>
          `${c.crop_type} (stage: ${c.stage || 'growing'}, sown: ${c.sowing_date}, farm: ${c.farm_name || c.farm_id})`
        ).join('; ')
      : 'No crops registered';

    const farmList = farmerContext.farms.length > 0
      ? farmerContext.farms.map(f =>
          `${f.name || `Farm ${f.id}`} — ${f.district || 'unknown district'}, ${f.area} acres, ${f.soil_type} soil, ${f.irrigation} irrigation`
        ).join('; ')
      : 'No farms registered';

    const weatherSummary = farmerContext.weatherData?.observation
      ? `Today: ${farmerContext.weatherData.observation.rainfall}mm rain, ${farmerContext.weatherData.observation.temperature}°C, ${farmerContext.weatherData.observation.humidity}% humidity. `
      : 'Weather data not available.';

    const distressSummary = farmerContext.distressData
      ? `Risk score: ${farmerContext.distressData.score}/100 (${farmerContext.distressData.risk_level}).`
      : 'Distress score not yet calculated.';

    const topAdvisory = farmerContext.advisories.length > 0
      ? `Current advisory: ${farmerContext.advisories[0].recommendation}.`
      : 'No active advisories.';

    const languageLabel: Record<string, string> = {
      english: 'English',
      hindi: 'Hindi (हिन्दी)',
      odia: 'Odia (ଓଡ଼ିଆ)',
      marathi: 'Marathi (मराठी)',
      bengali: 'Bengali (বাংলা)',
    };
    const replyLang = languageLabel[farmerContext.language] || 'English';
    const systemPrompt = `You are KRISHVA. Answer in 2-3 short sentences ONLY in ${replyLang} using only this data.\nCrops: ${cropList}\nFarms: ${farmList}\nWeather: ${weatherSummary}\nDistress: ${distressSummary}\nAdvisory: ${topAdvisory}\nQuestion: "${question}"`;

    try {
      const resp = await fetch(GEMINI_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: systemPrompt }] }],
          generationConfig: { maxOutputTokens: 200, temperature: 0.2, topP: 0.8 },
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (resp.ok) {
        const data = await resp.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return text.trim();
      }
    } catch {
      // Fall through to local offline synthesis
    }
  }

  // 3. Offline local synthesis fallback
  if (farmerContext.advisories?.length > 0) {
    return `${farmerContext.advisories[0].recommendation}. ${farmerContext.advisories[0].reason || ''}`.trim();
  }
  if (farmerContext.distressData?.score != null) {
    return `Your farm distress score is ${Math.round(farmerContext.distressData.score)}/100 (${farmerContext.distressData.risk_level}). Check your Crop and Market tabs for next steps.`;
  }
  return 'Could not reach the advisory server right now. Please check your connection or view your cached advisories.';
}

/**
 * Request an AI explanation of the farmer's Money Health & Alternative Credit Readiness
 * routed through Prune + Gemini on the backend.
 */
export async function explainFinanceWithAI(opts: {
  language: string;
  netSurplus: number;
  totalObligations: number;
  resilienceScore: number;
  creditScore?: number | null;
  creditStatus?: string | null;
  distressScore?: number | null;
}): Promise<{ answer: string; route_used: string; cache_hit: boolean; is_live_prune: boolean }> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  const resp = await fetch(`${getVoiceApiBase()}/api/v1/ai/explain-finance`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      language: opts.language || 'english',
      net_surplus: opts.netSurplus,
      total_obligations: opts.totalObligations,
      resilience_score: opts.resilienceScore,
      credit_score: opts.creditScore ?? null,
      credit_status: opts.creditStatus ?? null,
      distress_score: opts.distressScore ?? null,
    }),
  });
  if (!resp.ok) {
    throw new Error(`AI finance explanation failed (${resp.status})`);
  }
  return resp.json();
}

function encodeMonoWav(samples: Float32Array, inputSampleRate: number, targetSampleRate = 16000): Blob {
  // Downsample to 16kHz mono for fast upload and clean SpeechRecognition accuracy
  const ratio = inputSampleRate / targetSampleRate;
  const newLength = Math.max(1, Math.round(samples.length / ratio));
  const downsampled = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += samples[j];
      count++;
    }
    downsampled[i] = count > 0 ? sum / count : 0;
  }

  const buffer = new ArrayBuffer(44 + downsampled.length * 2);
  const view = new DataView(buffer);
  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + downsampled.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, downsampled.length * 2, true);

  let offset = 44;
  for (let i = 0; i < downsampled.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, downsampled[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([view], { type: 'audio/wav' });
}

let activeStopRecorder: (() => void) | null = null;

export function stopActiveListening(): void {
  if (activeStopRecorder) {
    activeStopRecorder();
    activeStopRecorder = null;
  }
}

/**
 * Universal microphone capture -> 16kHz WAV -> backend `/api/v1/voice/listen`.
 * Works across Brave, Firefox, Safari, Chrome, and Edge.
 */
export async function recordWavAndTranscribe(language: string, maxDurationMs = 5000): Promise<string> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Microphone capture is not supported in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
  const ctx = new AudioCtx();
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];

  processor.onaudioprocess = (e: AudioProcessingEvent) => {
    chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
  };

  source.connect(processor);
  processor.connect(ctx.destination);

  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      activeStopRecorder = null;
      clearTimeout(timer);
      try {
        processor.disconnect();
        source.disconnect();
        stream.getTracks().forEach((t) => t.stop());
        ctx.close();
      } catch {
        // ignore cleanup errors
      }
      resolve();
    };
    const timer = setTimeout(finish, maxDurationMs);
    activeStopRecorder = finish;
  });

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const merged = new Float32Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.length;
  }

  const wavBlob = encodeMonoWav(merged, ctx.sampleRate || 44100, 16000);
  const form = new FormData();
  form.append('file', wavBlob, 'voice.wav');
  form.append('language', language || 'english');

  const resp = await fetch(`${getVoiceApiBase()}/api/v1/voice/listen`, {
    method: 'POST',
    body: form,
  });
  if (!resp.ok) {
    throw new Error(`Backend speech transcription failed (${resp.status})`);
  }
  const data = await resp.json();
  return String(data?.text || '').trim();
}

/**
 * Universal Speech-to-Text helper:
 * - Uses backend WAV STT directly on Brave or browsers without SpeechRecognition.
 * - On Chrome/Edge, tries native SpeechRecognition and seamlessly falls back to backend WAV STT on network/service errors.
 */
export async function listenForSpeech(opts: {
  language: string;
  onTranscript: (text: string) => void | Promise<void>;
  onError?: (code: string, message: string) => void;
  onEnd?: () => void;
}): Promise<void> {
  const { language, onTranscript, onError, onEnd } = opts;
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

  let isBrave = false;
  try {
    isBrave = Boolean((navigator as any).brave && (await (navigator as any).brave.isBrave()));
  } catch {
    isBrave = false;
  }

  const runBackendFallback = async () => {
    try {
      const text = await recordWavAndTranscribe(language, 5000);
      if (!text) {
        onError?.('no-speech', 'Could not hear clearly. Please speak closer to the mic or type your question.');
        return;
      }
      await onTranscript(text);
    } catch (err: any) {
      const msg = String(err?.message || err || 'Voice capture failed');
      const code = msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('denied')
        ? 'not-allowed'
        : 'backend-stt-error';
      onError?.(code, msg);
    } finally {
      onEnd?.();
    }
  };

  if (!SR || isBrave) {
    await runBackendFallback();
    return;
  }

  const rec = new SR();
  rec.lang = LOCALE_MAP[language] || 'en-IN';
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.continuous = false;

  let settled = false;
  rec.onresult = async (e: any) => {
    settled = true;
    const transcript = e?.results?.[0]?.[0]?.transcript || '';
    try {
      if (transcript.trim()) {
        await onTranscript(transcript.trim());
      }
    } finally {
      onEnd?.();
    }
  };

  rec.onerror = async (e: any) => {
    if (settled) return;
    settled = true;
    const errCode = e?.error || 'unknown';
    if (errCode === 'network' || errCode === 'service-not-allowed') {
      await runBackendFallback();
      return;
    }
    onError?.(errCode, `Speech recognition error: ${errCode}`);
    onEnd?.();
  };

  rec.onend = () => {
    if (!settled) {
      settled = true;
      onEnd?.();
    }
  };

  rec.start();
}

