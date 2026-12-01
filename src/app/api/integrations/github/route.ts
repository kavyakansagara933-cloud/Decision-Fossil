import { NextResponse } from "next/server";
import { GitHubService } from "@/services/github-service";
import { WorkspaceService } from "@/services/workspace-service";
import { UpsertGitHubConfigSchema } from "@/types/decision";

export async function GET() {
  try {
    const workspace = await WorkspaceService.getOrCreateDefaultWorkspace();
    const config = await GitHubService.getWorkspaceConfig(workspace.id);

    return NextResponse.json({
      success: true,
      workspaceId: workspace.id,
      config,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load GitHub integration config" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const workspace = await WorkspaceService.getOrCreateDefaultWorkspace();

    // Preview/Extract mode from URL without saving workspace config
    if (body.action === "PREVIEW" && typeof body.url === "string") {
      const result = await GitHubService.previewUrlForWorkspace(workspace.id, body.url);
      return NextResponse.json({
        success: true,
        ...result,
      });
    }

    const parsed = UpsertGitHubConfigSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, errors: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const config = await GitHubService.upsertWorkspaceConfig(workspace.id, parsed.data);

    return NextResponse.json({
      success: true,
      config,
    });
  } catch (error: any) {
    const isBadRequest =
      error.message?.includes("Invalid URL") ||
      error.message?.includes("Only github.com URLs") ||
      error.message?.includes("must include owner");

    return NextResponse.json(
      { success: false, error: error.message || "Failed to process GitHub integration request" },
      { status: isBadRequest ? 400 : 500 }
    );
  }
}
