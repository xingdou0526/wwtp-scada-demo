import { useRef, useState, type FormEvent } from "react";
import { AlertCircle, Droplets, Eye, EyeOff, Lock, ShieldCheck, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiUrl } from "@/lib/api";
import { loginAccount, type AuthUser } from "@/lib/auth";

interface FieldErrors {
  username?: string;
  password?: string;
}

function validateUsername(value: string) {
  return value.trim() ? undefined : "请输入登录账号";
}

function validatePassword(value: string) {
  return value ? undefined : "请输入登录密码";
}

export function LoginPage({
  notice,
  onSuccess,
}: {
  notice?: string | null;
  onSuccess: (user: AuthUser) => void;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [touched, setTouched] = useState({ username: false, password: false });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  function handleUsernameChange(next: string) {
    setUsername(next);
    if (submitError) setSubmitError(null);
    if (fieldErrors.username && !validateUsername(next)) {
      setFieldErrors((prev) => ({ ...prev, username: undefined }));
    }
  }

  function handlePasswordChange(next: string) {
    setPassword(next);
    if (submitError) setSubmitError(null);
    if (fieldErrors.password && !validatePassword(next)) {
      setFieldErrors((prev) => ({ ...prev, password: undefined }));
    }
  }

  function handleBlur(field: "username" | "password") {
    if (!touched[field]) return;
    setFieldErrors((prev) => ({
      ...prev,
      [field]: field === "username" ? validateUsername(username) : validatePassword(password),
    }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const nextErrors: FieldErrors = {
      username: validateUsername(username),
      password: validatePassword(password),
    };
    setFieldErrors(nextErrors);
    setSubmitError(null);

    if (nextErrors.username) {
      usernameRef.current?.focus();
      return;
    }
    if (nextErrors.password) {
      passwordRef.current?.focus();
      return;
    }

    setBusy(true);
    try {
      const user = await loginAccount(username.trim(), password);
      onSuccess(user);
    } catch (cause) {
      setSubmitError((cause as Error).message || "登录失败，请重试");
      passwordRef.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  const bannerMessage = submitError || notice;

  return (
    <div className="app-canvas flex min-h-dvh flex-col overflow-y-auto px-4 py-6 sm:justify-center sm:px-6 sm:py-10">
      <main className="page-enter mx-auto w-full max-w-md space-y-5">
        <header className="flex flex-col items-center gap-3 text-center">
          <span className="grid size-12 place-items-center rounded-2xl border border-primary/30 bg-card text-primary shadow-sm">
            <Droplets aria-hidden className="size-6" />
          </span>
          <div className="space-y-1">
            <h1 id="login-title" className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              水质净化厂智能曝气辅助决策
            </h1>
            <p className="text-sm text-muted-foreground">
              大亚湾第一水质净化厂三期 MBR · 辅助决策中控平台
            </p>
          </div>
        </header>

        <section className="rounded-2xl border bg-card p-6 shadow-sm sm:p-7">
          <form
            method="post"
            action={apiUrl("/api/auth/login")}
            aria-labelledby="login-title"
            noValidate
            onSubmit={handleSubmit}
            className="space-y-5"
          >
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-foreground">运行账号登录</h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                请使用授权账号登录中控台与后台，调节动作将自动记录操作人。
              </p>
            </div>

            {bannerMessage && (
              <div
                role="alert"
                aria-live="assertive"
                className="flex items-start gap-2 rounded-lg border border-critical/35 bg-critical/8 px-3 py-2.5 text-sm text-critical"
              >
                <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>{bannerMessage}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="login-username" className="text-sm font-medium">
                登录账号 <span aria-hidden="true" className="text-critical">*</span>
              </Label>
              <div className="relative">
                <User aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={usernameRef}
                  id="login-username"
                  name="username"
                  type="text"
                  value={username}
                  autoComplete="username"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="next"
                  required
                  placeholder="请输入账号"
                  aria-invalid={Boolean(fieldErrors.username)}
                  aria-describedby={fieldErrors.username ? "login-username-error" : undefined}
                  className="h-12 bg-card pl-10 text-base"
                  onChange={(event) => {
                    if (!touched.username) setTouched((prev) => ({ ...prev, username: true }));
                    handleUsernameChange(event.target.value);
                  }}
                  onBlur={() => handleBlur("username")}
                />
              </div>
              {fieldErrors.username && (
                <p id="login-username-error" className="flex items-center gap-1.5 text-xs text-critical">
                  <AlertCircle aria-hidden className="size-3.5 shrink-0" />
                  <span>{fieldErrors.username}</span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="login-password" className="text-sm font-medium">
                登录密码 <span aria-hidden="true" className="text-critical">*</span>
              </Label>
              <div className="relative">
                <Lock aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={passwordRef}
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  autoComplete="current-password"
                  enterKeyHint="done"
                  required
                  placeholder="请输入密码"
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? "login-password-error" : undefined}
                  className="h-12 bg-card pr-12 pl-10 text-base"
                  onChange={(event) => {
                    if (!touched.password) setTouched((prev) => ({ ...prev, password: true }));
                    handlePasswordChange(event.target.value);
                  }}
                  onBlur={() => handleBlur("password")}
                />
                <button
                  type="button"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  aria-describedby="login-password-toggle-warning"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showPassword ? <EyeOff aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
                </button>
                <span id="login-password-toggle-warning" className="sr-only">
                  注意：开启后将在屏幕上明文显示密码。
                </span>
              </div>
              {fieldErrors.password && (
                <p id="login-password-error" className="flex items-center gap-1.5 text-xs text-critical">
                  <AlertCircle aria-hidden className="size-3.5 shrink-0" />
                  <span>{fieldErrors.password}</span>
                </p>
              )}
            </div>

            <Button type="submit" disabled={busy} className="h-12 w-full text-base font-medium">
              {busy ? "正在验证…" : "登录中控台"}
            </Button>
          </form>
        </section>

        <footer className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
          <ShieldCheck aria-hidden className="size-4 shrink-0 text-success" />
          <span>AI 仅提供辅助建议，设备调节由值班人员确认执行</span>
        </footer>
      </main>
    </div>
  );
}
