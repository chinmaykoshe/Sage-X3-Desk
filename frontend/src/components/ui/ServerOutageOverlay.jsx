import { useCallback, useEffect, useRef, useState } from 'react';
import { ServerOff, RefreshCw } from 'lucide-react';
import { checkServersHealth, getMaskedNodeStatuses } from '../../services/api';
import Button from './Button';

/**
 * Fullscreen resilient overlay displayed when all backend servers are unreachable.
 * Never exposes internal node URLs, hostnames, or infrastructure details in the UI.
 */
export default function ServerOutageOverlay() {
  const [retrying, setRetrying] = useState(false);
  const [countdown, setCountdown] = useState(10);
  const [nodes, setNodes] = useState(() => getMaskedNodeStatuses());
  const retryingRef = useRef(false);

  const handleRetry = useCallback(async () => {
    if (retryingRef.current) return;
    retryingRef.current = true;
    setRetrying(true);
    try {
      await checkServersHealth({ force: true });
      setNodes(getMaskedNodeStatuses());
      // checkServersHealth clears the outage overlay when a server responds;
      // the running React app can resume without a document reload.
    } finally {
      retryingRef.current = false;
      setRetrying(false);
      setCountdown(10);
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          handleRetry();
          return 10;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [handleRetry]);

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4 animate-in fade-in duration-200">
      <div className="w-full max-w-md rounded-2xl border border-rose-500/30 bg-white p-7 text-center shadow-2xl dark:border-rose-500/20 dark:bg-[#15171C]">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-500 ring-8 ring-rose-500/5">
          <ServerOff className="h-8 w-8 animate-pulse" />
        </div>

        <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 px-3 py-1 text-xs font-semibold text-rose-600 dark:text-rose-400 mb-3">
          <span className="h-2 w-2 rounded-full bg-rose-500 animate-ping" />
          Service Unavailable
        </div>

        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          All servers are down
        </h1>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
          We&apos;re unable to reach the workspace servers right now. Please try again in a moment or contact your administrator.
        </p>

        <div className="my-5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left text-xs dark:border-[#26282D] dark:bg-[#1E2025]">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
            <span>Workspace Availability</span>
            <span>Status</span>
          </div>
          <div className="space-y-1.5 text-xs">
            {nodes.map((node) => {
              const st = retrying ? 'checking' : node.status;
              return (
                <div key={node.key} className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-300 font-medium">
                    {node.label}
                  </span>
                  <span
                    className={`font-semibold ml-2 shrink-0 ${
                      st === 'online'
                        ? 'text-emerald-500'
                        : st === 'checking'
                        ? 'text-amber-500'
                        : 'text-rose-500'
                    }`}
                  >
                    {st === 'online' ? 'Online' : st === 'checking' ? 'Checking…' : 'Offline'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-3">
          <Button
            type="button"
            className="w-full flex items-center justify-center gap-2"
            disabled={retrying}
            onClick={handleRetry}
          >
            <RefreshCw className={`h-4 w-4 ${retrying ? 'animate-spin' : ''}`} />
            {retrying ? 'Reconnecting…' : 'Try Again Now'}
          </Button>

          <p className="text-[11px] text-slate-400">
            Automatically retrying in <strong className="text-slate-600 dark:text-slate-200">{countdown}s</strong>
          </p>
        </div>
      </div>
    </div>
  );
}
