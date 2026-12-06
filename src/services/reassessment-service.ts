import { prisma } from "@/lib/db";
import { HealthService } from "./health-service";
import { TimelineService } from "./timeline-service";
import { NotificationService } from "./notification-service";
import { CompleteReassessmentInput, ReassessmentAction } from "@/types/decision";

const ACTION_TARGET_STATUS: Record<ReassessmentAction, string> = {
  KEEP_AS_IS: "VALIDATED",
  AMEND_VERSION: "DECIDED",
  TRIGGER_MONITORING: "MONITORING",
  SUPERSEDE: "SUPERSEDED",
  REJECT: "REJECTED",
};

export class ReassessmentService {
  /**
   * Gather baseline v1 reasoning, current state, health evaluation, assumption drift,
   * and outcome telemetry for a guided reassessment comparison.
   */
  static async getReassessmentContext(decisionId: string) {
    const decision = await prisma.decision.findUnique({
      where: { id: decisionId },
      include: {
        versions: { orderBy: { version: "asc" } },
        assumptions: {
          include: {
            assumption: {
              include: {
                history: { orderBy: { validatedAt: "desc" } },
              },
            },
          },
        },
        outcomes: { orderBy: { recordedAt: "desc" } },
        reassessments: { orderBy: { createdAt: "desc" } },
      },
    });

    if (!decision) {
      throw new Error(`Decision with ID "${decisionId}" not found`);
    }

    const health = await HealthService.calculateDecisionHealth(decisionId);
    const baselineVersion = decision.versions[0] || null;
    const latestVersion = decision.versions[decision.versions.length - 1] || null;

    const assumptionDrift = decision.assumptions.map((link) => {
      const a = link.assumption;
      return {
        id: a.id,
        statement: a.statement,
        importance: a.importance,
        status: a.status,
        originalState: a.originalState || a.statement,
        currentState: a.currentState || "Not yet updated",
        reviewDate: a.reviewDate,
        isOverdue: Boolean(
          a.reviewDate &&
            new Date(a.reviewDate) < new Date() &&
            !["CONFIRMED", "VALID"].includes(a.status.toUpperCase())
        ),
        validationCount: a.history.length,
      };
    });

    return {
      decision: {
        id: decision.id,
        title: decision.title,
        statement: decision.statement,
        status: decision.status,
        priority: decision.priority,
        currentVersion: decision.currentVersion,
        reviewDate: decision.reviewDate,
        decidedAt: decision.decidedAt,
        createdAt: decision.createdAt,
      },
      baselineVersion,
      latestVersion,
      health,
      assumptionDrift,
      outcomes: decision.outcomes,
      pastReassessments: decision.reassessments,
    };
  }

  /**
   * Complete a formal guided decision reassessment, comparing original vs current reasoning,
   * optionally minting a new immutable version snapshot and logging audit trail entries.
   */
  static async completeReassessment(input: CompleteReassessmentInput) {
    const decision = await prisma.decision.findUnique({
      where: { id: input.decisionId },
      include: {
        versions: { orderBy: { version: "desc" }, take: 1 },
      },
    });

    if (!decision) {
      throw new Error(`Decision with ID "${input.decisionId}" not found`);
    }

    if (
      input.recommendedAction === "AMEND_VERSION" &&
      !input.amendedStatement?.trim() &&
      !input.amendedReasoning?.trim()
    ) {
      throw new Error(
        "AMEND_VERSION requires an amended statement or amended reasoning to preserve historical change"
      );
    }

    const healthBefore = await HealthService.calculateDecisionHealth(decision.id);
    const latestVersion = decision.versions[0];
    const previousStatus = decision.status;
    const targetStatus = ACTION_TARGET_STATUS[input.recommendedAction];
    const nextVersionNumber =
      input.recommendedAction === "AMEND_VERSION"
        ? decision.currentVersion + 1
        : decision.currentVersion;

    const record = await prisma.$transaction(async (tx) => {
      let createdVersion = null;

      if (input.recommendedAction === "AMEND_VERSION") {
        createdVersion = await tx.decisionVersion.create({
          data: {
            decisionId: decision.id,
            version: nextVersionNumber,
            statement: input.amendedStatement?.trim() || decision.statement,
            context: latestVersion?.context || null,
            reasoning: input.amendedReasoning?.trim() || latestVersion?.reasoning || null,
            statusSnapshot: targetStatus,
            changeSummary:
              input.findings?.trim() ||
              `Amended during formal decision reassessment (${input.currentReality.slice(0, 80)})`,
            createdBy: input.actorId || decision.creatorId,
          },
        });
      }

      await tx.decision.update({
        where: { id: decision.id },
        data: {
          status: targetStatus,
          statement:
            input.recommendedAction === "AMEND_VERSION" && input.amendedStatement?.trim()
              ? input.amendedStatement.trim()
              : decision.statement,
          currentVersion: nextVersionNumber,
          reviewDate: input.nextReviewDate ? new Date(input.nextReviewDate) : decision.reviewDate,
          decidedAt:
            targetStatus === "DECIDED" && !decision.decidedAt ? new Date() : decision.decidedAt,
        },
      });

      if (createdVersion) {
        await TimelineService.recordEvent({
          decisionId: decision.id,
          actorId: input.actorId || null,
          eventType: "VERSION_CREATED",
          title: `Amended Decision Snapshot v${nextVersionNumber}`,
          detail: createdVersion.changeSummary || input.currentReality,
          metadata: {
            previousVersion: decision.currentVersion,
            newVersion: nextVersionNumber,
          },
          tx,
        });
      }

      const reassessment = await tx.decisionReassessment.create({
        data: {
          decisionId: decision.id,
          actorId: input.actorId || null,
          previousStatus,
          newStatus: targetStatus,
          previousVersion: decision.currentVersion,
          newVersion:
            input.recommendedAction === "AMEND_VERSION" ? nextVersionNumber : null,
          healthScoreBefore: healthBefore.score,
          healthScoreAfter: healthBefore.score,
          originalReasoning: latestVersion?.reasoning || decision.statement,
          currentReality: input.currentReality.trim(),
          findings: input.findings?.trim() || null,
          recommendedAction: input.recommendedAction,
        },
      });

      await TimelineService.recordEvent({
        decisionId: decision.id,
        actorId: input.actorId || null,
        eventType: "REASSESSMENT_COMPLETED",
        title: `Reassessment completed: ${input.recommendedAction} (${previousStatus} -> ${targetStatus})`,
        detail: input.findings?.trim() || input.currentReality.trim(),
        metadata: {
          reassessmentId: reassessment.id,
          recommendedAction: input.recommendedAction,
          previousStatus,
          newStatus: targetStatus,
          healthScoreBefore: healthBefore.score,
        },
        tx,
      });

      return reassessment;
    });

    const healthAfter = await HealthService.calculateDecisionHealth(decision.id);
    const finalized = await prisma.decisionReassessment.update({
      where: { id: record.id },
      data: { healthScoreAfter: healthAfter.score },
    });

    await NotificationService.createNotification({
      workspaceId: decision.workspaceId,
      decisionId: decision.id,
      type: "REASSESSMENT_COMPLETED",
      severity: "INFO",
      title: `Reassessment Preserved: ${decision.title}`,
      message: `Action "${input.recommendedAction}" transitioned fossil to ${targetStatus} (Health: ${healthAfter.score}/100).`,
    });

    return {
      reassessment: finalized,
      healthBefore,
      healthAfter,
      newStatus: targetStatus,
      newVersion: nextVersionNumber,
    };
  }
}
