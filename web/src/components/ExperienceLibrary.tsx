import { useEffect, useRef, useState } from "react";
import { Award, Inbox, SearchX } from "lucide-react";
import { ExperienceDetail } from "@/components/experiences/ExperienceDetail";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EXPERIENCE_TAG_OPTIONS, fetchExperiences, type ExperienceCase } from "@/lib/experiences";

export function ExperienceLibraryButton({ initialId }: { initialId?: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="min-w-0 flex-1 px-1.5 text-xs text-muted-foreground">
          <Award aria-hidden className="size-3.5" /> 经验案例
        </Button>
      </DialogTrigger>
      <DialogContent className="flex h-[44rem] max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 text-left">
          <DialogTitle>经验案例库</DialogTitle>
          <DialogDescription>查看经人工复评确认沉淀的成功曝气调节经验，相似工况下将自动供值班参考。</DialogDescription>
        </DialogHeader>
        <ExperienceLog initialId={initialId} />
      </DialogContent>
    </Dialog>
  );
}

function matchesCase(item: ExperienceCase, tagFilter: string, query: string) {
  if (tagFilter !== "all" && !item.tags.includes(tagFilter)) return false;
  const keyword = query.trim().toLowerCase();
  if (!keyword) return true;
  return [item.id, item.title, item.summary, item.confirmedBy, ...item.tags]
    .some((field) => field.toLowerCase().includes(keyword));
}

export function ExperienceLog({ initialId, onChanged }: { initialId?: string; onChanged?: () => void }) {
  const [items, setItems] = useState<ExperienceCase[] | null>(null);
  const [tagFilter, setTagFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(initialId ?? null);
  const [loadError, setLoadError] = useState("");
  const initializedRef = useRef(Boolean(initialId));

  useEffect(() => {
    const controller = new AbortController();
    fetchExperiences(controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return;
        setItems(list);
        if (!initializedRef.current) {
          setSelectedId(list[0]?.id ?? null);
          initializedRef.current = true;
        }
        setLoadError("");
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setLoadError((cause as Error).message || "读取经验案例库失败");
      });
    return () => controller.abort();
  }, []);

  const visible = items?.filter((item) => matchesCase(item, tagFilter, query)) ?? [];
  const selected = visible.find((item) => item.id === selectedId) ?? visible[0] ?? null;

  function handleUpdated(saved: ExperienceCase) {
    setItems((current) => current?.map((item) => item.id === saved.id ? saved : item) ?? [saved]);
    onChanged?.();
  }

  function handleDeleted(id: string) {
    setItems((current) => {
      const next = current?.filter((item) => item.id !== id) ?? [];
      setSelectedId((prev) => prev === id ? (next[0]?.id ?? null) : prev);
      return next;
    });
    onChanged?.();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {loadError && <p role="alert" className="shrink-0 border-b bg-critical/8 px-5 py-2 text-sm text-critical">{loadError}</p>}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:grid md:grid-cols-[17.5rem_minmax(0,1fr)] md:grid-rows-1 md:overflow-hidden">
        <section aria-label="经验案例列表" className="flex min-h-0 shrink-0 flex-col border-b bg-muted md:border-r md:border-b-0">
          <div className="shrink-0 space-y-2 p-3">
            <Label htmlFor="exp-search" className="sr-only">搜索经验案例</Label>
            <Input
              id="exp-search"
              type="search"
              className="bg-card"
              placeholder="搜索标题、心得或确认人"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <Label htmlFor="exp-tag-filter" className="sr-only">工况标签筛选</Label>
            <Select value={tagFilter} onValueChange={setTagFilter}>
              <SelectTrigger id="exp-tag-filter" className="bg-card"><SelectValue /></SelectTrigger>
              <SelectContent position="item-aligned">
                <SelectItem value="all">全部工况标签</SelectItem>
                {EXPERIENCE_TAG_OPTIONS.map((tag) => <SelectItem key={tag} value={tag}>{tag}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {visible.length > 0 && (
            <ul className="max-h-48 min-h-0 space-y-1.5 overflow-y-auto px-3 pb-3 md:max-h-none">
              {visible.map((item) => (
                <li key={item.id}>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-auto w-full flex-col items-start gap-1.5 whitespace-normal bg-card p-2.5 text-left aria-pressed:border-primary/40 aria-pressed:bg-primary/10"
                    aria-pressed={selected?.id === item.id}
                    onClick={() => setSelectedId(item.id)}
                  >
                    <span className="flex w-full items-center justify-between gap-1 text-xs text-muted-foreground">
                      <span>{item.sourceType === "operation" ? "复评沉淀" : "典型预置"}</span>
                      <Badge variant="secondary" className={item.enabled ? "bg-success/10 text-[10px] text-success" : "text-[10px] text-muted-foreground"}>
                        {item.enabled ? "已启用" : "已停用"}
                      </Badge>
                    </span>
                    <span className="text-sm leading-snug font-medium text-foreground">{item.title}</span>
                    <span className="flex flex-wrap gap-1">
                      {item.tags.slice(0, 3).map((tag) => (
                        <span key={tag} className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{tag}</span>
                      ))}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="经验案例详情" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {selected ? (
            <ExperienceDetail
              key={selected.id}
              experience={selected}
              onUpdated={handleUpdated}
              onDeleted={handleDeleted}
            />
          ) : (
            <div role="status" className="flex min-h-48 flex-1 flex-col items-center justify-center gap-3 px-6 py-8 text-center">
              {items !== null && (
                <span className="grid size-12 place-items-center rounded-xl border bg-muted text-muted-foreground">
                  {items.length > 0 ? <SearchX aria-hidden className="size-6" /> : <Inbox aria-hidden className="size-6" />}
                </span>
              )}
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">
                  {items === null ? "正在加载经验案例库…" : items.length > 0 ? "没有符合筛选条件的案例" : "暂无经验案例"}
                </p>
                {items !== null && (
                  <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
                    {items.length > 0 ? "可切换工况标签或调整关键词重试。" : "在「操作记录」中完成复评并人工确认有效后，可沉淀经验案例。"}
                  </p>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
