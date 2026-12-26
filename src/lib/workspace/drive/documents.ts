import { supabase } from "@/integrations/supabase/client";
import { getWorkspaceUser, wsKey } from "@/lib/workspace/scope";
import { deleteWorkspaceBlob, getWorkspaceBlob, moveWorkspaceBlob, putWorkspaceBlob } from "@/lib/workspace/localStore";
import { isRealUser } from "@/lib/workspace/remoteSync";

export type DriveKind = "upload" | "doc" | "sheet" | "slide" | "form";

export interface DriveFolder {
  id: string;
  name: string;
  parent_id: string | null;
  owner_id: string;
  color?: string;
  description?: string;
  pinned?: boolean;
  starred?: boolean;
  created_at: string;
  updated_at: string;
}

export interface DriveFile {
  id: string;
  name: string;
  kind: DriveKind;
  folder_id: string | null;
  owner_id: string;
  source_id?: string | null;
  storage_path?: string | null;
  mime_type?: string;
  size_bytes: number;
  starred: boolean;
  trashed_at?: string | null;
  created_at: string;
  updated_at: string;
  tags?: string[];
  workspace_id?: string | null; // Smart Collection or Workspace identifier
}

export interface DriveShare {
  id: string;
  file_id: string;
  token: string;
  access: "view" | "comment" | "edit";
  expires_at: string | null;
  created_by: string;
  created_at: string;
}

export interface DriveActivity {
  id: string;
  action: string;
  item_name: string;
  item_type: "file" | "folder";
  user_email: string;
  created_at: string;
}

const STORAGE_KEY_FOLDERS = "amineva_drive_folders";
const STORAGE_KEY_FILES = "amineva_drive_files";
const STORAGE_KEY_SHARES = "amineva_drive_shares";
const STORAGE_KEY_ACTIVITY = "amineva_drive_activity";

// Get logged-in or fall back user id
async function getUserId(): Promise<string> {
  try {
    const { data: u } = await supabase.auth.getUser();
    if (u?.user?.id) return u.user.id;
  } catch {
    // Continue with the last locally remembered account scope.
  }
  const localUser = getWorkspaceUser();
  return localUser !== "anon" ? localUser : "local-user";
}

async function getUserEmail(): Promise<string> {
  try {
    const { data: u } = await supabase.auth.getUser();
    if (u?.user?.email) return u.user.email;
  } catch {
    // Offline activity entries do not invent a demo email address.
  }
  return "";
}

// ---- Sync and Local Storage Backups ----

function getLocal<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(wsKey(key));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocal<T>(key: string, data: T[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(wsKey(key), JSON.stringify(data));
  } catch (e) {
    console.error(`[drive] Failed to save local key: ${key}`, e);
  }
}

