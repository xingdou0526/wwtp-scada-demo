import { useState, type FormEvent } from "react";
import { ArrowRight, CheckCircle2, PauseCircle, Pencil, PlayCircle, Save, Trash2, X } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  deleteExperience, EXPERIENCE_TAG_OPTIONS, updateExperience, type ExperienceCase,
} from "@/lib/experiences";
import { formatDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";

const COMPARE_ROWS = [
  { key: "do", label: "好氧区 DO", unit: "mg/L", digits: 2 },
  { key: "airflow", label: "曝气风量", unit: "m³/h", digits: 0 },
  { key: "effNh4", label: "出水氨氮", unit: "mg/L", digits: 2 },
  { key: "effTn", label: "出水总氮", unit: "mg/L", digits: 2 },
  { key: "power", label: "风机功率", unit: "kW", digits: 1 },
] as const;

export function ExperienceDetail({ experience, onUpdated, onDeleted }: {
  experience: ExperienceCase;
  onUpdated: (saved: ExperienceCase) => void;
  onDeleted: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(experience.title);
  const [summary, setSummary] = useState(experience.summary);
  const [tags, setTags] = useState<string[]>(experience.tags);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function startEdit() {
    if (experience.enabled || busy) return;
    setTitle(experience.title);
    setSummary(experience.summary);
    setTags(experience.tags);
    setMessage("");
    setError("");
    setEditing(true);
  }

  function toggleTag(tag: string) {
    setTags((prev) => {
      if (prev.includes(tag)) return prev.length > 1 ? prev.filter((t) => t !== tag) : prev;
      return prev.length >= 4 ? prev : [...prev, tag];
    });
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setMessage("");
    if (!title.trim() || !summary.trim()) {
      setError("请填写经验标题与心得内容");
      return;
    }
    setBusy(true);
    try {
      const saved = await updateExperience(experience.id, {
        title: title.trim(),
        summary: summary.trim(),
        tags,
      });
      setEditing(false);
      onUpdated(saved);
      setMessage("经验案例已更新");
    } catch (cause) {
      setError((cause as Error).message || "更新失败");
    } finally {
      setBusy(false);
    }
  }

  async function toggleEnabled() {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const saved = await updateExperience(experience.id, { enabled: !experience.enabled });
      onUpdated(saved);
      setMessage(saved.enabled ? "已恢复参与相似工况参考" : "已停用该经验的自动参考");
    } catch (cause) {
      setError((cause as Error).message || "操作失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await deleteExperience(experience.id);
      onDeleted(experience.id);
    } catch (cause) {
      setError((cause as Error).message || "删除失败");
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-semibold text-primary">{experience.id}</span>
          <Badge variant="secondary" className={experience.enabled ? "bg-success/10 text-success" : "text-muted-foreground"}>
            {experience.enabled ? "参与决策参考" : "已停用参考"}
          </Badge>
          <Badge variant="outline" className="text-[11px] font-normal">
            {experience.sourceType === "operation" ? `源自 ${experience.operationId}` : "典型预置案例"}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {editing ? (
            <>
              <Button key="exp-cancel" type="button" size="sm" variant="outline" disabled={busy} onClick={() => setEditing(false)}>
                <X aria-hidden className="size-3.5" /> 取消
              </Button>
              <Button key="exp-save" type="submit" form="experience-edit-form" size="sm" disabled={busy}>
                <Save aria-hidden className="size-3.5" /> {busy ? "保存中…" : "保存"}
              </Button>
            </>
          ) : (
            <>
              <Button key="exp-toggle" type="button" size="sm" variant="outline" disabled={busy} onClick={() => void toggleEnabled()}>
                {experience.enabled
                  ? <><PauseCircle aria-hidden className="size-3.5" /> 停用参考</>
                  : <><PlayCircle aria-hidden className="size-3.5" /> 启用参考</>}
              </Button>
              <Button
                key="exp-edit"
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || experience.enabled}
                title={experience.enabled ? "启用参考中，请先停用参考后再编辑" : "编辑经验标题、标签与心得"}
                onClick={startEdit}
              >
                <Pencil aria-hidden className="size-3.5" /> 编辑
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    key="exp-delete"
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-muted-foreground hover:text-critical"
                    disabled={busy || experience.enabled}
                    title={experience.enabled ? "启用参考中，请先停用参考后再删除" : "删除该经验案例"}
                  >
                    <Trash2 aria-hidden className="size-3.5" /> 删除
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>确认删除该经验案例？</AlertDialogTitle>
                    <AlertDialogDescription>
                      删除「{experience.title}」后将不再参与同类工况参考，原始操作记录不受影响。
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>取消</AlertDialogCancel>
                    <AlertDialogAction onClick={() => void handleDelete()}>确认删除</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </>
          )}
        </div>
      </header>

      {(message || error) && (
        <p role={error ? "alert" : "status"} className={cn("shrink-0 border-b px-4 py-2 text-xs sm:px-5", error ? "bg-critical/8 text-critical" : "bg-success/8 text-success")}>
          {error || message}
        </p>
      )}

      <article className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
        {editing ? (
          <form id="experience-edit-form" onSubmit={saveEdit} noValidate className="space-y-4 rounded-xl border border-primary/30 bg-primary/[0.02] p-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-exp-title">经验标题</Label>
              <Input id="edit-exp-title" value={title} maxLength={80} disabled={busy} className="bg-card" onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <span className="text-sm font-medium">工况标签</span>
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
                        selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground",
                      )}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-exp-summary">经验心得与适用提示</Label>
              <Textarea id="edit-exp-summary" rows={3} maxLength={600} disabled={busy} value={summary} className="bg-card" onChange={(e) => setSummary(e.target.value)} />
            </div>
          </form>
        ) : (
          <div className="space-y-2.5">
            <h3 className="text-base font-semibold text-foreground">{experience.title}</h3>
            <div className="flex flex-wrap items-center gap-1.5">
              {experience.tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="text-xs font-normal">{tag}</Badge>
              ))}
              <span className="text-xs text-muted-foreground">
                · 确认人 {experience.confirmedBy} · {formatDateTime(experience.createdAt)}
              </span>
            </div>
            <div className="rounded-lg border bg-muted/60 p-3 text-sm leading-relaxed text-foreground">
              <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-primary">
                <CheckCircle2 aria-hidden className="size-3.5" /> 人工确认经验心得
              </p>
              <p>{experience.summary}</p>
            </div>
          </div>
        )}

        <section className="space-y-2 rounded-lg border bg-muted/40 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold">调节动作与工况画像</h4>
            <span className="inline-flex items-center gap-1.5 rounded-md bg-card px-2.5 py-1 text-sm font-semibold text-primary tabular-nums">
              DO 目标 {experience.action.from.toFixed(1)} <ArrowRight aria-hidden className="size-3.5" /> {experience.action.to.toFixed(1)} mg/L
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs tabular-nums sm:grid-cols-4">
            <div className="rounded bg-card px-2.5 py-2"><span className="text-muted-foreground">进水流量</span><strong className="mt-0.5 block text-sm">{experience.context.flow} m³/h</strong></div>
            <div className="rounded bg-card px-2.5 py-2"><span className="text-muted-foreground">进水氨氮负荷</span><strong className="mt-0.5 block text-sm">{experience.context.infNh4Load} kg/h</strong></div>
            <div className="rounded bg-card px-2.5 py-2"><span className="text-muted-foreground">进水水温</span><strong className="mt-0.5 block text-sm">{experience.context.temp} ℃</strong></div>
            <div className="rounded bg-card px-2.5 py-2"><span className="text-muted-foreground">复评窗口</span><strong className="mt-0.5 block text-sm">{experience.outcome.reviewMinutes} 仿真分钟</strong></div>
          </div>
        </section>

        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold">实测复评效果</h4>
            <span className="text-xs text-success">{experience.outcome.headline}</span>
          </div>
          <div className="rounded-lg border">
            <Table className="text-xs tabular-nums sm:text-sm">
              <TableHeader className="bg-muted">
                <TableRow>
                  <TableHead scope="col" className="h-9 px-2.5">评估指标</TableHead>
                  <TableHead scope="col" className="h-9 px-2.5 text-right">调节前</TableHead>
                  <TableHead scope="col" className="h-9 px-2.5 text-right">复评时</TableHead>
                  <TableHead scope="col" className="h-9 px-2.5 text-right">变化</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {COMPARE_ROWS.map(({ key, label, unit, digits }) => {
                  const beforeVal = experience.context[key];
                  const afterVal = experience.outcome[key];
                  const delta = Number((afterVal - beforeVal).toFixed(digits));
                  return (
                    <TableRow key={key}>
                      <th scope="row" className="px-2.5 py-2 text-left font-medium">
                        {label}<span className="ml-1 text-muted-foreground">{unit}</span>
                      </th>
                      <TableCell className="px-2.5 py-2 text-right">{beforeVal.toFixed(digits)}</TableCell>
                      <TableCell className="px-2.5 py-2 text-right font-semibold">{afterVal.toFixed(digits)}</TableCell>
                      <TableCell className="px-2.5 py-2 text-right">{delta > 0 ? `+${delta.toFixed(digits)}` : delta.toFixed(digits)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </section>
      </article>
    </div>
  );
}
