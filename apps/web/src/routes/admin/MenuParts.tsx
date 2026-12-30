import type { Notice } from './menu';

/** Con número si se sabe cuántos son y entra; si no, un punto. */
export function NoticeMark({
  notice,
  isDot = false,
  className = '',
}: {
  notice: Notice;
  isDot?: boolean;
  className?: string;
}) {
  if (isDot || !notice.count) {
    return (
      <span
        role="img"
        aria-label={notice.label}
        title={notice.count ? `${notice.count} para revisar` : undefined}
        className={`size-2.25 shrink-0 rounded-full bg-alerta ${className}`}
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={notice.label}
      title={notice.count ? `${notice.count} para revisar` : undefined}
      className={`flex h-5.5 min-w-5.5 shrink-0 items-center justify-center rounded-full bg-alerta px-1.5 text-xs font-bold text-tinta ${className}`}
    >
      {notice.count > 99 ? '99+' : notice.count}
    </span>
  );
}

export function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-probeta text-sm font-bold"
    >
      {[...name][0]?.toUpperCase()}
    </span>
  );
}
