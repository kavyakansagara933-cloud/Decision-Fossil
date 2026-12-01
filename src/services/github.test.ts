import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/db";
import { GitHubService } from "./github-service";
import { DecisionService } from "./decision-service";
import { TimelineService } from "./timeline-service";
import {
  GET as getDecisionGitHubHandler,
  POST as postDecisionGitHubHandler,
} from "@/app/api/decisions/[id]/github/route";
import { DELETE as deleteDecisionGitHubHandler } from "@/app/api/decisions/[id]/github/[linkId]/route";
import {
  GET as getIntegrationConfigHandler,
  POST as postIntegrationConfigHandler,
} from "@/app/api/integrations/github/route";

describe("GitHub Context Integration Service & API (Unit & Integration)", () => {
  let testWorkspaceId: string;
  let testUserId: string;
  let testDecisionId: string;

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: {
        name: "GitHub Integration Architect",
        email: `github-test-${Date.now()}@decisionfossil.dev`,
      },
    });
    testUserId = user.id;

    const workspace = await prisma.workspace.create({
      data: {
        name: "GitHub Integration Test Workspace",
        slug: `gh-ws-${Date.now()}`,
        members: {
          create: {
            userId: user.id,
            role: "OWNER",
          },
        },
      },
    });
    testWorkspaceId = workspace.id;

    const decision = await DecisionService.createDecision({
      workspaceId: testWorkspaceId,
      creatorId: testUserId,
      title: "Adopt Connection Pooling via PgBouncer",
      statement: "Route serverless queries through PgBouncer transaction pool.",
      priority: "HIGH",
      status: "DECIDED",
    });
    testDecisionId = decision.id;
  });

  afterAll(async () => {
    if (testWorkspaceId) {
      await prisma.workspace.delete({ where: { id: testWorkspaceId } });
    }
    if (testUserId) {
      await prisma.user.delete({ where: { id: testUserId } });
    }
  });

  it("parses PR, Issue, Commit, ADR file, and Repo GitHub URLs accurately", () => {
    const pr = GitHubService.parseGitHubUrl("https://github.com/acme/backend/pull/412");
    expect(pr.kind).toBe("PR");
    expect(pr.repoOwner).toBe("acme");
    expect(pr.repoName).toBe("backend");
    expect(pr.externalNumber).toBe(412);

    const issue = GitHubService.parseGitHubUrl("https://github.com/acme/backend/issues/89");
    expect(issue.kind).toBe("ISSUE");
    expect(issue.externalNumber).toBe(89);

    const commit = GitHubService.parseGitHubUrl(
      "https://github.com/acme/backend/commit/a1b2c3d4e5f67890"
    );
    expect(commit.kind).toBe("COMMIT");
    expect(commit.sha).toBe("a1b2c3d4e5f67890");

    const adr = GitHubService.parseGitHubUrl(
      "https://github.com/acme/backend/blob/main/docs/adr/0004-pgbouncer.md"
    );
    expect(adr.kind).toBe("ADR_FILE");
    expect(adr.filePath).toBe("docs/adr/0004-pgbouncer.md");

    const repo = GitHubService.parseGitHubUrl("https://github.com/acme/backend.git");
    expect(repo.kind).toBe("REPO");
    expect(repo.repoName).toBe("backend");
  });

  it("rejects non-GitHub URLs to prevent arbitrary host SSRF", () => {
    expect(() => GitHubService.parseGitHubUrl("https://internal.corp/secret")).toThrow(
      "Only github.com URLs are supported"
    );
    expect(() => GitHubService.parseGitHubUrl("not-a-url")).toThrow("Invalid URL format");
  });

  it("enriches PR metadata from GitHub REST API via mocked fetcher and formats AI draft", async () => {
    const mockFetcher: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          title: "feat(db): enable PgBouncer transaction mode",
          body: "Reduces Postgres connection memory spikes under lambda burst traffic.",
          state: "closed",
          merged_at: "2026-10-15T10:00:00Z",
          user: { login: "alice-infra" },
          labels: [{ name: "architecture" }, { name: "database" }],
          additions: 142,
          deletions: 28,
          changed_files: 6,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    const preview = await GitHubService.fetchGitHubMetadata(
      "https://github.com/acme/backend/pull/412",
      {
        token: "ghp_test_token_1234567890",
        fetcher: mockFetcher,
        useLiveApi: true,
      }
    );

    expect(preview.sourceMode).toBe("LIVE_API");
    expect(preview.title).toBe("feat(db): enable PgBouncer transaction mode");
    expect(preview.author).toBe("alice-infra");
    expect(preview.state).toBe("MERGED");
    expect(preview.metadata.changedFiles).toBe(6);

    const draftText = GitHubService.formatPreviewForAIExtraction(preview);
    expect(draftText).toContain("Source: GitHub PR");
    expect(draftText).toContain("feat(db): enable PgBouncer transaction mode");
  });

  it("synthesizes structured offline metadata cleanly without an API token", async () => {
    const preview = await GitHubService.fetchGitHubMetadata(
      "https://github.com/acme/backend/commit/deadbeef1234",
      {
        token: null,
        useLiveApi: false,
      }
    );

    expect(preview.sourceMode).toBe("SYNTHESIZED_OFFLINE");
    expect(preview.kind).toBe("COMMIT");
    expect(preview.title).toContain("Commit deadbee");
    expect(preview.state).toBe("COMMITTED");
  });

  it("stores workspace GitHub config while strictly masking accessToken on read", async () => {
    const saved = await GitHubService.upsertWorkspaceConfig(testWorkspaceId, {
      repoOwner: "acme-cloud",
      repoName: "platform-core",
      accessToken: "ghp_superSecretTokenValue9876",
      syncEnabled: true,
    });

    expect(saved.repoOwner).toBe("acme-cloud");
    expect(saved.repoName).toBe("platform-core");
    expect(saved.hasAccessToken).toBe(true);
    expect(saved.maskedToken).toBe("ghp_••••9876");
    expect((saved as any).accessToken).toBeUndefined();

    const fetched = await GitHubService.getWorkspaceConfig(testWorkspaceId);
    expect(fetched?.maskedToken).toBe("ghp_••••9876");
    expect((fetched as any)?.accessToken).toBeUndefined();
  });

  it("links and unlinks GitHub context to a decision, creating evidence and timeline audit entries", async () => {
    const mockFetcher: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          title: "Benchmark PgBouncer vs RDS Proxy",
          body: "PgBouncer added <0.8ms overhead compared to 4ms for RDS Proxy.",
          state: "open",
          user: { login: "bob-sre" },
        }),
        { status: 200 }
      );

    const linked = await GitHubService.linkGitHubContext(
      {
        decisionId: testDecisionId,
        url: "https://github.com/acme-cloud/platform-core/issues/104",
        alsoAttachAsEvidence: true,
      },
      { actorId: testUserId, fetcher: mockFetcher }
    );

    expect(linked.link.kind).toBe("ISSUE");
    expect(linked.link.title).toBe("Benchmark PgBouncer vs RDS Proxy");
    expect(linked.evidence).not.toBeNull();
    expect(linked.evidence?.title).toContain("[GitHub ISSUE]");

    // Duplicate check
    await expect(
      GitHubService.linkGitHubContext({
        decisionId: testDecisionId,
        url: "https://github.com/acme-cloud/platform-core/issues/104",
      })
    ).rejects.toThrow("already linked");

    // Verify timeline event & categorization under EVIDENCE
    const timeline = await TimelineService.getTimelineEvents({
      decisionId: testDecisionId,
      category: "EVIDENCE",
    });
    expect(timeline.events.some((e: any) => e.eventType === "GITHUB_CONTEXT_LINKED")).toBe(true);

    // Unlink
    await GitHubService.unlinkGitHubContext(linked.link.id, testDecisionId, testUserId);
    const remaining = await GitHubService.listDecisionLinks(testDecisionId);
    expect(remaining).toHaveLength(0);
  });

  it("serves GET/POST/DELETE GitHub context and integration config API handlers", async () => {
    // 1. Decision link POST
    const postReq = new Request(`http://localhost:3000/api/decisions/${testDecisionId}/github`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://github.com/acme-cloud/platform-core/pull/77",
        title: "Implement connection pool metrics",
        summary: "Adds Prometheus pool saturation gauges.",
      }),
    });
    const postRes = await postDecisionGitHubHandler(postReq, {
      params: Promise.resolve({ id: testDecisionId }),
    });
    const postData = await postRes.json();
    expect(postRes.status).toBe(201);
    expect(postData.success).toBe(true);
    const linkId = postData.link.id;

    // 2. Decision links GET
    const getReq = new Request(`http://localhost:3000/api/decisions/${testDecisionId}/github`);
    const getRes = await getDecisionGitHubHandler(getReq, {
      params: Promise.resolve({ id: testDecisionId }),
    });
    const getData = await getRes.json();
    expect(getRes.status).toBe(200);
    expect(getData.links.length).toBeGreaterThanOrEqual(1);

    // 3. Invalid URL returns 400
    const badReq = new Request(`http://localhost:3000/api/decisions/${testDecisionId}/github`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://evil.example.com/hook" }),
    });
    const badRes = await postDecisionGitHubHandler(badReq, {
      params: Promise.resolve({ id: testDecisionId }),
    });
    expect(badRes.status).toBe(400);

    // 4. Delete link
    const delReq = new Request(
      `http://localhost:3000/api/decisions/${testDecisionId}/github/${linkId}`,
      { method: "DELETE" }
    );
    const delRes = await deleteDecisionGitHubHandler(delReq, {
      params: Promise.resolve({ id: testDecisionId, linkId }),
    });
    expect(delRes.status).toBe(200);

    // 5. Integration config GET & PREVIEW
    const intGetRes = await getIntegrationConfigHandler();
    expect(intGetRes.status).toBe(200);

    const previewReq = new Request("http://localhost:3000/api/integrations/github", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "PREVIEW",
        url: "https://github.com/acme-cloud/platform-core/blob/main/docs/adr/001.md",
      }),
    });
    const previewRes = await postIntegrationConfigHandler(previewReq);
    const previewData = await previewRes.json();
    expect(previewRes.status).toBe(200);
    expect(previewData.preview.kind).toBe("ADR_FILE");
    expect(previewData.aiDraftText).toContain("docs/adr/001.md");
  });
});
