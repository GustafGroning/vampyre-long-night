/**
 * Chattarnas port (C1–C14 i docs/decisions/chat.md). Komponenterna ser bara den
 * här, aldrig API-klienten. Servern avgör vad man ser; porten skickar bara vidare.
 */
import type {
  ChatChannelsResponse,
  ChatCreateResponse,
  ChatChannelSummary,
  ChatMessage,
  ChatMessagesResponse,
} from '@vampyre/server/api';
import type { ApiClient } from '../server/apiClient';

export type { ChatChannelsResponse, ChatChannelSummary, ChatCreateResponse, ChatMessage, ChatMessagesResponse };

export interface ChatPort {
  channels(): Promise<ChatChannelsResponse>;
  /** Utan markör: de senaste. `after`: nyare. `before`: äldre. */
  messages(channelId: string, q?: { after?: number; before?: number }): Promise<ChatMessagesResponse>;
  send(channelId: string, body: string): Promise<ChatMessage>;
  create(playerIds: string[], title?: string): Promise<ChatCreateResponse>;
  /** Bara GM. */
  openCombat(playerIds: string[], title?: string): Promise<ChatChannelSummary>;
  /** Bara GM. */
  endCombat(channelId: string): Promise<void>;
}

/** Ringklockan: anropas när servern säger "nytt i en chatt". Returnerar avregistrering. */
export interface ChatDoorbell {
  subscribe(onPing: (p: { campaignId: string; channelId: string }) => void, onStatus: (connected: boolean) => void): () => void;
}

export function createChatPort(api: ApiClient, campaignId: string): ChatPort {
  return {
    channels: () => api.call({ op: 'chat_channels', campaignId }),
    messages: (channelId, q = {}) => api.call({ op: 'chat_messages', campaignId, channelId, ...q }),
    send: async (channelId, body) => (await api.call({ op: 'chat_send', campaignId, channelId, body })).message,
    create: (playerIds, title) => api.call({ op: 'chat_create', campaignId, playerIds, ...(title ? { title } : {}) }),
    openCombat: async (playerIds, title) =>
      (await api.call({ op: 'gm_chat_combat_open', campaignId, playerIds, ...(title ? { title } : {}) })).channel,
    endCombat: async (channelId) => {
      await api.call({ op: 'gm_chat_combat_close', campaignId, channelId });
    },
  };
}

/** Polling som reserv (plan §4.5): sällan när ringklockan är ansluten, oftare annars. */
export const CHAT_POLL_CONNECTED_MS = 300_000;
export const CHAT_POLL_FALLBACK_MS = 60_000;
