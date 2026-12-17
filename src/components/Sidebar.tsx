import { useState } from 'react';
import {
  Check,
  MessageSquare,
  Moon,
  Pencil,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { Conversation, Theme } from '../types';
import { filterConversations, groupConversationsByDate } from '../utils/chatLogic';
import type { UiStrings } from '../utils/i18n';
import { BrandLogo } from './BrandLogo';

interface SidebarProps {
  conversations: Conversation[];
  activeId: string | null;
  isOpen: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onOpenSettings: () => void;
  theme: Theme;
  onToggleTheme: () => void;
  strings: UiStrings;
  displayName: string;
}

export function Sidebar({
  conversations,
  activeId,
  isOpen,
  onClose,
  onSelect,
  onRename,
  onDelete,
  onNewChat,
  onOpenSettings,
  theme,
  onToggleTheme,
  strings,
  displayName,
}: SidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = filterConversations(conversations, searchQuery);
  const grouped = groupConversationsByDate(filtered);

  const startRename = (conv: Conversation) => {
    setEditingId(conv.id);
    setDraftTitle(conv.title);
    setConfirmDeleteId(null);
  };

  const commitRename = () => {
    if (editingId && draftTitle.trim()) {
      onRename(editingId, draftTitle.trim());
    }
    setEditingId(null);
    setDraftTitle('');
  };

  const renderGroup = (label: string, items: Conversation[]) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-1">
        <div className="px-2.5 pb-1 pt-3 text-xs font-medium text-zinc-500 dark:text-zinc-500">
          {label}
        </div>
        {items.map((conv) => {
          const isActive = conv.id === activeId;
          const isEditing = conv.id === editingId;
          const isConfirmingDelete = conv.id === confirmDeleteId;

          return (
            <div
              key={conv.id}
              className={`group relative flex items-center rounded-lg transition-colors ${
                isActive
                  ? 'bg-zinc-200/80 text-zinc-950 dark:bg-zinc-800/90 dark:text-white'
                  : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-900'
              }`}
            >
              {isEditing ? (
                <div className="flex w-full items-center gap-1 px-2 py-1.5">
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename();
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    autoFocus
                    aria-label={strings.rename}
                    className="min-w-0 flex-1 rounded-md border border-emerald-500 bg-white px-2 py-1 text-sm text-zinc-900 outline-none dark:bg-zinc-950 dark:text-zinc-100"
                  />
                  <button
                    type="button"
                    onClick={commitRename}
                    aria-label={strings.save}
                    className="rounded-md p-1 text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    aria-label={strings.cancel}
                    className="rounded-md p-1 text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : isConfirmingDelete ? (
                <div className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-xs">
                  <span className="truncate text-red-600 dark:text-red-400">{strings.confirmDelete}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        onDelete(conv.id);
                        setConfirmDeleteId(null);
                      }}
                      className="rounded px-2 py-1 font-medium text-white bg-red-600 hover:bg-red-700 whitespace-nowrap"
                    >
                      {strings.delete}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded px-2 py-1 text-zinc-600 hover:bg-zinc-200 dark:text-zinc-300 dark:hover:bg-zinc-700 whitespace-nowrap"
                    >
                      {strings.cancel}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(conv.id);
                      onClose();
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2.5 text-start text-sm"
                  >
                    <MessageSquare className="h-4 w-4 shrink-0 text-zinc-400 dark:text-zinc-500" />
                    <span className="truncate">{conv.title}</span>
                  </button>
                  <div className="flex shrink-0 items-center gap-0.5 pe-1.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => startRename(conv)}
                      aria-label={`${strings.rename}: ${conv.title}`}
                      className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-700 dark:hover:text-white"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(conv.id)}
                      aria-label={`${strings.delete}: ${conv.title}`}
                      className="rounded-md p-1.5 text-zinc-500 hover:bg-red-500/10 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <button
          type="button"
          aria-label={strings.sidebarClose}
          onClick={onClose}
          className="fixed inset-0 z-30 bg-black/50 backdrop-blur-[1px] lg:hidden"
        />
      )}

      <aside
        className={`fixed inset-y-0 start-0 z-40 flex w-[280px] flex-col border-e border-zinc-200 bg-zinc-50 transition-transform duration-200 ease-out dark:border-zinc-800/80 dark:bg-[#111115] lg:static lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : 'max-lg:ltr:-translate-x-full max-lg:rtl:translate-x-full'
        }`}
      >
        {/* Brand header inside sidebar */}
        <div className="flex items-center justify-between border-b border-zinc-200/80 px-4 py-3.5 dark:border-zinc-800/70">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandLogo size={30} className="shrink-0" />
            <span className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
              {strings.brandName}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={strings.sidebarClose}
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200 dark:text-zinc-400 dark:hover:bg-zinc-800 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* New chat button */}
        <div className="p-3 pb-2">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onClose();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white whitespace-nowrap"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>{strings.newChat}</span>
          </button>
        </div>

        {/* Search input */}
        <div className="px-3 pb-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute start-3 h-4 w-4 text-zinc-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={strings.searchPlaceholder}
              aria-label={strings.searchPlaceholder}
              className="w-full rounded-lg border border-zinc-200 bg-white py-2 ps-9 pe-3 text-sm text-zinc-900 placeholder:text-zinc-400 outline-none transition-colors focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-100 dark:placeholder:text-zinc-500"
            />
          </div>
        </div>

        {/* Conversations list */}
        <nav className="flex-1 overflow-y-auto px-2.5 pb-4" aria-label={strings.newChat}>
          {conversations.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-zinc-500 dark:text-zinc-500">
              {strings.noConversations}
            </p>
          ) : filtered.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-zinc-500 dark:text-zinc-500">
              {strings.noSearchResults}
            </p>
          ) : (
            <div className="space-y-2">
              {renderGroup(strings.today, grouped.today)}
              {renderGroup(strings.yesterday, grouped.yesterday)}
              {renderGroup(strings.earlier, grouped.earlier)}
            </div>
          )}
        </nav>

        {/* Bottom controls: Theme & Settings */}
        <div className="border-t border-zinc-200/80 p-2.5 dark:border-zinc-800/70">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenSettings}
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-zinc-700 transition-colors hover:bg-zinc-200/70 dark:text-zinc-200 dark:hover:bg-zinc-800/80"
            >
              <Settings className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" />
              <span className="truncate">{displayName || strings.settings}</span>
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={strings.toggleTheme}
              title={theme === 'dark' ? strings.lightMode : strings.darkMode}
              className="shrink-0 rounded-lg p-2 text-zinc-600 transition-colors hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-zinc-800/80"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
