import { useState, type ReactNode } from "react";
import { Pencil, Plus, Save, Trash2, X } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteEntry, saveEntry } from "@/lib/admin";
import { cn } from "@/lib/utils";

export interface CatalogActions {
  busy: boolean;
  editing: boolean;
  formId: string;
  save: (form: unknown) => Promise<void>;
}

export function Catalog<T extends { id: string }>({ items, resource, singular, allowCreate = true, describe, changeItems, children }: {
  items: T[];
  resource: "knowledge" | "terms";
  singular: string;
  allowCreate?: boolean;
  describe: (item: T) => { title: string; detail: string; linked?: boolean };
  changeItems: (items: T[]) => void;
  children: (item: T | undefined, actions: CatalogActions) => ReactNode;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(items[0]?.id ?? null);
  const [editing, setEditing] = useState(items.length === 0 && allowCreate);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>();
  const [editorVersion, setEditorVersion] = useState(0);
  const selected = items.find(({ id }) => id === selectedId);
  const selectedMeta = selected ? describe(selected) : null;
  const removable = Boolean(selected && !selectedMeta?.linked);
  const isCreating = editing && !selected;
  const formId = `catalog-${resource}-form`;
  const keyword = query.trim().toLowerCase();
  const visible = items.filter((item) => {
    const { title, detail } = describe(item);
    return `${title} ${detail}`.toLowerCase().includes(keyword);
  });

  function select(id: string | null, nextEditing = false) {
    setSelectedId(id);
    setEditing(nextEditing);
    setFeedback(undefined);
    setEditorVersion((version) => version + 1);
  }

  function startCreate() {
    setQuery("");
    select(null, true);
  }

  function startEdit() {
    if (!selected || busy) return;
    setFeedback(undefined);
    setEditing(true);
    setEditorVersion((version) => version + 1);
  }

  function cancelEdit() {
    if (busy) return;
    if (selected) {
      select(selected.id, false);
    } else if (items[0]) {
      select(items[0].id, false);
    } else {
      select(null, false);
    }
  }

  async function save(form: unknown) {
    setBusy(true);
    setFeedback(undefined);
    try {
      const entry = await saveEntry<T>(resource, form, selected?.id);
      changeItems(selected ? items.map((item) => item.id === entry.id ? entry : item) : [...items, entry]);
      select(entry.id, false);
      setFeedback({ message: `已保存${singular}` });
    } catch (cause) {
      setFeedback({ message: (cause as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!selected) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      await deleteEntry(resource, selected.id);
      const remaining = items.filter((item) => item.id !== selected.id);
      changeItems(remaining);
      select(remaining[0]?.id ?? null, false);
      setFeedback({ message: `已删除${singular}` });
    } catch (cause) {
      setFeedback({ message: (cause as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto md:grid md:grid-cols-[17rem_minmax(0,1fr)] md:overflow-hidden">
      <section aria-label={`${singular}列表`} className="flex min-h-0 flex-col border-b bg-muted md:border-r md:border-b-0">
        <div className="shrink-0 space-y-3 border-b p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{singular}列表 <span className="ml-1 text-xs font-normal text-muted-foreground">{items.length}</span></h3>
            {allowCreate && (
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={startCreate}>
                <Plus aria-hidden className="size-3.5" /> 新增{singular}
              </Button>
            )}
          </div>
          <Label htmlFor={`${resource}-search`} className="sr-only">搜索{singular}</Label>
          <Input id={`${resource}-search`} type="search" className="bg-card" placeholder={`搜索${singular}`} value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        <ul className="max-h-36 flex-1 space-y-1.5 overflow-y-auto p-3 md:max-h-none">
          {visible.length === 0 && <li className="p-2 text-sm text-muted-foreground">{keyword ? "没有匹配的结果" : `暂无${singular}`}</li>}
          {visible.map((item) => {
            const { title, detail, linked } = describe(item);
            return (
              <li key={item.id}>
                <Button type="button" variant="outline" disabled={busy} aria-pressed={item.id === selectedId}
                  className="h-auto w-full flex-col items-start gap-1 whitespace-normal bg-card p-2.5 text-left aria-pressed:border-primary/40 aria-pressed:bg-primary/10" onClick={() => select(item.id, false)}>
                  <span className="max-w-full break-words text-sm leading-snug">{title}</span>
                  {(detail || linked) && <span className="flex w-full items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="min-w-0 truncate">{detail}</span>{linked && <Badge variant="secondary" className="shrink-0">规则引用</Badge>}
                  </span>}
                </Button>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-label={`${singular}详情`} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header className="z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-3 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3 className="truncate text-sm font-semibold sm:text-base">
              {isCreating ? `新增${singular}` : selectedMeta?.title ?? `${singular}详情`}
            </h3>
            {selectedMeta?.linked && <Badge variant="secondary">规则引用</Badge>}
            {(selected || editing) && (
              <Badge variant="secondary" className={editing ? "bg-primary/10 text-primary" : "text-muted-foreground"}>
                {isCreating ? "新建中" : editing ? "编辑中" : "只读模式"}
              </Badge>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {editing ? (
              <>
                <Button key="catalog-cancel" type="button" size="sm" variant="outline" disabled={busy} onClick={cancelEdit}>
                  <X aria-hidden className="size-3.5" /> 取消
                </Button>
                <Button key="catalog-save" type="submit" form={formId} size="sm" disabled={busy}>
                  <Save aria-hidden className="size-3.5" /> {busy ? "保存中…" : "保存"}
                </Button>
              </>
            ) : selected ? (
              <>
                <Button key="catalog-edit" type="button" size="sm" variant="outline" disabled={busy} onClick={startEdit}>
                  <Pencil aria-hidden className="size-3.5" /> 编辑
                </Button>
                {removable && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button key="catalog-delete" type="button" size="sm" variant="ghost" disabled={busy} className="text-muted-foreground hover:text-critical">
                        <Trash2 aria-hidden className="size-3.5" /> 删除
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>确认删除？</AlertDialogTitle>
                        <AlertDialogDescription>将从后台管理中删除「{selectedMeta?.title ?? ""}」。</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>取消</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void remove()} className="bg-destructive text-white hover:bg-destructive/90">确认删除</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </>
            ) : allowCreate ? (
              <Button key="catalog-create" type="button" size="sm" disabled={busy} onClick={startCreate}>
                <Plus aria-hidden className="size-3.5" /> 新增{singular}
              </Button>
            ) : null}
          </div>
        </header>

        {feedback && (
          <p
            role={feedback.error ? "alert" : "status"}
            className={cn(
              "shrink-0 border-b px-4 py-2 text-xs sm:px-6",
              feedback.error ? "bg-critical/8 text-critical" : "bg-success/8 text-success",
            )}
          >
            {feedback.message}
          </p>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="advice-enter max-w-3xl" key={editorVersion}>
            {selected || editing ? (
              children(selected, { busy, editing, formId, save })
            ) : (
              <p className="text-sm text-muted-foreground">暂无{singular}，点击右上角「新增{singular}」添加。</p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
