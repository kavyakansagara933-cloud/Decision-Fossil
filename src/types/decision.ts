import { z } from "zod";

// ─── Enums ──────────────────────────────────────────────────────────────────
export const DecisionStatusSchema = z.enum([
  "DRAFT",
  "PROPOSED",
  "DECIDED",
  "MONITORING",
  "REASSESSING",
  "VALIDATED",
  "REJECTED",
  "SUPERSEDED",
]);
export type DecisionStatus = z.infer<typeof DecisionStatusSchema>;

export const DecisionPrioritySchema = z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
export type DecisionPriority = z.infer<typeof DecisionPrioritySchema>;

export const AssumptionStatusSchema = z.enum([
  "UNTESTED",
  "SUPPORTED",
  "CHALLENGED",
  "INVALIDATED",
  "CONFIRMED",
  "UNVERIFIED",
  "VALID",
  "QUESTIONABLE",
  "INVALID",
  "UNKNOWN",
]);
export type AssumptionStatus = z.infer<typeof AssumptionStatusSchema>;

export const EvidenceStanceSchema = z.enum(["SUPPORTS", "CONTRADICTS", "INCONCLUSIVE"]);
export type EvidenceStance = z.infer<typeof EvidenceStanceSchema>;

export const EvidenceTypeSchema = z.enum([
  "NOTE",
  "URL",
  "DOCUMENT",
  "BENCHMARK",
  "DATASET",
  "EXPERIMENT",
  "DISCUSSION",
  "OTHER",
]);
export type EvidenceType = z.infer<typeof EvidenceTypeSchema>;

export const OutcomeStatusSchema = z.enum([
  "PENDING",
  "ACHIEVED",
  "PARTIALLY_ACHIEVED",
  "FAILED",
  "UNEXPECTED",
]);
export type OutcomeStatus = z.infer<typeof OutcomeStatusSchema>;

export const AlternativeStatusSchema = z.enum([
  "PROPOSED",
  "CONSIDERED",
  "SELECTED",
  "REJECTED",
]);
export type AlternativeStatus = z.infer<typeof AlternativeStatusSchema>;

export const EventTypeSchema = z.enum([
  "CREATED",
  "PROPOSED",
  "DECIDED",
  "VERSION_CREATED",
  "ALTERNATIVE_ADDED",
  "ALTERNATIVE_UPDATED",
  "ALTERNATIVE_REMOVED",
  "ASSUMPTION_ADDED",
  "ASSUMPTION_UPDATED",
  "ASSUMPTION_STATUS_CHANGED",
  "ASSUMPTION_EVIDENCE_LINKED",
  "ASSUMPTION_EVIDENCE_UNLINKED",
  "ASSUMPTION_REMOVED",
  "EVIDENCE_ADDED",
  "EVIDENCE_UPDATED",
  "EVIDENCE_LINKED",
  "EVIDENCE_UNLINKED",
  "OUTCOME_RECORDED",
  "OUTCOME_UPDATED",
  "REASSESSMENT_STARTED",
  "REASSESSMENT_COMPLETED",
  "STATUS_CHANGED",
  "SUPERSEDED",
  "AI_PROPOSALS_APPLIED",
  "RELATIONSHIP_ADDED",
  "RELATIONSHIP_REMOVED",
  "GITHUB_CONTEXT_LINKED",
  "GITHUB_CONTEXT_UNLINKED",
  "CUSTOM",
]);
export type EventType = z.infer<typeof EventTypeSchema>;

export const TimelineCategorySchema = z.enum([
  "ALL",
  "DECISION",
  "ALTERNATIVE",
  "ASSUMPTION",
  "EVIDENCE",
  "OUTCOME",
  "AI",
  "STATUS",
]);
export type TimelineCategory = z.infer<typeof TimelineCategorySchema>;

export const TimelineQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(15),
  order: z.enum(["asc", "desc"]).default("desc"),
  category: TimelineCategorySchema.default("ALL"),
  actorId: z.string().optional(),
  search: z.string().optional(),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional(),
});
export type TimelineQueryInput = z.infer<typeof TimelineQuerySchema>;

// ─── Creation & Mutation Schemas ──────────────────────────────────────────

export const CreateDecisionSchema = z.object({
  workspaceId: z.string().min(1, "Workspace is required"),
  creatorId: z.string().min(1, "Creator is required"),
  title: z.string().min(3, "Title must be at least 3 characters").max(200),
  statement: z.string().min(10, "Decision statement must be at least 10 characters"),
  priority: DecisionPrioritySchema.default("MEDIUM"),
  status: DecisionStatusSchema.default("DRAFT"),
  context: z.string().optional(),
  reasoning: z.string().optional(),
  reviewDate: z.string().datetime().optional().nullable(),
  tags: z.array(z.string()).optional(),
});
export type CreateDecisionInput = z.input<typeof CreateDecisionSchema>;
export type CreateDecisionOutput = z.output<typeof CreateDecisionSchema>;

