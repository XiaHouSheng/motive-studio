import { useRef } from "react";
import { MessageCircle, MessageSquarePlus, Pencil, StickyNote } from "lucide-react";
import type { Annotation, SolutionStep } from "@motive/shared";
import { Markdown } from "@/components/shared/markdown";
import { useT } from "@/lib/i18n/use-i18n";
import { cn } from "@/lib/utils";
import {
  AnnotationList,
  type AnnotationListHandle,
  type AnnotationMoveTarget,
} from "./annotation-list";

/** 步骤卡内批注区的回调集合：由 solution-panel 按当前题目组装 */
export interface StepAnnotationActions {
  moveTargets: AnnotationMoveTarget[];
  /** stepId 由调用方传入：步骤卡传本步骤 id，题目级传 null */
  onCreate: (content: string, stepId: string | null) => Promise<string | null>;
  onUpdate: (id: string, content: string) => Promise<string | null>;
  onMoveTo: (id: string, stepId: string | null) => Promise<string | null>;
  onReorder: (id: string, position: number) => Promise<string | null>;
  onDelete: (id: string) => Promise<string | null>;
}

interface StepCardProps {
  step: SolutionStep;
  active: boolean;
  discussionCount: number;
  annotations: Annotation[];
  annotationActions: StepAnnotationActions;
  onDiscuss: (stepId: string) => void;
  onEdit: (stepId: string) => void;
}

export function StepCard({
  step,
  active,
  discussionCount,
  annotations,
  annotationActions,
  onDiscuss,
  onEdit,
}: StepCardProps) {
  const t = useT();
  const annotationListRef = useRef<AnnotationListHandle>(null);

  return (
    <article
      className={cn(
        "group/step rounded-xl border bg-panel transition-colors duration-150",
        active
          ? "border-brand/35 bg-selection/35"
          : "border-line hover:border-line-strong",
      )}
    >
      <div className="flex items-start gap-3 px-4 pt-3.5 pb-1">
        <span
          className={cn(
            "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] tabular-nums transition-colors",
            active
              ? "border-brand/45 bg-brand text-white dark:text-[#062b27]"
              : "border-line bg-elevated text-ink-faint",
          )}
        >
          {step.order}
        </span>

        <h3 className="min-w-0 flex-1 pt-0.5 text-[length:calc(var(--md-font-size,15px)*0.9)] leading-snug font-semibold text-ink">
          {step.title}
        </h3>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onEdit(step.id)}
            aria-label={t("steps.edit")}
            title={t("steps.edit")}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-soft opacity-100 transition-colors hover:bg-selection hover:text-ink md:opacity-0 md:group-hover/step:opacity-100 md:focus-visible:opacity-100"
          >
            <Pencil size={13} strokeWidth={1.9} />
          </button>

          {/* 添加批注入口：位于编辑步骤与进入讨论之间，点击在批注列表末尾展开输入框 */}
          <button
            type="button"
            onClick={() => annotationListRef.current?.openAdd()}
            aria-label={t("annotations.add")}
            title={t("annotations.add")}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-soft opacity-100 transition-colors hover:bg-selection hover:text-ink md:opacity-0 md:group-hover/step:opacity-100 md:focus-visible:opacity-100"
          >
            <StickyNote size={13} strokeWidth={1.9} />
          </button>

          <button
            type="button"
            onClick={() => onDiscuss(step.id)}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11.5px] font-medium transition-colors",
              active
                ? "bg-brand/10 text-brand"
                : "text-ink-soft opacity-100 hover:bg-selection hover:text-ink md:opacity-0 md:group-hover/step:opacity-100 md:focus-visible:opacity-100",
            )}
          >
            <MessageSquarePlus size={13} strokeWidth={1.9} />
            {active ? t("steps.discussing") : t("steps.enterDiscussion")}
          </button>
        </div>
      </div>

      <div className="px-4 pb-3.5">
        <Markdown content={step.content} className="md-compact" />

        {/* 批注追加在步骤内容下方；添加入口在标题行，无批注时列表区域不占位 */}
        <div className={annotations.length > 0 ? "mt-2.5 border-t border-line pt-2.5" : "mt-1"}>
          <AnnotationList
            ref={annotationListRef}
            annotations={annotations}
            moveTargets={annotationActions.moveTargets}
            onCreate={(content) => annotationActions.onCreate(content, step.id)}
            onUpdate={annotationActions.onUpdate}
            onMoveTo={annotationActions.onMoveTo}
            onReorder={annotationActions.onReorder}
            onDelete={annotationActions.onDelete}
            entry="none"
          />
        </div>

        {discussionCount > 0 ? (
          <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-ink-faint">
            <MessageCircle size={11.5} strokeWidth={1.9} />
            {t("steps.discussionCount", { count: discussionCount })}
          </div>
        ) : null}
      </div>
    </article>
  );
}
