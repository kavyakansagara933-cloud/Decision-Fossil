"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  Plus,
  Search,
  Filter,
  Layers,
  ArrowUpRight,
  Clock,
  Sparkles,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  GitBranch,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Activity,
  AlertTriangle,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { DecisionStatusBadge } from "@/components/ui/status-badge";
import { EmptyState, LoadingState, ErrorState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { DecisionStatus } from "@/types/decision";

interface DecisionListItem {
  id: string;
  title: string;
  statement: string;
  status: DecisionStatus;
  priority: string;
  currentVersion: number;
  reviewDate: string | null;
  updatedAt: string;
  healthScore?: number;
  healthStatus?: "HEALTHY" | "NEEDS_ATTENTION" | "AT_RISK" | "CRITICAL";
  healthWarningsCount?: number;
  creator: { name: string; email: string };
  alternatives: any[];
  assumptions: any[];
  evidence: any[];
  outcomes: any[];
  tags?: { tag: { id: string; name: string; color?: string } }[];
  sourceRelationships?: any[];
}

export default function DecisionsPage() {
  const [decisions, setDecisions] = useState<DecisionListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Multi-faceted Search & Filter State
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [priorityFilter, setPriorityFilter] = useState("ALL");
  const [healthFilter, setHealthFilter] = useState("ALL");
  const [assumptionFilter, setAssumptionFilter] = useState("ALL");
  const [tagFilter, setTagFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [hasInvalidAssumptions, setHasInvalidAssumptions] = useState(false);
  const [hasFailedOutcomes, setHasFailedOutcomes] = useState(false);
  const [sortBy, setSortBy] = useState<"updatedAt" | "createdAt" | "title" | "priority" | "healthScore">("updatedAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [filterTrigger, setFilterTrigger] = useState(0);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 10,
    total: 0,
    totalPages: 1,
    hasMore: false,
    hasPrevious: false,
  });

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { toast } = useToast();

  // New Decision Form State
  const [title, setTitle] = useState("");
  const [statement, setStatement] = useState("");
  const [priority, setPriority] = useState<"LOW" | "MEDIUM" | "HIGH" | "CRITICAL">("MEDIUM");
  const [context, setContext] = useState("");
  const [reasoning, setReasoning] = useState("");

  const fetchDecisions = async (targetPage = page) => {
    try {
      setIsLoading(true);
      setError(null);
      const query = new URLSearchParams();
      query.set("page", String(targetPage));
      query.set("pageSize", "10");
      query.set("sortBy", sortBy);
      query.set("sortOrder", sortOrder);
      if (statusFilter !== "ALL") query.set("status", statusFilter);
      if (priorityFilter !== "ALL") query.set("priority", priorityFilter);
      if (healthFilter !== "ALL") query.set("healthStatus", healthFilter);
      if (assumptionFilter !== "ALL") query.set("assumptionStatus", assumptionFilter);
      if (tagFilter.trim()) query.set("tag", tagFilter.trim());
      if (startDate) query.set("startDate", startDate);
      if (endDate) query.set("endDate", endDate);
      if (hasInvalidAssumptions) query.set("hasInvalidAssumptions", "true");
      if (hasFailedOutcomes) query.set("hasFailedOutcomes", "true");
      if (search.trim()) query.set("search", search.trim());

      const res = await fetch(`/api/decisions?${query.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load decisions");
      }
      setDecisions(data.decisions || []);
      if (data.pagination) {
        setPagination(data.pagination);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchDecisions(page);
  }, [
    page,
    statusFilter,
    priorityFilter,
    healthFilter,
    assumptionFilter,
    hasInvalidAssumptions,
    hasFailedOutcomes,
    sortBy,
    sortOrder,
    filterTrigger,
  ]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setFilterTrigger((n) => n + 1);
  };

  const resetAllFilters = () => {
    setSearch("");
    setStatusFilter("ALL");
    setPriorityFilter("ALL");
    setHealthFilter("ALL");
    setAssumptionFilter("ALL");
    setTagFilter("");
    setStartDate("");
    setEndDate("");
    setHasInvalidAssumptions(false);
    setHasFailedOutcomes(false);
    setSortBy("updatedAt");
    setSortOrder("desc");
    setPage(1);
    setFilterTrigger((n) => n + 1);
  };

  const hasActiveFilters =
    Boolean(search.trim()) ||
    statusFilter !== "ALL" ||
    priorityFilter !== "ALL" ||
    healthFilter !== "ALL" ||
    assumptionFilter !== "ALL" ||
    Boolean(tagFilter.trim()) ||
    Boolean(startDate) ||
    Boolean(endDate) ||
    hasInvalidAssumptions ||
    hasFailedOutcomes;

  const handleCreateDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsSubmitting(true);
      const res = await fetch("/api/decisions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          statement,
          priority,
          context,
          reasoning,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to create decision");
      }

      toast({
        type: "success",
        title: "Decision Fossil Initialized",
        message: `Version 1 recorded for "${title}".`,
      });

      setIsModalOpen(false);
      setTitle("");
      setStatement("");
      setContext("");
      setReasoning("");
      fetchDecisions();
    } catch (err: any) {
      toast({
        type: "error",
        title: "Creation Failed",
        message: err.message,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono text-zinc-500 mb-1">
            <span>REPOSITORY</span>
            <span>/</span>
            <span>DECISIONS</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
            Decision Index
          </h1>
          <p className="text-xs text-zinc-500 mt-1">
            Permanent record of architectural, technical, and organizational choices with underlying rationale.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link href="/decisions/extract">
            <Button
              variant="outline"
              className="gap-2 border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/20 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950/40"
            >
              <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              AI Extract
            </Button>
          </Link>
          <Link href="/decisions/new">
            <Button className="gap-2">
              <Plus className="h-4 w-4" />
              New Decision Wizard
            </Button>
          </Link>
          <Button onClick={() => setIsModalOpen(true)} variant="outline" className="text-xs">
            Quick Add
          </Button>
        </div>
      </div>

      {/* Filter and Multi-Faceted Search Bar */}
      <div className="space-y-3 mt-6">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
          <form onSubmit={handleSearchSubmit} className="relative flex-1 w-full">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search titles, statements, rationale, or assumptions..."
              className="pl-9 pr-8 text-xs"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearch("");
                  setPage(1);
                  setFilterTrigger((n) => n + 1);
                }}
                className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by decision status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-md border border-zinc-300 dark:border-zinc-800 bg-transparent px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-300"
            >
              <option value="ALL">All Statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="PROPOSED">Proposed</option>
              <option value="DECIDED">Decided</option>
              <option value="MONITORING">Monitoring</option>
              <option value="REASSESSING">Reassessing</option>
              <option value="VALIDATED">Validated</option>
              <option value="REJECTED">Rejected</option>
              <option value="SUPERSEDED">Superseded</option>
            </select>

            <select
              aria-label="Filter by health status"
              value={healthFilter}
              onChange={(e) => {
                setHealthFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-md border border-zinc-300 dark:border-zinc-800 bg-transparent px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-300"
            >
              <option value="ALL">All Health Levels</option>
              <option value="HEALTHY">Healthy (80-100)</option>
              <option value="NEEDS_ATTENTION">Needs Attention</option>
              <option value="AT_RISK">At Risk</option>
              <option value="CRITICAL">Critical Risk</option>
            </select>

            <select
              aria-label="Sort decisions"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as any);
                setPage(1);
              }}
              className="h-9 rounded-md border border-zinc-300 dark:border-zinc-800 bg-transparent px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-300"
            >
              <option value="updatedAt">Sort: Recently Updated</option>
              <option value="createdAt">Sort: Created Date</option>
              <option value="healthScore">Sort: Health Score</option>
              <option value="priority">Sort: Priority</option>
              <option value="title">Sort: Alphabetical</option>
            </select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 px-2.5 text-xs gap-1 font-mono"
              onClick={() => setSortOrder(sortOrder === "desc" ? "asc" : "desc")}
              title="Toggle Sort Order"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              {sortOrder === "desc" ? "DESC" : "ASC"}
            </Button>

            <Button
              type="button"
              variant={showAdvancedFilters ? "secondary" : "outline"}
              size="sm"
              className="h-9 text-xs gap-1.5"
              onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
            >
              <Filter className="h-3.5 w-3.5" />
              Facets
            </Button>

            <Button onClick={() => fetchDecisions(page)} variant="secondary" size="sm" className="h-9 text-xs">
              Apply
            </Button>
          </div>
        </div>

        {/* Expandable Advanced Facets */}
        {showAdvancedFilters && (
          <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-zinc-500 uppercase">Priority</label>
              <select
                value={priorityFilter}
                onChange={(e) => {
                  setPriorityFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full h-8 rounded-md border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 text-xs"
              >
                <option value="ALL">All Priorities</option>
                <option value="CRITICAL">Critical</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-mono text-zinc-500 uppercase">Assumption Status</label>
              <select
                value={assumptionFilter}
                onChange={(e) => {
                  setAssumptionFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full h-8 rounded-md border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 text-xs"
              >
                <option value="ALL">Any Assumption State</option>
                <option value="UNTESTED">Untested</option>
                <option value="SUPPORTED">Supported</option>
                <option value="CHALLENGED">Challenged</option>
                <option value="INVALIDATED">Invalidated</option>
                <option value="CONFIRMED">Confirmed</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-mono text-zinc-500 uppercase">Tag Name</label>
              <Input
                value={tagFilter}
                onChange={(e) => setTagFilter(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    setPage(1);
                    fetchDecisions(1);
                  }
                }}
                placeholder="e.g. database, auth"
                className="h-8 text-xs bg-white dark:bg-zinc-950"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-mono text-zinc-500 uppercase">Created From / To</label>
              <div className="flex items-center gap-1.5">
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="h-8 text-[11px] px-2 bg-white dark:bg-zinc-950"
                />
                <Input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="h-8 text-[11px] px-2 bg-white dark:bg-zinc-950"
                />
              </div>
            </div>

            <div className="space-y-1.5 flex flex-col justify-center">
              <label className="flex items-center gap-2 cursor-pointer text-zinc-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={hasInvalidAssumptions}
                  onChange={(e) => {
                    setHasInvalidAssumptions(e.target.checked);
                    setPage(1);
                  }}
                  className="rounded border-zinc-300 dark:border-zinc-700"
                />
                <span>Has Invalid Assumptions</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-zinc-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={hasFailedOutcomes}
                  onChange={(e) => {
                    setHasFailedOutcomes(e.target.checked);
                    setPage(1);
                  }}
                  className="rounded border-zinc-300 dark:border-zinc-700"
                />
                <span>Has Failed Outcomes</span>
              </label>
            </div>
          </div>
        )}

        {/* Active Result Metadata & Reset Bar */}
        <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500">
          <span>
            Showing {decisions.length} of {pagination.total} preserved decisions
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
            >
              <RotateCcw className="h-3 w-3" /> Clear all filters
            </button>
          )}
        </div>
      </div>

      {/* Decision Listing */}
      <div className="mt-4">
        {isLoading ? (
          <LoadingState message="Extracting preserved decision fossils..." />
        ) : error ? (
          <ErrorState message={error} onRetry={() => fetchDecisions(page)} />
        ) : decisions.length === 0 ? (
          <EmptyState
            title={hasActiveFilters ? "No decisions match your filters" : "No decisions recorded yet"}
            description={
              hasActiveFilters
                ? "Try broadening your search terms, clearing date bounds, or resetting status filters."
                : "Start capturing architectural reasoning, assumptions, alternatives, and validation requirements."
            }
            actionLabel={hasActiveFilters ? "Reset Search Filters" : "Initialize First Decision"}
            onAction={() => (hasActiveFilters ? resetAllFilters() : setIsModalOpen(true))}
          />
        ) : (
          <div className="space-y-4">
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
              {decisions.map((decision) => {
                const healthBadgeVariant =
                  decision.healthStatus === "CRITICAL"
                    ? "destructive"
                    : decision.healthStatus === "AT_RISK" || decision.healthStatus === "NEEDS_ATTENTION"
                    ? "warning"
                    : "success";

                return (
                  <div
                    key={decision.id}
                    className="p-5 hover:bg-zinc-50/70 dark:hover:bg-zinc-900/50 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/decisions/${decision.id}`}
                          className="text-base font-semibold text-zinc-900 dark:text-zinc-100 hover:text-zinc-600 dark:hover:text-zinc-300 flex items-center gap-1.5"
                        >
                          {decision.title}
                          <ArrowUpRight className="h-3.5 w-3.5 opacity-60" />
                        </Link>
                        <DecisionStatusBadge status={decision.status} size="sm" />
                        {decision.healthScore !== undefined && (
                          <Badge variant={healthBadgeVariant} size="sm" className="font-mono text-[10px] gap-1">
                            {decision.healthStatus === "CRITICAL" ? (
                              <ShieldAlert className="h-3 w-3" />
                            ) : decision.healthStatus === "HEALTHY" ? (
                              <ShieldCheck className="h-3 w-3" />
                            ) : (
                              <Activity className="h-3 w-3" />
                            )}
                            {decision.healthScore} pts
                          </Badge>
                        )}
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400">
                          v{decision.currentVersion}
                        </span>
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400">
                          {decision.priority}
                        </span>
                        {decision.tags?.map((dt) => (
                          <Badge key={dt.tag.id} variant="outline" size="sm" className="text-[9px] font-mono">
                            #{dt.tag.name}
                          </Badge>
                        ))}
                      </div>

                      <p className="text-xs text-zinc-600 dark:text-zinc-400 line-clamp-2 max-w-3xl">
                        {decision.statement}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-zinc-400 pt-1">
                        <span>Owner: {decision.creator?.name || "System"}</span>
                        <span>•</span>
                        <span>{decision.assumptions?.length || 0} Assumptions</span>
                        <span>•</span>
                        <span>{decision.alternatives?.length || 0} Alternatives</span>
                        <span>•</span>
                        <span>{decision.evidence?.length || 0} Evidence Links</span>
                        {(decision.sourceRelationships?.length || 0) > 0 && (
                          <>
                            <span>•</span>
                            <span className="text-blue-500 flex items-center gap-1">
                              <GitBranch className="h-3 w-3" /> {decision.sourceRelationships?.length} Links
                            </span>
                          </>
                        )}
                        <span>•</span>
                        <span>Updated {new Date(decision.updatedAt).toLocaleDateString()}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Link href={`/decisions/${decision.id}/graph`}>
                        <Button variant="ghost" size="sm" className="text-xs h-8 px-2.5" title="View Knowledge Graph">
                          <GitBranch className="h-3.5 w-3.5" />
                        </Button>
                      </Link>
                      <Link href={`/decisions/${decision.id}`}>
                        <Button variant="outline" size="sm" className="text-xs h-8">
                          Inspect Fossil
                        </Button>
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination Footer */}
            {pagination.totalPages > 1 && (
              <div className="flex items-center justify-between pt-2 text-xs font-mono text-zinc-500">
                <span>
                  Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 text-xs"
                    disabled={!pagination.hasPrevious}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 text-xs"
                    disabled={!pagination.hasMore}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next <ChevronRight className="h-3.5 w-3.5 ml-1" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Creation Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-xl rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <h2 className="text-base font-semibold">Initialize Decision Fossil</h2>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 text-sm"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateDecision} className="space-y-4 mt-4">
              <div className="space-y-1">
                <label className="text-xs font-medium">Title</label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Adopt Event-Driven Kafka Architecture for Ingestion"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">Formal Decision Statement</label>
                <Textarea
                  value={statement}
                  onChange={(e) => setStatement(e.target.value)}
                  placeholder="What is the precise architectural decision being made?"
                  rows={2}
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">Priority / Impact</label>
                <select
                  value={priority}
                  onChange={(e: any) => setPriority(e.target.value)}
                  className="w-full h-9 rounded-md border border-zinc-300 dark:border-zinc-800 bg-transparent px-3 text-xs"
                >
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                  <option value="CRITICAL">Critical</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">Context / Problem Space (Optional)</label>
                <Textarea
                  value={context}
                  onChange={(e) => setContext(e.target.value)}
                  placeholder="What situation prompted this decision?"
                  rows={2}
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">Primary Rationale / Why (Optional)</label>
                <Textarea
                  value={reasoning}
                  onChange={(e) => setReasoning(e.target.value)}
                  placeholder="Why is this chosen over other candidates?"
                  rows={2}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" isLoading={isSubmitting}>
                  Preserve Decision
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
