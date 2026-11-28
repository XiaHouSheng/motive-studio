import { useState } from "react";
import type { DragEvent, MouseEvent } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, GripVertical, Move, Trash2 } from "lucide-react";
import type { Annotation } from "@motive/shared";
import { Markdown } from "@/components/shared/markdown";
import { useT } from "@/lib/i18n/use-i18n";
import { cn } from "@/lib/utils";

/** 「挂载到」下拉的可选项：题目级（stepId 为 null）+ 各解题步骤 */
export interface AnnotationMoveTarget {
  stepId: string | null;
  label: string;
}

const menuItemClass =
  "flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[12.5px] text-ink-soft outline-none select-none data-[highlighted]:bg-selection data-[highlighted]:text-ink";

interface AnnotationItemProps {
  annotation: Annotation;
  moveTargets: AnnotationMoveTarget[];
  /** 列表容器控制的拖拽状态：本项正被拖动 / 手柄按下（启用 draggable）/ 指示线插在本项之前 */
  dragging: boolean;
  dragEnabled: boolean;
  dropBefore: boolean;
  onHandlePointerDown: () => void;
  onDragStart: (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  onDragOver: (event: DragEvent<HTMLDivElement>) => void;
  onUpdate: (content: string) => Promise<string | null>;
  onMoveTo: (stepId: string | null) => void;
  onDelete: () => void;
}

/**
 * 单条批注：内容顶格展示，拖动手柄悬浮在左侧卡片留白区（不占布局）；
 * 点击内容即进入编辑（划词选中与按钮点击不触发），删除需确认。
 */
export function AnnotationItem({
  annotation,
  moveTargets,
  dragging,
  dragEnabled,
  dropBefore,
  onHandlePointerDown,
  onDragStart,
  onDragEnd,
  onDragOver,
  onUpdate,
  onMoveTo,
  onDelete,
}: AnnotationItemProps) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const startEdit = () => {
    setDraft(annotation.content);
    setError(null);
    setEditing(true);
  };

  const cancelEdit = () => {
    setEditing(false);
    setError(null);
  };

  const saveEdit = async () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    const failure = await onUpdate(trimmed);
    if (failure) {
      setError(failure);
      return;
    }
    setEditing(false);
    setError(null);
  };

  /** 点击条目进入编辑；按钮点击与划词选中不触发，编辑态中点击不重置草稿 */
  const handleItemClick = (event: MouseEvent<HTMLDivElement>) => {
    if (editing) return;
    if ((event.target as HTMLElement).closest("button")) return;
    const selection = window.getSelection();
    if (selection && selection.toString().length > 0) return;
    startEdit();
  };

  const handleDelete = () => {
    if (!window.confirm(t("annotations.deleteConfirm"))) return;
    onDelete();
  };

  const currentTarget = annotation.stepId ?? "";

  return (
    <div
      draggable={dragEnabled}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onClick={handleItemClick}
      className={cn(
        "group/item relative cursor-text rounded-md py-0.5 transition-colors hover:bg-elevated/60",
        dragging && "opacity-40",
        dropBefore &&
          "before:absolute before:-top-[3px] before:right-0 before:left-0 before:h-[2px] before:rounded-full before:bg-brand/70",
      )}
    >
      {/* 拖动手柄悬浮在左侧卡片留白区（-left-4 正好落在 px-4 的内边距里），不占内容布局 */}
      <button
        type="button"
        aria-label={t("annotations.reorderAria")}
        title={t("annotations.reorderAria")}
        onMouseDown={onHandlePointerDown}
        className="absolute -left-4 top-1/2 flex h-4 w-4 -translate-y-1/2 cursor-grab items-center justify-center rounded text-ink-faint opacity-0 transition-opacity group-hover/item:opacity-100 active:cursor-grabbing focus-visible:opacity-100"
      >
        <GripVertical size={11} strokeWidth={1.9} />
      </button>

      <div className="flex items-start gap-1.5">
        <div className="min-w-0 flex-1">
          {editing ? (
            <div>
              <textarea
                autoFocus
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault();
                    void saveEdit();
                  }
                  if (event.key === "Escape") {
                    event.preventDefault();
                    cancelEdit();
                  }
                }}
                rows={Math.min(8, Math.max(2, draft.split("\n").length))}
                className="w-full resize-none rounded-md border border-line bg-field px-2.5 py-2 text-[12.5px] leading-relaxed text-ink outline-none focus:border-brand/50"
              />
              <div className="mt-1.5 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void saveEdit()}
                  disabled={!draft.trim()}
                  className="inline-flex h-6 items-center rounded-md bg-brand px-2 text-[11px] font-medium text-white transition-colors hover:bg-brand-hover disabled:opacity-40"
                >
                  {t("annotations.save")}
                </button>
                <button
                  type="button"
                  onClick={cancelEdit}
                  className="inline-flex h-6 items-center rounded-md px-2 text-[11px] text-ink-soft transition-colors hover:bg-selection hover:text-ink"
                >
                  {t("annotations.cancel")}
                </button>
              </div>
            </div>
          ) : (
            <Markdown content={annotation.content} className="md-compact" />
          )}
          {error ? <p className="mt-1 text-[11px] text-danger">{error}</p> : null}
        </div>

        <div className="mt-0.5 flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/item:opacity-100 focus-within:opacity-100">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                aria-label={t("annotations.moveTo")}
                title={t("annotations.moveTo")}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-ink-faint transition-colors hover:bg-selection hover:text-ink"
              >
                <Move size={12} strokeWidth={1.9} />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={6}
                className="z-50 min-w-[200px] max-h-[320px] overflow-y-auto rounded-xl border border-line bg-elevated p-1 shadow-soft"
              >
                <DropdownMenu.Label className="px-2.5 pt-1 pb-1 text-[10.5px] font-semibold tracking-[0.08em] text-ink-faint uppercase">
                  {t("annotations.moveTo")}
                </DropdownMenu.Label>
                <DropdownMenu.RadioGroup
                  value={currentTarget}
                  onValueChange={(value) => onMoveTo(value === "" ? null : value)}
                >
                  {moveTargets.map((target) => (
                    <DropdownMenu.RadioItem
                      key={target.stepId ?? "question"}
                      value={target.stepId ?? ""}
                      className={menuItemClass}
                    >
                      <span className="min-w-0 flex-1 truncate leading-tight">{target.label}</span>
                      <DropdownMenu.ItemIndicator>
                        <Check size={13} strokeWidth={2.2} className="shrink-0 text-brand" />
                      </DropdownMenu.ItemIndicator>
                    </DropdownMenu.RadioItem>
                  ))}
                </DropdownMenu.RadioGroup>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>

          <button
            type="button"
            onClick={handleDelete}
            aria-label={t("annotations.delete")}
            title={t("annotations.delete")}
            className="inline-flex h-6 w-6 items-center justify-center rounded text-ink-faint transition-colors hover:bg-danger/10 hover:text-danger"
          >
            <Trash2 size={12} strokeWidth={1.9} />
          </button>
        </div>
      </div>
    </div>
  );
}
