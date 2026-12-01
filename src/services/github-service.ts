import { prisma } from "@/lib/db";
import { TimelineService } from "./timeline-service";
import {
  GitHubContextKind,
  LinkGitHubContextInput,
  UpsertGitHubConfigInput,
} from "@/types/decision";

export interface ParsedGitHubUrl {
  kind: GitHubContextKind;
  repoOwner: string;
  repoName: string;
  externalNumber: number | null;
  sha: string | null;
  filePath: string | null;
  canonicalUrl: string;
}

export interface GitHubContextPreview {
  kind: GitHubContextKind;
  repoOwner: string;
  repoName: string;
  externalNumber: number | null;
  sha: string | null;
  url: string;
  title: string;
  author: string;
  state: string;
  summary: string;
  metadata: Record<string, any>;
  sourceMode: "LIVE_API" | "SYNTHESIZED_OFFLINE";
}

function maskToken(token?: string | null): string | null {
  if (!token) return null;
  if (token.length <= 8) return "••••••••";
  return `${token.slice(0, 4)}••••${token.slice(-4)}`;
}

export class GitHubService {
  /**
   * Parses a GitHub repository, PR, Issue, Commit, or file URL into structured context coordinates.
   */
  static parseGitHubUrl(rawUrl: string): ParsedGitHubUrl {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      throw new Error("Invalid URL format");
    }

