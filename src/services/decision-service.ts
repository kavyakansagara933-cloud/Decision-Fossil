import { prisma } from "@/lib/db";
import { AssumptionService } from "./assumption-service";
import { TimelineService } from "./timeline-service";
import { HealthService } from "./health-service";
import {
  CreateDecisionInput,
  UpdateDecisionInput,
  UpdateDecisionStatusInput,
  CreateAlternativeInput,
  CreateAssumptionInput,
  ValidateAssumptionInput,
  CreateEvidenceInput,
  CreateOutcomeInput,
  CreateDecisionEventInput,
  DecisionQueryInput,
} from "@/types/decision";

export class DecisionService {
  /**
   * Create a new decision along with its initial v1 snapshot and audit log entry.
   */
  static async createDecision(data: CreateDecisionInput) {
    return await prisma.$transaction(async (tx) => {
      const decision = await tx.decision.create({
        data: {
          workspaceId: data.workspaceId,
          creatorId: data.creatorId,
          title: data.title,
          statement: data.statement,
          priority: data.priority,
          status: data.status,
          currentVersion: 1,
          reviewDate: data.reviewDate ? new Date(data.reviewDate) : null,
          versions: {
            create: {
              version: 1,
              statement: data.statement,
              context: data.context || null,
              reasoning: data.reasoning || null,
              statusSnapshot: data.status,
              changeSummary: "Initial decision creation",
              createdBy: data.creatorId,
            },
          },
          events: {
            create: {
              actorId: data.creatorId,
              eventType: "CREATED",
              title: `Decision initialized: ${data.title}`,
              detail: data.statement,
            },
          },
        },
        include: {
          versions: true,
          events: true,
          creator: {
            select: { id: true, name: true, email: true },
          },
        },
      });

      return decision;
    });
  }

  /**
   * Update decision statement or rationale with a new immutable version snapshot
   */
  static async updateDecision(decisionId: string, input: UpdateDecisionInput) {
    return await prisma.$transaction(async (tx) => {
      const current = await tx.decision.findUnique({
        where: { id: decisionId },
        include: { versions: { orderBy: { version: "desc" }, take: 1 } },
      });
      if (!current) throw new Error("Decision not found");

      const newVersionNum = current.currentVersion + 1;
      const statement = input.statement ?? current.statement;
      const latestVer = current.versions[0];
      const context = input.context ?? latestVer?.context ?? null;
      const reasoning = input.reasoning ?? latestVer?.reasoning ?? null;

      // Update decision
      const updated = await tx.decision.update({
        where: { id: decisionId },
        data: {
          title: input.title ?? current.title,
          statement: input.statement ?? current.statement,
          priority: input.priority ?? current.priority,
          reviewDate: input.reviewDate !== undefined ? (input.reviewDate ? new Date(input.reviewDate) : null) : current.reviewDate,
          currentVersion: newVersionNum,
        },
      });

      // Create new historical version snapshot
      const version = await tx.decisionVersion.create({
        data: {
          decisionId,
          version: newVersionNum,
          statement,
          context,
          reasoning,
          statusSnapshot: current.status,
          changeSummary: input.changeSummary,
          createdBy: input.actorId || null,
        },
      });

      // Record event
      await tx.decisionEvent.create({
        data: {
          decisionId,
          actorId: input.actorId || null,
          eventType: "VERSION_CREATED",
          title: `Version ${newVersionNum} created`,
          detail: input.changeSummary,
        },
      });

      return { updated, version };
    });
  }

