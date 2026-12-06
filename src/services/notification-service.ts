import { prisma } from "@/lib/db";
import { HealthService } from "./health-service";
import { NotificationSeverity, NotificationType } from "@/types/decision";

export interface CreateNotificationInput {
  workspaceId: string;
  decisionId?: string | null;
  type: NotificationType;
  severity: NotificationSeverity;
  title: string;
  message: string;
  dedupeKey?: string;
}

export class NotificationService {
  /**
   * Create a notification if an active unread notification with the same dedupeKey doesn't already exist.
   */
  static async createNotification(input: CreateNotificationInput) {
    if (input.dedupeKey) {
      const existing = await prisma.notification.findFirst({
        where: {
          workspaceId: input.workspaceId,
          dedupeKey: input.dedupeKey,
          isRead: false,
        },
      });
      if (existing) {
        return { notification: existing, created: false };
      }
    }

    const notification = await prisma.notification.create({
      data: {
        workspaceId: input.workspaceId,
        decisionId: input.decisionId || null,
        type: input.type,
        severity: input.severity,
        title: input.title,
        message: input.message,
        dedupeKey: input.dedupeKey || null,
      },
    });

    return { notification, created: true };
  }

  /**
   * Scan active decisions and assumptions in a workspace to generate health/drift/overdue alerts.
   */
  static async syncWorkspaceNotifications(workspaceId: string) {
    const now = new Date();
    const createdAlerts: any[] = [];

    const decisions = await prisma.decision.findMany({
      where: {
        workspaceId,
        archivedAt: null,
        status: { notIn: ["REJECTED", "SUPERSEDED"] },
      },
      include: {
        assumptions: {
          include: {
            assumption: true,
          },
        },
      },
    });

    for (const decision of decisions) {
      // 1. Check decision-level review date
      if (
        decision.reviewDate &&
        new Date(decision.reviewDate) <= now &&
        decision.status !== "REASSESSING"
      ) {
        const res = await this.createNotification({
          workspaceId,
          decisionId: decision.id,
          type: "REVIEW_DUE",
          severity: "WARNING",
          title: `Review Deadline Reached: ${decision.title}`,
          message: `Scheduled reassessment date (${new Date(decision.reviewDate).toLocaleDateString()}) has arrived.`,
          dedupeKey: `decision-review:${decision.id}:${new Date(decision.reviewDate).toISOString().slice(0, 10)}`,
        });
        if (res.created) createdAlerts.push(res.notification);
      }

      // 2. Check assumptions for invalidation, challenge, or overdue validation
      for (const link of decision.assumptions) {
        const a = link.assumption;
        const status = a.status.toUpperCase();

        if (status === "INVALIDATED" || status === "INVALID") {
          const res = await this.createNotification({
            workspaceId,
            decisionId: decision.id,
            type: "INVALIDATED_ASSUMPTION",
            severity: "CRITICAL",
            title: `Invalidated Assumption in "${decision.title}"`,
            message: `Core premise falsified: "${a.statement}". Immediate reassessment recommended.`,
            dedupeKey: `invalid-assumption:${decision.id}:${a.id}`,
          });
          if (res.created) createdAlerts.push(res.notification);
        } else if (status === "CHALLENGED" || status === "QUESTIONABLE") {
          const res = await this.createNotification({
            workspaceId,
            decisionId: decision.id,
            type: "CHALLENGED_ASSUMPTION",
            severity: "WARNING",
            title: `Challenged Assumption in "${decision.title}"`,
            message: `Empirical friction reported on: "${a.statement}".`,
            dedupeKey: `challenged-assumption:${decision.id}:${a.id}`,
          });
          if (res.created) createdAlerts.push(res.notification);
        }

        if (
          a.reviewDate &&
          new Date(a.reviewDate) < now &&
          status !== "CONFIRMED" &&
          status !== "VALID"
        ) {
          const res = await this.createNotification({
            workspaceId,
            decisionId: decision.id,
            type: "OVERDUE_ASSUMPTION",
            severity: a.importance === "CRITICAL" ? "CRITICAL" : "WARNING",
            title: `Overdue Assumption Validation`,
            message: `"${a.statement}" in "${decision.title}" passed review deadline (${new Date(a.reviewDate).toLocaleDateString()}).`,
            dedupeKey: `overdue-assumption:${decision.id}:${a.id}`,
          });
          if (res.created) createdAlerts.push(res.notification);
        }
      }

      // 3. Check decision health score degradation
      try {
        const health = await HealthService.calculateDecisionHealth(decision.id);
        if (health.status === "CRITICAL" || health.status === "AT_RISK") {
          const res = await this.createNotification({
            workspaceId,
            decisionId: decision.id,
            type: "HEALTH_DEGRADATION",
            severity: health.status === "CRITICAL" ? "CRITICAL" : "WARNING",
            title: `Health ${health.status}: ${decision.title} (${health.score}/100)`,
            message: health.summary,
            dedupeKey: `health:${decision.id}:${health.status}`,
          });
          if (res.created) createdAlerts.push(res.notification);
        }
      } catch {
        // Ignore transient evaluation errors
      }
    }

    return {
      scannedDecisions: decisions.length,
      generatedCount: createdAlerts.length,
      generated: createdAlerts,
    };
  }

  /**
   * List workspace notifications ordered newest-first with unread counter.
   */
  static async listNotifications(
    workspaceId: string,
    options?: { unreadOnly?: boolean; limit?: number }
  ) {
    const where: any = { workspaceId };
    if (options?.unreadOnly) {
      where.isRead = false;
    }

    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: options?.limit || 30,
        include: {
          decision: {
            select: { id: true, title: true, status: true },
          },
        },
      }),
      prisma.notification.count({
        where: { workspaceId, isRead: false },
      }),
    ]);

    return { notifications, unreadCount };
  }

  /**
   * Mark a single notification as read.
   */
  static async markAsRead(notificationId: string, workspaceId: string) {
    const existing = await prisma.notification.findFirst({
      where: { id: notificationId, workspaceId },
    });
    if (!existing) {
      throw new Error(`Notification with ID "${notificationId}" not found`);
    }

    return await prisma.notification.update({
      where: { id: notificationId },
      data: {
        isRead: true,
        readAt: existing.readAt || new Date(),
      },
    });
  }

  /**
   * Mark all unread notifications in a workspace as read.
   */
  static async markAllAsRead(workspaceId: string) {
    const result = await prisma.notification.updateMany({
      where: { workspaceId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { updatedCount: result.count };
  }
}
