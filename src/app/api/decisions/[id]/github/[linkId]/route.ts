import { NextResponse } from "next/server";
import { GitHubService } from "@/services/github-service";

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string; linkId: string }> }
) {
  try {
    const { id: decisionId, linkId } = await params;
    const removed = await GitHubService.unlinkGitHubContext(linkId, decisionId);

    return NextResponse.json({
      success: true,
      removed,
    });
  } catch (error: any) {
    const isNotFound = error.message?.includes("not found");
    return NextResponse.json(
      { success: false, error: error.message || "Failed to unlink GitHub context" },
      { status: isNotFound ? 404 : 500 }
    );
  }
}
