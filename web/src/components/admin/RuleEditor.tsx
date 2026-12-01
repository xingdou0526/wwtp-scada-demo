import { useState, type FormEvent } from "react";
import { GitBranch, History, Pencil, Save, ShieldCheck, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveLimits, type RuleHistoryEntry, type RuleLimits, type RuleMeta, type SaveLimitsResponse } from "@/lib/admin";
import { formatDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";

type LimitKey = keyof RuleLimits;

const FIELD_GROUPS: {
  title: string;
  description: string;
  fields: readonly { key: LimitKey; label: string; unit: string; step: string }[];
}[] = [
  {
    title: "安全红线与分级步长",
    description: "约束 DO 目标可调边界、常规与高负荷应急单次步长及风机供氧上下限。",
    fields: [
      { key: "doSetpointMin", label: "DO 目标下限", unit: "mg/L", step: "0.1" },
      { key: "doSetpointMax", label: "DO 目标上限", unit: "mg/L", step: "0.1" },
      { key: "doSetpointStep", label: "常规调整步长", unit: "mg/L", step: "0.1" },
      { key: "emergencyStep", label: "高负荷应急步长", unit: "mg/L", step: "0.1" },
      { key: "airflowMin", label: "风量下限", unit: "m³/h", step: "1" },
      { key: "airflowMax", label: "风量上限", unit: "m³/h", step: "1" },
    ],
  },
  {
    title: "多参数耦合判定阈值",
    description: "联动进水氨氮总负荷、出水总氮与水温保护，避免单一指标误判。",
    fields: [
      { key: "nh4InternalLimit", label: "出水氨氮内控值", unit: "mg/L", step: "0.1" },
      { key: "tnInternalLimit", label: "出水总氮内控值", unit: "mg/L", step: "0.1" },
      { key: "lowTempThreshold", label: "低温保护水温", unit: "℃", step: "1" },
      { key: "lowLoadNh4Max", label: "低负荷氨氮总负荷上限", unit: "kg/h", step: "1" },
    ],
  },
  {
    title: "调节节奏与复评约束",
    description: "控制两次建议执行的冷却间隔及效果自动复评采样时间。",
    fields: [
      { key: "minExecuteInterval", label: "最小调节间隔", unit: "仿真分钟", step: "1" },
      { key: "reviewAfter", label: "执行后复评等待", unit: "仿真分钟", step: "1" },
    ],
  },
];

const ALL_KEYS = FIELD_GROUPS.flatMap((group) => group.fields.map((f) => f.key));

const COUPLING_RULES = [
  {
    code: "R-AER-01A / 01B",
    title: "DO × 真实氨氮总负荷 × 出水氨氮",
    summary: "常规低氧按小步长微调；高氨氮冲击或出水逼近内控时启用应急步长，暴雨稀释不误判低负荷。",
  },
  {
    code: "R-AER-02 / 03",
    title: "DO × 出水总氮 × 出水氨氮",
    summary: "低负荷节能下调同时兼顾总氮；过曝气导致总氮超内控且氨氮有裕量时，主动控氧防破坏反硝化。",
  },
  {
    code: "R-AER-04",
    title: "水温 × DO × 出水氨氮",
    summary: "低于低温阈值时保护硝化底线（不激进降 DO）；低温且 DO 正常但氨氮升高时拦截无效加曝气。",
  },
];

function ruleDraft(limits: RuleLimits) {
  return Object.fromEntries(ALL_KEYS.map((key) => [key, String(limits[key])])) as Record<LimitKey, string>;
}

export function RuleEditor({
  limits,
  ruleMeta,
  ruleHistory = [],
  setpoint,
  onSaved,
}: {
  limits: RuleLimits;
  ruleMeta?: RuleMeta;
  ruleHistory?: RuleHistoryEntry[];
  setpoint?: number;
  onSaved: (saved: SaveLimitsResponse) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => ruleDraft(limits));
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>();

  function startEdit() {
    setDraft(ruleDraft(limits));
    setFeedback(undefined);
    setEditing(true);
  }

  function cancelEdit() {
    setDraft(ruleDraft(limits));
    setFeedback(undefined);
    setEditing(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || busy) return;
    setFeedback(undefined);
    if (Object.values(draft).some((value) => !value.trim())) {
      setFeedback({ message: "请填写所有规则参数", error: true });
      return;
    }
    setBusy(true);
    try {
      const next = Object.fromEntries(ALL_KEYS.map((key) => [key, Number(draft[key])])) as unknown as RuleLimits;
      const previousVersion = ruleMeta?.version;
      const saved = await saveLimits(next);
      setDraft(ruleDraft(saved.limits));
      setEditing(false);
      onSaved(saved);
      setFeedback({
        message: saved.ruleMeta.version === previousVersion
          ? "参数未发生变化，保持当前规则版本"
          : `规则参数已生效（当前版本 ${saved.ruleMeta.version}）`,
      });
    } catch (cause) {
      setFeedback({ message: (cause as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="z-10 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-card px-4 py-3.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-2.5">
          <h3 className="text-base font-semibold">多参数曝气规则闭环</h3>
          <Badge variant="outline" className="gap-1 font-mono">
            <GitBranch aria-hidden className="size-3.5 text-primary" />
            {ruleMeta?.version ?? "v1.0"}
          </Badge>
          {setpoint !== undefined && <Badge variant="secondary">当前 DO 目标 {setpoint.toFixed(1)} mg/L</Badge>}
          <Badge variant="secondary" className={editing ? "bg-primary/10 text-primary" : "text-muted-foreground"}>
            {editing ? "编辑中" : "只读模式"}
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          {editing ? (
            <>
              <Button key="rule-cancel" type="button" size="sm" variant="outline" disabled={busy} onClick={cancelEdit}>
                <X aria-hidden className="size-3.5" /> 取消
              </Button>
              <Button key="rule-save" type="submit" form="rule-editor-form" size="sm" disabled={busy}>
                <Save aria-hidden className="size-3.5" /> {busy ? "保存中…" : "保存规则"}
              </Button>
            </>
          ) : (
            <Button key="rule-edit" type="button" size="sm" onClick={startEdit}>
              <Pencil aria-hidden className="size-3.5" /> 编辑参数
            </Button>
          )}
        </div>
      </header>

      {feedback && (
        <p
          role={feedback.error ? "alert" : "status"}
          className={cn(
            "shrink-0 border-b px-4 py-2 text-sm sm:px-6",
            feedback.error ? "bg-critical/8 text-critical" : "bg-success/8 text-success",
          )}
        >
          {feedback.message}
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="max-w-5xl space-y-5">
          <section aria-label="多参数耦合规则摘要" className="grid gap-3 md:grid-cols-3">
            {COUPLING_RULES.map((item) => (
              <div key={item.code} className="space-y-1 rounded-lg border bg-muted/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-primary">{item.code}</span>
                  <Badge variant="secondary" className="h-5 bg-success/10 px-1.5 text-[11px] text-success">
                    <ShieldCheck aria-hidden className="mr-0.5 size-3" /> 已启用
                  </Badge>
                </div>
                <p className="text-xs font-semibold text-foreground">{item.title}</p>
                <p className="text-xs leading-relaxed text-muted-foreground">{item.summary}</p>
              </div>
            ))}
          </section>

          <form id="rule-editor-form" className="space-y-5" noValidate onSubmit={submit}>
            {FIELD_GROUPS.map((group) => (
              <fieldset
                key={group.title}
                className={cn(
                  "space-y-3 rounded-xl border p-4",
                  editing ? "border-primary/35 bg-primary/[0.02]" : "border-border",
                )}
              >
                <legend className="px-1.5 text-sm font-semibold">{group.title}</legend>
                <p className="text-xs text-muted-foreground">{group.description}</p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {group.fields.map(({ key, label, unit, step }) => (
                    <div key={key} className="space-y-1.5 rounded-lg border bg-muted/65 p-3">
                      <Label htmlFor={`rule-${key}`} className="text-xs text-muted-foreground">{label}</Label>
                      <div className="flex h-9 items-center gap-2">
                        <Input
                          id={`rule-${key}`}
                          type="number"
                          min={0}
                          step={step}
                          value={editing ? draft[key] : String(limits[key])}
                          readOnly={!editing}
                          aria-readonly={!editing}
                          tabIndex={editing ? 0 : -1}
                          disabled={busy}
                          onWheel={(event) => event.currentTarget.blur()}
                          className={cn(
                            "h-9 tabular-nums transition-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none",
                            editing
                              ? "border-input bg-card px-3 text-sm font-medium shadow-xs"
                              : "pointer-events-none border-transparent bg-transparent px-0 text-base font-semibold text-foreground shadow-none",
                          )}
                          onChange={(event) => setDraft((previous) => ({ ...previous, [key]: event.target.value }))}
                        />
                        <span className="shrink-0 text-xs text-muted-foreground">{unit}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </fieldset>
            ))}
          </form>

          {ruleHistory.length > 0 && (
            <section aria-label="规则版本变更记录" className="space-y-2 border-t pt-4">
              <h4 className="flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
                <History aria-hidden className="size-4" /> 近期版本变更记录
              </h4>
              <ul className="space-y-2">
                {ruleHistory.slice(0, 5).map((entry) => (
                  <li key={`${entry.version}-${entry.updatedAt}`} className="rounded-lg border bg-muted/40 px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-foreground">
                        <span className="mr-1.5 font-mono text-primary">{entry.version}</span>
                        {entry.changes.map((c) => `${c.label} ${c.from}→${c.to}`).join("；")}
                      </span>
                      <span className="text-muted-foreground">
                        {entry.updatedBy || "系统"} · {entry.updatedAt ? formatDateTime(entry.updatedAt) : "—"}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
