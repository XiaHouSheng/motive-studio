import { forwardRef, useCallback, useImperativeHandle, useState } from "react";
import type { DragEvent } from "react";
import { StickyNote } from "lucide-react";
import type { Annotation } from "@motive/shared";
import { useT } from "@/lib/i18n/use-i18n";
import { AnnotationItem, type AnnotationMoveTarget } from "./annotation-item";

export type { AnnotationMoveTarget } from "./annotation-item";

/** 供外部打开添加表单：步骤卡的标题行「添加批注」按钮经此驱动 */
export interface AnnotationListHandle {
  openAdd: () => void;
}

interface AnnotationListProps {
  annotations: Annotation[];
  /** 「挂载到」下拉可选项（题目级 + 全部步骤），由父级按当前题目组装 */
  moveTargets: AnnotationMoveTarget[];
  onCreate: (content: string) => Promise<string | null>;
  onUpdate: (id: string, content: string) => Promise<string | null>;
  /** 跨挂载目标移动（父级负责追加到目标列表末尾） */
  onMoveTo: (id: string, stepId: string | null) => Promise<string | null>;
  /** 本列表内拖拽排序（position 为 0 起始的新序号） */
  onReorder: (id: string, position: number) => Promise<string | null>;
  onDelete: (id: string) => Promise<string | null>;
  /**
   * 内部添加入口形态：
   * box=空态虚线块 + 非空时底部入口（题目级批注区）；
   * none=无内部入口，添加表单由外部 ref.openAdd() 打开（步骤级，入口在卡片标题行）。
   */
  entry: "box" | "none";
}

/**
 * 批注列表容器：列表内 HTML5 拖拽排序（手柄按下才启用 draggable）+
 * 添加输入（Ctrl+Enter 提交）。跨挂载目标移动走 item 的下拉。
 */
export const AnnotationList = forwardRef<AnnotationListHandle, AnnotationListProps>(
  function AnnotationList(
    {
      annotations,
      moveTargets,
      onCreate,
      onUpdate,
      onMoveTo,
      onReorder,
      onDelete,
      entry,
    },
    ref,
  ) {
    const t = useT();
    const [dragId, setDragId] = useState<string | null>(null);
    const [dragEnabled, setDragEnabled] = useState<string | null>(null);
    const [overIndex, setOverIndex] = useState<number | null>(null);
    const [adding, setAdding] = useState(false);
    const [draft, setDraft] = useState("");
    const [addError, setAddError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const openAdd = useCallback(() => {
      setAdding(true);
      setAddError(null);
    }, []);

    useImperativeHandle(ref, () => ({ openAdd }), [openAdd]);

    const resetDrag = () => {
      setDragId(null);
      setDragEnabled(null);
      setOverIndex(null);
    };

    const handleDragOverItem = (index: number, event: DragEvent<HTMLDivElement>) => {
      if (!dragId) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      const rect = event.currentTarget.getBoundingClientRect();
      setOverIndex(event.clientY > rect.top + rect.height / 2 ? index + 1 : index);
    };

    const handleDrop = (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      if (!dragId || overIndex === null) {
        resetDrag();
        return;
      }
      const from = annotations.findIndex((item) => item.id === dragId);
      // 目标位在原位之后时先减 1（移除自身后列表左移一位）
      const to = overIndex > from ? overIndex - 1 : overIndex;
      const target = dragId;
      resetDrag();
      if (from < 0 || to === from || to < 0 || to >= annotations.length) return;
      void onReorder(target, to).then((failure) => setActionError(failure));
    };

    const handleMoveTo = (id: string, stepId: string | null) => {
      void onMoveTo(id, stepId).then((failure) => setActionError(failure));
    };

    const handleDelete = (id: string) => {
      void onDelete(id).then((failure) => setActionError(failure));
    };

    const submitAdd = async () => {
      const trimmed = draft.trim();
      if (!trimmed || saving) return;
      setSaving(true);
      setAddError(null);
      const failure = await onCreate(trimmed);
      setSaving(false);
      if (failure) {
        setAddError(failure);
        return;
      }
      setDraft("");
      setAddError(null);
      setAdding(false);
    };

    const addEntry = (
      <button
        type="button"
        onClick={openAdd}
        className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[11.5px] text-ink-faint transition-colors hover:bg-selection hover:text-ink-soft"
      >
        <StickyNote size={12} strokeWidth={1.9} />
        {t("annotations.add")}
      </button>
    );

    return (
      <div
        className="space-y-1.5"
        onDragOver={(event) => {
          if (dragId) event.preventDefault();
        }}
        onDrop={handleDrop}
      >
        {annotations.map((annotation, index) => (
          <AnnotationItem
            key={annotation.id}
            annotation={annotation}
            moveTargets={moveTargets}
            dragging={dragId === annotation.id}
            dragEnabled={dragEnabled === annotation.id}
            dropBefore={overIndex === index && dragId !== null && dragId !== annotation.id}
            onHandlePointerDown={() => setDragEnabled(annotation.id)}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", annotation.id);
              setDragId(annotation.id);
            }}
            onDragEnd={resetDrag}
            onDragOver={(event) => handleDragOverItem(index, event)}
            onUpdate={(content) => onUpdate(annotation.id, content)}
            onMoveTo={(stepId) => handleMoveTo(annotation.id, stepId)}
            onDelete={() => handleDelete(annotation.id)}
          />
        ))}

        {adding ? (
          <div className="rounded-lg border border-line bg-field/60 px-2.5 py-2">
            <textarea
              autoFocus
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  void submitAdd();
                }
                if (event.key === "Escape") {
                  event.preventDefault();
                  setAdding(false);
                  setAddError(null);
                }
              }}
              placeholder={t("annotations.addPlaceholder")}
              rows={Math.min(8, Math.max(2, draft.split("\n").length))}
              className="w-full resize-none bg-transparent text-[12.5px] leading-relaxed text-ink outline-none placeholder:text-ink-faint"
            />
            <div className="mt-1.5 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void submitAdd()}
                disabled={!draft.trim() || saving}
                className="inline-flex h-6 items-center rounded-md bg-brand px-2 text-[11px] font-medium text-white transition-colors hover:bg-brand-hover disabled:opacity-40"
              >
                {t("annotations.add")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAdding(false);
                  setAddError(null);
                }}
                className="inline-flex h-6 items-center rounded-md px-2 text-[11px] text-ink-soft transition-colors hover:bg-selection hover:text-ink"
              >
                {t("annotations.cancel")}
              </button>
              {addError ? <span className="text-[11px] text-danger">{addError}</span> : null}
            </div>
          </div>
        ) : entry === "box" ? (
          annotations.length > 0 ? (
            <div className="pt-0.5">{addEntry}</div>
          ) : (
            <div className="rounded-xl border border-dashed border-line px-4 py-3 text-center">
              {addEntry}
            </div>
          )
        ) : null}

        {actionError ? <p className="px-1 text-[11px] text-danger">{actionError}</p> : null}
      </div>
    );
  },
);