// Add activity log entry
export async function logActivity(action: string, itemName: string, itemType: "file" | "folder") {
  const email = await getUserEmail();
  const logs = getLocal<DriveActivity>(STORAGE_KEY_ACTIVITY);
  const log: DriveActivity = {
    id: `act-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    action,
    item_name: itemName,
    item_type: itemType,
    user_email: email,
    created_at: new Date().toISOString()
  };
  logs.unshift(log);
  saveLocal(STORAGE_KEY_ACTIVITY, logs.slice(0, 100)); // Keep last 100 logs
}

export async function listActivity(): Promise<DriveActivity[]> {
  return getLocal<DriveActivity>(STORAGE_KEY_ACTIVITY);
}

// ---- Database or Local Fallback Handlers ----

export async function listFolder(folderId: string | null): Promise<{ folders: DriveFolder[]; files: DriveFile[] }> {
  const uid = await getUserId();
  if (isRealUser(uid)) {
  try {
    // Attempt Supabase Fetch — always scoped to the signed-in account.
    const foldersQuery = supabase
      .from("drive_folders" as any)
      .select("*")
      .eq("owner_id", uid);
    const { data: foldersData, error: foldersErr } = folderId === null
      ? await foldersQuery.is("parent_id", null)
      : await foldersQuery.eq("parent_id", folderId);

    const filesQuery = supabase
      .from("drive_files" as any)
      .select("*")
      .eq("owner_id", uid)
      .is("trashed_at", null);
    const { data: filesData, error: filesErr } = folderId === null
      ? await filesQuery.is("folder_id", null)
      : await filesQuery.eq("folder_id", folderId);

    if (!foldersErr && !filesErr && foldersData && filesData) {
      const mergeById = <T extends { id: string; updated_at?: string }>(localItems: T[], remoteItems: T[]) => {
        const merged = new Map<string, T>();
        for (const item of localItems) merged.set(item.id, item);
        for (const item of remoteItems) {
          const current = merged.get(item.id);
          if (!current || new Date(item.updated_at || 0).getTime() >= new Date(current.updated_at || 0).getTime()) {
            merged.set(item.id, item);
          }
        }
        return Array.from(merged.values());
      };
      const mergedFolders = mergeById(
        getLocal<DriveFolder>(STORAGE_KEY_FOLDERS).filter((item) => item.owner_id === uid),
        foldersData as DriveFolder[]
      );
      const mergedFiles = mergeById(
        getLocal<DriveFile>(STORAGE_KEY_FILES).filter((item) => item.owner_id === uid),
        filesData as DriveFile[]
      );
      saveLocal(STORAGE_KEY_FOLDERS, mergedFolders);
      saveLocal(STORAGE_KEY_FILES, mergedFiles);
      return {
        folders: mergedFolders.filter((item) => item.parent_id === folderId && !(item as any).trashed_at),
        files: mergedFiles.filter((item) => item.folder_id === folderId && !item.trashed_at),
      };
    }
  } catch (e) {
    console.warn("[drive] Fallback to local indexing", e);
  }
  }

  // Offline/Local Storage mapping (owner-scoped as well)
  const allFolders = getLocal<DriveFolder>(STORAGE_KEY_FOLDERS);
  const allFiles = getLocal<DriveFile>(STORAGE_KEY_FILES);

  const folders = allFolders.filter((f) => f.parent_id === folderId && (!f.owner_id || f.owner_id === uid));
  const files = allFiles.filter((f) => f.folder_id === folderId && !f.trashed_at && (!f.owner_id || f.owner_id === uid));

  return { folders, files };
}


export async function createFolder(
  name: string,
  parentId: string | null = null,
  color: string = "sky",
  description: string = ""
): Promise<DriveFolder | null> {
  const owner_id = await getUserId();
  const now = new Date().toISOString();
  const newFolder: DriveFolder = {
    id: `folder-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name,
    parent_id: parentId,
    owner_id,
    color,
    description,
    pinned: false,
    starred: false,
    created_at: now,
    updated_at: now
  };

  // Local storage save
  const local = getLocal<DriveFolder>(STORAGE_KEY_FOLDERS);
  local.unshift(newFolder);
  saveLocal(STORAGE_KEY_FOLDERS, local);

  try {
    const { data, error } = await supabase
      .from("drive_folders" as any)
      .insert({
        name,
        parent_id: parentId,
        owner_id,
        color,
        description,
        pinned: false,
        starred: false
      } as any)
      .select()
      .single();

    if (!error && data) {
      const current = getLocal<DriveFolder>(STORAGE_KEY_FOLDERS);
      const idx = current.findIndex(f => f.id === newFolder.id);
      if (idx >= 0) current[idx] = data as any;
      saveLocal(STORAGE_KEY_FOLDERS, current);
      await logActivity("Created folder", name, "folder");
      return data as any;
    }
  } catch (e) {
    console.warn("[drive] Offline create folder", e);
  }

  await logActivity("Created folder (offline)", name, "folder");
  return newFolder;
}

