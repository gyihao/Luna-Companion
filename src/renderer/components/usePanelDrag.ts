// SPDX-License-Identifier: MPL-2.0
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { WindowMoveDelta } from '../../shared/types';

export function usePanelDrag(
  open: boolean,
  onDragMove?: (delta: WindowMoveDelta) => void,
  onDragEnd?: () => void,
) {
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      if (dragRef.current?.moved) onDragEnd?.();
      dragRef.current = null;
      setDragging(false);
    }
  }, [open, onDragEnd]);

  if (!onDragMove) {
    return { dragging: false, dragHandlers: {} };
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || dragRef.current) return;
    if ((event.target as HTMLElement | null)?.closest('button, a, input, select, textarea')) return;
    if (event.isTrusted) event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.screenX,
      startY: event.screenY,
      lastX: event.screenX,
      lastY: event.screenY,
      moved: false,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    if (!state.moved && Math.hypot(event.screenX - state.startX, event.screenY - state.startY) > 2) {
      state.moved = true;
      setDragging(true);
    }
    if (!state.moved) return;
    const dx = event.screenX - state.lastX;
    const dy = event.screenY - state.lastY;
    state.lastX = event.screenX;
    state.lastY = event.screenY;
    if (dx !== 0 || dy !== 0) {
      onDragMove({ dx, dy });
    }
  };

  const onPointerEnd = (event: ReactPointerEvent<HTMLElement>) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    if (event.type === 'pointerup') onPointerMove(event);
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
    if (state.moved) {
      onDragEnd?.();
    }
  };

  return {
    dragging,
    dragHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
      onLostPointerCapture: onPointerEnd,
    },
  };
}
