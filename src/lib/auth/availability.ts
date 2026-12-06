export const PUBLIC_AUTH_PAUSED = false;
export const TEMPORARY_WORKSPACE_SCOPE = "temporary-public-workspace";

export function publicEntryPath(returnTo: string | null): string {
  if (returnTo === "/workspace" || returnTo?.startsWith("/workspace/")) return returnTo;
  return "/info-discovery";
}