import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { TrendChart } from "@/components/TrendChart";
import type { HistoryPoint } from "@/lib/types";
import { STATUS_LABEL, type Stage, type Status } from "@/components/process/stages";

export function StageStatus({ status }: { status: Status }) {
  return (
    <Badge variant="outline" data-status={status} className="stage-status gap-1.5 px-2 py-0.5 text-[11px]">
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {STATUS_LABEL[status]}
    </Badge>
  );
}

export function StageDetails({ stage, history, children }: { stage: Stage; history: HistoryPoint[]; children: ReactNode }) {
  const { title, icon: Icon, metrics, status = "normal", trend } = stage;
  const [label, value, unit] = metrics[0];
  return (
    <Dialog>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto bg-card sm:max-w-[42rem]">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle className="flex items-center gap-2"><Icon aria-hidden className="size-5 text-primary" /> {title}</DialogTitle>
          {stage.description ? (
            <DialogDescription>{stage.description}</DialogDescription>
          ) : (
            <DialogDescription className="sr-only">{title}详细指标与趋势</DialogDescription>
          )}
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <StageStatus status={status} />
          {stage.note && <p className="text-sm text-muted-foreground">{stage.note}</p>}
        </div>
        <dl className={metrics.length === 3 ? "grid grid-cols-1 gap-2 sm:grid-cols-3" : "grid grid-cols-1 gap-2 sm:grid-cols-2"}>
          {metrics.map(([metric, reading, suffix]) => (
            <div key={metric} className="rounded-lg border bg-muted p-3">
              <dt className="text-xs text-muted-foreground">{metric}</dt>
              <dd className="mt-1 font-semibold tabular-nums">{reading}{suffix && <span className="ml-1 text-xs font-normal text-muted-foreground">{suffix}</span>}</dd>
            </div>
          ))}
        </dl>
        {stage.referenceMetrics && stage.referenceMetrics.length > 0 && (
          <div className="space-y-2">
            {stage.referenceTitle && <p className="text-xs font-medium text-muted-foreground">{stage.referenceTitle}</p>}
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {stage.referenceMetrics.map(([metric, reading, suffix]) => (
                <div key={metric} className="rounded-lg border border-dashed bg-muted/55 px-3 py-2.5">
                  <dt className="text-[11px] text-muted-foreground">{metric}</dt>
                  <dd className="mt-1 text-sm font-semibold tabular-nums">{reading}{suffix && <span className="ml-1 text-[11px] font-normal text-muted-foreground">{suffix}</span>}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {trend && (
          <TrendChart
            title={label}
            unit={unit ?? ""}
            current={value}
            color={trend.color}
            reference={trend.reference}
            points={history.map((sample) => sample[trend.key] ?? null)}
            clockMinutes={history.map((sample) => sample.clockMinutes)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
