import { NextResponse } from "next/server";
import { DecisionService } from "@/services/decision-service";
import { ReassessmentService } from "@/services/reassessment-service";
import { ValidateAssumptionSchema, CompleteReassessmentSchema } from "@/types/decision";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: decisionId } = await params;
    const context = await ReassessmentService.getReassessmentContext(decisionId);
    return NextResponse.json({ success: true, ...context });
  } catch (error: any) {
    const isNotFound = error.message?.includes("not found");
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load reassessment context" },
      { status: isNotFound ? 404 : 500 }
    );
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: decisionId } = await params;
    const body = await request.json();

    // Branch 1: Individual assumption validation / reassessment (Part 5 compatibility)
    if (body.assumptionId) {
      const parsed = ValidateAssumptionSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, errors: parsed.error.flatten() },
          { status: 400 }
        );
      }

      const result = await DecisionService.validateAssumption(
        body.assumptionId,
        decisionId,
        parsed.data
      );

      return NextResponse.json({ success: true, ...result });
    }

    // Branch 2: Guided Decision-level Reassessment Workflow (Part 12)
    const parsedDecision = CompleteReassessmentSchema.safeParse({
      ...body,
      decisionId,
    });

    if (!parsedDecision.success) {
      return NextResponse.json(
        { success: false, errors: parsedDecision.error.flatten() },
        { status: 400 }
      );
    }

    const result = await ReassessmentService.completeReassessment(parsedDecision.data);
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    const isBadRequest = error.message?.includes("requires an amended statement");
    const isNotFound = error.message?.includes("not found");
    return NextResponse.json(
      { success: false, error: error.message || "Failed to execute reassessment" },
      { status: isBadRequest ? 400 : isNotFound ? 404 : 500 }
    );
  }
}
