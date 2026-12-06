import { NextResponse } from "next/server";
import { NotificationService } from "@/services/notification-service";
import { WorkspaceService } from "@/services/workspace-service";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const unreadOnly = searchParams.get("unreadOnly") === "true";
    const sync = searchParams.get("sync") !== "false";
    const limit = parseInt(searchParams.get("limit") || "30", 10);

    const workspace = await WorkspaceService.getOrCreateDefaultWorkspace();

    if (sync) {
      await NotificationService.syncWorkspaceNotifications(workspace.id);
    }

    const result = await NotificationService.listNotifications(workspace.id, {
      unreadOnly,
      limit: isNaN(limit) ? 30 : limit,
    });

    return NextResponse.json({
      success: true,
      workspaceId: workspace.id,
      ...result,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch notifications" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const workspace = await WorkspaceService.getOrCreateDefaultWorkspace();

    if (body.markAll) {
      const res = await NotificationService.markAllAsRead(workspace.id);
      return NextResponse.json({ success: true, ...res });
    }

    if (!body.notificationId) {
      return NextResponse.json(
        { success: false, error: "notificationId or markAll=true is required" },
        { status: 400 }
      );
    }

    const updated = await NotificationService.markAsRead(body.notificationId, workspace.id);
    return NextResponse.json({ success: true, notification: updated });
  } catch (error: any) {
    const isNotFound = error.message?.includes("not found");
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update notification" },
      { status: isNotFound ? 404 : 500 }
    );
  }
}
