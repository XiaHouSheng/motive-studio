import type { ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface ErrorBannerProps {
  /** 错误文案；传 null/undefined 时不渲染由调用方短路 */
  message: ReactNode;
  /** 自定义图标节点；不传用默认 AlertCircle，传 null 隐藏图标 */
  icon?: ReactNode;
  /** 外间距、底色深浅（bg-danger/5）等场景覆盖 */
  className?: string;
  /** 消息之后的附加内容（如「去设置」操作按钮） */
  children?: ReactNode;
}

/**
 * 统一的错误横幅：替代各处手写的 border-danger 横幅样式。
 * 视觉基线 = rounded-md 边框 + danger/10 底色 + 11.5px 危险色文案。
 */
export function ErrorBanner({ message, icon, className, children }: ErrorBannerProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex items-start gap-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-[11.5px] leading-relaxed text-danger",
        className,
      )}
    >
      {icon === undefined ? <AlertCircle size={13} className="mt-0.5 shrink-0" /> : icon}
      <span className="min-w-0 flex-1">{message}</span>
      {children}
    </div>
  );
}
