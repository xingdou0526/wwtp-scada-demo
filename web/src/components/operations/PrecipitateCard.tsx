import { useState, type FormEvent } from "react";
import { Award, CheckCircle2, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { OperationRecord } from "@/lib/api";
import { EXPERIENCE_TAG_OPTIONS, precipitateExperience } from "@/lib/experiences";
import { cn } from "@/lib/utils";

function defaultTagsFor(operation: OperationRecord): string[] {
  const from = operation.during.from;
  const to = operation.during.to;
  const tags: string[] = [];
  if (to > from) {
    if (/冲击|高负荷/.test(operation.title)) tags.push("进水氨氮冲击");
    else tags.push("常规低氧");
  } else {
    if (/总氮/.test(operation.title)) tags.push("过曝气控总氮");
    if (/低负荷|节能/.test(operation.title)) {
      tags.push("夜间低负荷", "节能降耗");
    }
  }
  if (!tags.length) tags.push(to > from ? "进水氨氮冲击" : "夜间低负荷");
  return tags;
}

function defaultTitleFor(operation: OperationRecord) {
  const base = operation.title.replace(/^建议/, "");
  return `${base}（${operation.during.from.toFixed(1)}→${operation.during.to.toFixed(1)}）`;
}

function defaultSummaryFor(operation: OperationRecord) {
  const feedback = operation.feedback?.evaluation?.trim();
  const note = operation.operatorNote?.trim();
  if (feedback) return feedback;
  if (note) return note;
  return `经复评与人工核对有效：相似工况下将 DO 目标从 ${operation.during.from.toFixed(1)} 调至 ${operation.during.to.toFixed(1)} mg/L。`;
}

export function PrecipitateCard({
  operation,
  onPrecipitated,
}: {
  operation: OperationRecord;
  onPrecipitated: (experienceId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(() => defaultTitleFor(operation));
  const [tags, setTags] = useState<string[]>(() => defaultTagsFor(operation));
  const [summary, setSummary] = useState(() => defaultSummaryFor(operation));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (operation.experienceId) {
    return (
      <section aria-label="经验沉淀状态" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success/30 bg-success/8 px-3.5 py-3">
        <div className="flex items-start gap-2">
          <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
          <div className="space-y-0.5 text-sm">
            <p className="font-semibold text-success">
              已由人工确认沉淀为经验案例（<span className="font-mono">{operation.experienceId}</span>）
            </p>
            <p className="text-xs text-muted-foreground">
              后续再次出现相似工况时，该经验将自动匹配并展示在 AI 辅助建议中供值班人员参考。
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (!operation.after) {
    return (
      <section aria-label="经验沉淀状态" className="rounded-lg border bg-muted/50 px-3.5 py-2.5 text-xs text-muted-foreground">
        经验沉淀：需待 30 仿真分钟自动复评完成并由人工确认「有效」后，方可沉淀进经验案例库。
      </section>
    );
  }

  if (operation.feedback?.effective !== true) {
    return (
      <section aria-label="经验沉淀状态" className="rounded-lg border bg-muted/50 px-3.5 py-2.5 text-xs text-muted-foreground">
        经验沉淀：请先在上方人工反馈中选择建议有效性为「有效」并保存，经人工确认后再沉淀为可复用经验。
      </section>
    );
  }

  function startPrecipitate() {
    setTitle(defaultTitleFor(operation));
    setTags(defaultTagsFor(operation));
    setSummary(defaultSummaryFor(operation));
    setError("");
    setOpen(true);
  }

  function toggleTag(tag: string) {
    setTags((prev) => {
      if (prev.includes(tag)) return prev.length > 1 ? prev.filter((item) => item !== tag) : prev;
      return prev.length >= 4 ? prev : [...prev, tag];
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (!title.trim() || !summary.trim()) {
      setError("请填写经验标题与经验心得");
      return;
    }
    setBusy(true);
    try {
      const created = await precipitateExperience({
        operationId: operation.id,
        title: title.trim(),
        summary: summary.trim(),
        tags,
      });
      setOpen(false);
      onPrecipitated(created.id);
    } catch (cause) {
      setError((cause as Error).message || "沉淀失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="经验沉淀确认" className="space-y-3 rounded-xl border border-primary/30 bg-primary/[0.03] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h4 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Award aria-hidden className="size-4 text-primary" /> 人工确认沉淀为经验案例
          </h4>
          <p className="text-xs text-muted-foreground">
            该笔调节已完成复评并经人工确认有效，确认沉淀后将在同类工况下自动辅助参考。
          </p>
        </div>
        {!open && (
          <Button type="button" size="sm" onClick={startPrecipitate}>
            <Sparkles aria-hidden className="size-3.5" /> 沉淀为经验案例
          </Button>
        )}
      </div>

      {open && (
        <form onSubmit={handleSubmit} noValidate className="space-y-3 border-t pt-3">
          <div className="space-y-1.5">
            <Label htmlFor="exp-title">经验标题</Label>
            <Input
              id="exp-title"
              value={title}
              maxLength={80}
              disabled={busy}
              className="bg-card"
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <span className="text-sm font-medium">工况标签（1~4 个，用于同类工况匹配）</span>
            <div className="flex flex-wrap gap-1.5">
              {EXPERIENCE_TAG_OPTIONS.map((tag) => {
                const selected = tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={selected}
                    disabled={busy}
                    onClick={() => toggleTag(tag)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-xs font-medium",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground",
                    )}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="exp-summary">经验心得与适用提示</Label>
            <Textarea
              id="exp-summary"
              rows={3}
              maxLength={600}
              disabled={busy}
              value={summary}
              className="bg-card"
              placeholder="概括本次调节生效的关键条件与注意事项"
              onChange={(event) => setSummary(event.target.value)}
            />
          </div>
          {error && <p role="alert" className="text-xs text-critical">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={busy}>
              <CheckCircle2 aria-hidden className="size-3.5" /> {busy ? "沉淀中…" : "确认沉淀入库"}
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setOpen(false)}>
              <X aria-hidden className="size-3.5" /> 取消
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