  /**
   * List decisions for a workspace with multi-faceted search, filter, and defensibility scores
   */
  static async listDecisions(
    workspaceId: string,
    options?: Partial<DecisionQueryInput> & { status?: any; search?: string }
  ) {
    const where: any = { workspaceId, archivedAt: null };

    // Search filter across title, statement, versions context/reasoning, and assumptions statement
    if (options?.search && options.search.trim()) {
      const q = options.search.trim();
      where.OR = [
        { title: { contains: q } },
        { statement: { contains: q } },
        {
          versions: {
            some: {
              OR: [
                { context: { contains: q } },
                { reasoning: { contains: q } },
                { statement: { contains: q } },
              ],
            },
          },
        },
        {
          assumptions: {
            some: {
              assumption: {
                statement: { contains: q },
              },
            },
          },
        },
      ];
    }

    // Status filter
    if (options?.status && options.status !== "ALL") {
      if (Array.isArray(options.status)) {
        where.status = { in: options.status };
      } else {
        where.status = options.status;
      }
    }

    // Priority filter
    if (options?.priority && options.priority !== "ALL") {
      if (Array.isArray(options.priority)) {
        where.priority = { in: options.priority };
      } else {
        where.priority = options.priority;
      }
    }

    // Owner filter
    if (options?.ownerId) {
      where.creatorId = options.ownerId;
    }

    // Tag filter
    if (options?.tag) {
      where.tags = { some: { tag: { name: options.tag } } };
    }

    // Assumption status filter
    if (options?.assumptionStatus && options.assumptionStatus !== "ALL") {
      where.assumptions = {
        some: { assumption: { status: options.assumptionStatus } },
      };
    }

    // Invalid assumptions filter
    if (options?.hasInvalidAssumptions) {
      where.assumptions = {
        some: { assumption: { status: { in: ["INVALID", "INVALIDATED"] } } },
      };
    }

    // Failed outcomes filter
    if (options?.hasFailedOutcomes) {
      where.outcomes = { some: { status: "FAILED" } };
    }

    // Date range filters (createdAt / updatedAt)
    if (options?.startDate || options?.endDate) {
      where.createdAt = {};
      if (options.startDate) {
        const start = new Date(options.startDate);
        if (!isNaN(start.getTime())) where.createdAt.gte = start;
      }
      if (options.endDate) {
        const end = new Date(options.endDate);
        if (!isNaN(end.getTime())) {
          // Include entire end day when YYYY-MM-DD is provided
          if (options.endDate.length <= 10) end.setUTCHours(23, 59, 59, 999);
          where.createdAt.lte = end;
        }
      }
    }

    const page = Math.max(1, options?.page || 1);
    const pageSize = Math.max(1, Math.min(100, options?.pageSize || 20));
    const skip = (page - 1) * pageSize;

    const needsPostCompute =
      (options?.healthStatus && options.healthStatus !== "ALL") ||
      options?.sortBy === "healthScore";

    // Sorting
    let orderBy: any = { updatedAt: "desc" };
    if (options?.sortBy && options.sortBy !== "healthScore") {
      orderBy = { [options.sortBy]: options.sortOrder || "desc" };
    }

    const [dbTotal, rawDecisions] = await Promise.all([
      prisma.decision.count({ where }),
      prisma.decision.findMany({
        where,
        orderBy,
        ...(needsPostCompute ? {} : { skip, take: pageSize }),
        include: {
          creator: { select: { id: true, name: true, email: true } },
          versions: { orderBy: { version: "desc" }, take: 1 },
          alternatives: true,
          assumptions: { include: { assumption: true } },
          evidence: { include: { evidence: true } },
          outcomes: true,
          tags: { include: { tag: true } },
          sourceRelationships: true,
        },
      }),
    ]);

    // Attach health scores
    let decisions = await Promise.all(
      rawDecisions.map(async (d: any) => {
        try {
          const health = await HealthService.calculateDecisionHealth(d.id);
          return {
            ...d,
            healthScore: health.score,
            healthStatus: health.status,
            healthWarningsCount: health.warnings.length,
          };
        } catch {
          return {
            ...d,
            healthScore: 100,
            healthStatus: "HEALTHY",
            healthWarningsCount: 0,
          };
        }
      })
    );

    // If healthStatus filter was specified, filter post-evaluation
    if (options?.healthStatus && options.healthStatus !== "ALL") {
      decisions = decisions.filter((d) => d.healthStatus === options.healthStatus);
    }

    // If sorting by healthScore
    if (options?.sortBy === "healthScore") {
      const order = options.sortOrder || "desc";
      decisions.sort((a, b) =>
        order === "desc" ? b.healthScore - a.healthScore : a.healthScore - b.healthScore
      );
    }

    const total = needsPostCompute ? decisions.length : dbTotal;
    if (needsPostCompute) {
      decisions = decisions.slice(skip, skip + pageSize);
    }

    const totalPages = Math.ceil(total / pageSize) || 1;

    const result: any = decisions;
    result.decisions = decisions;
    result.pagination = {
      page,
      pageSize,
      total,
      totalPages,
      hasMore: page < totalPages,
      hasPrevious: page > 1,
    };

    return result;
  }

  /**
   * Get single decision with complete relational fossil graph
   */
  static async getDecisionById(id: string) {
    return await prisma.decision.findUnique({
      where: { id },
      include: {
        creator: {
          select: { id: true, name: true, email: true },
        },
        workspace: true,
        versions: {
          orderBy: { version: "desc" },
        },
        alternatives: {
          orderBy: { createdAt: "asc" },
        },
        assumptions: {
          include: {
            assumption: {
              include: {
                owner: {
                  select: { id: true, name: true, email: true },
                },
                evidenceLinks: {
                  include: {
                    evidence: true,
                  },
                },
                history: {
                  orderBy: { validatedAt: "desc" },
                  include: {
                    actor: {
                      select: { id: true, name: true, email: true },
                    },
                  },
                },
              },
            },
          },
        },
        evidence: {
          include: {
            evidence: {
              include: {
                assumptionLinks: {
                  include: {
                    assumption: true,
                  },
                },
              },
            },
          },
        },
        outcomes: {
          orderBy: { recordedAt: "desc" },
        },
        events: {
          orderBy: { occurredAt: "desc" },
          include: {
            actor: {
              select: { id: true, name: true, email: true },
            },
          },
        },
        comments: {
          orderBy: { createdAt: "asc" },
          include: {
            author: {
              select: { id: true, name: true, email: true },
            },
          },
        },
        tags: {
          include: {
            tag: true,
          },
        },
        githubLinks: {
          orderBy: { linkedAt: "desc" },
        },
      },
    });
  }

