// 服务端登录鉴权与会话管理：零外部依赖，支持根路径与子路径部署
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import express from "express";

const SESSION_COOKIE = "wwtp_session";
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 1000;
const RATE_WINDOW_MS = 60 * 1000;
const MAX_FAILURES_PER_WINDOW = 20;
const MAX_FAILURE_TRACKED = 1000;

function sha256(text) {
  return createHash("sha256").update(String(text)).digest();
}

function safeEqual(a, b) {
  return timingSafeEqual(sha256(a), sha256(b));
}

function getCookieValues(header, targetName) {
  const values = [];
  if (typeof header !== "string" || !header) return values;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key !== targetName) continue;
    const rawVal = part.slice(idx + 1).trim();
    if (!rawVal) continue;
    try {
      values.push(decodeURIComponent(rawVal));
    } catch {
      values.push(rawVal);
    }
  }
  return values;
}

function isSecureRequest(req) {
  if (req.secure) return true;
  const proto = req.get?.("x-forwarded-proto");
  if (typeof proto !== "string") return false;
  return proto.split(",")[0].trim().toLowerCase() === "https";
}

function formatCookie(name, value, { maxAge, path, secure }) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${path || "/"}`,
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function createAuth({
  username = process.env.WWTP_ADMIN_USER || "admin",
  password = process.env.WWTP_ADMIN_PASS || "admin123",
  role = "系统管理员",
  cookiePath = "/",
  ttlMs = DEFAULT_TTL_MS,
  maxFailureTracked = MAX_FAILURE_TRACKED,
  onLogout,
} = {}) {
  const sessions = new Map();
  const failures = new Map();

  function pruneSessions(now = Date.now()) {
    for (const [token, session] of sessions) {
      if (session.expiresAt <= now) sessions.delete(token);
    }
    if (sessions.size <= MAX_SESSIONS) return;
    const overflow = sessions.size - MAX_SESSIONS;
    let removed = 0;
    for (const token of sessions.keys()) {
      sessions.delete(token);
      removed += 1;
      if (removed >= overflow) break;
    }
  }

  function pruneFailures(now = Date.now()) {
    for (const [key, record] of failures) {
      if (now - record.startedAt > RATE_WINDOW_MS) failures.delete(key);
    }
    if (failures.size <= maxFailureTracked) return;
    const overflow = failures.size - maxFailureTracked;
    let removed = 0;
    for (const key of failures.keys()) {
      failures.delete(key);
      removed += 1;
      if (removed >= overflow) break;
    }
  }

  function clientKey(req) {
    return req.ip || req.socket?.remoteAddress || "unknown";
  }

  function isRateLimited(key, now = Date.now()) {
    const record = failures.get(key);
    if (!record) return false;
    if (now - record.startedAt > RATE_WINDOW_MS) {
      failures.delete(key);
      return false;
    }
    return record.count >= MAX_FAILURES_PER_WINDOW;
  }

  function recordFailure(key, now = Date.now()) {
    const record = failures.get(key);
    if (!record || now - record.startedAt > RATE_WINDOW_MS) {
      failures.set(key, { count: 1, startedAt: now });
      pruneFailures(now);
      return;
    }
    record.count += 1;
  }

  function getSession(req) {
    const tokens = getCookieValues(req.headers?.cookie, SESSION_COOKIE);
    const now = Date.now();
    for (const token of tokens) {
      const session = sessions.get(token);
      if (!session) continue;
      if (session.expiresAt <= now) {
        sessions.delete(token);
        continue;
      }
      return { token, ...session };
    }
    return null;
  }

  function requireAuth(req, res, next) {
    const session = getSession(req);
    if (!session) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(401).json({ ok: false, error: "登录状态已失效，请重新登录" });
    }
    req.user = { username: session.username, role: session.role };
    req.sessionToken = session.token;
    next();
  }

  const routes = express.Router();
  routes.use(express.json({ limit: "8kb" }));

  routes.get("/me", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const session = getSession(req);
    if (!session) return res.json({ authenticated: false, user: null });
    res.json({
      authenticated: true,
      user: { username: session.username, role: session.role },
    });
  });

  routes.post("/login", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const key = clientKey(req);
    if (isRateLimited(key)) {
      return res.status(429).json({ ok: false, error: "登录尝试过于频繁，请稍后再试" });
    }
    const rawUser = req.body?.username;
    const rawPass = req.body?.password;
    if (typeof rawUser !== "string" || typeof rawPass !== "string") {
      return res.status(400).json({ ok: false, error: "请输入账号和密码" });
    }
    const inputUser = rawUser.trim();
    if (!inputUser || !rawPass) {
      return res.status(400).json({ ok: false, error: "请输入账号和密码" });
    }
    const userOk = safeEqual(inputUser, username);
    const passOk = safeEqual(rawPass, password);
    if (!userOk || !passOk) {
      recordFailure(key);
      return res.status(401).json({ ok: false, error: "账号或密码错误" });
    }
    failures.delete(key);
    const now = Date.now();
    pruneSessions(now);
    const token = randomBytes(32).toString("base64url");
    sessions.set(token, { username, role, createdAt: now, expiresAt: now + ttlMs });
    res.setHeader(
      "Set-Cookie",
      formatCookie(SESSION_COOKIE, token, {
        maxAge: Math.floor(ttlMs / 1000),
        path: cookiePath,
        secure: isSecureRequest(req),
      }),
    );
    res.json({ ok: true, user: { username, role } });
  });

  routes.post("/logout", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const tokens = getCookieValues(req.headers?.cookie, SESSION_COOKIE);
    for (const token of tokens) {
      if (sessions.delete(token)) onLogout?.(token);
    }
    res.setHeader(
      "Set-Cookie",
      formatCookie(SESSION_COOKIE, "", {
        maxAge: 0,
        path: cookiePath,
        secure: isSecureRequest(req),
      }),
    );
    res.json({ ok: true });
  });

  return {
    routes,
    requireAuth,
    getSession,
    stats() {
      return { sessions: sessions.size, failures: failures.size };
    },
    clearSessions() {
      sessions.clear();
      failures.clear();
    },
  };
}
