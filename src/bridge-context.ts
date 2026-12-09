export interface BridgeActions {
  signOut(): void;
}

export type BridgeRole = "admin" | "publisher" | "editor";

/** The shared team set every authorized editor may edit and publish to. */
export const TEAM_MISSIONS_SET_ID = "team-missions";

interface BridgeState {
  userId: string | null;
  displayName: string | null;
  role: BridgeRole | null;
  canPublish: boolean;
  canCreateSets: boolean;
  canDeleteSets: boolean;
  actions: BridgeActions | null;
}

const state: BridgeState = {
  userId: null, displayName: null, role: null,
  canPublish: false, canCreateSets: false, canDeleteSets: false, actions: null
};

/** Set by the authenticated bootstrap before the structured editor is imported. */
export function setBridgeState(next: Partial<BridgeState>): void {
  Object.assign(state, next);
}

export function resetBridgeState(): void {
  state.userId = null;
  state.displayName = null;
  state.role = null;
  state.canPublish = false;
  state.canCreateSets = false;
  state.canDeleteSets = false;
  state.actions = null;
}

export function getBridgeUserId(): string | null {
  return state.userId;
}

export function getBridgeDisplayName(): string | null {
  return state.displayName;
}

/** Explicit role when the backend provides one; otherwise inferred from legacy flags. */
export function getBridgeRole(): BridgeRole | null {
  if (state.role) return state.role;
  if (!state.userId) return null;
  if (state.canDeleteSets) return "admin";
  if (state.canPublish) return "publisher";
  return "editor";
}

export function canPublish(): boolean {
  return state.canPublish;
}

/** Creating brand-new sets: admins and publishers only. Editors work in scratch + Team Missions. */
export function canCreateSets(): boolean {
  const role = getBridgeRole();
  return state.canCreateSets || role === "admin" || role === "publisher";
}

/** Admin only. The server remains authoritative for deletion. */
export function canDeleteSets(): boolean {
  return state.canDeleteSets || getBridgeRole() === "admin";
}

export function canEditSet(setId: string | null | undefined): boolean {
  const role = getBridgeRole();
  if (role === "admin" || role === "publisher") return true;
  if (role === "editor") return !setId || setId === TEAM_MISSIONS_SET_ID;
  return false;
}

/** Publishing rights: admins/publishers anywhere; editors only to Team Missions. */
export function canPublishForSet(setId: string | null | undefined): boolean {
  const role = getBridgeRole();
  if (role === "admin" || role === "publisher") return true;
  if (role === "editor") return !!setId && setId === TEAM_MISSIONS_SET_ID;
  return false;
}

export function getBridgeActions(): BridgeActions | null {
  return state.actions;
}

export type BridgeFetch = (path: string, init?: RequestInit) => Promise<Response>;

let bridgeFetch: BridgeFetch | null = null;

export function setBridgeFetch(handler: BridgeFetch): void {
  bridgeFetch = handler;
}

export function getBridgeFetch(): BridgeFetch | null {
  return bridgeFetch;
}

export function resetBridgeFetch(): void {
  bridgeFetch = null;
}
