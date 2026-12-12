import React, { useEffect, useRef, useState } from 'react';
import { useWorkspaceOptional } from '../context/WorkspaceContext';

interface GameArtworkProps {
  name: string;
  genre: string;
  universeId: number;
  iconUrl: string | null;
  thumbnailUrl?: string | null;
  variant?: 'icon' | 'banner';
  className?: string;
}

function getGameInitial(name: string): string {
  const match = name.trim().match(/[A-Za-z0-9]/);
  return match ? match[0].toUpperCase() : '?';
}

function appendRetryParam(url: string, attempt: number): string {
  if (attempt <= 0) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}_retry=${attempt}`;
}

export const GameArtwork: React.FC<GameArtworkProps> = ({
  name,
  universeId,
  iconUrl,
  thumbnailUrl,
  variant = 'icon',
  className = '',
}) => {
  const workspace = useWorkspaceOptional();
  const pollRevision = workspace?.pollRevision ?? 0;

  const [failedSrcs, setFailedSrcs] = useState<string[]>([]);
  const [retryAttempt, setRetryAttempt] = useState<number>(0);
  const lastPollRef = useRef<number>(pollRevision);
  const transientRetriedRef = useRef<Set<string>>(new Set());
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const primarySrc = variant === 'banner' ? thumbnailUrl || iconUrl : iconUrl || thumbnailUrl;
  const secondarySrc = variant === 'banner' ? iconUrl : thumbnailUrl;

  useEffect(() => {
    return () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, []);

  // Reset failure memory when the upstream URLs change
  useEffect(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setFailedSrcs([]);
    setRetryAttempt(0);
    transientRetriedRef.current.clear();
  }, [primarySrc, secondarySrc]);

  // Retry failed thumbnails automatically when the next poll completes
  useEffect(() => {
    if (pollRevision !== lastPollRef.current) {
      lastPollRef.current = pollRevision;
      if (failedSrcs.length > 0) {
        setFailedSrcs([]);
        setRetryAttempt((prev) => prev + 1);
      }
    }
  }, [pollRevision, failedSrcs.length]);

  const activeSrc =
    primarySrc && !failedSrcs.includes(primarySrc)
      ? primarySrc
      : secondarySrc && secondarySrc !== primarySrc && !failedSrcs.includes(secondarySrc)
      ? secondarySrc
      : null;

  // Automatically request fresh artwork from /api/roblox/live/artwork when missing or failed
  useEffect(() => {
    if (!activeSrc && universeId > 0) {
      workspace?.requestArtworkRefresh?.(universeId, true);
    }
  }, [activeSrc, universeId, workspace]);

  const initial = getGameInitial(name);

  if (activeSrc) {
    const resolvedSrc = appendRetryParam(activeSrc, retryAttempt);
    return (
      <img
        key={`${activeSrc}-${retryAttempt}`}
        src={resolvedSrc}
        alt={`${name} ${variant === 'banner' ? 'thumbnail' : 'icon'}`}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => {
          if (universeId > 0) {
            workspace?.requestArtworkRefresh?.(universeId, true);
          }
          if (!transientRetriedRef.current.has(activeSrc)) {
            transientRetriedRef.current.add(activeSrc);
            const jitterMs = 650 + Math.floor(Math.random() * 550);
            if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
            retryTimerRef.current = setTimeout(() => {
              retryTimerRef.current = null;
              setRetryAttempt((prev) => prev + 1);
            }, jitterMs);
            return;
          }
          setFailedSrcs((prev) => (prev.includes(activeSrc) ? prev : [...prev, activeSrc]));
        }}
        className={`object-cover bg-[var(--mt-elevated)] ${className}`}
      />
    );
  }

  return (
    <div
      data-testid="artwork-initial-fallback"
      aria-label={`${name} artwork`}
      title={`${name} (thumbnail unavailable — will retry on next poll)`}
      className={`relative overflow-hidden flex items-center justify-center select-none bg-[var(--mt-elevated)] border border-[var(--mt-border)] text-[var(--mt-muted)] ${className}`}
    >
      <span
        className="font-mono-tabular font-semibold tracking-tight leading-none"
        style={{ fontSize: variant === 'banner' ? '1.35rem' : '0.75rem' }}
      >
        {initial}
      </span>
    </div>
  );
};
