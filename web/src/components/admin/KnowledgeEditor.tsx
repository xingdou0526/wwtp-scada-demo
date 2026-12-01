import { useState, type ChangeEvent } from "react";
import type { CatalogActions } from "@/components/admin/Catalog";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { KNOWLEDGE_FILE_LIMIT, type KnowledgeEntry, type KnowledgeInput } from "@/lib/admin";

const KNOWLEDGE_SCENES: Record<string, string> = {
  "KB-AER-001": "提曝气与负荷观察",
  "KB-AER-002": "仪表异常排查",
  "KB-AER-003": "低负荷控氧降耗",
  "KB-AER-004": "DO 正常氨氮排查",
};

function generateKnowledgeId() {
  return `KB-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

export function KnowledgeEditor({ entry, editing, formId, save, busy }: CatalogActions & { entry?: KnowledgeEntry }) {
  const [draft, setDraft] = useState<KnowledgeInput>(() => entry ?? { id: generateKnowledgeId(), title: "", format: "text", content: "" });
  const [importing, setImporting] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{ message: string; error?: boolean }>();
  const sceneLabel = entry ? KNOWLEDGE_SCENES[entry.id] : undefined;

  function change<K extends keyof KnowledgeInput>(key: K, value: KnowledgeInput[K]) {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = "";
    setImporting(true);
    setImportFeedback(undefined);
    try {
      if (!/\.(txt|md|markdown)$/i.test(file.name)) throw new Error("请选择 .txt、.md 或 .markdown 文件");
      if (file.size > KNOWLEDGE_FILE_LIMIT) throw new Error("单个文件不能超过 64 KB");
      const content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (!content.trim() || content.includes("\0")) throw new Error("文件须包含有效文本");
      const format = /\.txt$/i.test(file.name) ? "text" : "markdown";
      setDraft((previous) => ({ ...previous, format, content, title: previous.title || file.name.replace(/\.[^.]+$/, "").slice(0, 100) }));
      setImportFeedback({ message: `已读取 ${file.name}，保存后入库` });
    } catch (cause) {
      setImportFeedback({ message: cause instanceof TypeError ? "无法读取该文件，请使用 UTF-8 编码的文本" : (cause as Error).message, error: true });
    } finally {
      setImporting(false);
    }
  }

  if (!editing && entry) {
    return (
      <article className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {sceneLabel && <Badge variant="outline" className="border-primary/30 bg-primary/8 text-primary">适用场景：{sceneLabel}</Badge>}
          <Badge variant="secondary">{entry.format === "markdown" ? "Markdown" : "纯文本"}</Badge>
          {entry.ruleLinked && <span>与首页辅助决策「查看参考规程」实时联动，修改保存后立即生效。</span>}
        </div>
        <div className="space-y-1.5">
          <h4 className="text-xs font-medium text-muted-foreground">正文内容</h4>
          <div className="whitespace-pre-wrap rounded-xl border bg-muted/40 p-4 text-sm leading-relaxed text-foreground">
            {entry.content}
          </div>
        </div>
      </article>
    );
  }

  return (
    <form
      id={formId}
      className="space-y-4 rounded-xl border border-primary/30 bg-primary/[0.02] p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && !importing) void save(draft);
      }}
    >
      {entry?.ruleLinked && (
        <p className="text-xs text-muted-foreground">
          {sceneLabel ? `适用场景：${sceneLabel}。` : ""}修改标题或正文并保存后，首页辅助决策中的「查看参考规程」将立即展示最新内容。
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="knowledge-title">标题</Label>
          <Input id="knowledge-title" required maxLength={100} className="bg-card" value={draft.title} disabled={busy} onChange={(event) => change("title", event.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="knowledge-format">正文格式</Label>
          <Select value={draft.format} disabled={busy || importing} onValueChange={(value: KnowledgeInput["format"]) => change("format", value)}>
            <SelectTrigger id="knowledge-format" className="bg-card"><SelectValue /></SelectTrigger>
            <SelectContent position="item-aligned"><SelectItem value="text">纯文本</SelectItem><SelectItem value="markdown">Markdown</SelectItem></SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="knowledge-file">导入文本或 Markdown</Label>
          <Input id="knowledge-file" type="file" accept=".txt,.md,.markdown" className="bg-card" disabled={busy || importing} onChange={(event) => void readFile(event)} />
        </div>
      </div>
      {importFeedback && <p role={importFeedback.error ? "alert" : "status"} className={`break-words text-sm ${importFeedback.error ? "text-critical" : "text-success"}`}>{importFeedback.message}</p>}
      <div className="space-y-1.5">
        <Label htmlFor="knowledge-content">正文</Label>
        <Textarea id="knowledge-content" rows={10} required className="bg-card" disabled={busy} value={draft.content} onChange={(event) => change("content", event.target.value)} />
      </div>
    </form>
  );
}