// Multi-step Decision Creation Wizard schema
export const CreateDecisionWizardSchema = z.object({
  workspaceId: z.string().min(1, "Workspace is required"),
  creatorId: z.string().optional(),
  // Step 1 & 2: Basic info & reasoning
  title: z.string().min(3, "Title must be at least 3 characters").max(200),
  statement: z.string().min(10, "Decision statement must be at least 10 characters"),
  priority: DecisionPrioritySchema.default("MEDIUM"),
  status: DecisionStatusSchema.default("DRAFT"),
  context: z.string().optional(),
  reasoning: z.string().optional(),
  reviewDate: z.string().optional().nullable(),
  tags: z.array(z.string()).optional(),
  // Step 3: Alternatives
  alternatives: z
    .array(
      z.object({
        name: z.string().min(1, "Alternative name is required"),
        description: z.string().optional(),
        pros: z.string().optional(),
        cons: z.string().optional(),
        selectionReason: z.string().optional(),
        status: AlternativeStatusSchema.default("CONSIDERED"),
        chosen: z.boolean().default(false),
      })
    )
    .optional(),
  // Step 4: Assumptions
  assumptions: z
    .array(
      z.object({
        statement: z.string().min(3, "Assumption statement is required"),
        importance: DecisionPrioritySchema.default("MEDIUM"),
        confidence: z.enum(["LOW", "MEDIUM", "HIGH"]).default("MEDIUM"),
        status: AssumptionStatusSchema.default("UNVERIFIED"),
        originalState: z.string().optional(),
        impactNote: z.string().optional(),
        reviewDate: z.string().optional().nullable(),
      })
    )
    .optional(),
  // Step 5: Evidence
  evidence: z
    .array(
      z.object({
        title: z.string().min(2, "Evidence title is required"),
        type: EvidenceTypeSchema.default("NOTE"),
        source: z.string().optional(),
        description: z.string().optional(),
        note: z.string().optional(),
      })
    )
    .optional(),
  // Step 6: Expected Outcome
  outcome: z
    .object({
      expectedOutcome: z.string().min(3, "Expected outcome is required"),
      actualOutcome: z.string().optional(),
      status: OutcomeStatusSchema.default("PENDING"),
      measurement: z.string().optional(),
      notes: z.string().optional(),
    })
    .optional(),
});
export type CreateDecisionWizardInput = z.input<typeof CreateDecisionWizardSchema>;

export const UpdateDecisionSchema = z.object({
  title: z.string().min(3).max(200).optional(),
  statement: z.string().min(10).optional(),
  priority: DecisionPrioritySchema.optional(),
  context: z.string().optional(),
  reasoning: z.string().optional(),
  reviewDate: z.string().datetime().optional().nullable(),
  changeSummary: z.string().min(3, "Change summary is required to preserve history"),
  actorId: z.string().optional(),
});
export type UpdateDecisionInput = z.infer<typeof UpdateDecisionSchema>;

export const UpdateDecisionStatusSchema = z.object({
  status: DecisionStatusSchema,
  reason: z.string().min(3, "Reason for status transition is required"),
  actorId: z.string().optional(),
});
export type UpdateDecisionStatusInput = z.infer<typeof UpdateDecisionStatusSchema>;

export const CreateAlternativeSchema = z.object({
  decisionId: z.string().min(1),
  name: z.string().min(2, "Name is required"),
  description: z.string().optional(),
  pros: z.string().optional(),
  cons: z.string().optional(),
  selectionReason: z.string().optional(),
  status: AlternativeStatusSchema.default("CONSIDERED"),
  chosen: z.boolean().default(false),
});
export type CreateAlternativeInput = z.input<typeof CreateAlternativeSchema>;

export const CreateAssumptionSchema = z.object({
  decisionId: z.string().min(1),
  workspaceId: z.string().optional(),
  statement: z.string().min(5, "Assumption statement is required"),
  explanation: z.string().optional(),
  importance: DecisionPrioritySchema.default("MEDIUM"),
  confidence: z.enum(["LOW", "MEDIUM", "HIGH"]).default("MEDIUM"),
  status: AssumptionStatusSchema.default("UNTESTED"),
  ownerId: z.string().optional().nullable(),
  reviewDate: z.string().datetime().optional().nullable(),
  validationNotes: z.string().optional(),
  source: z.enum(["USER", "AI_EXTRACTED", "IMPORTED"]).default("USER"),
  sourceExcerpt: z.string().optional(),
  originalState: z.string().optional(),
  impactNote: z.string().optional(),
  evidenceIds: z.array(z.string()).optional(),
  evidenceLinks: z
    .array(
      z.object({
        evidenceId: z.string(),
        stance: EvidenceStanceSchema.default("SUPPORTS"),
        note: z.string().optional(),
      })
    )
    .optional(),
});
export type CreateAssumptionInput = z.input<typeof CreateAssumptionSchema>;

