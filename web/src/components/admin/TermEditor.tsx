import { useState, type FormEvent } from "react";
import type { CatalogActions } from "@/components/admin/Catalog";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { Term } from "@/lib/terms";

export function TermEditor({ entry, editing, formId, save, busy }: CatalogActions & { entry?: Term }) {
  const [term, setTerm] = useState(entry?.term ?? "");
  const [aliases, setAliases] = useState(entry?.aliases.join("\n") ?? "");
  const [definition, setDefinition] = useState(entry?.definition ?? "");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy) {
      void save({ term, definition, aliases: aliases.split("\n").map((alias) => alias.trim()).filter(Boolean) });
    }
  }

  if (!editing && entry) {
    return (
      <article className="space-y-4">
        <div className="space-y-1.5">
          <h4 className="text-xs font-medium text-muted-foreground">别名</h4>
          {entry.aliases.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {entry.aliases.map((alias) => (
                <Badge key={alias} variant="secondary" className="font-normal">{alias}</Badge>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">暂无别名</p>
          )}
        </div>
        <div className="space-y-1.5">
          <h4 className="text-xs font-medium text-muted-foreground">术语释义</h4>
          <div className="whitespace-pre-wrap rounded-xl border bg-muted/40 p-4 text-sm leading-relaxed text-foreground">
            {entry.definition}
          </div>
        </div>
      </article>
    );
  }

  return (
    <form id={formId} className="space-y-4 rounded-xl border border-primary/30 bg-primary/[0.02] p-4" onSubmit={submit}>
      <div className="space-y-1.5">
        <Label htmlFor="term-name">术语</Label>
        <Input id="term-name" required maxLength={60} className="bg-card" disabled={busy} value={term} onChange={(event) => setTerm(event.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="term-aliases">别名（每行一个，可选）</Label>
        <Textarea id="term-aliases" rows={3} className="bg-card" disabled={busy} value={aliases} onChange={(event) => setAliases(event.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="term-definition">释义</Label>
        <Textarea id="term-definition" rows={6} required maxLength={2000} className="bg-card" disabled={busy} value={definition} onChange={(event) => setDefinition(event.target.value)} />
      </div>
    </form>
  );
}
