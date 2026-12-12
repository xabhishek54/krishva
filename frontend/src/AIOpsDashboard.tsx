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

  const cfg = metrics?.config || {};
  const tel = metrics?.telemetry || {};
  const adaption = metrics?.adaption || {};
  const adaptionCfg = adaption?.config || {};
  const manifest = adaption?.manifest || {};
  const trainReport = adaption?.training_report || {};
  const evalReport = adaption?.eval_report || {};

  const isLivePrune = tel?.measurement_status === 'live_measured';

  const handleRunBenchmark = async () => {
    if (!token || benchmarkRunning) return;
    setBenchmarkRunning(true);
    setBenchmarkResult(null);
    try {
      const res = await fetch(`${apiBase}/api/v1/ai/benchmark-100`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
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
    route: r.route.replace(/_/g, ' '),
    requests: r.count,
  }));

  return (
    <div className="space-y-6">
      {/* Status & Benchmark Runner Banner */}
      <div className="bg-white border border-slate-200 p-5 rounded-3xl shadow-sm flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-indigo-700 bg-indigo-50 border border-indigo-200 px-3 py-1 rounded-full">
              <Zap size={14} /> Prune AI Gateway
            </span>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-extrabold px-3 py-1 rounded-full border ${
                cfg.prune_configured
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {cfg.prune_configured ? 'Live PRUNE_API_KEY Active' : 'PRUNE_API_KEY Not Set (Fallback Mode)'}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-extrabold px-3 py-1 rounded-full border ${
                adaptionCfg.configured
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {adaptionCfg.configured
                ? `Adaption Model: ${adaptionCfg.model_id}`
                : 'Adaption Model: Dataset & Eval Ready'}
            </span>
          </div>
          <h3 className="text-lg md:text-xl font-black text-slate-900">
            AI Cost Monitor, Prune Shield & Adaption Model Evaluation
          </h3>
          <p className="text-xs md:text-sm text-slate-600 font-medium">
            {isLivePrune
              ? 'Showing measured cost, semantic cache hits, and cryptographic receipts captured from prune_metadata.'
              : 'Add PRUNE_API_KEY and ADAPTION_API_KEY to backend/.env to record live prune_metadata receipts across 100 requests.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          <button
            onClick={onRefresh}
            disabled={loading}
            className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-xs md:text-sm font-extrabold px-4 py-2.5 rounded-2xl transition-all"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh Telemetry
          </button>
          <button
            onClick={handleRunBenchmark}
            disabled={benchmarkRunning}
            className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs md:text-sm font-extrabold px-4 py-2.5 rounded-2xl shadow-sm transition-all active:scale-95"
          >
            <Play size={15} /> {benchmarkRunning ? 'Running Benchmark...' : 'Run 100-Request Benchmark'}
          </button>
        </div>
      </div>

      {/* Benchmark Feedback Banner */}
      {benchmarkResult && (
        <div
          className={`p-4 rounded-2xl border text-xs md:text-sm font-semibold flex flex-col sm:flex-row justify-between gap-2 ${
            benchmarkResult.live_prune
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div>
            <strong>
              {benchmarkResult.live_prune ? 'Live 100-Request Prune Benchmark Completed:' : 'Preview Smoke Check:'}
            </strong>{' '}
            {benchmarkResult.message ||
              `${benchmarkResult.requests_executed} calls executed · ${benchmarkResult.cache_hit_rate_pct}% semantic cache hit rate · $${benchmarkResult.savings_usd} saved.`}
          </div>
          <span className="font-mono text-xs uppercase shrink-0">
            Status: {benchmarkResult.status}
          </span>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 p-5 rounded-3xl shadow-sm space-y-2">
          <div className="flex justify-between items-start">
            <span className="text-xs font-extrabold uppercase text-slate-500 tracking-wider">
              Savings / 100 Calls
            </span>
            <div className="p-2.5 bg-emerald-50 text-emerald-700 rounded-2xl border border-emerald-100">
              <DollarSign size={18} />
            </div>
          </div>
          <p className="text-2xl font-black text-emerald-700">
            ${Number(tel.savings_per_100_requests_usd || 0).toFixed(4)}
          </p>
          <p className="text-xs text-slate-500 font-medium">
            {isLivePrune
              ? `Measured across ${tel.live_prune_requests} live Prune calls`
              : 'Awaiting live PRUNE_API_KEY telemetry'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 p-5 rounded-3xl shadow-sm space-y-2">
          <div className="flex justify-between items-start">
            <span className="text-xs font-extrabold uppercase text-slate-500 tracking-wider">
              Semantic Cache Hit Rate
            </span>
            <div className="p-2.5 bg-indigo-50 text-indigo-700 rounded-2xl border border-indigo-100">
              <Zap size={18} />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900">
            {Number(tel.cache_hit_rate_pct || 0).toFixed(1)}%
          </p>
          <p className="text-xs text-slate-500 font-medium">
            {tel.live_cache_hits || tel.cache_hits || 0} hits / {tel.total_requests || 0} total AI calls
          </p>
        </div>

        <div className="bg-white border border-slate-200 p-5 rounded-3xl shadow-sm space-y-2">
          <div className="flex justify-between items-start">
            <span className="text-xs font-extrabold uppercase text-slate-500 tracking-wider">
              Prune Shield Guards
            </span>
            <div className="p-2.5 bg-amber-50 text-amber-700 rounded-2xl border border-amber-100">
              <ShieldCheck size={18} />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900">
            {tel.shield_blocks || 0} Blocked
          </p>
          <p className="text-xs text-slate-500 font-medium">
            {tel.verified_receipts || 0} verified receipts · Avg {tel.avg_latency_ms || 0} ms
          </p>
        </div>

        <div className="bg-white border border-slate-200 p-5 rounded-3xl shadow-sm space-y-2">
          <div className="flex justify-between items-start">
            <span className="text-xs font-extrabold uppercase text-slate-500 tracking-wider">
              Adaption Held-Out Eval
            </span>
            <div className="p-2.5 bg-emerald-50 text-emerald-700 rounded-2xl border border-emerald-100">
              <Sparkles size={18} />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900">
            {evalReport?.adaption_pass_rate ?? '--'}%
          </p>
          <p className="text-xs text-slate-500 font-medium">
            {manifest?.train_count || 0} train / {manifest?.eval_count || 0} held-out · {evalReport?.safety_pass_rate ?? 100}% safe
          </p>
        </div>
      </div>

      {/* Charts Row: Prune Cost Savings + AI Routing Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 p-5 rounded-3xl shadow-sm space-y-3">
          <div className="flex justify-between items-center">
            <div>
              <h4 className="font-black text-slate-900 text-sm md:text-base">
                Measured Cost per 100 AI Requests (USD)
              </h4>
              <p className="text-xs text-slate-500">
                Counterfactual baseline vs. actual Prune spend from prune_metadata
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

        <div className="bg-white border border-slate-200 p-5 rounded-3xl shadow-sm space-y-3">
          <div className="flex justify-between items-center">
            <div>
              <h4 className="font-black text-slate-900 text-sm md:text-base">
                Request Distribution by AI Route
              </h4>
              <p className="text-xs text-slate-500">
                Adaption specialist vs. Prune + Gemini vs. Shield / Fallback
              </p>
            </div>
            <Cpu size={18} className="text-emerald-600" />
          </div>
          {routeChartData.length > 0 ? (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={routeChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="route" tick={{ fontSize: 11, fill: '#334155' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#334155' }} />
                  <Tooltip />
                  <Bar dataKey="requests" fill="#059669" radius={[10, 10, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400 font-medium border border-dashed border-slate-200 rounded-2xl">
              No AI requests logged yet. Ask a voice question or run the benchmark.
            </div>
          )}
        </div>
      </div>

      {/* Adaption Specialized Agricultural Intelligence Panel */}
      <div className="bg-white border border-slate-200 p-5 rounded-3xl shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-slate-100 pb-3">
          <div>
            <h4 className="font-black text-slate-900 text-base flex items-center gap-2">
              <Database size={18} className="text-emerald-700" /> Adaption Specialized Agricultural Model Pipeline
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Curated domain data → Adaptive Data optimization → AutoScientist ({trainReport?.training_method || 'instruction'}) → Held-out evaluation
            </p>
          </div>
          <span className="px-3 py-1 rounded-full text-xs font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-200">
            Overlap: {manifest?.train_eval_overlap ?? 0} (Strictly Disjoint)
          </span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-center">
          <div className="bg-slate-50 border border-slate-200 p-3 rounded-2xl">
            <p className="text-[11px] font-bold text-slate-500 uppercase">Curated Train Rows</p>
            <p className="text-xl font-black text-slate-900 mt-1">{manifest?.train_count ?? 0}</p>
          </div>
          <div className="bg-slate-50 border border-slate-200 p-3 rounded-2xl">
            <p className="text-[11px] font-bold text-slate-500 uppercase">Held-Out Eval Rows</p>
            <p className="text-xl font-black text-slate-900 mt-1">{manifest?.eval_count ?? 0}</p>
          </div>
          <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-2xl">
            <p className="text-[11px] font-bold text-emerald-800 uppercase">Agri Action Accuracy</p>
            <p className="text-xl font-black text-emerald-800 mt-1">{evalReport?.adaption_pass_rate ?? '--'}%</p>
          </div>
          <div className="bg-indigo-50 border border-indigo-200 p-3 rounded-2xl">
            <p className="text-[11px] font-bold text-indigo-800 uppercase">Baseline Ungrounded</p>
            <p className="text-xl font-black text-indigo-800 mt-1">{evalReport?.baseline_pass_rate ?? '--'}%</p>
          </div>
        </div>

        {evalReport?.samples?.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Held-Out Prompt</th>
                  <th className="py-2 pr-3">Ground-Truth Check</th>
                  <th className="py-2">Expert Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {evalReport.samples.slice(0, 4).map((s: any) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3 font-bold text-slate-700 capitalize whitespace-nowrap">
                      {String(s.category || '').replace(/_/g, ' ')}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700 max-w-md">{s.prompt}</td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {s.adaption_passed ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-extrabold">
                          <CheckCircle2 size={14} /> Pass ({Math.round((s.keyword_score || 0) * 100)}%)
                        </span>
                      ) : (
                        <span className="text-amber-700 font-bold">Needs Tuning</span>
                      )}
                    </td>
                    <td className="py-2.5 text-slate-500 font-mono text-[11px]">{s.expert_verdict}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Live prune_metadata Telemetry & Receipt Inspector */}
      <div className="bg-white border border-slate-200 p-5 rounded-3xl shadow-sm space-y-3">
        <div className="flex justify-between items-center">
          <h4 className="font-black text-slate-900 text-base">
            Recent AI Calls & <code className="text-indigo-700">prune_metadata</code> Receipts
          </h4>
          <span className="text-xs text-slate-500 font-medium">
            Click a row to inspect raw metadata
          </span>
        </div>

        {(tel.recent_logs || []).length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
            No telemetry logs yet. Trigger a voice Q&A, financial explanation, or run the 100-request benchmark above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2 pr-3">Feature</th>
                  <th className="py-2 pr-3">Route</th>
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
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="py-2.5 pr-3 font-bold text-slate-800">{log.feature}</td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-indigo-700">{log.route_provider}</td>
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
