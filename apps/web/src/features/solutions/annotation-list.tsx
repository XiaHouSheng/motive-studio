import { forwardRef, useCallback, useImperativeHandle, useState } from "react";
import { StickyNote } from "lucide-react";
import type { Annotation } from "@motive/shared";
import { useT } from "@/lib/i18n/use-i18n";
import { cn } from "@/lib/utils";
import { AnnotationItem, type AnnotationMoveTarget } from "./annotation-item";

/** 删除退场过渡（.annotation-collapse 的 grid-rows 折叠）结束后再卸载节点 */
const REMOVE_EXIT_MS = 220;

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
  onDelete: (id: string) => Promise<string | null>;
  /**
   * 内部添加入口形态：
   * box=空态虚线块 + 非空时底部入口（题目级批注区）；
   * none=无内部入口，添加表单由外部 ref.openAdd() 打开（步骤级，入口在卡片标题行）。
   */
  entry: "box" | "none";
}

/**
 * 批注列表容器：批注按 position 顺序展示，点击条目进入编辑；
 * 跨挂载目标移动走编辑态里的「挂载到」下拉。
 */
export const AnnotationList = forwardRef<AnnotationListHandle, AnnotationListProps>(
  function AnnotationList(
    {
      annotations,
      moveTargets,
      onCreate,
      onUpdate,
      onMoveTo,
      onDelete,
      entry,
    },
    ref,
  ) {
    const t = useT();
    const [adding, setAdding] = useState(false);
    const [draft, setDraft] = useState("");
    const [addError, setAddError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    /** 正在播放删除退场动画的批注：过渡结束后才真正卸载 */
    const [removingIds, setRemovingIds] = useState<ReadonlySet<string>>(new Set());

    const openAdd = useCallback(() => {
      setAdding(true);
      setAddError(null);
    }, []);

    useImperativeHandle(ref, () => ({ openAdd }), [openAdd]);

    const handleMoveTo = (id: string, stepId: string | null) => {
      void onMoveTo(id, stepId).then((failure) => setActionError(failure));
    };

    const handleDelete = (id: string) => {
      // 先播放折叠退场，过渡结束再调删除接口并卸载
      setRemovingIds((prev) => new Set(prev).add(id));
      window.setTimeout(() => {
        setRemovingIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        void onDelete(id).then((failure) => setActionError(failure));
      }, REMOVE_EXIT_MS);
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
      <div className="space-y-1.5">
        {annotations.map((annotation) => (
          <div
            key={annotation.id}
            className={cn(
              "annotation-collapse",
              removingIds.has(annotation.id) && "is-removing",
            )}
          >
            <AnnotationItem
              annotation={annotation}
              moveTargets={moveTargets}
              onUpdate={(content) => onUpdate(annotation.id, content)}
              onMoveTo={(stepId) => handleMoveTo(annotation.id, stepId)}
              onDelete={() => handleDelete(annotation.id)}
            />
          </div>
        ))}

        {adding ? (
          <div className="animate-fade-in rounded-lg border border-line bg-field/60 px-2.5 py-2">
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
