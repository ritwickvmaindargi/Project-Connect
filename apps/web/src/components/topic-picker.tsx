"use client";
import { useEffect, useId, useRef, useState } from "react";
import { topicChoices, type Item } from "@/lib/taxonomy";
import { useSession } from "@/lib/session";
import { cx } from "./ui";

/**
 * Pick one topic by typing part of its name (28 Dec): there are hundreds, too many for a plain drop-down.
 * Topics in the member's own industry come first, then the rest A to Z. Names that start with the typed text lead the matches.
 */
export function TopicPicker({ topics, topicId, onChange, disabled, placeholder = "Choose a topic…", className }: {
  topics?: Item[]; topicId: string; onChange: (topicId: string) => void; disabled?: boolean; placeholder?: string; className?: string;
}) {
  const { me } = useSession();
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const chosen = topics?.find((t) => String(t.id) === topicId);
  const { own, others } = topicChoices(topics ?? [], me?.profile?.industry, q);
  const all = [...own, ...others];
  const show = () => { if (!open) { setQ(""); setActive(0); setOpen(true); } };
  const pick = (t: Item) => { onChange(String(t.id)); setOpen(false); };
  useEffect(() => {
    if (open) list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, open]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") setOpen(false);
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return show();
      setActive((a) => Math.max(0, Math.min(all.length - 1, a + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      if (all[active]) pick(all[active]);
    }
  };
  const group = (title: string, items: Item[], from: number) => items.length > 0 && (
    <div role="group" aria-label={title}>
      <p className="px-3 pb-1 pt-2 text-xs font-medium text-muted" aria-hidden>{title}</p>
      {items.map((t, i) => (
        <div key={t.id} id={`${id}-${t.id}`} role="option" aria-selected={String(t.id) === topicId} data-active={from + i === active}
          onMouseDown={(e) => e.preventDefault()} onClick={() => pick(t)} onMouseMove={() => setActive(from + i)}
          className={cx("cursor-pointer px-3 py-1.5 text-sm", from + i === active && "bg-brand-50", String(t.id) === topicId && "font-medium")}>
          {t.name}
        </div>
      ))}
    </div>
  );
  return (
    <div className={cx("relative w-64 max-w-full", className)}>
      <input role="combobox" aria-label="Topic" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" autoComplete="off"
        aria-activedescendant={open && all[active] ? `${id}-${all[active].id}` : undefined}
        value={open ? q : chosen?.name ?? ""} placeholder={open ? "Type to search topics" : placeholder} disabled={disabled || !topics}
        onFocus={show} onClick={show} onBlur={() => setOpen(false)} onKeyDown={onKeyDown}
        onChange={(e) => { setOpen(true); setQ(e.target.value); setActive(0); }}
        className={cx("w-full rounded-md border border-line bg-white py-1.5 pl-2 text-sm placeholder:text-muted focus:border-brand-600 focus:outline-none disabled:bg-canvas", chosen ? "pr-8" : "pr-2")} />
      {chosen && !disabled && (
        <button type="button" aria-label="Clear topic" onClick={() => { onChange(""); setOpen(false); }} className="absolute inset-y-0 right-0 px-2 text-muted hover:text-ink">×</button>
      )}
      {open && (
        <div ref={list} id={`${id}-list`} role="listbox" aria-label="Topics" onMouseDown={(e) => e.preventDefault()}
          className="absolute left-0 top-full z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-line bg-white pb-1 shadow-lg">
          {group("Suggested for you", own, 0)}
          {group(own.length ? "More topics" : "Topics", others, own.length)}
          {!all.length && <p className="px-3 py-2 text-sm text-muted">No topic matches “{q}”.</p>}
        </div>
      )}
    </div>
  );
}