  /**
   * Transition Decision Lifecycle Status (Preserving Audit Event History)
   */
  static async transitionStatus(decisionId: string, input: UpdateDecisionStatusInput) {
    return await prisma.$transaction(async (tx) => {
      const decision = await tx.decision.findUnique({
        where: { id: decisionId },
      });
      if (!decision) throw new Error("Decision not found");

      const previousStatus = decision.status;
      const updated = await tx.decision.update({
        where: { id: decisionId },
        data: {
          status: input.status,
          decidedAt: input.status === "DECIDED" && !decision.decidedAt ? new Date() : decision.decidedAt,
        },
      });

      await tx.decisionEvent.create({
        data: {
          decisionId,
          actorId: input.actorId || null,
          eventType: "STATUS_CHANGED",
          title: `Status changed from ${previousStatus} to ${input.status}`,
          detail: input.reason,
          metadata: JSON.stringify({ previousStatus, newStatus: input.status }),
        },
      });

      return updated;
    });
  }

  /**
   * Create an Alternative consideration
   */
  static async addAlternative(input: CreateAlternativeInput) {
    return await prisma.$transaction(async (tx) => {
      const alternative = await tx.alternative.create({
        data: {
          decisionId: input.decisionId,
          name: input.name,
          description: input.description,
          pros: input.pros,
          cons: input.cons,
          selectionReason: input.selectionReason,
          status: input.status,
          chosen: input.chosen,
        },
      });

      await tx.decisionEvent.create({
        data: {
          decisionId: input.decisionId,
          eventType: "ALTERNATIVE_ADDED",
          title: `Alternative recorded: ${input.name}`,
          detail: input.selectionReason || input.description || null,
        },
      });

      return alternative;
    });
  }

  /**
   * Add Assumption with linkage and optional evidence connections
   */
  static async addAssumption(input: CreateAssumptionInput) {
    const { assumption, decisionLink } = await AssumptionService.createAssumption(input);
    return { assumption, link: decisionLink };
  }

  /**
   * Reassess / Validate an Assumption without overwriting original historical state
   */
  static async validateAssumption(
    assumptionId: string,
    decisionId: string,
    input: ValidateAssumptionInput
  ) {
    return await AssumptionService.validateAssumption(assumptionId, decisionId, input);
  }

  /**
   * Record Evidence and optionally link to supported assumptions
   */
  static async addEvidence(input: CreateEvidenceInput) {
    return await prisma.$transaction(async (tx) => {
      const evidence = await tx.evidence.create({
        data: {
          workspaceId: input.workspaceId,
          title: input.title,
          type: input.type,
          source: input.source,
          description: input.description,
          metadata: input.metadata,
        },
      });

      const link = await tx.decisionEvidence.create({
        data: {
          decisionId: input.decisionId,
          evidenceId: evidence.id,
          note: input.note,
        },
      });

      // Connect to assumptions if specified
      if (input.assumptionIds && input.assumptionIds.length > 0) {
        for (const assumptionId of input.assumptionIds) {
          await tx.evidenceAssumption.create({
            data: {
              evidenceId: evidence.id,
              assumptionId,
            },
          });
        }
      }

      await tx.decisionEvent.create({
        data: {
          decisionId: input.decisionId,
          eventType: "EVIDENCE_ADDED",
          title: `Evidence attached: ${input.title} (${input.type})`,
          detail: input.note || input.description || null,
        },
      });

      return { evidence, link };
    });
  }

  /**
   * Record Outcome
   */
  static async addOutcome(input: CreateOutcomeInput) {
    return await prisma.$transaction(async (tx) => {
      const outcome = await tx.outcome.create({
        data: {
          decisionId: input.decisionId,
          expectedOutcome: input.expectedOutcome,
          actualOutcome: input.actualOutcome,
          status: input.status,
          measurement: input.measurement,
          notes: input.notes,
        },
      });

      await tx.decisionEvent.create({
        data: {
          decisionId: input.decisionId,
          eventType: "OUTCOME_RECORDED",
          title: `Outcome tracked: ${input.status}`,
          detail: input.actualOutcome || input.expectedOutcome,
        },
      });

      return outcome;
    });
  }

  /**
   * Append custom decision event to timeline with deduplication
   */
  static async createDecisionEvent(input: CreateDecisionEventInput) {
    return await TimelineService.recordEvent({
      decisionId: input.decisionId,
      actorId: input.actorId || null,
      eventType: input.eventType as any,
      title: input.title,
      detail: input.detail,
      metadata: input.metadata,
    });
  }

  /**
   * Retrieve timeline events for a decision
   */
  static async getDecisionTimeline(decisionId: string) {
    return await prisma.decisionEvent.findMany({
      where: { decisionId },
      orderBy: { occurredAt: "desc" },
      include: {
        actor: {
          select: { id: true, name: true, email: true },
        },
      },
    });
  }
}
