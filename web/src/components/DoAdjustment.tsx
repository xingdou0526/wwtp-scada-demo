import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, CheckCircle2, RefreshCw, SlidersHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { DO_ADJUSTMENT, type DoAdjustmentAdvice } from "@/lib/advice";
import { postJson } from "@/lib/api";
import type { StateResponse } from "@/lib/types";

const CUSTOM_NOTE_VALUE = "__custom__";
const EMPTY_NOTE_VALUE = "__none__";

const RAISE_NOTE_OPTIONS = [
  "已核对进水氨氮负荷与 DO 走势，同意按建议上调 DO 目标值保达标",
  "高负荷冲击持续，已确认风机有增风裕量，同步在原中控上调目标值",
  "出水氨氮逼近内控上限，优先按建议提曝气稳住硝化，30 分钟后复核",
  "已结合交接班情况与现场巡检核实，按建议上调 DO 目标值",
  "参考历史同类冲击经验，先按建议执行上调并同步盯控出水总氮",
] as const;

const LOWER_NOTE_OPTIONS = [
  "已核对低负荷进水与出水氨氮裕量，同意按建议小步下调 DO 目标值降耗",
  "夜间好氧区 DO 持续富余，现场风量平稳，同步在原中控下调目标值",
  "为防过曝气推高出水总氮，已确认出水氨氮裕量充足并执行控氧下调",
  "已参考历史低负荷成功经验，按建议小步回调并在 30 分钟后复评",
  "当前负荷平稳无冲击迹象，同意小步下调 DO 目标值并密切跟踪曲线",
] as const;