    const hostname = parsed.hostname.toLowerCase();
    if (hostname !== "github.com" && hostname !== "www.github.com") {
      throw new Error("Only github.com URLs are supported for GitHub context ingestion");
    }

    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length < 2) {
      throw new Error("GitHub URL must include owner and repository (e.g. github.com/org/repo)");
    }

    const [repoOwner, repoNameRaw, subType, ...rest] = segments;
    const repoName = repoNameRaw.replace(/\.git$/i, "");

    if (!repoOwner || !repoName) {
      throw new Error("Could not extract GitHub owner and repository name");
    }

    const canonicalBase = `https://github.com/${repoOwner}/${repoName}`;

    // PR: /owner/repo/pull/123
    if (subType === "pull" && rest[0] && /^\d+$/.test(rest[0])) {
      const num = parseInt(rest[0], 10);
      return {
        kind: "PR",
        repoOwner,
        repoName,
        externalNumber: num,
        sha: null,
        filePath: null,
        canonicalUrl: `${canonicalBase}/pull/${num}`,
      };
    }

    // Issue: /owner/repo/issues/45
    if (subType === "issues" && rest[0] && /^\d+$/.test(rest[0])) {
      const num = parseInt(rest[0], 10);
      return {
        kind: "ISSUE",
        repoOwner,
        repoName,
        externalNumber: num,
        sha: null,
        filePath: null,
        canonicalUrl: `${canonicalBase}/issues/${num}`,
      };
    }

    // Commit: /owner/repo/commit/<sha>
    if (subType === "commit" && rest[0] && /^[a-fA-F0-9]{7,40}$/.test(rest[0])) {
      const sha = rest[0];
      return {
        kind: "COMMIT",
        repoOwner,
        repoName,
        externalNumber: null,
        sha,
        filePath: null,
        canonicalUrl: `${canonicalBase}/commit/${sha}`,
      };
    }

    // ADR / File: /owner/repo/blob/<branch>/<path...>
    if (subType === "blob" && rest.length >= 2) {
      const [branch, ...pathParts] = rest;
      const filePath = pathParts.join("/");
      return {
        kind: "ADR_FILE",
        repoOwner,
        repoName,
        externalNumber: null,
        sha: branch,
        filePath,
        canonicalUrl: `${canonicalBase}/blob/${branch}/${filePath}`,
      };
    }

    // Fallback: Repository root
    return {
      kind: "REPO",
      repoOwner,
      repoName,
      externalNumber: null,
      sha: null,
      filePath: null,
      canonicalUrl: canonicalBase,
    };
  }

  /**
   * Fetch engineering context metadata from GitHub REST API when a token/live endpoint is available,
   * otherwise construct structured offline metadata deterministically.
   */
  static async fetchGitHubMetadata(
    rawUrl: string,
    options?: {
      token?: string | null;
      fetcher?: typeof fetch;
      useLiveApi?: boolean;
    }
  ): Promise<GitHubContextPreview> {
    const parsed = this.parseGitHubUrl(rawUrl);
    const token = options?.token ?? process.env.GITHUB_TOKEN ?? null;
    const fetcher = options?.fetcher ?? fetch;
    const allowLive = options?.useLiveApi ?? Boolean(token);

    if (allowLive && token && token !== "offline-mock") {
      try {
        const headers: Record<string, string> = {
          Accept: "application/vnd.github+json",
          "User-Agent": "Decision-Fossil-App",
          Authorization: `Bearer ${token}`,
        };

        let apiEndpoint = `https://api.github.com/repos/${parsed.repoOwner}/${parsed.repoName}`;
        if (parsed.kind === "PR" && parsed.externalNumber) {
          apiEndpoint += `/pulls/${parsed.externalNumber}`;
        } else if (parsed.kind === "ISSUE" && parsed.externalNumber) {
          apiEndpoint += `/issues/${parsed.externalNumber}`;
        } else if (parsed.kind === "COMMIT" && parsed.sha) {
          apiEndpoint += `/commits/${parsed.sha}`;
        } else if (parsed.kind === "ADR_FILE" && parsed.filePath) {
          apiEndpoint += `/contents/${parsed.filePath}`;
        }

        const res = await fetcher(apiEndpoint, {
          headers,
          signal: AbortSignal.timeout(4500),
        });

        if (res.ok) {
          const data: any = await res.json();
          if (parsed.kind === "PR" || parsed.kind === "ISSUE") {
            return {
              kind: parsed.kind,
              repoOwner: parsed.repoOwner,
              repoName: parsed.repoName,
              externalNumber: parsed.externalNumber,
              sha: data.merge_commit_sha || null,
              url: parsed.canonicalUrl,
              title: data.title || `${parsed.kind} #${parsed.externalNumber}`,
              author: data.user?.login || "github-user",
              state: data.merged_at ? "MERGED" : (data.state || "OPEN").toUpperCase(),
              summary: (data.body || "").slice(0, 600) || `GitHub ${parsed.kind} #${parsed.externalNumber} discussion`,
              metadata: {
                labels: (data.labels || []).map((l: any) => l.name),
                additions: data.additions,
                deletions: data.deletions,
                changedFiles: data.changed_files,
              },
              sourceMode: "LIVE_API",
            };
          }

          if (parsed.kind === "COMMIT") {
            return {
              kind: "COMMIT",
              repoOwner: parsed.repoOwner,
              repoName: parsed.repoName,
              externalNumber: null,
              sha: parsed.sha,
              url: parsed.canonicalUrl,
              title: (data.commit?.message || "").split("\n")[0] || `Commit ${parsed.sha?.slice(0, 7)}`,
              author: data.commit?.author?.name || data.author?.login || "committer",
              state: "COMMITTED",
              summary: (data.commit?.message || "").slice(0, 600),
              metadata: {
                stats: data.stats,
                filesCount: data.files?.length || 0,
              },
              sourceMode: "LIVE_API",
            };
          }

          return {
            kind: parsed.kind,
            repoOwner: parsed.repoOwner,
            repoName: parsed.repoName,
            externalNumber: null,
            sha: parsed.sha,
            url: parsed.canonicalUrl,
            title: data.name || data.full_name || `${parsed.repoOwner}/${parsed.repoName}`,
            author: parsed.repoOwner,
            state: "ACTIVE",
            summary: data.description || `Linked GitHub ${parsed.kind} artifact`,
            metadata: {
              defaultBranch: data.default_branch,
              stars: data.stargazers_count,
              path: parsed.filePath,
            },
            sourceMode: "LIVE_API",
          };
        }
      } catch {
        // Gracefully degrade to structured offline preview when rate-limited or offline
      }
    }

    // Structured deterministic offline context extraction
    let defaultTitle = `${parsed.repoOwner}/${parsed.repoName}`;
    let defaultState = "ACTIVE";
    let defaultSummary = `Engineering repository context from ${parsed.repoOwner}/${parsed.repoName}.`;

    if (parsed.kind === "PR") {
      defaultTitle = `PR #${parsed.externalNumber} (${parsed.repoOwner}/${parsed.repoName})`;
      defaultState = "OPEN";
      defaultSummary = `Pull request #${parsed.externalNumber} in ${parsed.repoOwner}/${parsed.repoName} capturing implementation trade-offs and review discussion.`;
    } else if (parsed.kind === "ISSUE") {
      defaultTitle = `Issue #${parsed.externalNumber} (${parsed.repoOwner}/${parsed.repoName})`;
      defaultState = "OPEN";
      defaultSummary = `GitHub issue #${parsed.externalNumber} in ${parsed.repoOwner}/${parsed.repoName} documenting constraints, requirements, or regression reports.`;
    } else if (parsed.kind === "COMMIT") {
      const shortSha = parsed.sha?.slice(0, 7) || "unknown";
      defaultTitle = `Commit ${shortSha} (${parsed.repoOwner}/${parsed.repoName})`;
      defaultState = "COMMITTED";
      defaultSummary = `Commit ${shortSha} implementing or modifying architectural decision behavior in ${parsed.repoOwner}/${parsed.repoName}.`;
    } else if (parsed.kind === "ADR_FILE") {
      defaultTitle = parsed.filePath || `Document in ${parsed.repoOwner}/${parsed.repoName}`;
      defaultState = "TRACKED";
      defaultSummary = `Repository documentation artifact (${parsed.filePath}) referenced as primary context.`;
    }

    return {
      kind: parsed.kind,
      repoOwner: parsed.repoOwner,
      repoName: parsed.repoName,
      externalNumber: parsed.externalNumber,
      sha: parsed.sha,
      url: parsed.canonicalUrl,
      title: defaultTitle,
      author: parsed.repoOwner,
      state: defaultState,
      summary: defaultSummary,
      metadata: {
        filePath: parsed.filePath,
        note: "Structured offline extraction (configure GITHUB_TOKEN in workspace settings for live API enrichment)",
      },
      sourceMode: "SYNTHESIZED_OFFLINE",
    };
  }

  /**
   * Formats a GitHub preview into text suitable for AI Reasoning Extraction (/decisions/extract).
   */
  static formatPreviewForAIExtraction(preview: GitHubContextPreview): string {
    const lines = [
      `Source: GitHub ${preview.kind} (${preview.url})`,
      `Repository: ${preview.repoOwner}/${preview.repoName}`,
      `Title: ${preview.title}`,
      `Author: ${preview.author} | State: ${preview.state}`,
      `Summary / Context:`,
      preview.summary,
    ];
    return lines.join("\n");
  }

  /**
   * Preview a GitHub URL using the workspace's stored GitHub token (without exposing the token).
   */
  static async previewUrlForWorkspace(workspaceId: string, url: string) {
    const config = await prisma.gitHubIntegrationConfig.findUnique({
      where: { workspaceId },
      select: { accessToken: true, repoOwner: true, repoName: true },
    });

    const preview = await this.fetchGitHubMetadata(url, {
      token: config?.accessToken,
    });

    const aiDraftText = this.formatPreviewForAIExtraction(preview);

    return {
      preview,
      aiDraftText,
      configuredRepo: config ? `${config.repoOwner}/${config.repoName}` : null,
    };
  }

  /**
   * Retrieve workspace GitHub repository integration config with masked token.
   */
  static async getWorkspaceConfig(workspaceId: string) {
    const config = await prisma.gitHubIntegrationConfig.findUnique({
      where: { workspaceId },
    });

    if (!config) return null;

    return {
      id: config.id,
      workspaceId: config.workspaceId,
      repoOwner: config.repoOwner,
      repoName: config.repoName,
      syncEnabled: config.syncEnabled,
      lastSyncedAt: config.lastSyncedAt,
      hasAccessToken: Boolean(config.accessToken),
      maskedToken: maskToken(config.accessToken),
      createdAt: config.createdAt,
      updatedAt: config.updatedAt,
    };
  }

  /**
   * Create or update workspace GitHub integration config.
   */
  static async upsertWorkspaceConfig(workspaceId: string, input: UpsertGitHubConfigInput) {
    const existing = await prisma.gitHubIntegrationConfig.findUnique({
      where: { workspaceId },
    });

    const tokenToStore =
      input.accessToken !== undefined && input.accessToken.trim() !== ""
        ? input.accessToken.trim()
        : existing?.accessToken ?? null;

    const saved = await prisma.gitHubIntegrationConfig.upsert({
      where: { workspaceId },
      create: {
        workspaceId,
        repoOwner: input.repoOwner.trim(),
        repoName: input.repoName.trim(),
        accessToken: tokenToStore,
        syncEnabled: input.syncEnabled,
        lastSyncedAt: new Date(),
      },
      update: {
        repoOwner: input.repoOwner.trim(),
        repoName: input.repoName.trim(),
        accessToken: tokenToStore,
        syncEnabled: input.syncEnabled,
        lastSyncedAt: new Date(),
      },
    });

    return {
      id: saved.id,
      workspaceId: saved.workspaceId,
      repoOwner: saved.repoOwner,
      repoName: saved.repoName,
      syncEnabled: saved.syncEnabled,
      lastSyncedAt: saved.lastSyncedAt,
      hasAccessToken: Boolean(saved.accessToken),
      maskedToken: maskToken(saved.accessToken),
      updatedAt: saved.updatedAt,
    };
  }

  /**
   * List GitHub context artifacts linked to a decision.
   */
  static async listDecisionLinks(decisionId: string) {
    return await prisma.gitHubContextLink.findMany({
      where: { decisionId },
      orderBy: { linkedAt: "desc" },
    });
  }

  /**
   * Link a GitHub PR, Issue, Commit, or ADR document to a Decision, preserving timeline history
   * and optionally attaching it as formal Evidence.
   */
  static async linkGitHubContext(
    input: LinkGitHubContextInput,
    options?: { actorId?: string; fetcher?: typeof fetch }
  ) {
    const decision = await prisma.decision.findUnique({
      where: { id: input.decisionId },
      select: { id: true, workspaceId: true, title: true },
    });

    if (!decision) {
      throw new Error(`Decision with ID "${input.decisionId}" not found`);
    }

    const wsConfig = await prisma.gitHubIntegrationConfig.findUnique({
      where: { workspaceId: decision.workspaceId },
    });

    const preview = await this.fetchGitHubMetadata(input.url, {
      token: wsConfig?.accessToken,
      fetcher: options?.fetcher,
    });

    const kind = input.kind || preview.kind;
    const title = input.title?.trim() || preview.title;
    const author = input.author?.trim() || preview.author;
    const state = input.state?.trim() || preview.state;
    const summary = input.summary?.trim() || preview.summary;

    return await prisma.$transaction(async (tx) => {
      const existing = await tx.gitHubContextLink.findUnique({
        where: {
          decisionId_url: {
            decisionId: decision.id,
            url: preview.url,
          },
        },
      });

      if (existing) {
        throw new Error(`GitHub artifact "${preview.url}" is already linked to this decision`);
      }

      const link = await tx.gitHubContextLink.create({
        data: {
          decisionId: decision.id,
          workspaceId: decision.workspaceId,
          kind,
          repoOwner: preview.repoOwner,
          repoName: preview.repoName,
          externalNumber: preview.externalNumber,
          sha: preview.sha,
          url: preview.url,
          title,
          author,
          state,
          summary,
          metadata: JSON.stringify(preview.metadata),
        },
      });

      let attachedEvidence = null;
      if (input.alsoAttachAsEvidence !== false) {
        attachedEvidence = await tx.evidence.create({
          data: {
            workspaceId: decision.workspaceId,
            title: `[GitHub ${kind}] ${title}`,
            type: kind === "ADR_FILE" ? "DOCUMENT" : "URL",
            source: preview.url,
            description: summary,
            metadata: JSON.stringify({
              githubLinkId: link.id,
              kind,
              repo: `${preview.repoOwner}/${preview.repoName}`,
            }),
          },
        });

        await tx.decisionEvidence.create({
          data: {
            decisionId: decision.id,
            evidenceId: attachedEvidence.id,
            note: `Imported via GitHub ${kind} integration`,
          },
        });
      }

      await TimelineService.recordEvent({
        decisionId: decision.id,
        actorId: options?.actorId || null,
        eventType: "GITHUB_CONTEXT_LINKED",
        title: `Linked GitHub ${kind}: ${title}`,
        detail: summary,
        metadata: {
          githubLinkId: link.id,
          kind,
          url: preview.url,
          repo: `${preview.repoOwner}/${preview.repoName}`,
          alsoAttachedEvidenceId: attachedEvidence?.id || null,
        },
        tx,
      });

      return { link, evidence: attachedEvidence, sourceMode: preview.sourceMode };
    });
  }

  /**
   * Unlink a GitHub context record and append audit event.
   */
  static async unlinkGitHubContext(linkId: string, decisionId: string, actorId?: string) {
    const existing = await prisma.gitHubContextLink.findUnique({
      where: { id: linkId },
    });

    if (!existing || existing.decisionId !== decisionId) {
      throw new Error(`GitHub context link with ID "${linkId}" not found for decision "${decisionId}"`);
    }

    return await prisma.$transaction(async (tx) => {
      await tx.gitHubContextLink.delete({
        where: { id: linkId },
      });

      await TimelineService.recordEvent({
        decisionId,
        actorId: actorId || null,
        eventType: "GITHUB_CONTEXT_UNLINKED",
        title: `Unlinked GitHub ${existing.kind}: ${existing.title}`,
        detail: existing.url,
        metadata: {
          githubLinkId: linkId,
          url: existing.url,
        },
        tx,
      });

      return existing;
    });
  }
}
