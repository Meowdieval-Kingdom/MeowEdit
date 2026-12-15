import { getBridgeUserId } from "../bridge-context";

export interface LastEdited {
  workspace: string; // "__scratch__" or a setId
  section: "dialogues" | "quests" | "armies" | "missions";
  key: string;
  label: string;
  /** Epoch ms of the last actual edit (absent for open-only recency entries). */
  editedAt?: number;
}

export interface PendingEdit extends LastEdited {
  setId: string;
}

export interface EditorTabState {
  workspace: string;
  section: "dialogues" | "quests" | "armies" | "missions";
  key: string;
  label: string;
  step?: number;
  mode?: "guided" | "full";
}

export interface ContentSession {
  help: boolean;
  savedAt: string | null;
  setId: string | null;
  lastEdited: LastEdited | null;
  recent: LastEdited[];
  pending: PendingEdit[];
  unpublished: string[];
  tabs: Record<string, EditorTabState[]>;
}

const DEFAULT: ContentSession = {
  help: false, savedAt: null, setId: null, lastEdited: null,
  recent: [], pending: [], unpublished: [], tabs: {}
};

function key(): string {
  return "meowedit.content.session." + (getBridgeUserId() ?? "local");
}

export function loadSession(): ContentSession {
  try {
    const raw = localStorage.getItem(key());
    if (!raw) return { ...DEFAULT };
    const loaded = JSON.parse(raw) as Partial<ContentSession>;
    const valid = (entry: unknown): entry is LastEdited => {
      const value = entry as Partial<LastEdited> | null;
      return !!value && typeof value.workspace === "string" && typeof value.key === "string"
        && typeof value.label === "string"
        && ["dialogues", "quests", "armies", "missions"].includes(value.section ?? "");
    };
    const last = loaded.lastEdited;
    const pendingValid = (entry: unknown): entry is PendingEdit => {
      const value = entry as Partial<PendingEdit> | null;
      return valid(value) && typeof (value as PendingEdit | null)?.setId === "string";
    };
    const tabValid = (entry: unknown): entry is EditorTabState => {
      const value = entry as Partial<EditorTabState> | null;
      return !!value && typeof value.key === "string" && typeof value.label === "string"
        && typeof value.workspace === "string"
        && ["dialogues", "quests", "armies", "missions"].includes(value.section ?? "")
        && (value.step === undefined || typeof value.step === "number")
        && (value.mode === undefined || value.mode === "guided" || value.mode === "full");
    };
    const tabs: Record<string, EditorTabState[]> = {};
    if (loaded.tabs && typeof loaded.tabs === "object" && !Array.isArray(loaded.tabs))
      for (const [setId, entries] of Object.entries(loaded.tabs))
        if (Array.isArray(entries)) tabs[setId] = entries.filter(tabValid).slice(-20);
    return {
      help: loaded.help === true,
      savedAt: typeof loaded.savedAt === "string" ? loaded.savedAt : null,
      setId: typeof loaded.setId === "string" ? loaded.setId : null,
      lastEdited: valid(last) ? last : null,
      recent: Array.isArray(loaded.recent) ? loaded.recent.filter(valid).slice(0, 5) : [],
      pending: Array.isArray(loaded.pending) ? loaded.pending.filter(pendingValid) : [],
      unpublished: Array.isArray(loaded.unpublished) ? loaded.unpublished.filter(id => typeof id === "string") : [],
      tabs
    };
  } catch {
    return { ...DEFAULT };
  }
}

export function saveSession(session: ContentSession): void {
  try {
    localStorage.setItem(key(), JSON.stringify(session));
  } catch {
    // Storage is full; the draft itself reports the failure.
  }
}
