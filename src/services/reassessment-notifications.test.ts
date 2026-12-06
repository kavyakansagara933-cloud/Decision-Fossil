import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/db";
import { NotificationService } from "./notification-service";
import { ReassessmentService } from "./reassessment-service";
import { DecisionService } from "./decision-service";
import {
  GET as getNotificationsHandler,
  PATCH as patchNotificationsHandler,
} from "@/app/api/notifications/route";
import {
  GET as getReassessHandler,
  POST as postReassessHandler,
} from "@/app/api/decisions/[id]/reassess/route";

describe("Notifications & Guided Reassessment Workflow (Unit & Integration)", () => {
  let testWorkspaceId: string;
  let testUserId: string;
  let decisionId: string;
  let assumptionId: string;

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: {
        name: "Reassessment Auditor",
        email: `reassess-test-${Date.now()}@decisionfossil.dev`,
      },
    });
    testUserId = user.id;

    const workspace = await prisma.workspace.create({
      data: {
        name: "Reassessment & Alerts Test Workspace",
        slug: `reassess-ws-${Date.now()}`,
        members: {
          create: { userId: user.id, role: "OWNER" },
        },
      },
    });
    testWorkspaceId = workspace.id;

    const pastReview = new Date();
    pastReview.setDate(pastReview.getDate() - 5);

    const decision = await DecisionService.createDecision({
      workspaceId: testWorkspaceId,
      creatorId: testUserId,
      title: "Use Single-Region DynamoDB Global Tables",
      statement: "Run all tenant data on us-east-1 with periodic S3 backups.",
      priority: "CRITICAL",
      status: "DECIDED",
      context: "Early-stage latency budget favored single primary region.",
      reasoning: "Lower operational complexity prior to EU enterprise launch.",
      reviewDate: pastReview.toISOString(),
    });
    decisionId = decision.id;

    const assumpRes = await DecisionService.addAssumption({
      decisionId,
      workspaceId: testWorkspaceId,
      statement: "EU customers will accept data residency in us-east-1.",
      importance: "CRITICAL",
      confidence: "MEDIUM",
      status: "INVALIDATED",
      reviewDate: pastReview.toISOString(),
    });
    assumptionId = assumpRes.assumption.id;
  });

  afterAll(async () => {
    if (testWorkspaceId) {
      await prisma.workspace.delete({ where: { id: testWorkspaceId } });
    }
    if (testUserId) {
      await prisma.user.delete({ where: { id: testUserId } });
    }
  });

  it("scans workspace for invalidated, overdue, and health degradation alerts with deduplication", async () => {
    const firstScan = await NotificationService.syncWorkspaceNotifications(testWorkspaceId);
    expect(firstScan.scannedDecisions).toBe(1);
    expect(firstScan.generatedCount).toBeGreaterThanOrEqual(3); // Review due + Invalid assumption + Overdue assumption + Health

    const list1 = await NotificationService.listNotifications(testWorkspaceId);
    expect(list1.unreadCount).toBe(firstScan.generatedCount);
    expect(list1.notifications.some((n) => n.type === "INVALIDATED_ASSUMPTION")).toBe(true);
    expect(list1.notifications.some((n) => n.type === "OVERDUE_ASSUMPTION")).toBe(true);
    expect(list1.notifications.some((n) => n.type === "REVIEW_DUE")).toBe(true);

    // Re-running scan must deduplicate existing unread notifications
    const secondScan = await NotificationService.syncWorkspaceNotifications(testWorkspaceId);
    expect(secondScan.generatedCount).toBe(0);
  });

  it("marks individual and all workspace notifications as read", async () => {
    const initial = await NotificationService.listNotifications(testWorkspaceId);
    const firstId = initial.notifications[0].id;

    const marked = await NotificationService.markAsRead(firstId, testWorkspaceId);
    expect(marked.isRead).toBe(true);

    const afterOne = await NotificationService.listNotifications(testWorkspaceId);
    expect(afterOne.unreadCount).toBe(initial.unreadCount - 1);

    const markAll = await NotificationService.markAllAsRead(testWorkspaceId);
    expect(markAll.updatedCount).toBe(afterOne.unreadCount);

    const afterAll = await NotificationService.listNotifications(testWorkspaceId, {
      unreadOnly: true,
    });
    expect(afterAll.notifications).toHaveLength(0);
    expect(afterAll.unreadCount).toBe(0);
  });

  it("builds a full baseline-vs-current comparison context for reassessment", async () => {
    const ctx = await ReassessmentService.getReassessmentContext(decisionId);

    expect(ctx.decision.id).toBe(decisionId);
    expect(ctx.baselineVersion?.version).toBe(1);
    expect(ctx.baselineVersion?.statement).toContain("us-east-1");
    expect(ctx.assumptionDrift).toHaveLength(1);
    expect(ctx.assumptionDrift[0].status).toBe("INVALIDATED");
    expect(ctx.assumptionDrift[0].isOverdue).toBe(true);
    expect(ctx.health.score).toBeLessThan(80);
  });

  it("requires amended reasoning or statement when recommendedAction is AMEND_VERSION", async () => {
    await expect(
      ReassessmentService.completeReassessment({
        decisionId,
        recommendedAction: "AMEND_VERSION",
        currentReality: "EU GDPR contracts require Frankfurt residency.",
      })
    ).rejects.toThrow("requires an amended statement or amended reasoning");
  });

  it("executes AMEND_VERSION reassessment, preserving v1 snapshot and creating v2 + audit record", async () => {
    const res = await ReassessmentService.completeReassessment({
      decisionId,
      recommendedAction: "AMEND_VERSION",
      currentReality: "Enterprise EU deals mandate strict GDPR data residency.",
      findings: "Amended storage topology to add eu-central-1 active cluster.",
      amendedStatement: "Use multi-region DynamoDB isolated in us-east-1 and eu-central-1.",
      amendedReasoning: "GDPR compliance mandates physical EU partitioning for European tenants.",
      actorId: testUserId,
    });

    expect(res.newVersion).toBe(2);
    expect(res.newStatus).toBe("DECIDED");
    expect(res.reassessment.previousVersion).toBe(1);
    expect(res.reassessment.newVersion).toBe(2);
    expect(res.reassessment.recommendedAction).toBe("AMEND_VERSION");

    // Verify original v1 snapshot remained immutable
    const full = await DecisionService.getDecisionById(decisionId);
    expect(full?.versions).toHaveLength(2);
    const v1 = full?.versions.find((v) => v.version === 1);
    const v2 = full?.versions.find((v) => v.version === 2);
    expect(v1?.statement).toContain("us-east-1 with periodic S3 backups");
    expect(v2?.statement).toContain("eu-central-1");
  });

  it("executes KEEP_AS_IS reassessment to validate decision", async () => {
    const res = await ReassessmentService.completeReassessment({
      decisionId,
      recommendedAction: "KEEP_AS_IS",
      currentReality: "Verified EU cluster isolation passes external SOC2 audit.",
      findings: "No architectural rework needed.",
      actorId: testUserId,
    });

    expect(res.newStatus).toBe("VALIDATED");
    expect(res.reassessment.recommendedAction).toBe("KEEP_AS_IS");
  });

  it("serves GET/PATCH /api/notifications and GET/POST /api/decisions/[id]/reassess endpoints", async () => {
    const getCtxReq = new Request(`http://localhost:3000/api/decisions/${decisionId}/reassess`);
    const getCtxRes = await getReassessHandler(getCtxReq, {
      params: Promise.resolve({ id: decisionId }),
    });
    const ctxData = await getCtxRes.json();
    expect(getCtxRes.status).toBe(200);
    expect(ctxData.success).toBe(true);
    expect(ctxData.pastReassessments.length).toBeGreaterThanOrEqual(2);

    // Guided POST reassessment via API
    const postReassessReq = new Request(`http://localhost:3000/api/decisions/${decisionId}/reassess`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recommendedAction: "TRIGGER_MONITORING",
        currentReality: "Monitoring active replication lag post EU rollout.",
        findings: "Scheduled 30-day stability check.",
      }),
    });
    const postReassessRes = await postReassessHandler(postReassessReq, {
      params: Promise.resolve({ id: decisionId }),
    });
    const postReassessData = await postReassessRes.json();
    expect(postReassessRes.status).toBe(200);
    expect(postReassessData.newStatus).toBe("MONITORING");

    // Notifications API GET & PATCH
    const notifGetReq = new Request("http://localhost:3000/api/notifications?sync=false");
    const notifGetRes = await getNotificationsHandler(notifGetReq);
    expect(notifGetRes.status).toBe(200);

    const notifPatchReq = new Request("http://localhost:3000/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAll: true }),
    });
    const notifPatchRes = await patchNotificationsHandler(notifPatchReq);
    expect(notifPatchRes.status).toBe(200);

    // Ensure assumption-level reassessment endpoint preserves Part 5 compatibility
    const assumpReq = new Request(`http://localhost:3000/api/decisions/${decisionId}/reassess`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        assumptionId,
        newStatus: "SUPPORTED",
        currentState: "EU tenancy partitioned in eu-central-1",
        reason: "Migration resolved residency violation",
      }),
    });
    const assumpRes = await postReassessHandler(assumpReq, {
      params: Promise.resolve({ id: decisionId }),
    });
    expect(assumpRes.status).toBe(200);
  });
});