export function DoAdjustment({ advice, currentSetpoint, available, hasNewAdvice, onSwitchToLatest, onRefresh, onClose, children }: {
  advice: DoAdjustmentAdvice | null;
  currentSetpoint: number;
  available: boolean;
  hasNewAdvice: boolean;
  onSwitchToLatest: () => void;
  onRefresh: (snapshot?: StateResponse) => Promise<void>;
  onClose: () => void;
  children: ReactNode;
}) {
  const isLower = Boolean(advice && advice.to < advice.from);
  const presetOptions = isLower ? LOWER_NOTE_OPTIONS : RAISE_NOTE_OPTIONS;
  const panel = useRef<HTMLElement>(null);
  const customInput = useRef<HTMLTextAreaElement>(null);
  const [noteMode, setNoteMode] = useState<string>(presetOptions[0]);
  const [customNote, setCustomNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [executed, setExecuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const disabled = !available || busy;
  const isCustom = noteMode === CUSTOM_NOTE_VALUE;
  const resolvedNote = noteMode === EMPTY_NOTE_VALUE ? "" : isCustom ? customNote.trim() : noteMode;
  const unavailableMessage = hasNewAdvice
    ? "检测到新的可执行调节建议，可立即切换核对。"
    : advice
      ? "当前建议已不可执行，请查看智能体侧栏的最新状态。"
      : "暂无可执行的调节建议。智能体给出可执行建议后，可在此核对并确认。";

  useEffect(() => {
    panel.current?.focus();
  }, []);

  function handleModeChange(value: string) {
    setNoteMode(value);
    if (value === CUSTOM_NOTE_VALUE) {
      window.requestAnimationFrame(() => customInput.current?.focus());
    }
  }

  async function execute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!advice || disabled || executed) return;
    setBusy(true);
    setError(null);
    let snapshot: StateResponse | undefined;
    try {
      const res = await postJson<{ ok: true; snapshot?: StateResponse }>(
        `/api/advice/${encodeURIComponent(advice.id)}/execute`,
        { operatorNote: resolvedNote },
      );
      snapshot = res.snapshot;
      setExecuted(true);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      await onRefresh(snapshot);
      setBusy(false);
    }
  }

  return (
    <section
      id={DO_ADJUSTMENT.panelId}
      ref={panel}
      tabIndex={-1}
      aria-labelledby="biological-adjustment-title"
      className="advice-enter scroll-m-4 space-y-3 rounded-xl border border-primary/25 bg-card p-4 shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 id="biological-adjustment-title" className="flex items-center gap-2 text-sm font-semibold">
            <SlidersHorizontal aria-hidden className="size-4 text-primary" /> {DO_ADJUSTMENT.stageName} · {DO_ADJUSTMENT.label}调节
          </h4>
          <Badge variant="outline" className="border-warning/40 bg-warning/10 text-[11px] font-normal text-warning">
            仅演示模拟 · 正式版不控设备
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          {children}
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onClose}>收起</Button>
        </div>
      </header>
      {advice ? (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-muted px-3 py-2 text-sm tabular-nums">
            <span className="text-muted-foreground">调节前 <strong className="ml-1 text-foreground">{advice.from.toFixed(1)}</strong> mg/L</span>
            <ArrowRight aria-hidden className="size-4 text-primary" />
            <span className="text-muted-foreground">{executed ? "已调至" : "建议调至"} <strong className="ml-1 text-foreground">{advice.to.toFixed(1)}</strong> mg/L</span>
          </div>
          {executed ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="status" className="flex items-center gap-2 text-sm font-semibold text-success">
                <CheckCircle2 aria-hidden className="size-4 shrink-0" /> 已执行调节，{advice.reviewMinutes} 仿真分钟后复评。
              </p>
              {hasNewAdvice && (
                <Button type="button" size="sm" variant="outline" onClick={onSwitchToLatest}>
                  <RefreshCw aria-hidden className="size-3.5" /> 加载最新建议
                </Button>
              )}
            </div>
          ) : (
            <form aria-labelledby="biological-adjustment-title" className="space-y-3" onSubmit={execute}>
              <div className="space-y-1.5">
                <Label htmlFor="biological-operator-note">人工确认备注（可选）</Label>
                <p id="biological-note-hint" className="text-xs text-muted-foreground">
                  可从下方快速选择常用现场说明，或切换为「自定义输入」手写备注，提交后写入操作记录。
                </p>
                <Select name="operatorNotePreset" value={noteMode} disabled={disabled} onValueChange={handleModeChange}>
                  <SelectTrigger
                    id="biological-operator-note"
                    aria-describedby="biological-note-hint"
                    className="h-auto min-h-9 bg-card text-left whitespace-normal"
                  >
                    <SelectValue placeholder="请选择或自定义备注" />
                  </SelectTrigger>
                  <SelectContent position="popper" className="max-w-[calc(100vw-2rem)]">
                    <SelectGroup>
                      <SelectLabel>{isLower ? "常用控氧降耗备注" : "常用提曝气保达标备注"}</SelectLabel>
                      {presetOptions.map((option) => (
                        <SelectItem key={option} value={option} className="whitespace-normal leading-snug">
                          {option}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                    <SelectSeparator />
                    <SelectGroup>
                      <SelectLabel>其他方式</SelectLabel>
                      <SelectItem value={CUSTOM_NOTE_VALUE}>自定义输入…</SelectItem>
                      <SelectItem value={EMPTY_NOTE_VALUE}>暂不填写备注</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
              {isCustom && (
                <div className="space-y-1.5">
                  <Label htmlFor="biological-operator-custom-note">自定义备注内容</Label>
                  <Textarea
                    ref={customInput}
                    id="biological-operator-custom-note"
                    name="customOperatorNote"
                    value={customNote}
                    onChange={(event) => setCustomNote(event.target.value)}
                    aria-describedby="biological-custom-note-hint"
                    placeholder="请输入现场核查情况或人工调节说明（最多 1000 字）"
                    rows={2}
                    maxLength={1000}
                    disabled={disabled}
                  />
                  <p id="biological-custom-note-hint" className="text-xs text-muted-foreground">
                    提交后将原样写入操作记录，留空则按无备注提交。
                  </p>
                </div>
              )}
              {error && <p role="alert" className="text-sm text-critical">{error}</p>}
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" size="sm" className="w-24" disabled={disabled}>{busy ? "执行中…" : "确认调节"}</Button>
                {hasNewAdvice && (
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onSwitchToLatest}>
                    <RefreshCw aria-hidden className="size-3.5" /> 加载最新建议
                  </Button>
                )}
                <p className={available || busy ? "text-xs text-muted-foreground" : "text-xs text-warning"}>
                  {available || busy
                    ? `仅用于仿真演示调后效果（正式实施不写入控制功能，实际调节在原中控平台完成），${advice.reviewMinutes} 仿真分钟后复评。`
                    : unavailableMessage}
                </p>
              </div>
            </form>
          )}
        </>
      ) : (
        <>
          <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground tabular-nums">
            当前{DO_ADJUSTMENT.label} <strong className="ml-1 text-foreground">{currentSetpoint.toFixed(1)}</strong> mg/L
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="text-sm text-muted-foreground">{unavailableMessage}</p>
            {hasNewAdvice && (
              <Button type="button" size="sm" variant="outline" onClick={onSwitchToLatest}>
                <RefreshCw aria-hidden className="size-3.5" /> 加载最新建议
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
