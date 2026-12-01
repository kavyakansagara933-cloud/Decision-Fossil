import { NextResponse } from "next/server";
import { GitHubService } from "@/services/github-service";
import { LinkGitHubContextSchema } from "@/types/decision";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: decisionId } = await params;
    const links = await GitHubService.listDecisionLinks(decisionId);

    return NextResponse.json({
      success: true,
      links,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to retrieve GitHub context links" },
      { status: 500 }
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

    const parsed = LinkGitHubContextSchema.safeParse({
      ...body,
      decisionId,
    });

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, errors: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await GitHubService.linkGitHubContext(parsed.data, {
      actorId: body.actorId,
    });

    return NextResponse.json(
      { success: true, ...result },
      { status: 201 }
    );
  } catch (error: any) {
    const isBadRequest =
      error.message?.includes("Invalid URL") ||
      error.message?.includes("Only github.com URLs") ||
      error.message?.includes("already linked") ||
      error.message?.includes("must include owner");
    const isNotFound = error.message?.includes("not found");

    return NextResponse.json(
      { success: false, error: error.message || "Failed to link GitHub context" },
      { status: isBadRequest ? 400 : isNotFound ? 404 : 500 }
    );
  }
}