export const UpdateAssumptionSchema = z.object({
  statement: z.string().min(5).optional(),
  explanation: z.string().optional(),
  importance: DecisionPrioritySchema.optional(),
  confidence: z.enum(["LOW", "MEDIUM", "HIGH"]).optional(),
  ownerId: z.string().optional().nullable(),
  reviewDate: z.string().datetime().optional().nullable(),
  validationNotes: z.string().optional(),
  actorId: z.string().optional(),
});
export type UpdateAssumptionInput = z.infer<typeof UpdateAssumptionSchema>;

export const ValidateAssumptionSchema = z.object({
  newStatus: AssumptionStatusSchema,
  currentState: z.string().min(3, "Observed state / explanation is required"),
  reason: z.string().min(3, "Validation reason is required"),
  actorId: z.string().optional(),
  evidenceRefs: z.array(z.string()).optional(),
});
export type ValidateAssumptionInput = z.infer<typeof ValidateAssumptionSchema>;

export const LinkEvidenceAssumptionSchema = z.object({
  evidenceId: z.string().min(1, "Evidence ID is required"),
  stance: EvidenceStanceSchema.default("SUPPORTS"),
  note: z.string().optional(),
  actorId: z.string().optional(),
});
export type LinkEvidenceAssumptionInput = z.infer<typeof LinkEvidenceAssumptionSchema>;

export const CreateEvidenceSchema = z.object({
  decisionId: z.string().min(1),
  workspaceId: z.string().optional(),
  title: z.string().min(2, "Evidence title is required"),
  type: EvidenceTypeSchema.default("NOTE"),
  source: z.string().optional(),
  description: z.string().optional(),
  metadata: z.string().optional(),
  note: z.string().optional(),
  assumptionIds: z.array(z.string()).optional(),
});
export type CreateEvidenceInput = z.input<typeof CreateEvidenceSchema>;

export const CreateOutcomeSchema = z.object({
  decisionId: z.string().min(1),
  expectedOutcome: z.string().min(5, "Expected outcome is required"),
  actualOutcome: z.string().optional(),
  status: OutcomeStatusSchema.default("PENDING"),
  measurement: z.string().optional(),
  notes: z.string().optional(),
});
export type CreateOutcomeInput = z.input<typeof CreateOutcomeSchema>;

export const CreateDecisionEventSchema = z.object({
  decisionId: z.string().min(1),
  actorId: z.string().optional(),
  eventType: EventTypeSchema,
  title: z.string().min(2, "Event title is required"),
  detail: z.string().optional(),
  metadata: z.string().optional(),
});
export type CreateDecisionEventInput = z.infer<typeof CreateDecisionEventSchema>;

// ─── Health Scoring Types ──────────────────────────────────────────────────
export const HealthStatusSchema = z.enum(["HEALTHY", "NEEDS_ATTENTION", "AT_RISK", "CRITICAL"]);
export type HealthStatus = z.infer<typeof HealthStatusSchema>;

export const HealthFactorSchema = z.object({
  factor: z.string(),
  deduction: z.number(),
  reason: z.string(),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
});
export type HealthFactor = z.infer<typeof HealthFactorSchema>;

export const HealthMetricsSchema = z.object({
  totalAssumptions: z.number(),
  invalidatedAssumptions: z.number(),
  challengedAssumptions: z.number(),
  overdueAssumptions: z.number(),
  untestedAssumptions: z.number(),
  totalEvidence: z.number(),
  supportingEvidence: z.number(),
  contradictingEvidence: z.number(),
  totalOutcomes: z.number(),
  achievedOutcomes: z.number(),
  failedOutcomes: z.number(),
  pendingOutcomes: z.number(),
});
export type HealthMetrics = z.infer<typeof HealthMetricsSchema>;

export const DecisionHealthResultSchema = z.object({
  decisionId: z.string(),
  score: z.number().min(0).max(100),
  status: HealthStatusSchema,
  summary: z.string(),
  factors: z.array(HealthFactorSchema),
  warnings: z.array(z.string()),
  recommendations: z.array(z.string()),
  metrics: HealthMetricsSchema,
  evaluatedAt: z.string(),
});
export type DecisionHealthResult = z.infer<typeof DecisionHealthResultSchema>;

// ─── Decision Relationships (Knowledge Graph) ─────────────────────────────────
export const RelationshipTypeSchema = z.enum([
  "DEPENDS_ON",
  "SUPERSEDES",
  "CONFLICTS_WITH",
  "SUPPORTS",
  "SHARES_ASSUMPTION",
  "RELATES_TO",
]);
export type RelationshipType = z.infer<typeof RelationshipTypeSchema>;

