import { useRef, type KeyboardEvent, type ReactNode } from 'react';

/** Pestañas: con el teclado se cambia con las flechas, y Tab pasa al contenido. */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  children,
}: {
  label: string;
  tabs: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  children: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = tabs.findIndex((tab) => tab.value === value);
    const next = (index + step + tabs.length) % tabs.length;
    const tab = tabs[next];
    if (!tab) return;
    onChange(tab.value);
    list.current?.querySelectorAll<HTMLElement>('[role=tab]')[next]?.focus();
  };
  return (
    <>
      <div
        ref={list}
        role="tablist"
        aria-label={label}
        className="flex flex-wrap gap-x-7 border-b border-linea"
        onKeyDown={onKeyDown}
      >
        {tabs.map((tab) => {
          const isActive = tab.value === value;
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              id={`pestana-${tab.value}`}
              aria-selected={isActive}
              aria-controls="contenido-pestana"
              tabIndex={isActive ? 0 : -1}
              className={`-mb-px min-h-11 border-b-3 ${isActive ? 'border-reactivo font-bold' : 'border-transparent font-semibold text-bata-suave hover:text-bata'}`}
              onClick={() => onChange(tab.value)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id="contenido-pestana"
        aria-labelledby={`pestana-${value}`}
        className="space-y-6"
      >
        {children}
      </div>
    </>
  );
}
