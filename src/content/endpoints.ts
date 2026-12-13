import type { ContentSetDocument, GameCapabilities } from "./types";

/** Structured HTTP contract payloads (§8). Bodies have `schemaVersion: 2`; errors are `{ error, code }`. */
export const ENDPOINT_SCHEMA_VERSION = 2;

export interface EditorAccessResponse {
  authorized: boolean;
  canPublish: boolean;
  canCreateSets?: boolean;
  canDeleteSets?: boolean;
  role?: "admin" | "publisher" | "editor";
  displayName?: string;
  userId: string;
}

export interface MissionSetSummary {
  setId: string;
  /** Backend list responses omit the display name; local records may carry a plain string. */
  name?: string;
  displayOrder: number;
  kind: "missions" | "data";
  draftVersion: number;
  publishedPackageId?: string;
  publishedHash?: string;
  canPublish: boolean;
  createdBy?: string;
  createdAt?: string;
  lastEditedBy?: string;
  lastEditedAt?: string;
  lastPublishedBy?: string;
  lastPublishedAt?: string;
}

export interface RecordAudit {
  section: string;
  recordId: string;
  editedBy?: string;
  editedAt?: string;
}

export interface SetAudit {
  createdBy?: string;
  createdAt?: string;
  lastEditedBy?: string;
  lastEditedAt?: string;
  lastPublishedBy?: string;
  lastPublishedAt?: string;
  records?: RecordAudit[];
}

export interface MissionSetListResponse {
  sets: MissionSetSummary[];
}

export interface MissionSetDraftResponse {
  setId: string;
  draftVersion: number;
  draft: ContentSetDocument;
  audit?: SetAudit;
}

export interface CreateSetRequest {
  schemaVersion: 2;
  setId: string;
  draft: ContentSetDocument;
}

export interface SaveDraftRequest {
  schemaVersion: 2;
  expectedDraftVersion: number;
  draft: ContentSetDocument;
}

export interface PublishRequest {
  schemaVersion: 2;
  expectedDraftVersion: number;
}

export interface PublishResponse {
  packageId: string;
  contentHash: string;
  publishedAt: string;
}

export interface ContentRevisionSummary {
  packageId: string;
  contentHash: string;
  publishedAt: string;
  isCurrent: boolean;
}

export interface ContentRevisionListResponse {
  schemaVersion: 2;
  setId: string;
  revisions: ContentRevisionSummary[];
}

export interface RepointRequest {
  schemaVersion: 2;
  packageId: string;
}

export interface DraftConflictResponse {
  error: string;
  code: "draft_conflict";
  currentVersion: number;
}

export interface ContentSetIndexEntry {
  setId: string;
  packageId: string;
  contentHash: string;
  minAppVersion: string;
  requiredCapabilities: string[];
  publishedAt: string;
  /** Audit metadata only — no client verifies this envelope (contract §3). */
  auditSignature: string;
  auditKeyId: string;
}

export interface ContentSetIndexResponse {
  schemaVersion: 2;
  sets: ContentSetIndexEntry[];
}

export interface ContentPackageResponse {
  setId: string;
  packageId: string;
  contentHash: string;
  files: Array<{ path: string; content: string }>;
}

export function createSetRequest(setId: string, draft: ContentSetDocument): CreateSetRequest {
  return { schemaVersion: ENDPOINT_SCHEMA_VERSION, setId, draft };
}

export function saveDraftRequest(expectedDraftVersion: number, draft: ContentSetDocument): SaveDraftRequest {
  return { schemaVersion: ENDPOINT_SCHEMA_VERSION, expectedDraftVersion, draft };
}

export function publishRequest(expectedDraftVersion: number): PublishRequest {
  return { schemaVersion: ENDPOINT_SCHEMA_VERSION, expectedDraftVersion };
}

export function isDraftConflict(value: unknown): value is DraftConflictResponse {
  return !!value && typeof value === "object"
    && (value as DraftConflictResponse).code === "draft_conflict"
    && typeof (value as DraftConflictResponse).currentVersion === "number";
}

export type EditorCapabilityResponse = GameCapabilities;
