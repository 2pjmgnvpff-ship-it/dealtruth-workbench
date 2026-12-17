'use client';

import React, { useEffect, useId } from 'react';
import { clsx } from 'clsx';

interface AccessibleDialogProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  ariaLabel?: string;
  variant?: 'modal' | 'drawer';
  side?: 'right' | 'left';
  sizeClass?: string;
  dataTestId?: string;
  dataDevInspector?: boolean;
  zIndexClass?: string;
  children: React.ReactNode;
}

export function AccessibleDialog({
  open,
  onClose,
  title,
  ariaLabel,
  variant = 'modal',
  side = 'right',
  sizeClass,
  dataTestId,
  dataDevInspector,
  zIndexClass = 'z-50',
  children,
}: AccessibleDialogProps) {
  const generatedId = useId();

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isDrawer = variant === 'drawer';
  const isLeftDrawer = isDrawer && side === 'left';

  return (
    <div
      className={clsx(
        'fixed inset-0 bg-slate-950/40 backdrop-blur-[1.5px]',
        zIndexClass,
        isDrawer
          ? isLeftDrawer
            ? 'flex justify-start'
            : 'flex justify-end'
          : 'flex items-center justify-center p-4'
      )}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel || title || '对话框'}
        aria-labelledby={title ? generatedId : undefined}
        data-testid={dataTestId}
        data-dev-inspector={dataDevInspector ? 'true' : undefined}
        className={clsx(
          isDrawer
            ? clsx(
                'flex h-full w-full flex-col bg-white shadow-2xl',
                isLeftDrawer
                  ? 'border-r border-slate-200 drawer-enter-left'
                  : 'border-l border-slate-200 drawer-enter',
                sizeClass || 'max-w-2xl'
              )
            : clsx(
                'w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl modal-enter',
                sizeClass || 'max-w-2xl'
              )
        )}
      >
        {children}
      </div>
    </div>
  );
}
