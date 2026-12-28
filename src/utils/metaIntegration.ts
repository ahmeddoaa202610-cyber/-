export type MetaProviderId = 'whatsapp_personal' | 'whatsapp_business' | 'messenger';
export type MetaConnectionStatus = 'NOT_CONNECTED' | 'CONNECTING' | 'CONNECTED' | 'CONNECTION_ERROR' | 'DISCONNECTED';

export interface MetaAccountConnection {
  providerId: MetaProviderId;
  status: MetaConnectionStatus;
  accountName?: string;
  accountId?: string;
  connectedAtMs?: number;
  error?: string;
  autoReplyEnabled: boolean;
  selectedConversationsMode: 'all' | 'list_only';
}

export const INITIAL_META_CONNECTIONS: Record<MetaProviderId, MetaAccountConnection> = {
  whatsapp_personal: {
    providerId: 'whatsapp_personal',
    status: 'NOT_CONNECTED',
    autoReplyEnabled: false,
    selectedConversationsMode: 'all',
  },
  whatsapp_business: {
    providerId: 'whatsapp_business',
    status: 'NOT_CONNECTED',
    autoReplyEnabled: false,
    selectedConversationsMode: 'all',
  },
  messenger: {
    providerId: 'messenger',
    status: 'NOT_CONNECTED',
    autoReplyEnabled: false,
    selectedConversationsMode: 'all',
  },
};

const META_CONNECTIONS_STORAGE_KEY = 'ahmed_meta_connections_v1';

export function loadSavedMetaConnections(): Record<MetaProviderId, MetaAccountConnection> {
  try {
    if (typeof localStorage === 'undefined') return INITIAL_META_CONNECTIONS;
    const raw = localStorage.getItem(META_CONNECTIONS_STORAGE_KEY);
    if (!raw) return INITIAL_META_CONNECTIONS;
    const parsed = JSON.parse(raw);
    return {
      whatsapp_personal: { ...INITIAL_META_CONNECTIONS.whatsapp_personal, ...parsed.whatsapp_personal },
      whatsapp_business: { ...INITIAL_META_CONNECTIONS.whatsapp_business, ...parsed.whatsapp_business },
      messenger: { ...INITIAL_META_CONNECTIONS.messenger, ...parsed.messenger },
    };
  } catch {
    return INITIAL_META_CONNECTIONS;
  }
}

export function saveMetaConnections(connections: Record<MetaProviderId, MetaAccountConnection>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(META_CONNECTIONS_STORAGE_KEY, JSON.stringify(connections));
  } catch {
    // ignore storage quota errors
  }
}
