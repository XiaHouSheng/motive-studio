import { useState } from "react";
import type { Annotation } from "@motive/shared";
import { useT } from "@/lib/i18n/use-i18n";
import { AnnotationItem, type AnnotationMoveTarget } from "./annotation-item";

export type { AnnotationMoveTarget } from "./annotation-item";

interface AnnotationListProps {
  annotations: Annotation[];
  /** 「挂载到」下拉可选项（题目级 + 全部步骤），由父级按当前题目组装 */
  moveTargets: AnnotationMoveTarget[];
  onCreate: (content: string) => Promise<string | null>;
  onUpdate: (id: string, content: string) => Promise<string | null>;
  /** 跨挂载目标移动（父级负责追加到目标列表末尾） */
  onMoveTo: (id: string, stepId: string | null) => Promise<string | null>;
  onDelete: (id: string) => Promise<string | null>;
  /** 添加表单开合由父级控制：题目级在「题目」行、步骤级在步骤卡标题行的入口按钮驱动 */
  addOpen: boolean;
  onAddOpenChange: (open: boolean) => void;
}

/**
 * 批注列表容器：批注按 position 顺序展示，点击条目进入编辑；
 * 跨挂载目标移动走编辑态里的「挂载到」下拉。列表自身不含添加入口。
 */
export function AnnotationList({
  annotations,
  moveTargets,
  onCreate,
  onUpdate,
  onMoveTo,
  onDelete,
  addOpen,
  onAddOpenChange,
}: AnnotationListProps) {
  const t = useT();
  const [draft, setDraft] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleMoveTo = (id: string, stepId: string | null) => {
    void onMoveTo(id, stepId).then((failure) => setActionError(failure));
  };

  const handleDelete = (id: string) => {
    void onDelete(id).then((failure) => setActionError(failure));
  };

  const closeAdd = () => {
    onAddOpenChange(false);
    setAddError(null);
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
    closeAdd();
  };

  return (
    <div className="space-y-1.5">
      {annotations.map((annotation) => (
        <AnnotationItem
          key={annotation.id}
          annotation={annotation}
          moveTargets={moveTargets}
          onUpdate={(content) => onUpdate(annotation.id, content)}
          onMoveTo={(stepId) => handleMoveTo(annotation.id, stepId)}
          onDelete={() => handleDelete(annotation.id)}
        />
      ))}

      {addOpen ? (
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
                closeAdd();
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
              onClick={closeAdd}
              className="inline-flex h-6 items-center rounded-md px-2 text-[11px] text-ink-soft transition-colors hover:bg-selection hover:text-ink"
            >
              {t("annotations.cancel")}
            </button>
            {addError ? <span className="text-[11px] text-danger">{addError}</span> : null}
          </div>
        </div>
      ) : null}

      {actionError ? <p className="px-1 text-[11px] text-danger">{actionError}</p> : null}
    </div>
  );
}
