import { useEffect, useState } from "react";
import { BarChart3, RefreshCw, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requestJson } from "@/lib/api";
import type { CompareResponse, CompareScenario } from "@/lib/types";
import { cn } from "@/lib/utils";

const MONTHLY_WEEKS = [
  { label: "第 1 周", baseline: 9120, assisted: 8690 },
  { label: "第 2 周", baseline: 8960, assisted: 8510 },
  { label: "第 3 周", baseline: 9240, assisted: 8820 },
  { label: "第 4 周", baseline: 8920, assisted: 8480 },
] as const;

const MONTHLY_BASE_KWH = MONTHLY_WEEKS.reduce((sum, w) => sum + w.baseline, 0);
const MONTHLY_AI_KWH = MONTHLY_WEEKS.reduce((sum, w) => sum + w.assisted, 0);
const MONTHLY_SAVED_KWH = MONTHLY_BASE_KWH - MONTHLY_AI_KWH;
const MONTHLY_SAVED_PCT = ((MONTHLY_SAVED_KWH / MONTHLY_BASE_KWH) * 100).toFixed(1);

function formatDelta(value: number, unit: string, digits: number) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(digits)} ${unit}`;
}

function ShockCompareCard({ item }: { item: CompareScenario }) {
  const { fixed, assisted, delta } = item;
  const reducedOver = delta.overLimitMinutes < 0;
  const reducedNh4 = delta.maxNh4 < -0.005;

  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold">进水氨氮冲击保达标</h3>
          <p className="text-xs leading-relaxed text-muted-foreground">
            模拟 60 分钟高氨氮冲击并持续观测 180 仿真分钟，验证多参数分级提曝气对压低出水峰值与缩短超内控上限时长的作用。
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {reducedOver && (
            <Badge variant="secondary" className="bg-success/10 text-success">
              超内控上限减少 {Math.abs(delta.overLimitMinutes)} min
            </Badge>
          )}
          {reducedNh4 && (
            <Badge variant="secondary" className="bg-success/10 text-success">
              氨氮峰值 {delta.maxNh4.toFixed(2)} mg/L
            </Badge>
          )}
          <Badge variant="outline" className="tabular-nums">人工确认 {assisted.operations} 次</Badge>
        </div>
      </header>
      <div className="rounded-lg border">
        <Table className="text-xs tabular-nums sm:text-sm">
          <TableHeader className="bg-muted">
            <TableRow>
              <TableHead scope="col" className="h-9 px-2.5">评估指标</TableHead>
              <TableHead scope="col" className="h-9 px-2.5 text-right">常规运行（DO 目标值 {fixed.finalSetpoint.toFixed(1)}）</TableHead>
              <TableHead scope="col" className="h-9 px-2.5 text-right">AI 辅助决策</TableHead>
              <TableHead scope="col" className="h-9 px-2.5 text-right">差值</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <th scope="row" className="px-2.5 py-2 text-left font-medium">好氧区最低 DO 测量值</th>
              <TableCell className="px-2.5 py-2 text-right">{fixed.minDo.toFixed(2)} mg/L</TableCell>
              <TableCell className="px-2.5 py-2 text-right font-semibold">{assisted.minDo.toFixed(2)} mg/L</TableCell>
              <TableCell className={cn("px-2.5 py-2 text-right font-medium", delta.minDo > 0 ? "text-success" : "")}>
                {formatDelta(delta.minDo, "mg/L", 2)}
              </TableCell>
            </TableRow>
            <TableRow>
              <th scope="row" className="px-2.5 py-2 text-left font-medium">出水氨氮峰值</th>
              <TableCell className="px-2.5 py-2 text-right">{fixed.maxNh4.toFixed(2)} mg/L</TableCell>
              <TableCell className="px-2.5 py-2 text-right font-semibold">{assisted.maxNh4.toFixed(2)} mg/L</TableCell>
              <TableCell className={cn("px-2.5 py-2 text-right font-medium", delta.maxNh4 < 0 ? "text-success" : "")}>
                {formatDelta(delta.maxNh4, "mg/L", 2)}
              </TableCell>
            </TableRow>
            <TableRow>
              <th scope="row" className="px-2.5 py-2 text-left font-medium">出水总氮峰值</th>
              <TableCell className="px-2.5 py-2 text-right">{fixed.maxTn.toFixed(2)} mg/L</TableCell>
              <TableCell className="px-2.5 py-2 text-right font-semibold">{assisted.maxTn.toFixed(2)} mg/L</TableCell>
              <TableCell className={cn("px-2.5 py-2 text-right font-medium", delta.maxTn < 0 ? "text-success" : delta.maxTn > 0.2 ? "text-warning" : "")}>
                {formatDelta(delta.maxTn, "mg/L", 2)}
              </TableCell>
            </TableRow>
            <TableRow>
              <th scope="row" className="px-2.5 py-2 text-left font-medium">出水超内控上限时长</th>
              <TableCell className="px-2.5 py-2 text-right">{fixed.overLimitMinutes} min</TableCell>
              <TableCell className="px-2.5 py-2 text-right font-semibold">{assisted.overLimitMinutes} min</TableCell>
              <TableCell className={cn("px-2.5 py-2 text-right font-medium", delta.overLimitMinutes < 0 ? "text-success" : "")}>
                {delta.overLimitMinutes > 0 ? `+${delta.overLimitMinutes}` : delta.overLimitMinutes} min
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

function MonthlyEnergyCard() {
  const maxBar = 9800;

  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <Zap aria-hidden className="size-4 text-primary" /> 近 30 天曝气电耗对比
          </h3>
          <p className="text-xs leading-relaxed text-muted-foreground">
            电耗优化体现为长周期综合收益（低谷精准降耗与高峰保达标净效），以下为按单系列日均工况推演的近一月参考对照。
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="secondary" className="bg-success/10 text-success tabular-nums">
            预计月节电 {MONTHLY_SAVED_PCT}%（-{MONTHLY_SAVED_KWH.toLocaleString()} kWh）
          </Badge>
          <Badge variant="outline" className="text-muted-foreground">长周期示例推演</Badge>
        </div>
      </header>

      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="rounded-lg border bg-muted/60 px-3 py-2.5">
          <dt className="text-xs text-muted-foreground">常规运行月电耗</dt>
          <dd className="mt-1 text-base font-semibold tabular-nums">
            {MONTHLY_BASE_KWH.toLocaleString()}<span className="ml-1 text-xs font-normal text-muted-foreground">kWh</span>
          </dd>
        </div>
        <div className="rounded-lg border bg-muted/60 px-3 py-2.5">
          <dt className="text-xs text-muted-foreground">AI 辅助决策月电耗</dt>
          <dd className="mt-1 text-base font-semibold text-primary tabular-nums">
            {MONTHLY_AI_KWH.toLocaleString()}<span className="ml-1 text-xs font-normal text-muted-foreground">kWh</span>
          </dd>
        </div>
        <div className="rounded-lg border border-success/25 bg-success/5 px-3 py-2.5">
          <dt className="text-xs text-muted-foreground">近 30 天预计节电</dt>
          <dd className="mt-1 text-base font-semibold text-success tabular-nums">
            -{MONTHLY_SAVED_KWH.toLocaleString()}<span className="ml-1 text-xs font-normal">kWh（-{MONTHLY_SAVED_PCT}%）</span>
          </dd>
        </div>
      </dl>

      <div className="space-y-2 rounded-lg border bg-muted/35 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">分周曝气电耗趋势（kWh）</span>
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block size-2.5 rounded-xs bg-muted-foreground/35" />常规运行
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block size-2.5 rounded-xs bg-primary" />AI 辅助决策
            </span>
          </span>
        </div>
        <div className="space-y-2.5 pt-1">
          {MONTHLY_WEEKS.map((week) => {
            const saved = week.baseline - week.assisted;
            return (
              <div key={week.label} className="grid grid-cols-[3.5rem_1fr_5.5rem] items-center gap-2.5 text-xs tabular-nums">
                <span className="text-muted-foreground">{week.label}</span>
                <div className="space-y-1">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-muted-foreground/35" style={{ width: `${(week.baseline / maxBar) * 100}%` }} />
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${(week.assisted / maxBar) * 100}%` }} />
                  </div>
                </div>
                <span className="text-right font-medium text-success">-{saved} kWh</span>
              </div>
            );
          })}
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        说明：当前为按单系列日均水量与风机稳态功率推演的近一月演示参考；正式上线后对接现场鼓风机分项电表，按实际月度累计电耗与吨水电耗统计。
      </p>
    </section>
  );
}

