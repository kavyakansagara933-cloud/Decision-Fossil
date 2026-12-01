"use client";

import React, { useState, useEffect } from "react";
import {
  GitBranch,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  ExternalLink,
  Search,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";

export function GitHubSettingsCard() {
  const { toast } = useToast();
  const [repoOwner, setRepoOwner] = useState("");
  const [repoName, setRepoName] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [syncEnabled, setSyncEnabled] = useState(true);
  const [maskedToken, setMaskedToken] = useState<string | null>(null);
  const [hasAccessToken, setHasAccessToken] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // URL Preview Tester
  const [testUrl, setTestUrl] = useState("");
  const [previewResult, setPreviewResult] = useState<any>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);

  const loadConfig = async () => {
    try {
      setIsLoading(true);
      const res = await fetch("/api/integrations/github");
      const data = await res.json();
      if (res.ok && data.success && data.config) {
        setRepoOwner(data.config.repoOwner || "");
        setRepoName(data.config.repoName || "");
        setSyncEnabled(Boolean(data.config.syncEnabled));
        setMaskedToken(data.config.maskedToken || null);
        setHasAccessToken(Boolean(data.config.hasAccessToken));
        setLastSyncedAt(data.config.lastSyncedAt || null);
      }
    } catch (err) {
      console.error("Failed to fetch GitHub config:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadConfig();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsSaving(true);
      const res = await fetch("/api/integrations/github", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repoOwner,
          repoName,
          accessToken: accessToken.trim() || undefined,
          syncEnabled,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save GitHub integration");
      }

      setAccessToken("");
      setMaskedToken(data.config.maskedToken || null);
      setHasAccessToken(Boolean(data.config.hasAccessToken));
      setLastSyncedAt(data.config.lastSyncedAt || null);
      toast({
        type: "success",
        title: "GitHub Repository Connected",
        message: `Workspace bound to ${data.config.repoOwner}/${data.config.repoName}.`,
      });
    } catch (err: any) {
      toast({ type: "error", title: "Save Failed", message: err.message });
    } finally {
      setIsSaving(false);
    }
  };

  const handlePreviewTest = async () => {
    if (!testUrl.trim()) return;
    try {
      setIsPreviewing(true);
      const res = await fetch("/api/integrations/github", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "PREVIEW",
          url: testUrl.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to inspect GitHub URL");
      }
      setPreviewResult(data.preview);
    } catch (err: any) {
      toast({ type: "error", title: "Preview Failed", message: err.message });
      setPreviewResult(null);
    } finally {
      setIsPreviewing(false);
    }
  };

  return (
    <Card>
      <CardHeader className="p-4 pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
            GitHub Repository &amp; PR Context Binding
          </CardTitle>
          {repoOwner && repoName ? (
            <Badge variant="success" size="sm">
              {repoOwner}/{repoName}
            </Badge>
          ) : (
            <Badge variant="outline" size="sm">Not Configured</Badge>
          )}
        </div>
        <CardDescription>
          Connect a repository so PRs, Issues, Commits, and ADR files can enrich decisions with implementation evidence.
        </CardDescription>
      </CardHeader>

      <CardContent className="p-4 pt-3 space-y-5">
        {isLoading ? (
          <div className="text-xs text-zinc-400 font-mono py-4 flex items-center gap-2">
            <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Loading GitHub settings...
          </div>
        ) : (
          <>
            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium">Organization / Owner</label>
                  <Input
                    value={repoOwner}
                    onChange={(e) => setRepoOwner(e.target.value)}
                    placeholder="e.g. acme-engineering"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Repository Name</label>
                  <Input
                    value={repoName}
                    onChange={(e) => setRepoName(e.target.value)}
                    placeholder="e.g. core-platform"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-zinc-400" />
                    Personal Access Token (Optional)
                  </label>
                  {hasAccessToken && maskedToken && (
                    <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                      Stored: {maskedToken}
                    </span>
                  )}
                </div>
                <Input
                  type="password"
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  placeholder={hasAccessToken ? "Leave blank to keep existing token" : "ghp_... (enables live PR/Commit API enrichment)"}
                />
                <p className="text-[11px] text-zinc-400">
                  When omitted, Decision Fossil uses deterministic URL parsing and structured offline metadata extraction.
                </p>
              </div>

              <div className="flex items-center justify-between pt-2">
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncEnabled}
                    onChange={(e) => setSyncEnabled(e.target.checked)}
                    className="rounded border-zinc-300 dark:border-zinc-700"
                  />
                  <span>Enable PR &amp; ADR metadata enrichment</span>
                </label>

                <Button type="submit" size="sm" isLoading={isSaving} className="text-xs">
                  Save GitHub Integration
                </Button>
              </div>

              {lastSyncedAt && (
                <p className="text-[10px] font-mono text-zinc-400">
                  Last verified: {new Date(lastSyncedAt).toLocaleString()}
                </p>
              )}
            </form>

            {/* Interactive URL Inspector */}
            <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
              <span className="text-xs font-medium block">Test GitHub URL Context Extraction</span>
              <div className="flex items-center gap-2">
                <Input
                  value={testUrl}
                  onChange={(e) => setTestUrl(e.target.value)}
                  placeholder="https://github.com/org/repo/pull/123"
                  className="text-xs h-8"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handlePreviewTest}
                  isLoading={isPreviewing}
                  className="text-xs h-8 gap-1 shrink-0"
                >
                  <Search className="h-3 w-3" /> Preview
                </Button>
              </div>

              {previewResult && (
                <div className="p-3 rounded bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                      {previewResult.title}
                    </span>
                    <div className="flex items-center gap-1">
                      <Badge variant="outline" size="sm" className="text-[9px] font-mono">
                        {previewResult.kind}
                      </Badge>
                      <Badge variant="neutral" size="sm" className="text-[9px] font-mono">
                        {previewResult.sourceMode}
                      </Badge>
                    </div>
                  </div>
                  <p className="text-[11px] text-zinc-500">{previewResult.summary}</p>
                </div>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
