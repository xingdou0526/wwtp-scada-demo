import { useEffect, useRef, useState, type ReactNode } from "react";
import { Activity } from "lucide-react";
import { DoAdjustment } from "@/components/DoAdjustment";
import { ProcessDiagram } from "@/components/process/ProcessDiagram";
import { StageDetails } from "@/components/process/StageCards";
import { buildProcessStages } from "@/components/process/stages";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DO_ADJUSTMENT, type DoAdjustmentAdvice } from "@/lib/advice";
import type { RuleLimits } from "@/lib/admin";
import type { HistoryPoint, SimState, StateResponse } from "@/lib/types";

export function ProcessFlow({ state, limits, history, adjustment, focusAdjustmentTick = 0, sessionVersion = 0, onRefresh, children }: {
  state: SimState;
  limits: RuleLimits;
  history: HistoryPoint[];
  adjustment: DoAdjustmentAdvice | null;
  focusAdjustmentTick?: number;
  sessionVersion?: number;
  onRefresh: (snapshot?: StateResponse) => Promise<void>;
  children?: ReactNode;
}) {
  const [selection, setSelection] = useState<{ advice: DoAdjustmentAdvice | null } | null>(null);
  const adjustmentRef = useRef(adjustment);
  adjustmentRef.current = adjustment;
  const openedAdvice = selection?.advice ?? null;
  const { biologicalStage, process } = buildProcessStages(state, limits);
  const attention = process.filter(({ passive, status }) => !passive && status && status !== "normal").length;

  useEffect(() => {
    setSelection(null);
  }, [sessionVersion]);

  useEffect(() => {
    if (!focusAdjustmentTick) return;
    setSelection({ advice: adjustmentRef.current });
    window.requestAnimationFrame(() => {
      const panel = document.getElementById(DO_ADJUSTMENT.panelId);
      panel?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      panel?.focus();
    });
  }, [focusAdjustmentTick]);

  function openAdjustment() {
    if (!selection || (adjustment && adjustment.id !== openedAdvice?.id)) {
      setSelection({ advice: adjustment });
    } else {
      document.getElementById(DO_ADJUSTMENT.panelId)?.focus();
    }
  }

  function closeAdjustment() {
    setSelection(null);
    document.getElementById(DO_ADJUSTMENT.nodeId)?.focus();
  }

  return (
    <section aria-labelledby="process-heading" className="monitor-layout flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="process-heading" className="text-xl font-semibold tracking-tight">工艺总览</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className={attention ? "border-warning/40 bg-warning/10 text-warning" : "border-success/35 bg-success/10 text-success"}>
            <Activity aria-hidden className="size-3.5" /> {attention ? `${attention} 个环节需关注` : "环节状态正常"}
          </Badge>
          <Button asChild variant="outline" size="sm" className="lg:hidden">
            <a href="#advice-panel">查看建议</a>
          </Button>
        </div>
      </header>
      <ProcessDiagram
        stages={process}
        history={history}
        adjustmentOpen={selection !== null}
        onOpenAdjustment={openAdjustment}
      />
      {selection && (
        <DoAdjustment
          key={openedAdvice?.id ?? "none"}
          advice={openedAdvice}
          currentSetpoint={state.bio.doSetpoint}
          available={openedAdvice !== null && adjustment?.id === openedAdvice.id && adjustment.from === openedAdvice.from && adjustment.to === openedAdvice.to}
          hasNewAdvice={adjustment !== null && adjustment.id !== openedAdvice?.id}
          onSwitchToLatest={() => setSelection({ advice: adjustment })}
          onRefresh={onRefresh}
          onClose={closeAdjustment}
        >
          <StageDetails stage={biologicalStage} history={history}>
            <Button type="button" variant="outline" size="sm">查看完整指标</Button>
          </StageDetails>
        </DoAdjustment>
      )}
      {children}
    </section>
  );
}