function CompareBody() {
  const [data, setData] = useState<CompareResponse | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    requestJson<CompareResponse>("/api/compare", { signal: controller.signal })
      .then((res) => { if (!controller.signal.aborted) setData(res); })
      .catch((cause) => { if (!controller.signal.aborted) setError((cause as Error).message); });
    return () => controller.abort();
  }, [attempt]);

  if (error) {
    return (
      <div className="flex items-center gap-3 py-6">
        <p role="alert" className="text-sm text-critical">{error}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>重试</Button>
      </div>
    );
  }
  if (!data) {
    return <p role="status" className="py-12 text-center text-sm text-muted-foreground">正在测算相同工况下的效果对比…</p>;
  }

  const shockScenario = data.scenarios.find((item) => item.key === "shock") ?? data.scenarios[0];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
        <span>
          基于当前后台规则参数（氨氮内控上限 {data.nh4InternalLimit} mg/L{data.tnInternalLimit !== undefined ? `、总氮内控上限 ${data.tnInternalLimit} mg/L` : ""}），在相同进水工况下各运行 {data.durationMinutes} 仿真分钟。
        </span>
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setAttempt((n) => n + 1)}>
          <RefreshCw aria-hidden className="size-3.5" /> 重新测算
        </Button>
      </div>
      {shockScenario && <ShockCompareCard item={shockScenario} />}
      <MonthlyEnergyCard />
    </div>
  );
}

export function EffectCompareDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" className="gap-1.5 text-xs">
          <BarChart3 aria-hidden className="size-3.5 text-primary" /> 效果对比
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>曝气辅助决策效果对比</DialogTitle>
          <DialogDescription>从「短期抗冲击保达标」与「近 30 天长周期曝气电耗」两个维度评估辅助决策价值。</DialogDescription>
        </DialogHeader>
        <CompareBody />
      </DialogContent>
    </Dialog>
  );
}
