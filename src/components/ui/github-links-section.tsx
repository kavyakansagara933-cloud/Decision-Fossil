"use client";

import React, { useState } from "react";
import {
  GitPullRequest,
  GitCommit,
  AlertCircle,
  FileCode2,
  GitBranch,
  ExternalLink,
  Plus,
  Trash2,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";

interface GitHubLinksSectionProps {
  decisionId: string;
  links: any[];
  onUpdated: () => void;
}

export function GitHubLinksSection({
  decisionId,
  links = [],
  onUpdated,
}: GitHubLinksSectionProps) {
  const { toast } = useToast();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [alsoAttachAsEvidence, setAlsoAttachAsEvidence] = useState(true);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handlePreviewUrl = async () => {
    if (!url.trim()) return;
    try {
      setIsPreviewing(true);
      const res = await fetch("/api/integrations/github", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "PREVIEW", url: url.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to inspect GitHub URL");
      }
      setTitle(data.preview.title || "");
      setSummary(data.preview.summary || "");
      toast({
        type: "success",
        title: "GitHub Metadata Loaded",
        message: `Detected ${data.preview.kind} in ${data.preview.repoOwner}/${data.preview.repoName}.`,
      });
    } catch (err: any) {
      toast({ type: "error", title: "Preview Error", message: err.message });
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleSubmitLink = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsSubmitting(true);
      const res = await fetch(`/api/decisions/${decisionId}/github`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: url.trim(),
          title: title.trim() || undefined,
          summary: summary.trim() || undefined,
          alsoAttachAsEvidence,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to link GitHub artifact");
      }

      toast({
        type: "success",
        title: "GitHub Context Linked",
        message: `Connected ${data.link.kind}: ${data.link.title}`,
      });
      setIsModalOpen(false);
      setUrl("");
      setTitle("");
      setSummary("");
      onUpdated();
    } catch (err: any) {
      toast({ type: "error", title: "Link Failed", message: err.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRemoveLink = async (linkId: string) => {
    try {
      const res = await fetch(`/api/decisions/${decisionId}/github/${linkId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to unlink GitHub context");
      }
      toast({
        type: "success",
        title: "GitHub Link Removed",
        message: "Removed GitHub artifact reference from timeline.",
      });
      onUpdated();
    } catch (err: any) {
      toast({ type: "error", title: "Unlink Failed", message: err.message });
    }
  };

  const getKindIcon = (kind: string) => {
    switch (kind) {
      case "PR":
        return <GitPullRequest className="h-4 w-4 text-purple-500" />;
      case "ISSUE":
        return <AlertCircle className="h-4 w-4 text-emerald-500" />;
      case "COMMIT":
        return <GitCommit className="h-4 w-4 text-blue-500" />;
      case "ADR_FILE":
        return <FileCode2 className="h-4 w-4 text-amber-500" />;
      default:
        return <GitBranch className="h-4 w-4 text-zinc-500" />;
    }
  };

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wider font-mono text-zinc-500">
          8. Engineering Context &amp; GitHub Traceability ({links.length})
        </h2>
        <Button
          onClick={() => setIsModalOpen(true)}
          size="sm"
          variant="outline"
          className="text-xs gap-1 h-7"
        >
          <Plus className="h-3 w-3" /> Link GitHub PR / Commit
        </Button>
      </div>

      {links.length === 0 ? (
        <div className="p-4 rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 text-center">
          No GitHub pull requests, commits, issues, or ADR files attached yet.
        </div>
      ) : (
        <div className="space-y-2.5">
          {links.map((link) => (
            <div
              key={link.id}
              className="p-4 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-3"
            >
              <div className="space-y-1 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {getKindIcon(link.kind)}
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-sm text-zinc-900 dark:text-zinc-100 hover:underline flex items-center gap-1 truncate"
                  >
                    {link.title}
                    <ExternalLink className="h-3 w-3 shrink-0 text-zinc-400" />
                  </a>
                  <Badge variant="outline" size="sm" className="text-[9px] font-mono">
                    {link.kind}
                  </Badge>
                  {link.state && (
                    <Badge
                      variant={
                        link.state === "MERGED" || link.state === "COMMITTED"
                          ? "success"
                          : "neutral"
                      }
                      size="sm"
                      className="text-[9px] font-mono"
                    >
                      {link.state}
                    </Badge>
                  )}
                </div>

                {link.summary && (
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 line-clamp-2">
                    {link.summary}
                  </p>
                )}

                <div className="text-[10px] font-mono text-zinc-400 flex flex-wrap items-center gap-2 pt-0.5">
                  <span>
                    {link.repoOwner}/{link.repoName}
                  </span>
                  {link.externalNumber && <span>#{link.externalNumber}</span>}
                  {link.sha && <span>sha:{link.sha.slice(0, 7)}</span>}
                  {link.author && <span>• Author: {link.author}</span>}
                </div>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => handleRemoveLink(link.id)}
                className="text-zinc-400 hover:text-rose-500 h-7 w-7 p-0 shrink-0"
                title="Unlink GitHub Artifact"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-xl animate-in fade-in zoom-in-95 duration-150">
            <h3 className="text-base font-semibold">Link GitHub Context Artifact</h3>
            <p className="text-xs text-zinc-500 mt-1">
              Paste a GitHub PR, Issue, Commit, or ADR file URL to bind implementation history to this architectural decision.
            </p>

            <form onSubmit={handleSubmitLink} className="space-y-4 mt-4">
              <div className="space-y-1">
                <label className="text-xs font-medium">GitHub URL</label>
                <div className="flex items-center gap-2">
                  <Input
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://github.com/org/repo/pull/123"
                    required
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handlePreviewUrl}
                    isLoading={isPreviewing}
                    className="text-xs gap-1 shrink-0"
                  >
                    <Search className="h-3 w-3" /> Preview
                  </Button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">Title (Optional override)</label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Auto-extracted from URL if left blank"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">Engineering Context Summary</label>
                <Textarea
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Why does this PR/commit matter to the decision rationale?"
                  rows={3}
                />
              </div>

              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={alsoAttachAsEvidence}
                  onChange={(e) => setAlsoAttachAsEvidence(e.target.checked)}
                  className="rounded border-zinc-300 dark:border-zinc-700"
                />
                <span>Also attach as formal Evidence item (boosts Defensibility Health Score)</span>
              </label>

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
                  Link GitHub Context
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
