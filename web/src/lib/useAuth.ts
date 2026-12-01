import { useCallback, useEffect, useRef, useState } from "react";
import { subscribeUnauthorized } from "@/lib/api";
import { fetchCurrentUser, logoutAccount, type AuthUser } from "@/lib/auth";
import type { AppRoute } from "@/lib/router";

export type AuthStatus = "checking" | "authenticated" | "unauthenticated";

export function useAuth(route: AppRoute, replaceRoute: (next: AppRoute) => void) {
  const [status, setStatus] = useState<AuthStatus>("checking");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const returnRouteRef = useRef<"control" | "admin">(route === "admin" ? "admin" : "control");
  const statusRef = useRef<AuthStatus>(status);
  const loggingOutRef = useRef(false);
  statusRef.current = status;

  useEffect(() => {
    if (route === "admin" || route === "control") returnRouteRef.current = route;
  }, [route]);

  useEffect(() => {
    const controller = new AbortController();
    fetchCurrentUser(controller.signal)
      .then((current) => {
        if (controller.signal.aborted) return;
        if (current) {
          setUser(current);
          setStatus("authenticated");
        } else {
          setUser(null);
          setStatus("unauthenticated");
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setUser(null);
        setStatus("unauthenticated");
        setNotice("暂时无法连接后端服务，请确认服务正常后重试登录");
      });
    return () => controller.abort();
  }, []);

  useEffect(() => subscribeUnauthorized(() => {
    // 主动退出或当前本就未登录时，不弹“登录状态已失效”提示
    if (loggingOutRef.current || statusRef.current !== "authenticated") return;
    setUser(null);
    setStatus("unauthenticated");
    setNotice("登录状态已失效，请重新登录");
  }), []);

  useEffect(() => {
    if (status === "unauthenticated" && route !== "login") {
      replaceRoute("login");
    } else if (status === "authenticated" && route === "login") {
      replaceRoute(returnRouteRef.current);
    }
  }, [status, route, replaceRoute]);

  const handleLoginSuccess = useCallback((nextUser: AuthUser) => {
    loggingOutRef.current = false;
    setNotice(null);
    setUser(nextUser);
    setStatus("authenticated");
    replaceRoute(returnRouteRef.current);
  }, [replaceRoute]);

  const handleLogout = useCallback(async () => {
    loggingOutRef.current = true;
    try {
      await logoutAccount();
    } catch {
      // 网络异常时依然清理本地登录态，避免停留在受保护页面
    }
    returnRouteRef.current = "control";
    setNotice(null);
    setUser(null);
    setStatus("unauthenticated");
    replaceRoute("login");
  }, [replaceRoute]);

  return { status, user, notice, handleLoginSuccess, handleLogout };
}
