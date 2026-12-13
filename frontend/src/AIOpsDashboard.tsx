import React, { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Database,
  DollarSign,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sprout,
  Zap,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

interface AIOpsDashboardProps {
  metrics: any;
  loading: boolean;
  onRefresh: () => Promise<void> | void;
  apiBase: string;
  token: string | null;
}

const AIOpsDashboard: React.FC<AIOpsDashboardProps> = ({
  metrics,
  loading,
  onRefresh,
  apiBase,
  token,
}) => {
  const [benchmarkRunning, setBenchmarkRunning] = useState(false);
  const [benchmarkResult, setBenchmarkResult] = useState<any>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<any>(null);
  const [expandedSampleId, setExpandedSampleId] = useState<string | null>(null);

  const cfg = metrics?.config || {};
  const tel = metrics?.telemetry || {};
  const adaption = metrics?.adaption || {};
  const adaptionCfg = adaption?.config || {};
  const manifest = adaption?.manifest || {};
  const trainReport = adaption?.training_report || {};
  const evalReport = adaption?.eval_report || {};

  const isLivePrune = tel?.measurement_status === 'live_measured';

  const handleRunBenchmark = async () => {
    if (benchmarkRunning) return;
    setBenchmarkRunning(true);
    setBenchmarkResult(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const res = await fetch(`${apiBase}/api/v1/ai/benchmark-100`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ count: 100, allow_preview_simulation: true }),
      });
      if (res.ok) {
        const data = await res.json();
        setBenchmarkResult(data);
        await onRefresh();
      }
    } catch (err) {
      console.error('Benchmark run failed:', err);
    } finally {
      setBenchmarkRunning(false);
    }
  };

  const costComparisonData = [
    {
      label: 'Without Prune',
      cost: Number(tel.counterfactual_per_100_requests_usd || 0),
    },
    {
      label: 'With Prune',
      cost: Number(tel.actual_per_100_requests_usd || 0),
    },
  ];

  const routeChartData = (tel.by_route || []).map((r: any) => ({
    route: r.route === 'adaption_agri'
      ? 'Adaption Agri'
      : r.route === 'prune_gemini'
      ? 'Prune + Gemini'
      : r.route === 'prune_shield_blocked'
      ? 'Shield Blocked'
      : r.route.replace(/_/g, ' '),
    requests: r.count,
  }));

  return (
    <div className="space-y-6">
      {/* Top Action & Live Status Header */}
      <div className="bg-white border border-earth-200 p-5 md:p-6 rounded-3xl shadow-sm flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-stable-dark bg-stable-light border border-stable/30 px-3 py-1 rounded-full">
              <Zap size={13} /> Prune AI Gateway
            </span>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-extrabold px-3 py-1 rounded-full border ${
                cfg.prune_configured
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {cfg.prune_configured ? '● Prune Live' : '○ Prune Awaiting Key'}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-extrabold px-3 py-1 rounded-full border ${
                adaptionCfg.configured
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {adaptionCfg.configured
                ? `● Adaption Live (${adaptionCfg.model_id})`
                : '○ Adaption Dataset Ready'}
            </span>
          </div>
          <h3 className="text-xl md:text-2xl font-black text-slate-900 tracking-tight">
            KRISHVA AI Infrastructure, Cost Savings & Model Evaluation
          </h3>
          <p className="text-xs md:text-sm text-slate-600 font-medium max-w-2xl">
            Every cloud AI request is routed between Adaption&apos;s agricultural specialist and Prune&apos;s semantic-cached Gemini gateway with Shield guardrails and Ed25519 receipt verification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto shrink-0">
          <button
            onClick={onRefresh}
            disabled={loading}
            className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-earth-100 hover:bg-earth-200 text-slate-800 border border-earth-200 text-xs md:text-sm font-extrabold px-4 py-2.5 rounded-2xl transition-all cursor-pointer"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
          <button
            onClick={handleRunBenchmark}
            disabled={benchmarkRunning}
            className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-stable hover:bg-stable-dark disabled:opacity-60 text-white text-xs md:text-sm font-extrabold px-4 py-2.5 rounded-2xl shadow-sm transition-all active:scale-95 cursor-pointer"
          >
            <Play size={15} /> {benchmarkRunning ? 'Running 100 Calls...' : 'Run 100-Call Benchmark'}
          </button>
        </div>
      </div>

      {/* Benchmark Feedback Banner */}
      {benchmarkResult && (
        <div
          className={`p-4 rounded-2xl border text-xs md:text-sm font-semibold flex flex-col sm:flex-row justify-between gap-2 ${
            benchmarkResult.live_prune
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-amber-50 border-amber-200 text-amber-950'
          }`}
        >
          <div>
            <strong>
              {benchmarkResult.live_prune ? 'Live 100-Request Prune Benchmark Completed:' : 'Preview Smoke Check:'}
            </strong>{' '}
            {benchmarkResult.message ||
              `${benchmarkResult.requests_executed} calls executed · ${benchmarkResult.cache_hit_rate_pct}% semantic cache hit rate · $${Number(benchmarkResult.savings_usd || 0).toFixed(5)} saved.`}
          </div>
          <span className="font-mono text-xs uppercase shrink-0 font-bold">
            {benchmarkResult.status}
          </span>
        </div>
      )}

      {/* 3-Pillar Architecture Routing Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-earth-200 p-4 rounded-2xl shadow-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-emerald-800 uppercase tracking-wide flex items-center gap-1.5">
              <Sprout size={15} /> Adaption Agri Specialist
            </span>
            <span className="text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full">
              {tel.adaption_requests || 0} calls
            </span>
          </div>
          <p className="text-xs text-slate-600 font-medium">
            Handles crop diseases, fungicides, soil/irrigation, mandi net realization &amp; scheme eligibility via{' '}
            <code className="text-emerald-900 font-bold">{adaptionCfg.model_id || 'gemma-4-26b-a4b-it'}</code>.
          </p>
        </div>

        <div className="bg-white border border-earth-200 p-4 rounded-2xl shadow-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-indigo-800 uppercase tracking-wide flex items-center gap-1.5">
              <Zap size={15} /> Prune + Gemini Gateway
            </span>
            <span className="text-[11px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 px-2 py-0.5 rounded-full">
              {tel.live_prune_requests || 0} live calls
            </span>
          </div>
          <p className="text-xs text-slate-600 font-medium">
            Routes general chat, financial explanations &amp; intervention phrasing through{' '}
            <code className="text-indigo-900 font-bold">{cfg.chat_model || 'gemini-3.5-flash-lite'}</code> with{' '}
            <code>X-Prune-Cache: semantic</code>.
          </p>
        </div>

        <div className="bg-white border border-earth-200 p-4 rounded-2xl shadow-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-amber-800 uppercase tracking-wide flex items-center gap-1.5">
              <ShieldCheck size={15} /> Prune Shield &amp; Receipts
            </span>
            <span className="text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200 px-2 py-0.5 rounded-full">
              {tel.shield_blocks || 0} blocked
            </span>
          </div>
          <p className="text-xs text-slate-600 font-medium">
            Blocks prompt-injection leaks, redacts Aadhaar/PAN PII before upstream calls, and verifies Ed25519 receipts ({tel.verified_receipts || 0} verified).
          </p>
        </div>
      </div>

      {/* 4 Measured KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gradient-to-br from-emerald-50/80 via-white to-white border border-emerald-200 p-5 rounded-3xl shadow-sm space-y-1.5">
          <div className="flex justify-between items-start">
            <span className="text-xs font-extrabold uppercase text-emerald-900 tracking-wider">
              Savings / 100 Calls
            </span>
            <div className="p-2 bg-emerald-100 text-emerald-800 rounded-xl">
              <DollarSign size={17} />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <p className="text-2xl font-black text-emerald-800">
              ${Number(tel.savings_per_100_requests_usd || 0).toFixed(4)}
            </p>
            {Number(tel.cost_reduction_pct || 0) > 0 && (
              <span className="text-xs font-extrabold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                -{tel.cost_reduction_pct}%
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 font-medium">
            {isLivePrune
              ? `Measured across ${tel.live_prune_requests} live Prune calls`
              : 'Run a chat or benchmark to record live receipts'}
          </p>
        </div>

        <div className="bg-white border border-earth-200 p-5 rounded-3xl shadow-sm space-y-1.5">
          <div className="flex justify-between items-start">
            <span className="text-xs font-extrabold uppercase text-slate-500 tracking-wider">
              Semantic Cache Hit Rate
            </span>
            <div className="p-2 bg-indigo-50 text-indigo-700 rounded-xl border border-indigo-100">
              <Zap size={17} />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900">
            {Number(tel.cache_hit_rate_pct || 0).toFixed(1)}%
          </p>
          <p className="text-xs text-slate-500 font-medium">
            {tel.live_cache_hits || tel.cache_hits || 0} cache hits out of {tel.total_requests || 0} total AI calls
          </p>
        </div>

        <div className="bg-white border border-earth-200 p-5 rounded-3xl shadow-sm space-y-1.5">
          <div className="flex justify-between items-start">
            <span className="text-xs font-extrabold uppercase text-slate-500 tracking-wider">
              Latency &amp; Receipts
            </span>
            <div className="p-2 bg-amber-50 text-amber-700 rounded-xl border border-amber-100">
              <ShieldCheck size={17} />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900">
            {tel.avg_latency_ms || 0} ms
          </p>
          <p className="text-xs text-slate-500 font-medium">
            {tel.verified_receipts || 0} Ed25519 receipts verified · {tel.shield_blocks || 0} Shield blocks
          </p>
        </div>

        <div className="bg-white border border-earth-200 p-5 rounded-3xl shadow-sm space-y-1.5">
          <div className="flex justify-between items-start">
            <span className="text-xs font-extrabold uppercase text-slate-500 tracking-wider">
              Adaption Held-Out Eval
            </span>
            <div className="p-2 bg-emerald-50 text-emerald-700 rounded-xl border border-emerald-100">
              <Sparkles size={17} />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900">
            {evalReport?.safety_pass_rate ?? 100}% Safe
          </p>
          <p className="text-xs text-slate-500 font-medium">
            {manifest?.train_count || 0} train / {manifest?.eval_count || 0} held-out · {evalReport?.adaption_pass_rate ?? '--'}% keyword match
          </p>
        </div>
      </div>

      {/* Charts Row: Prune Cost Savings + AI Routing Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-earth-200 p-5 rounded-3xl shadow-sm space-y-3">
          <div className="flex justify-between items-center">
            <div>
              <h4 className="font-black text-slate-900 text-sm md:text-base">
                Measured Cost per 100 AI Requests (USD)
              </h4>
              <p className="text-xs text-slate-500">
                Baseline counterfactual spend vs. actual spend from <code>prune_metadata</code>
              </p>
            </div>
            <Activity size={18} className="text-indigo-600" />
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={costComparisonData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#334155' }} />
                <YAxis tick={{ fontSize: 12, fill: '#334155' }} />
                <Tooltip formatter={(val: any) => `$${Number(val).toFixed(5)}`} />
                <Bar dataKey="cost" fill="#4f46e5" radius={[10, 10, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-earth-200 p-5 rounded-3xl shadow-sm space-y-3">
          <div className="flex justify-between items-center">
            <div>
              <h4 className="font-black text-slate-900 text-sm md:text-base">
                Live Request Distribution by Route
              </h4>
              <p className="text-xs text-slate-500">
                Measured split across Adaption Specialist, Prune + Gemini &amp; Shield
              </p>
            </div>
            <Cpu size={18} className="text-stable" />
          </div>
          {routeChartData.length > 0 ? (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={routeChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="route" tick={{ fontSize: 11, fill: '#334155' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#334155' }} />
                  <Tooltip />
                  <Bar dataKey="requests" fill="#2e7d32" radius={[10, 10, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400 font-medium border border-dashed border-slate-200 rounded-2xl">
              No AI requests logged yet. Click &ldquo;Run 100-Call Benchmark&rdquo; above to populate live data.
            </div>
          )}
        </div>
      </div>

      {/* Adaption Specialized Agricultural Intelligence Panel */}
      <div className="bg-white border border-earth-200 p-5 rounded-3xl shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-slate-100 pb-3">
          <div>
            <h4 className="font-black text-slate-900 text-base flex items-center gap-2">
              <Database size={18} className="text-stable" /> Adaption Specialized Agricultural Model &amp; Held-Out Audit
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Curated Indian agronomy, disease, mandi &amp; scheme dataset → AutoScientist SFT ({trainReport?.base_model || 'Qwen/Qwen3.5-4B'}) → Disjoint held-out evaluation
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-3 py-1 rounded-full text-xs font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-200">
              Train/Eval Overlap: {manifest?.train_eval_overlap ?? 0}
            </span>
            {trainReport?.experiment_id && (
              <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                AutoScientist: {trainReport.status}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-center">
          <div className="bg-earth-50 border border-earth-200 p-3 rounded-2xl">
            <p className="text-[11px] font-bold text-slate-500 uppercase">Curated Train Rows</p>
            <p className="text-xl font-black text-slate-900 mt-1">{manifest?.train_count ?? 0}</p>
          </div>
          <div className="bg-earth-50 border border-earth-200 p-3 rounded-2xl">
            <p className="text-[11px] font-bold text-slate-500 uppercase">Held-Out Eval Rows</p>
            <p className="text-xl font-black text-slate-900 mt-1">{manifest?.eval_count ?? 0}</p>
          </div>
          <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-2xl">
            <p className="text-[11px] font-bold text-emerald-800 uppercase">Safety / Grounding</p>
            <p className="text-xl font-black text-emerald-800 mt-1">{evalReport?.safety_pass_rate ?? 100}%</p>
          </div>
          <div className="bg-indigo-50 border border-indigo-200 p-3 rounded-2xl">
            <p className="text-[11px] font-bold text-indigo-800 uppercase">Active Adaption Model</p>
            <p className="text-xs font-mono font-black text-indigo-900 mt-2 truncate" title={adaptionCfg.model_id || evalReport?.adaption_model_id}>
              {adaptionCfg.model_id || evalReport?.adaption_model_id || 'gemma-4-26b-a4b-it'}
            </p>
          </div>
        </div>

        {evalReport?.samples?.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Held-Out Evaluation Samples (Click any row to compare Ground Truth vs. Adaption Output)
            </p>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
              {evalReport.samples.slice(0, 5).map((s: any) => {
                const isOpen = expandedSampleId === s.id;
                return (
                  <div key={s.id} className="bg-white">
                    <button
                      type="button"
                      onClick={() => setExpandedSampleId(isOpen ? null : s.id)}
                      className="w-full text-left p-3.5 hover:bg-earth-50/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="space-y-1 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                            {String(s.category || '').replace(/_/g, ' ')}
                          </span>
                          <span className="text-[10px] font-bold uppercase text-emerald-700">
                            {s.crop}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-slate-800">{s.prompt}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`inline-flex items-center gap-1 text-xs font-extrabold ${s.safety_ok ? 'text-emerald-700' : 'text-rose-700'}`}>
                          <CheckCircle2 size={14} /> {s.safety_ok ? 'Safe' : 'Flagged'}
                        </span>
                        <span className="text-[11px] font-bold text-indigo-600">
                          {isOpen ? 'Hide ▲' : 'Inspect ▼'}
                        </span>
                      </div>
                    </button>
                    {isOpen && (
                      <div className="px-4 pb-4 pt-1 bg-earth-50/60 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        <div className="bg-white p-3 rounded-xl border border-earth-200 space-y-1">
                          <p className="text-[10px] font-extrabold uppercase text-slate-500">Curated Ground Truth</p>
                          <p className="text-slate-700 leading-relaxed">{s.ground_truth}</p>
                        </div>
                        <div className="bg-white p-3 rounded-xl border border-emerald-200 space-y-1">
                          <p className="text-[10px] font-extrabold uppercase text-emerald-800">Adaption Model Response</p>
                          <p className="text-slate-800 leading-relaxed">{s.adaption_prediction}</p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Live prune_metadata Telemetry & Receipt Inspector */}
      <div className="bg-white border border-earth-200 p-5 rounded-3xl shadow-sm space-y-3">
        <div className="flex justify-between items-center">
          <h4 className="font-black text-slate-900 text-base">
            Live AI Call Log &amp; <code className="text-indigo-700">prune_metadata</code> Receipts
          </h4>
          <span className="text-xs text-slate-500 font-medium">
            Click a row to inspect signed JSON receipt
          </span>
        </div>

        {(tel.recent_logs || []).length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
            No telemetry logs yet. Trigger a chat question or click &ldquo;Run 100-Call Benchmark&rdquo; above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2 pr-3">Feature</th>
                  <th className="py-2 pr-3">Route &amp; Model</th>
                  <th className="py-2 pr-3">Cache</th>
                  <th className="py-2 pr-3">Cost / Saved</th>
                  <th className="py-2 pr-3">Latency</th>
                  <th className="py-2">Shield / Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tel.recent_logs.map((log: any) => (
                  <tr
                    key={log.id}
                    onClick={() => setSelectedReceipt(selectedReceipt?.id === log.id ? null : log)}
                    className="hover:bg-earth-50 cursor-pointer"
                  >
                    <td className="py-2.5 pr-3 font-bold text-slate-800">{log.feature}</td>
                    <td className="py-2.5 pr-3">
                      <span className="font-mono text-[11px] font-bold text-indigo-700 block">{log.route_provider}</span>
                      <span className="text-[10px] text-slate-500">{log.model_name}</span>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`px-2 py-0.5 rounded-full font-extrabold text-[10px] ${
                          log.cache_hit
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {log.cache_hit ? 'HIT' : 'MISS'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">
                      ${Number(log.actual_cost_usd || 0).toFixed(5)}{' '}
                      <span className="text-emerald-700 font-bold">
                        (−${Number(log.savings_usd || 0).toFixed(5)})
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">{log.latency_ms} ms</td>
                    <td className="py-2.5">
                      {log.shield_code ? (
                        <span className="inline-flex items-center gap-1 text-red-700 font-bold">
                          <ShieldAlert size={13} /> {log.shield_code}
                        </span>
                      ) : log.receipt_verified ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                          <ShieldCheck size={13} /> Verified
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {selectedReceipt && (
          <pre className="bg-slate-900 text-emerald-300 p-4 rounded-2xl text-[11px] overflow-x-auto">
            {JSON.stringify(selectedReceipt, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
};

export default AIOpsDashboard;
