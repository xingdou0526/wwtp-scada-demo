// API 封装与统一未登录拦截
import { withBasePath } from "@/lib/base-path";
import type { StateResponse } from "@/lib/types";
export { formatClock, formatDateTime, formatTick } from "@/lib/time";

const unauthorizedListeners = new Set<() => void>();

export function subscribeUnauthorized(listener: () => void) {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

export function notifyUnauthorized() {
  for (const listener of unauthorizedListeners) listener();
}

export function apiUrl(path: string) {
  if (/^https?:\/\//i.test(path)) return path;
  return withBasePath(path);
}

export async function fetchState(signal?: AbortSignal): Promise<StateResponse> {
  const r = await fetch(apiUrl("/api/state"), { signal, credentials: "same-origin" });
  if (r.status === 401) {
    notifyUnauthorized();
    throw new Error("登录状态已失效，请重新登录");
  }
  if (!r.ok) throw new Error("state fetch failed");
  return r.json();
}

export async function requestJson<T>(
  url: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal; skipAuthRedirect?: boolean } = {},
): Promise<T> {
  const { method, body, signal, skipAuthRedirect = false } = options;
  const r = await fetch(apiUrl(url), {
    method,
    signal,
    credentials: "same-origin",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  if (r.status === 401 && !skipAuthRedirect) {
    notifyUnauthorized();
  }
  if (!r.ok || data === null) throw new Error(data?.error || "请求失败，请检查仿真服务后重试");
  return data;
}

export function postJson<T = unknown>(url: string, body?: unknown) {
  return requestJson<T>(url, { method: "POST", body });
}

export interface OperationSnapshot {
  tick: number;
  clockMinutes?: number;
  do: number;
  doSetpoint: number;
  airflow: number;
  power: number;
  effNh4: number;
  effTn?: number;
}

export interface OperationFeedbackInput {
  operatorNote: string;
  evaluation: string;
  effective: boolean | null;
}

export interface OperationRecord {
  id: string;
  adviceId: string;
  ruleCode?: string;
  experienceId?: string | null;
  title: string;
  knowledgeRef?: string;
  executeTime: string;
  operator?: string;
  before: OperationSnapshot;
  during: {
    from: number;
    to: number;
    reasons: { label: string; value: string }[];
    forecast: {
      doRange?: string;
      responseMinutes?: string;
      nh4Trend?: string;
      energyDeltaPct?: string;
    };
  };
  after: OperationSnapshot | null;
  reviewDueTick: number;
  reviewInterrupted?: "reset" | "restart";
  operatorNote: string;
  feedback: (Omit<OperationFeedbackInput, "operatorNote"> & { updatedAt: string }) | null;
}

export async function fetchOperations(signal: AbortSignal): Promise<OperationRecord[]> {
  const response = await fetch(apiUrl("/api/operations"), { signal, credentials: "same-origin" });
  if (response.status === 401) {
    notifyUnauthorized();
    throw new Error("登录状态已失效，请重新登录");
  }
  if (!response.ok) throw new Error("读取操作记录失败");
  const data = await response.json();
  return data.operations;
}

export async function saveOperationFeedback(id: string, feedback: OperationFeedbackInput): Promise<OperationRecord> {
  const data = await postJson<{ ok: true; operation: OperationRecord }>(`/api/operations/${encodeURIComponent(id)}/feedback`, feedback);
  return data.operation;
}
