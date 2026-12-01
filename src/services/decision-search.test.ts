import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/db";
import { DecisionService } from "./decision-service";
import { GET as getDecisionsHandler } from "@/app/api/decisions/route";

describe("Decision Search & Multi-Faceted Filtering (Unit & Integration)", () => {
  let testWorkspaceId: string;
  let testUserId: string;
  let dec1Id: string;
  let dec2Id: string;
  let dec3Id: string;

  beforeAll(async () => {
    // 1. Setup user & workspace
    const user = await prisma.user.create({
      data: {
        name: "Search Testing Engineer",
        email: `search-test-${Date.now()}@decisionfossil.dev`,
      },
    });
    testUserId = user.id;

    const workspace = await prisma.workspace.create({
      data: {
        name: "Search Testing Workspace",
        slug: `search-ws-${Date.now()}`,
        members: {
          create: {
            userId: user.id,
            role: "OWNER",
          },
        },
      },
    });
    testWorkspaceId = workspace.id;

    // 2. Decision 1: High priority, DECIDED, ClickHouse
    const d1 = await DecisionService.createDecision({
      workspaceId: testWorkspaceId,
      creatorId: testUserId,
      title: "Query Analytics Storage Engine",
      statement: "Deploy ClickHouse columnar engine for aggregations.",
      priority: "CRITICAL",
      status: "DECIDED",
      context: "Vectorized processing required for billion row OLAP.",
      reasoning: "Sub-second query responses over raw telemetry events.",
    });
    dec1Id = d1.id;

    // 3. Decision 2: Medium priority, PROPOSED, Redis caching
    const d2 = await DecisionService.createDecision({
      workspaceId: testWorkspaceId,
      creatorId: testUserId,
      title: "Distributed Cache Layer",
      statement: "Deploy Redis cluster with replication.",
      priority: "MEDIUM",
      status: "PROPOSED",
      context: "Database read latency exceeding 45ms.",
      reasoning: "In-memory caching of warm tenant sessions.",
    });
    dec2Id = d2.id;

    // Add invalidated assumption to Decision 2
    await DecisionService.addAssumption({
      decisionId: dec2Id,
      statement: "Redis cluster memory usage remains under 16GB at peak load.",
      importance: "CRITICAL",
      status: "INVALIDATED",
    });

    // 4. Decision 3: Low priority, DRAFT, RabbitMQ
    const d3 = await DecisionService.createDecision({
      workspaceId: testWorkspaceId,
      creatorId: testUserId,
      title: "Background Job Dispatcher",
      statement: "Use RabbitMQ for email dispatch tasks.",
      priority: "LOW",
      status: "DRAFT",
      context: "Email sending needs asynchronous queue.",
      reasoning: "Simple AMQP queue without complex stream requirements.",
    });
    dec3Id = d3.id;

    // Add failed outcome to Decision 3
    await DecisionService.addOutcome({
      decisionId: dec3Id,
      expectedOutcome: "Zero email queue lag during newsletter campaigns.",
      actualOutcome: "Queue backed up with 50,000 pending items.",
      status: "FAILED",
    });
  });

  afterAll(async () => {
    if (testWorkspaceId) {
      await prisma.workspace.delete({ where: { id: testWorkspaceId } });
    }
    if (testUserId) {
      await prisma.user.delete({ where: { id: testUserId } });
    }
  });

  it("filters decisions by full-text keyword search across statement and title", async () => {
    const result = await DecisionService.listDecisions(testWorkspaceId, {
      search: "ClickHouse",
    });

    expect(result.decisions.length).toBe(1);
    expect(result.decisions[0].id).toBe(dec1Id);
    expect(result.decisions[0].title).toBe("Query Analytics Storage Engine");
  });

  it("searches decisions matching nested context, reasoning or assumption text", async () => {
    // "billion row OLAP" is in context of Decision 1
    const contextResult = await DecisionService.listDecisions(testWorkspaceId, {
      search: "billion row OLAP",
    });
    expect(contextResult.decisions.length).toBe(1);
    expect(contextResult.decisions[0].id).toBe(dec1Id);

    // "peak load" is in assumption statement of Decision 2
    const assumpResult = await DecisionService.listDecisions(testWorkspaceId, {
      search: "peak load",
    });
    expect(assumpResult.decisions.length).toBe(1);
    expect(assumpResult.decisions[0].id).toBe(dec2Id);
  });

  it("filters decisions by lifecycle status", async () => {
    const result = await DecisionService.listDecisions(testWorkspaceId, {
      status: "DECIDED",
    });

    expect(result.decisions.length).toBe(1);
    expect(result.decisions[0].id).toBe(dec1Id);
    expect(result.decisions[0].status).toBe("DECIDED");
  });

  it("filters decisions by priority level", async () => {
    const result = await DecisionService.listDecisions(testWorkspaceId, {
      priority: "CRITICAL",
    });

    expect(result.decisions.length).toBe(1);
    expect(result.decisions[0].id).toBe(dec1Id);
    expect(result.decisions[0].priority).toBe("CRITICAL");
  });

  it("filters decisions with invalidated assumptions", async () => {
    const result = await DecisionService.listDecisions(testWorkspaceId, {
      hasInvalidAssumptions: true,
    });

    expect(result.decisions.length).toBe(1);
    expect(result.decisions[0].id).toBe(dec2Id);
  });

  it("filters decisions with failed outcomes", async () => {
    const result = await DecisionService.listDecisions(testWorkspaceId, {
      hasFailedOutcomes: true,
    });

    expect(result.decisions.length).toBe(1);
    expect(result.decisions[0].id).toBe(dec3Id);
  });

  it("sorts decisions by healthScore descending and ascending", async () => {
    const descResult = await DecisionService.listDecisions(testWorkspaceId, {
      sortBy: "healthScore",
      sortOrder: "desc",
    });
    expect(descResult.decisions.length).toBe(3);
    // Highest score first
    expect(descResult.decisions[0].healthScore).toBeGreaterThanOrEqual(
      descResult.decisions[2].healthScore
    );

    const ascResult = await DecisionService.listDecisions(testWorkspaceId, {
      sortBy: "healthScore",
      sortOrder: "asc",
    });
    // Lowest score first
    expect(ascResult.decisions[0].healthScore).toBeLessThanOrEqual(
      ascResult.decisions[2].healthScore
    );
  });

  it("handles pagination with total count, totalPages, and boundary flags", async () => {
    const page1 = await DecisionService.listDecisions(testWorkspaceId, {
      page: 1,
      pageSize: 2,
    });

    expect(page1.decisions.length).toBe(2);
    expect(page1.pagination.total).toBe(3);
    expect(page1.pagination.totalPages).toBe(2);
    expect(page1.pagination.hasMore).toBe(true);
    expect(page1.pagination.hasPrevious).toBe(false);

    const page2 = await DecisionService.listDecisions(testWorkspaceId, {
      page: 2,
      pageSize: 2,
    });

    expect(page2.decisions.length).toBe(1);
    expect(page2.pagination.hasMore).toBe(false);
    expect(page2.pagination.hasPrevious).toBe(true);
  });

  it("filters decisions by assumptionStatus, healthStatus, and date ranges with accurate pagination", async () => {
    const byAssump = await DecisionService.listDecisions(testWorkspaceId, {
      assumptionStatus: "INVALIDATED",
    });
    expect(byAssump.decisions.length).toBe(1);
    expect(byAssump.decisions[0].id).toBe(dec2Id);

    const byHealth = await DecisionService.listDecisions(testWorkspaceId, {
      healthStatus: "AT_RISK",
      page: 1,
      pageSize: 5,
    });
    expect(byHealth.pagination.total).toBe(byHealth.decisions.length);

    const today = new Date().toISOString().slice(0, 10);
    const byDate = await DecisionService.listDecisions(testWorkspaceId, {
      startDate: today,
      endDate: today,
    });
    expect(byDate.decisions.length).toBe(3);

    const futureDate = "2099-01-01";
    const emptyDate = await DecisionService.listDecisions(testWorkspaceId, {
      startDate: futureDate,
    });
    expect(emptyDate.decisions.length).toBe(0);
  });

  it("serves GET /api/decisions with search, status, and pagination query params", async () => {
    const req = new Request("http://localhost:3000/api/decisions?search=Analytics&page=1&pageSize=10");
    const res = await getDecisionsHandler(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.decisions).toBeDefined();
    expect(data.pagination).toBeDefined();
    expect(data.pagination.page).toBe(1);
  });
});
