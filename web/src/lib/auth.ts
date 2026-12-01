// 前端登录态与鉴权请求封装
import { requestJson } from "@/lib/api";

export interface AuthUser {
  username: string;
  role: string;
}

interface MeResponse {
  authenticated: boolean;
  user: AuthUser | null;
}

interface LoginResponse {
  ok: true;
  user: AuthUser;
}

export async function fetchCurrentUser(signal?: AbortSignal): Promise<AuthUser | null> {
  const data = await requestJson<MeResponse>("/api/auth/me", { signal, skipAuthRedirect: true });
  return data.authenticated ? data.user : null;
}

export async function loginAccount(username: string, password: string): Promise<AuthUser> {
  const data = await requestJson<LoginResponse>("/api/auth/login", {
    method: "POST",
    body: { username, password },
    skipAuthRedirect: true,
  });
  return data.user;
}

export async function logoutAccount(): Promise<void> {
  await requestJson<{ ok: true }>("/api/auth/logout", {
    method: "POST",
    skipAuthRedirect: true,
  });
}