export const CreateRelationshipSchema = z.object({
  sourceDecisionId: z.string().min(1, "sourceDecisionId is required"),
  targetDecisionId: z.string().min(1, "targetDecisionId is required"),
  type: RelationshipTypeSchema,
  description: z.string().optional(),
});
export type CreateRelationshipInput = z.infer<typeof CreateRelationshipSchema>;

export const GraphNodeSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  priority: z.string(),
  healthScore: z.number().optional(),
  healthStatus: z.string().optional(),
  currentVersion: z.number().optional(),
});
export type GraphNode = z.infer<typeof GraphNodeSchema>;

export const GraphEdgeSchema = z.object({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  type: RelationshipTypeSchema,
  description: z.string().nullable().optional(),
});
export type GraphEdge = z.infer<typeof GraphEdgeSchema>;

export const DecisionGraphSchema = z.object({
  rootId: z.string(),
  nodes: z.array(GraphNodeSchema),
  edges: z.array(GraphEdgeSchema),
  cyclesDetected: z.boolean().default(false),
});
export type DecisionGraph = z.infer<typeof DecisionGraphSchema>;

// ─── Search & Multi-Faceted Query Types ────────────────────────────────────
export const DecisionQuerySchema = z.object({
  search: z.string().optional(),
  status: z.union([DecisionStatusSchema, z.literal("ALL"), z.array(DecisionStatusSchema)]).optional(),
  priority: z.union([DecisionPrioritySchema, z.literal("ALL"), z.array(DecisionPrioritySchema)]).optional(),
  healthStatus: z.union([HealthStatusSchema, z.literal("ALL")]).optional(),
  assumptionStatus: z.union([AssumptionStatusSchema, z.literal("ALL")]).optional(),
  ownerId: z.string().optional(),
  tag: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  hasInvalidAssumptions: z.coerce.boolean().optional(),
  hasFailedOutcomes: z.coerce.boolean().optional(),
  sortBy: z.enum(["updatedAt", "createdAt", "title", "priority", "healthScore"]).default("updatedAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
});
export type DecisionQueryInput = z.infer<typeof DecisionQuerySchema>;

// ─── GitHub Context Integration Types ──────────────────────────────────────
export const GitHubContextKindSchema = z.enum(["PR", "ISSUE", "COMMIT", "ADR_FILE", "REPO"]);
export type GitHubContextKind = z.infer<typeof GitHubContextKindSchema>;

export const UpsertGitHubConfigSchema = z.object({
  repoOwner: z.string().min(1, "Repository owner is required").max(100),
  repoName: z.string().min(1, "Repository name is required").max(100),
  accessToken: z.string().optional(),
  syncEnabled: z.boolean().default(true),
});
export type UpsertGitHubConfigInput = z.infer<typeof UpsertGitHubConfigSchema>;

export const LinkGitHubContextSchema = z.object({
  decisionId: z.string().min(1),
  url: z.string().url("Valid GitHub URL is required"),
  kind: GitHubContextKindSchema.optional(),
  title: z.string().min(2).optional(),
  author: z.string().optional(),
  state: z.string().optional(),
  summary: z.string().optional(),
  alsoAttachAsEvidence: z.boolean().default(true),
});
export type LinkGitHubContextInput = z.input<typeof LinkGitHubContextSchema>;

// ─── Notifications & Guided Reassessment Types ─────────────────────────────
export const NotificationTypeSchema = z.enum([
  "OVERDUE_ASSUMPTION",
  "CHALLENGED_ASSUMPTION",
  "INVALIDATED_ASSUMPTION",
  "HEALTH_DEGRADATION",
  "REVIEW_DUE",
  "REASSESSMENT_COMPLETED",
]);
export type NotificationType = z.infer<typeof NotificationTypeSchema>;

export const NotificationSeveritySchema = z.enum(["INFO", "WARNING", "CRITICAL"]);
export type NotificationSeverity = z.infer<typeof NotificationSeveritySchema>;

export const ReassessmentActionSchema = z.enum([
  "KEEP_AS_IS",
  "AMEND_VERSION",
  "TRIGGER_MONITORING",
  "SUPERSEDE",
  "REJECT",
]);
export type ReassessmentAction = z.infer<typeof ReassessmentActionSchema>;

export const CompleteReassessmentSchema = z.object({
  decisionId: z.string().min(1),
  recommendedAction: ReassessmentActionSchema,
  currentReality: z.string().min(5, "Describe current observed reality"),
  findings: z.string().optional(),
  amendedStatement: z.string().optional(),
  amendedReasoning: z.string().optional(),
  nextReviewDate: z.string().optional(),
  actorId: z.string().optional(),
});
export type CompleteReassessmentInput = z.infer<typeof CompleteReassessmentSchema>;




