import type {
  AcceptedOut, BuildingModel, DraftOut, DxfPreview, ProfileOut, ProjectDetail, ProjectSummary, SessionOut,
} from "./types.gen.js";

export type * from "./types.gen.js";

/** Login names of the Windows edition are stored as `name@local.invalid`. */
export const LOCAL_EMAIL_DOMAIN = "local.invalid";
export const localEmail = (username: string) => `${username.trim().toLowerCase()}@${LOCAL_EMAIL_DOMAIN}`;

export interface SetupStatus { mode: string; needs_setup: boolean }

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

function errorCode(body: unknown): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return "invalid_input";
  const code = (detail as { code?: unknown } | undefined)?.code;
  return typeof code === "string" ? code : "unknown_error";
}

export interface ClientOptions {
  /** A function lets the address be decided at run time (the Windows edition learns its port at start). */
  baseUrl: string | (() => string);
  getToken: () => string | null;
  fetch?: typeof fetch;
}

export function createClient(options: ClientOptions) {
  const baseUrl = () =>
    `${(typeof options.baseUrl === "function" ? options.baseUrl() : options.baseUrl).replace(/\/+$/, "")}/api/v1`;

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    const token = options.getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let response: Response;
    try {
      response = await (options.fetch ?? fetch)(baseUrl() + path, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, "network_error");
    }
    if (response.status === 204) return undefined as T;
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) throw new ApiError(response.status, errorCode(data));
    return data as T;
  }

  /** For bodies that are not JSON: the file is sent and received as it is. */
  async function raw<T>(method: string, path: string, read: (r: Response) => Promise<T>,
    body?: Blob | ArrayBuffer): Promise<T> {
    const headers: Record<string, string> = {};
    const token = options.getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers["Content-Type"] = "application/dxf";
    let response: Response;
    try {
      response = await (options.fetch ?? fetch)(baseUrl() + path, { method, headers, body });
    } catch {
      throw new ApiError(0, "network_error");
    }
    if (!response.ok) throw new ApiError(response.status, errorCode(await response.json().catch(() => null)));
    return read(response);
  }

  const id = encodeURIComponent;
  return {
    setupStatus: () => call<SetupStatus>("GET", "/setup/status"),
    /** First run of the Windows edition: creates the one local account. */
    setup: (username: string, password: string, display_name?: string) =>
      call<ProfileOut>("POST", "/setup", { username, password, display_name: display_name || null }),
    register: (email: string, password: string, display_name: string) =>
      call<ProfileOut>("POST", "/auth/register", { email, password, display_name }),
    login: (email: string, password: string) =>
      call<SessionOut>("POST", "/auth/login", { email, password }),
    logout: () => call<void>("POST", "/auth/logout"),
    me: () => call<ProfileOut>("GET", "/auth/me"),
    requestPasswordReset: (email: string) =>
      call<AcceptedOut>("POST", "/auth/password-reset/request", { email }),
    confirmPasswordReset: (token: string, password: string) =>
      call<void>("POST", "/auth/password-reset/confirm", { token, password }),
    listProjects: (deleted = false) =>
      call<ProjectSummary[]>("GET", `/projects?deleted=${deleted}`),
    createProject: (name: string) => call<ProjectSummary>("POST", "/projects", { name }),
    readProject: (projectId: string) => call<ProjectDetail>("GET", `/projects/${id(projectId)}`),
    saveVersion: (projectId: string, base_version: number, model: BuildingModel) =>
      call<ProjectSummary>("POST", `/projects/${id(projectId)}/versions`, { base_version, model }),
    /** Autosave: the unsaved state, replaced on every call. Not a version. */
    saveDraft: (projectId: string, base_version: number, model: BuildingModel) =>
      call<DraftOut>("PUT", `/projects/${id(projectId)}/draft`, { base_version, model }),
    /** Rejects with code "draft_not_found" when there is none for the current version. */
    readDraft: (projectId: string) => call<DraftOut>("GET", `/projects/${id(projectId)}/draft`),
    deleteDraft: (projectId: string) => call<void>("DELETE", `/projects/${id(projectId)}/draft`),
    deleteProject: (projectId: string) => call<void>("DELETE", `/projects/${id(projectId)}`),
    undeleteProject: (projectId: string) =>
      call<ProjectSummary>("POST", `/projects/${id(projectId)}/undelete`),
    /** The saved version as a DXF file. */
    exportDxf: (projectId: string) =>
      raw("GET", `/projects/${id(projectId)}/export.dxf`, (r) => r.blob()),
    /** A proposed model and a report; nothing is stored until the model is saved as a version. With a level, the drawings are put on it. */
    previewDxf: (projectId: string, file: Blob | ArrayBuffer, units?: string, levelId?: string) => {
      const query = [units ? `units=${encodeURIComponent(units)}` : "", levelId ? `level=${encodeURIComponent(levelId)}` : ""]
        .filter(Boolean).join("&");
      return raw<DxfPreview>("POST", `/projects/${id(projectId)}/dxf/preview${query ? `?${query}` : ""}`, (r) => r.json(), file);
    },
  };
}

export type ApiClient = ReturnType<typeof createClient>;
