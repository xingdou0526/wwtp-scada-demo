import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Moon, RotateCcw, Sparkles, Waves, Zap } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { FaultState, PresetKey, ScenarioState } from "@/lib/types";

const PRESETS: { key: PresetKey; label: string; title: string }[] = [
  { key: "shock", label: "① 冲击保达标", title: "复位并进入进水氨氮冲击待调节状态" },
  { key: "night", label: "② 低负荷降耗", title: "复位并进入低负荷工况待降耗下调状态" },
  { key: "fault", label: "③ 异常防误调", title: "复位并进入 DO 与风量仪表异常拦截调节状态" },
];

const SCENARIOS = [
  { key: "shock", label: "进水氨氮冲击", icon: Zap },
  { key: "night", label: "夜间低负荷", icon: Moon },
] as const;

const FAULT_LABELS: { key: keyof FaultState; label: string }[] = [
  { key: "doDrift", label: "DO 探头漂移" },
  { key: "doStuck", label: "DO 数值卡死" },
  { key: "doSpike", label: "DO 瞬时跳变" },
  { key: "doOffline", label: "DO 数据中断" },
  { key: "airflowFeedback", label: "曝气风量信号异常" },
];

interface Props {
  scenario: ScenarioState;
  fault: FaultState;
  activePreset: PresetKey | null;
  onScenario: (key: keyof ScenarioState, enabled: boolean) => Promise<void> | void;
  onClearFaults: () => Promise<void> | void;
  onPreset: (preset: PresetKey) => Promise<void> | void;
  onReset: () => Promise<void> | void;
}

export function ScenarioBar({ scenario, fault, activePreset, onScenario, onClearFaults, onPreset, onReset }: Props) {
  const [expanded, setExpanded] = useState(() => window.matchMedia("(min-width: 768px)").matches);
  const [resetting, setResetting] = useState(false);
  const [clearingFaults, setClearingFaults] = useState(false);
  const scenarioActive = SCENARIOS.filter(({ key }) => Boolean(scenario[key])).length;
  const activeFaults = FAULT_LABELS.filter(({ key }) => Boolean(fault[key]));

  async function confirmReset() {
    if (resetting) return;
    setResetting(true);
    try {
      await onReset();
    } finally {
      setResetting(false);
    }
  }

  async function handleClearFaults() {
    if (clearingFaults) return;
    setClearingFaults(true);
    try {
      await onClearFaults();
    } finally {
      setClearingFaults(false);
    }
  }

  return (
    <section aria-label="工况模拟控制" className="control-panel rounded-xl border">
      <header className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
        <div className="flex flex-wrap items-center gap-2">
          <Waves aria-hidden className="size-4 text-primary" />
          <h2 className="text-sm font-semibold">工况模拟</h2>
          {scenarioActive > 0 && <Badge variant="secondary">外部因素 {scenarioActive}</Badge>}
          {activeFaults.length > 0 && (
            <Badge variant="outline" className="gap-1 border-warning/40 bg-warning/10 text-warning">
              <AlertTriangle aria-hidden className="size-3" /> 仪表异常 {activeFaults.length}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground" disabled={resetting}>
                <RotateCcw aria-hidden className="size-3.5" /> 复位
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>确认复位仿真工况？</AlertDialogTitle>
                <AlertDialogDescription>
                  复位将清空当前外部因素与仪表异常、重置 DO 目标值与仿真时钟，并中断当前待处理建议和待复评操作（历史记录仍会保留）。
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>取消</AlertDialogCancel>
                <AlertDialogAction onClick={() => void confirmReset()}>确认复位</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Button
            type="button" size="sm" variant="ghost" className="w-25 text-muted-foreground"
            aria-controls="scenario-controls" aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "收起控制" : "展开控制"}
            <ChevronDown aria-hidden className={expanded ? "size-3.5 rotate-180 transition-transform" : "size-3.5 transition-transform"} />
          </Button>
        </div>
      </header>
      <div id="scenario-controls" className="disclosure-grid" data-open={expanded} aria-hidden={!expanded} inert={!expanded}>
        <div className="min-h-0 overflow-hidden">
          <div className="flex flex-wrap items-end gap-x-5 gap-y-2.5 border-t px-3 py-2.5 sm:px-4">
            <section aria-label="快捷剧本" className="space-y-1.5">
              <h3 className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                <Sparkles aria-hidden className="size-3 text-primary" /> 快捷演示剧本
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map(({ key, label, title }) => {
                  const isActive = activePreset === key;
                  return (
                    <Button
                      key={key}
                      type="button"
                      size="sm"
                      variant={isActive ? "default" : "outline"}
                      aria-pressed={isActive}
                      title={title}
                      onClick={() => void onPreset(key)}
                    >
                      {label}
                    </Button>
                  );
                })}
              </div>
            </section>
            <section aria-label="外部因素" className="space-y-1.5">
              <h3 className="text-[11px] font-medium text-muted-foreground">外部因素</h3>
              <div className="flex flex-wrap gap-1.5">
                {SCENARIOS.map(({ key, label, icon: Icon }) => (
                  <Button key={key} type="button" size="sm" variant={scenario[key] ? "secondary" : "outline"} className="w-29"
                    aria-pressed={Boolean(scenario[key])} onClick={() => void onScenario(key, !scenario[key])}>
                    <Icon aria-hidden /> {label}
                  </Button>
                ))}
              </div>
            </section>
            {activeFaults.length > 0 && (
              <section aria-label="当前模拟异常" className="space-y-1.5">
                <h3 className="flex items-center gap-1 text-[11px] font-medium text-warning">
                  <AlertTriangle aria-hidden className="size-3" /> 当前模拟仪表异常（已拦截曝气调节）
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeFaults.map(({ key, label }) => (
                    <Badge key={key} variant="outline" className="h-8 border-warning/40 bg-warning/10 px-2.5 text-xs font-medium text-warning">
                      {label}
                    </Badge>
                  ))}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={clearingFaults}
                    className="border-success/40 text-success hover:bg-success/10 hover:text-success"
                    onClick={() => void handleClearFaults()}
                  >
                    <CheckCircle2 aria-hidden className="size-3.5" /> 恢复仪表正常
                  </Button>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
