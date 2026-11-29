import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Check, AlertCircle, Info, X, ExternalLink, Loader2 } from 'lucide-react';

const ToastContext = createContext();

const TOAST_STYLES = {
  success: {
    leftBorder: 'border-l-[#22c55e]',
    badgeBg: 'bg-[#22c55e]',
    barBg: 'bg-[#22c55e]',
    Icon: Check,
  },
  info: {
    leftBorder: 'border-l-[#3b82f6]',
    badgeBg: 'bg-[#3b82f6]',
    barBg: 'bg-[#3b82f6]',
    Icon: Info,
  },
  loading: {
    leftBorder: 'border-l-[#3b82f6]',
    badgeBg: 'bg-transparent',
    barBg: 'bg-[#3b82f6]',
    Icon: Loader2,
  },
  warning: {
    leftBorder: 'border-l-[#f59e0b]',
    badgeBg: 'bg-[#f59e0b]',
    barBg: 'bg-[#f59e0b]',
    Icon: AlertCircle,
  },
  error: {
    leftBorder: 'border-l-[#ef4444]',
    badgeBg: 'bg-[#ef4444]',
    barBg: 'bg-[#ef4444]',
    Icon: X,
  },
};

function ToastItem({ toast, onRemove }) {
  const { id, message, type = 'success', duration = 5500, action } = toast;
  const style = TOAST_STYLES[type] || TOAST_STYLES.success;
  const Icon = style.Icon;
  const isLoading = type === 'loading';

  const remainingRef = useRef(duration);
  const startedAtRef = useRef(Date.now());
  const timerRef = useRef(null);

  const scheduleDismiss = useCallback(
    (ms) => {
      if (isLoading || ms <= 0) return;
      clearTimeout(timerRef.current);
      startedAtRef.current = Date.now();
      timerRef.current = setTimeout(() => {
        onRemove(id);
      }, ms);
    },
    [id, isLoading, onRemove]
  );

  useEffect(() => {
    scheduleDismiss(remainingRef.current);
    return () => clearTimeout(timerRef.current);
  }, [scheduleDismiss]);

  const handleMouseEnter = () => {
    if (isLoading) return;
    clearTimeout(timerRef.current);
    const elapsed = Date.now() - startedAtRef.current;
    remainingRef.current = Math.max(300, remainingRef.current - elapsed);
  };

  const handleMouseLeave = () => {
    if (isLoading) return;
    scheduleDismiss(remainingRef.current);
  };

  return (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`toast-card toast-enter pointer-events-auto relative overflow-hidden flex items-center gap-3 rounded-lg border border-slate-200/90 border-l-4 ${style.leftBorder} bg-white px-4 py-3.5 shadow-[0_8px_24px_rgba(15,23,42,0.12)] text-sm text-slate-800 dark:border-slate-700/80 dark:bg-[#181A20] dark:text-slate-100`}
    >
      {/* Circular Icon Badge */}
      {isLoading ? (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-[#3b82f6]" />
        </span>
      ) : (
        <span
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${style.badgeBg} text-white shadow-xs`}
        >
          <Icon className="h-3.5 w-3.5 stroke-[2.75]" />
        </span>
      )}

      {/* Message & Optional Action */}
      <div className="flex-1 min-w-0 space-y-1.5 leading-snug">
        <div className="text-[13.5px] font-medium text-slate-800 dark:text-slate-100 break-words">
          {message}
        </div>
        {action && (
          <button
            type="button"
            onClick={() => {
              action.onClick?.();
              onRemove(id);
            }}
            className="inline-flex items-center gap-1 rounded-md bg-[#171717] px-2.5 py-1 text-xs font-semibold text-[#C6F36B] hover:opacity-90"
          >
            {action.label} <ExternalLink className="h-3 w-3" />
          </button>
        )}
      </div>

      {/* Close Button */}
      <button
        type="button"
        onClick={() => onRemove(id)}
        aria-label="Dismiss notification"
        className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors"
      >
        <X className="h-3.5 w-3.5" />
      </button>

      {/* Bottom Animated Loading / Countdown Bar */}
      <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-slate-100 dark:bg-slate-800/80 overflow-hidden">
        {isLoading ? (
          <div className={`h-full rounded-full ${style.barBg} toast-indeterminate-bar`} />
        ) : (
          <div
            className={`h-full ${style.barBg} toast-progress-bar`}
            style={{ animationDuration: `${duration}ms` }}
          />
        )}
      </div>
    </div>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback((message, type = 'success', duration, action = null) => {
    const resolvedDuration =
      typeof duration === 'number'
        ? duration
        : type === 'error' || type === 'warning'
        ? 7000
        : 5500;
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type, duration: resolvedDuration, action }]);
    return id;
  }, []);

  const updateToast = useCallback((id, patch) => {
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }, []);

  return (
    <ToastContext.Provider value={{ addToast, removeToast, updateToast }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[9990] flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onRemove={removeToast} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
