// SPDX-License-Identifier: MPL-2.0
import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { ChatMessage, ChatSendPayload } from '../../shared/types';

export type ChatPrivacy = Pick<ChatSendPayload, 'noMemory' | 'temporary' | 'readMemory'>;

// Both chat surfaces must dispose of the transient transcript, draft image
// and in-flight reply together. The request ID prevents delayed IPC echoes
// from resurrecting an exited conversation.
export function useChatPrivacy(
  active: { current: string | null },
  messages: Dispatch<SetStateAction<ChatMessage[]>>,
  image: (value: null) => void,
  streaming: (value: string) => void,
  fallback: (value: boolean) => void,
  request: (id: null) => void,
) {
  const [temporary, setTemporary] = useState(false);
  const mode = useRef(false);
  const change = useCallback((next: boolean) => {
    if (mode.current === next || (next && active.current)) return;
    mode.current = next;
    setTemporary(next);
    const id = active.current;
    active.current = null;
    request(null);
    streaming('');
    fallback(false);
    image(null);
    messages(rows => rows.filter(row => !row.temporary));
    if (id) void window.luna.abortChat(id).catch(() => {});
  }, [active, messages, image, streaming, fallback, request]);
  return { temporary, mode, change };
}