export async function uploadFile(
  file: File | { name: string; size: number; type: string },
  folderId: string | null = null,
  kind: DriveKind = "upload",
  sourceId: string | null = null
): Promise<DriveFile | null> {
  const owner_id = await getUserId();
  const now = new Date().toISOString();
  const fileId = `file-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  const newFile: DriveFile = {
    id: fileId,
    name: file.name,
    kind,
    folder_id: folderId,
    owner_id,
    source_id: sourceId,
    storage_path: kind === "upload" ? `${owner_id}/${folderId || "root"}/${fileId}-${file.name}` : null,
    mime_type: file.type,
    size_bytes: file.size,
    starred: false,
    trashed_at: null,
    created_at: now,
    updated_at: now,
    tags: []
  };

  const local = getLocal<DriveFile>(STORAGE_KEY_FILES);
  local.unshift(newFile);
  saveLocal(STORAGE_KEY_FILES, local);

  // Preserve the actual file bytes on this device before attempting cloud upload.
  if (kind === "upload" && typeof File !== "undefined" && file instanceof File) {
    try {
      await putWorkspaceBlob(fileId, file, file.name);
    } catch (e) {
      console.warn("[drive] Local file backup unavailable", e);
    }
  }

  // Attempt upload bucket save if active File
  if (kind === "upload" && typeof File !== "undefined" && file instanceof File) {
    try {
      const bucketName = "workspace-drive";
      const { data: uploadData, error: uploadErr } = await supabase.storage
        .from(bucketName)
        .upload(newFile.storage_path!, file);

      if (uploadErr) {
        console.warn("[drive] Bucket upload skipped; the local copy is retained", uploadErr);
      } else if (uploadData?.path) {
        // Appwrite's compatibility adapter returns its file ID here; Supabase
        // returns the bucket path. Retain the actual storage reference either way.
        newFile.storage_path = uploadData.path;
        const current = getLocal<DriveFile>(STORAGE_KEY_FILES);
        const idx = current.findIndex((item) => item.id === fileId);
        if (idx >= 0) current[idx] = newFile;
        saveLocal(STORAGE_KEY_FILES, current);
      }
    } catch (e) {
      console.warn("[drive] Bucket offline", e);
    }
  }

  // Attempt database save
  try {
    const { data, error } = await supabase
      .from("drive_files" as any)
      .insert({
        name: file.name,
        kind,
        folder_id: folderId,
        owner_id,
        source_id: sourceId,
        storage_path: newFile.storage_path,
        mime_type: file.type,
        size_bytes: file.size,
        starred: false
      } as any)
      .select()
      .single();

    if (!error && data) {
      const remoteFile = data as DriveFile;
      if (remoteFile.id && remoteFile.id !== fileId) {
        await moveWorkspaceBlob(fileId, remoteFile.id).catch((e) => {
          console.warn("[drive] Could not remap local file copy to remote ID", e);
        });
        const localUrl = localBlobUrls.get(fileId);
        if (localUrl) {
          localBlobUrls.set(remoteFile.id, localUrl);
          localBlobUrls.delete(fileId);
        }
      }
      const current = getLocal<DriveFile>(STORAGE_KEY_FILES);
      const idx = current.findIndex(f => f.id === fileId);
      if (idx >= 0) current[idx] = remoteFile;
      saveLocal(STORAGE_KEY_FILES, current);
      await logActivity("Uploaded file", file.name, "file");
      return remoteFile;
    }
  } catch (e) {
    console.warn("[drive] Offline file registration", e);
  }

  await logActivity("Uploaded file (offline)", file.name, "file");
  return newFile;
}

export async function renameItem(id: string, name: string, type: "file" | "folder"): Promise<boolean> {
  const now = new Date().toISOString();
  if (type === "folder") {
    const local = getLocal<DriveFolder>(STORAGE_KEY_FOLDERS);
    const idx = local.findIndex(f => f.id === id);
    if (idx >= 0) {
      local[idx].name = name;
      local[idx].updated_at = now;
      saveLocal(STORAGE_KEY_FOLDERS, local);
    }
    try {
      await supabase.from("drive_folders" as any).update({ name, updated_at: now }).eq("id", id);
    } catch {}
    await logActivity("Renamed folder to " + name, name, "folder");
  } else {
    const local = getLocal<DriveFile>(STORAGE_KEY_FILES);
    const idx = local.findIndex(f => f.id === id);
    if (idx >= 0) {
      local[idx].name = name;
      local[idx].updated_at = now;
      saveLocal(STORAGE_KEY_FILES, local);
    }
    try {
      await supabase.from("drive_files" as any).update({ name, updated_at: now }).eq("id", id);
    } catch {}
    await logActivity("Renamed file to " + name, name, "file");
  }
  return true;
}

export async function moveItem(id: string, folderId: string | null, type: "file" | "folder" = "file"): Promise<boolean> {
  const now = new Date().toISOString();
  if (type === "folder") {
    const local = getLocal<DriveFolder>(STORAGE_KEY_FOLDERS);
    const idx = local.findIndex(f => f.id === id);
    if (idx >= 0) {
      local[idx].parent_id = folderId;
      local[idx].updated_at = now;
      saveLocal(STORAGE_KEY_FOLDERS, local);
    }
    try {
      await supabase.from("drive_folders" as any).update({ parent_id: folderId, updated_at: now }).eq("id", id);
    } catch {}
    await logActivity("Moved folder", local[idx]?.name || id, "folder");
  } else {
    const local = getLocal<DriveFile>(STORAGE_KEY_FILES);
    const idx = local.findIndex(f => f.id === id);
    if (idx >= 0) {
      local[idx].folder_id = folderId;
      local[idx].updated_at = now;
      saveLocal(STORAGE_KEY_FILES, local);
    }
    try {
      await supabase.from("drive_files" as any).update({ folder_id: folderId, updated_at: now }).eq("id", id);
    } catch {}
    await logActivity("Moved file", local[idx]?.name || id, "file");
  }
  return true;
}

export async function toggleStar(id: string, type: "file" | "folder" = "file"): Promise<boolean> {
  const now = new Date().toISOString();
  if (type === "folder") {
    const local = getLocal<DriveFolder>(STORAGE_KEY_FOLDERS);
    const idx = local.findIndex(f => f.id === id);
    if (idx >= 0) {
      local[idx].starred = !local[idx].starred;
      local[idx].updated_at = now;
      saveLocal(STORAGE_KEY_FOLDERS, local);
      try {
        await supabase.from("drive_folders" as any).update({ starred: local[idx].starred, updated_at: now }).eq("id", id);
      } catch {}
      await logActivity(local[idx].starred ? "Starred folder" : "Unstarred folder", local[idx].name, "folder");
    }
  } else {
    const local = getLocal<DriveFile>(STORAGE_KEY_FILES);
    const idx = local.findIndex(f => f.id === id);
    if (idx >= 0) {
      local[idx].starred = !local[idx].starred;
      local[idx].updated_at = now;
      saveLocal(STORAGE_KEY_FILES, local);
      try {
        await supabase.from("drive_files" as any).update({ starred: local[idx].starred, updated_at: now }).eq("id", id);
      } catch {}
      await logActivity(local[idx].starred ? "Starred file" : "Unstarred file", local[idx].name, "file");
    }
  }
  return true;
}

export async function trashItem(id: string, type: "file" | "folder" = "file"): Promise<boolean> {
  const now = new Date().toISOString();
  if (type === "folder") {
    const local = getLocal<DriveFolder>(STORAGE_KEY_FOLDERS);
    const idx = local.findIndex(f => f.id === id);
    if (idx >= 0) {
      local[idx].starred = false;
      // We set drive_folders custom trashed attribute locally or simply Cascade.
      // For this spec, folders themselves can be soft deleted:
      (local[idx] as any).trashed_at = now;
      saveLocal(STORAGE_KEY_FOLDERS, local);
      await logActivity("Moved folder to trash", local[idx].name, "folder");
    }
  } else {
    const local = getLocal<DriveFile>(STORAGE_KEY_FILES);
    const idx = local.findIndex(f => f.id === id);
    if (idx >= 0) {
      local[idx].starred = false;
      local[idx].trashed_at = now;
      saveLocal(STORAGE_KEY_FILES, local);
      try {
        await supabase.from("drive_files" as any).update({ trashed_at: now, starred: false }).eq("id", id);
      } catch {}
      await logActivity("Moved file to trash", local[idx].name, "file");
    }
  }
  return true;
}

export async function restoreItem(id: string, type: "file" | "folder" = "file"): Promise<boolean> {
  if (type === "folder") {
    const local = getLocal<DriveFolder>(STORAGE_KEY_FOLDERS);
    const idx = local.findIndex(f => f.id === id);
    if (idx >= 0) {
      delete (local[idx] as any).trashed_at;
      saveLocal(STORAGE_KEY_FOLDERS, local);
      await logActivity("Restored folder", local[idx].name, "folder");
    }
  } else {
    const local = getLocal<DriveFile>(STORAGE_KEY_FILES);
    const idx = local.findIndex(f => f.id === id);
    if (idx >= 0) {
      local[idx].trashed_at = null;
      saveLocal(STORAGE_KEY_FILES, local);
      try {
        await supabase.from("drive_files" as any).update({ trashed_at: null }).eq("id", id);
      } catch {}
      await logActivity("Restored file", local[idx].name, "file");
    }
  }
  return true;
}

export async function purgeItem(id: string, type: "file" | "folder" = "file"): Promise<boolean> {
  if (type === "folder") {
    const local = getLocal<DriveFolder>(STORAGE_KEY_FOLDERS);
    const idx = local.findIndex(f => f.id === id);
    const name = idx >= 0 ? local[idx].name : id;
    saveLocal(STORAGE_KEY_FOLDERS, local.filter(f => f.id !== id));
    try {
      await supabase.from("drive_folders" as any).delete().eq("id", id);
    } catch {}
    await logActivity("Permanently deleted folder", name, "folder");
  } else {
    const local = getLocal<DriveFile>(STORAGE_KEY_FILES);
    const idx = local.findIndex(f => f.id === id);
    if (idx >= 0) {
      const file = local[idx];
      saveLocal(STORAGE_KEY_FILES, local.filter(f => f.id !== id));
      await deleteWorkspaceBlob(id).catch(() => undefined);
      const localUrl = localBlobUrls.get(id);
      if (localUrl) {
        URL.revokeObjectURL(localUrl);
        localBlobUrls.delete(id);
      }
      if (file.storage_path) {
        try {
          await supabase.storage.from("workspace-drive").remove([file.storage_path]);
        } catch {}
      }
      try {
        await supabase.from("drive_files" as any).delete().eq("id", id);
      } catch {}
      await logActivity("Permanently deleted file", file.name, "file");
    }
  }
  return true;
}

const localBlobUrls = new Map<string, string>();

export async function getSignedUrl(file: DriveFile, ttl: number = 300): Promise<string | null> {
  if (file.storage_path) {
    try {
      const { data, error } = await supabase.storage
        .from("workspace-drive")
        .createSignedUrl(file.storage_path, ttl);
      if (!error && data?.signedUrl) return data.signedUrl;
    } catch {}
  }

  // Offline previews use the original locally stored bytes, never a misleading
  // stock image that could be mistaken for the uploaded file.
  try {
    const existingUrl = localBlobUrls.get(file.id);
    if (existingUrl) return existingUrl;
    const local = await getWorkspaceBlob(file.id);
    if (!local?.blob) return null;
    const url = URL.createObjectURL(local.blob);
    localBlobUrls.set(file.id, url);
    return url;
  } catch {
    return null;
  }
}

export async function createShare(fileId: string, access: "view" | "edit" = "view"): Promise<string | null> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return null;
  const { data: auth } = await supabase.auth.getUser();
  const owner_id = auth.user?.id;
  if (!owner_id) return null;

  const tokenBytes = new Uint8Array(32);
  crypto.getRandomValues(tokenBytes);
  const token = Array.from(tokenBytes, (value) => value.toString(16).padStart(2, "0")).join("");

  const { data, error } = await supabase
    .from("drive_shares" as any)
    .insert({
      file_id: fileId,
      token,
      access,
      created_by: owner_id,
    } as any)
    .select()
    .single();

  if (error || !data) {
    console.warn("[drive] Could not create a cloud share", error);
    return null;
  }

  const local = getLocal<DriveShare>(STORAGE_KEY_SHARES);
  local.push(data as DriveShare);
  saveLocal(STORAGE_KEY_SHARES, local);
  return `/drive/shared/${token}`;
}

export async function searchDrive(query: string): Promise<DriveFile[]> {
  const lower = query.toLowerCase();
  const files = getLocal<DriveFile>(STORAGE_KEY_FILES);
  return files.filter(f => f.name.toLowerCase().includes(lower) && !f.trashed_at);
}

export async function storageUsage(): Promise<{ used: number; quota: number }> {
  const files = getLocal<DriveFile>(STORAGE_KEY_FILES);
  const totalBytes = files.filter(f => !f.trashed_at).reduce((acc, curr) => acc + (curr.size_bytes || 0), 0);
  let quota = 0;
  try {
    const estimate = await navigator.storage?.estimate?.();
    quota = Number(estimate?.quota || 0);
  } catch {
    // Browser storage estimates are optional and may be unavailable.
  }
  return { used: totalBytes, quota };
}

// ---- Auto-registration hooks for documents ----
export async function registerWorkspaceDocumentInDrive(
  doc: { id: string; title: string },
  kind: DriveKind
) {
  const owner_id = await getUserId();
  const files = getLocal<DriveFile>(STORAGE_KEY_FILES);

  // check if already registered
  const exists = files.find(f => f.source_id === doc.id && f.kind === kind);
  if (exists) {
    exists.name = doc.title;
    exists.updated_at = new Date().toISOString();
    saveLocal(STORAGE_KEY_FILES, files);
    return;
  }

  const now = new Date().toISOString();
  const newFile: DriveFile = {
    id: `drive-link-${doc.id}`,
    name: doc.title,
    kind,
    folder_id: null,
    owner_id,
    source_id: doc.id,
    storage_path: null,
    mime_type: `application/x-amineva-${kind}`,
    size_bytes: 1024, // simulated size
    starred: false,
    trashed_at: null,
    created_at: now,
    updated_at: now
  };

  files.unshift(newFile);
  saveLocal(STORAGE_KEY_FILES, files);

  try {
    await supabase.from("drive_files" as any).insert({
      name: doc.title,
      kind,
      folder_id: null,
      owner_id,
      source_id: doc.id,
      size_bytes: 1024,
      starred: false
    } as any);
  } catch {}
}
