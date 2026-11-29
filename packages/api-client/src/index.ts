import type {
  AcceptedOut, BuildingModel, ProfileOut, ProjectDetail, ProjectSummary, SessionOut,
} from "./types.gen.js";

export type * from "./types.gen.js";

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
  baseUrl: string;
  getToken: () => string | null;
  fetch?: typeof fetch;
}

export function createClient(options: ClientOptions) {
  const base = `${options.baseUrl.replace(/\/+$/, "")}/api/v1`;

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    const token = options.getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let response: Response;
    try {
      response = await (options.fetch ?? fetch)(base + path, {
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

  const id = encodeURIComponent;
  return {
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
    deleteProject: (projectId: string) => call<void>("DELETE", `/projects/${id(projectId)}`),
    undeleteProject: (projectId: string) =>
      call<ProjectSummary>("POST", `/projects/${id(projectId)}/undelete`),
  };
}

export type ApiClient = ReturnType<typeof createClient>;
