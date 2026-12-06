"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  History,
  Scale,
  CheckCircle2,
  ArrowRight,
  Activity,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { DecisionStatusBadge } from "@/components/ui/status-badge";
import { LoadingState, ErrorState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { ReassessmentAction } from "@/types/decision";

export default function GuidedReassessmentPage() {
  const params = useParams();
  const router = useRouter();
  const id = params?.id as string;
  const { toast } = useToast();

  const [contextData, setContextData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Guided Form State
  const [recommendedAction, setRecommendedAction] = useState<ReassessmentAction>("AMEND_VERSION");
  const [currentReality, setCurrentReality] = useState("");
  const [findings, setFindings] = useState("");
  const [amendedStatement, setAmendedStatement] = useState("");
  const [amendedReasoning, setAmendedReasoning] = useState("");
  const [nextReviewDate, setNextReviewDate] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchContext = async () => {
    if (!id) return;
    try {
      setIsLoading(true);
      setError(null);
      const res = await fetch(`/api/decisions/${id}/reassess`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load reassessment comparison");
      }
      setContextData(data);
      setAmendedStatement(data.decision?.statement || "");
      setAmendedReasoning(data.latestVersion?.reasoning || "");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchContext();
  }, [id]);

  const handleSubmitReassessment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsSubmitting(true);
      const res = await fetch(`/api/decisions/${id}/reassess`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recommendedAction,
          currentReality,
          findings: findings.trim() || undefined,
          amendedStatement:
            recommendedAction === "AMEND_VERSION" ? amendedStatement.trim() : undefined,
          amendedReasoning:
            recommendedAction === "AMEND_VERSION" ? amendedReasoning.trim() : undefined,
          nextReviewDate: nextReviewDate
            ? new Date(nextReviewDate).toISOString()
            : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to finalize decision reassessment");
      }

      toast({
        type: "success",
        title: "Decision Reassessment Preserved",
        message: `Action ${recommendedAction} transitioned decision to ${data.newStatus} (v${data.newVersion}).`,
      });
      router.push(`/decisions/${id}`);
    } catch (err: any) {
      toast({ type: "error", title: "Submission Failed", message: err.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <LoadingState message="Assembling historical v1 baseline vs current reality..." />
      </div>
    );
  }

  if (error || !contextData) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <ErrorState
          title="Unable to Load Reassessment Wizard"
          message={error || "Decision not found"}
          onRetry={fetchContext}
        />
      </div>
    );
  }

  const {
    decision,
    baselineVersion,
    latestVersion,
    health,
    assumptionDrift,
    outcomes,
    pastReassessments,
  } = contextData;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono text-zinc-500 mb-1.5">
            <Link
              href={`/decisions/${id}`}
              className="hover:text-zinc-900 dark:hover:text-zinc-100 flex items-center gap-1"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> BACK TO FOSSIL
            </Link>
            <span>/</span>
            <span>GUIDED REASSESSMENT</span>
          </div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Scale className="h-5 w-5 text-amber-500" />
            Reassess Decision: {decision.title}
          </h1>
          <div className="flex items-center gap-2 mt-1.5 text-xs font-mono">
            <DecisionStatusBadge status={decision.status} size="sm" />
            <span className="text-zinc-500">Current Version: v{decision.currentVersion}</span>
            <span>•</span>
            <Badge
              variant={
                health.status === "CRITICAL"
                  ? "destructive"
                  : health.status === "HEALTHY"
                  ? "success"
                  : "warning"
              }
              size="sm"
            >
              Health: {health.score}/100 ({health.status})
            </Badge>
          </div>
        </div>
      </div>

      {/* Side-by-Side Comparison: Original v1 vs Current Reality & Drift */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Original Rationale Baseline */}
        <Card className="border-zinc-200 dark:border-zinc-800">
          <CardHeader className="p-4 pb-2 border-b border-zinc-100 dark:border-zinc-800">
            <CardTitle className="text-xs font-mono uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
              <History className="h-3.5 w-3.5" /> Original Baseline (v1)
            </CardTitle>
            <CardDescription className="text-[11px] font-mono">
              Recorded {new Date(baselineVersion?.createdAt || decision.createdAt).toLocaleDateString()}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 space-y-3 text-xs">
            <div className="p-3 rounded bg-zinc-50 dark:bg-zinc-900 border border-zinc-100 dark:border-zinc-800">
              <span className="text-[10px] font-mono uppercase text-zinc-400 block mb-1">
                Original Statement
              </span>
              <p className="font-medium text-zinc-900 dark:text-zinc-100 leading-relaxed">
                {baselineVersion?.statement || decision.statement}
              </p>
            </div>

            {baselineVersion?.context && (
              <div>
                <span className="text-[10px] font-mono uppercase text-zinc-400 block mb-0.5">
                  Original Constraints &amp; Problem Context
                </span>
                <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  {baselineVersion.context}
                </p>
              </div>
            )}

            {baselineVersion?.reasoning && (
              <div>
                <span className="text-[10px] font-mono uppercase text-zinc-400 block mb-0.5">
                  Original Rationale (Why)
                </span>
                <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  {baselineVersion.reasoning}
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right: Current Assumption Drift & Observed Reality */}
        <Card className="border-amber-200 dark:border-amber-900/50 bg-amber-50/10 dark:bg-amber-950/10">
          <CardHeader className="p-4 pb-2 border-b border-amber-100 dark:border-amber-900/30">
            <CardTitle className="text-xs font-mono uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5" /> Assumption Drift &amp; Observed Outcomes
            </CardTitle>
            <CardDescription className="text-[11px] font-mono">
              Active Deductions: {health.factors.length} risk factor(s)
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 space-y-3 text-xs">
            {assumptionDrift.length === 0 ? (
              <p className="text-zinc-500">No explicit assumptions logged against this decision.</p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {assumptionDrift.map((a: any) => (
                  <div
                    key={a.id}
                    className="p-2.5 rounded bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {a.statement}
                      </span>
                      <Badge
                        variant={
                          a.status === "INVALIDATED" || a.status === "INVALID"
                            ? "destructive"
                            : a.status === "CHALLENGED"
                            ? "warning"
                            : "outline"
                        }
                        size="sm"
                        className="text-[9px] shrink-0"
                      >
                        {a.status}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-zinc-500">
                      <strong className="font-mono text-[10px]">Reality:</strong> {a.currentState}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {outcomes.length > 0 && (
              <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1.5">
                <span className="text-[10px] font-mono uppercase text-zinc-400 block">
                  Latest Observed Outcome
                </span>
                <p className="text-zinc-700 dark:text-zinc-300 font-medium">
                  [{outcomes[0].status}] {outcomes[0].actualOutcome || outcomes[0].expectedOutcome}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Guided Reassessment Decision Form */}
      <Card>
        <CardHeader className="p-4 pb-2 border-b border-zinc-100 dark:border-zinc-800">
          <CardTitle className="text-sm font-semibold">
            Commit Reassessment Verdict
          </CardTitle>
          <CardDescription className="text-xs">
            Preserve the evaluation outcome without destroying historical baseline snapshots.
          </CardDescription>
        </CardHeader>

        <CardContent className="p-4">
          <form onSubmit={handleSubmitReassessment} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-medium">Recommended Architectural Action</label>
                <select
                  value={recommendedAction}
                  onChange={(e) => setRecommendedAction(e.target.value as ReassessmentAction)}
                  className="w-full h-9 rounded-md border border-zinc-300 dark:border-zinc-800 bg-transparent px-3 text-xs font-medium"
                >
                  <option value="AMEND_VERSION">AMEND_VERSION — Create new version snapshot (v{decision.currentVersion + 1})</option>
                  <option value="KEEP_AS_IS">KEEP_AS_IS — Reasoning still holds (mark VALIDATED)</option>
                  <option value="TRIGGER_MONITORING">TRIGGER_MONITORING — Keep active and watch telemetry</option>
                  <option value="SUPERSEDE">SUPERSEDE — Mark architecture as superseded</option>
                  <option value="REJECT">REJECT — Deprecate &amp; reject decision</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">Next Scheduled Review Date (Optional)</label>
                <Input
                  type="date"
                  value={nextReviewDate}
                  onChange={(e) => setNextReviewDate(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">
                Current Observed Reality <span className="text-rose-500">*</span>
              </label>
              <Textarea
                value={currentReality}
                onChange={(e) => setCurrentReality(e.target.value)}
                placeholder="What changed in traffic, team structure, vendor pricing, regulations, or production telemetry since the original decision?"
                rows={3}
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">Evaluation Findings / Trade-off Summary</label>
              <Input
                value={findings}
                onChange={(e) => setFindings(e.target.value)}
                placeholder="Concise summary stored on the audit log and reassessment record"
              />
            </div>

            {recommendedAction === "AMEND_VERSION" && (
              <div className="p-4 rounded-lg border border-blue-200 dark:border-blue-900/50 bg-blue-50/20 dark:bg-blue-950/10 space-y-3">
                <span className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-400 uppercase block">
                  New Immutable Snapshot Details (v{decision.currentVersion + 1})
                </span>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Amended Decision Statement</label>
                  <Textarea
                    value={amendedStatement}
                    onChange={(e) => setAmendedStatement(e.target.value)}
                    rows={2}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Amended Primary Reasoning (Why)</label>
                  <Textarea
                    value={amendedReasoning}
                    onChange={(e) => setAmendedReasoning(e.target.value)}
                    rows={3}
                    required
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
              <Link href={`/decisions/${id}`}>
                <Button type="button" variant="outline" size="sm">
                  Cancel
                </Button>
              </Link>
              <Button type="submit" size="sm" isLoading={isSubmitting}>
                Complete &amp; Preserve Reassessment <ArrowRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Past Reassessment Audits */}
      {pastReassessments && pastReassessments.length > 0 && (
        <Card>
          <CardHeader className="p-4 pb-2 border-b border-zinc-100 dark:border-zinc-800">
            <CardTitle className="text-xs font-mono uppercase tracking-wider text-zinc-500">
              Historical Reassessment Log ({pastReassessments.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-2.5 text-xs">
            {pastReassessments.map((r: any) => (
              <div
                key={r.id}
                className="p-3 rounded border border-zinc-200 dark:border-zinc-800 space-y-1"
              >
                <div className="flex items-center justify-between font-mono">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" size="sm">{r.recommendedAction}</Badge>
                    <span className="text-zinc-500">
                      {r.previousStatus} → {r.newStatus}
                    </span>
                  </div>
                  <span className="text-[10px] text-zinc-400">
                    {new Date(r.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-zinc-700 dark:text-zinc-300 font-medium">{r.currentReality}</p>
                {r.findings && <p className="text-zinc-500 text-[11px]">{r.findings}</p>}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
