import React, { useState, useEffect, useCallback, useRef } from 'react';
import './App.css';
import { AuthProvider, useAuth } from './AuthContext';
import AuthPage from './AuthPage';

const BACKEND = import.meta.env.VITE_BACKEND_URL || '';

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function shortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const diff = (now - d) / 1000;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function Skeleton({ count = 4 }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <div className="skeleton" key={i}>
          <div className="skeleton-line" />
          <div className="skeleton-line" />
        </div>
      ))}
    </>
  );
}

function AppContent() {
  const { user, loading, logout, getAuthHeaders } = useAuth();

  const [entries, setEntries] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editedContent, setEditedContent] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoadingEntries, setIsLoadingEntries] = useState(true);
  const [isSavingEntry, setIsSavingEntry] = useState(false);
  const [journalContent, setJournalContent] = useState('');
  const [lastSavedTimestamp, setLastSavedTimestamp] = useState(null);

  const [messages, setMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [threadId] = useState(() => crypto.randomUUID());
  const [chatModalOpen, setChatModalOpen] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchSelectedIdx, setSearchSelectedIdx] = useState(-1);
  const [isNewEntry, setIsNewEntry] = useState(false);

  const searchInputRef = useRef(null);
  const blurTimer = useRef(null);

  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        const res = await fetch(`${BACKEND}/api/journal/entries`, { headers: getAuthHeaders() });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) setEntries(data);
          else if (data.entries) setEntries(data.entries);
        }
      } catch {
        // endpoint not available
      }
      setIsLoadingEntries(false);
    })();
  }, [user, getAuthHeaders]);

  if (loading) return <div className="auth-page"><div className="auth-card" style={{textAlign:'center',padding:'40px'}}>Loading...</div></div>;
  if (!user) return <AuthPage />;

  const selectedEntry = entries.find((e) => e.id === selectedId) ?? null;

  const sortedEntries = [...entries].sort(
    (a, b) => new Date(b.created_at ?? b.date ?? 0) - new Date(a.created_at ?? a.date ?? 0)
  );

  const q = searchQuery.trim().toLowerCase();
  const matchedEntries = q
    ? sortedEntries.filter((e) => (e.content ?? e.title ?? '').toLowerCase().includes(q))
    : [];
  const showDropdown = searchFocused && (q || sortedEntries.length > 0);

  const openEntry = useCallback((id) => {
    setSelectedId(id);
    setIsEditing(false);
    setIsNewEntry(false);
    setSidebarOpen(false);
    setSearchQuery('');
    setSearchFocused(false);
  }, []);

  const handleNewEntry = () => {
    setSelectedId(null);
    setIsEditing(false);
    setIsNewEntry(true);
    setJournalContent('');
    setLastSavedTimestamp(null);
    setSidebarOpen(false);
  };

  const handleSaveEntry = async () => {
    const content = isNewEntry ? journalContent : (isEditing ? editedContent : '');
    if (!content?.trim()) return;

    setIsSavingEntry(true);

    try {
      const res = await fetch(`${BACKEND}/api/journal/entry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ content }),
      });
      const data = await res.json();
      if (data.status === 'success') {
        const newEntry = {
          id: Date.now(),
          user_id: USER_ID,
          content,
          created_at: new Date().toISOString(),
        };
        setEntries((prev) => [newEntry, ...prev]);
        if (isNewEntry) {
          setJournalContent('');
          setLastSavedTimestamp(new Date().toLocaleString());
        }
        if (isNewEntry) {
          setIsNewEntry(false);
          setSelectedId(newEntry.id);
        } else {
          setIsEditing(false);
        }
      }
    } catch {
      alert('Could not connect to backend.');
    } finally {
      setIsSavingEntry(false);
    }
  };

  const handleDeleteEntry = (id) => {
    setEntries((prev) => prev.filter((e) => e.id !== id));
    if (selectedId === id) {
      setSelectedId(null);
      setIsNewEntry(false);
    }
  };

  const handleEditToggle = () => {
    if (selectedEntry) {
      setEditedContent(selectedEntry.content);
      setIsEditing(true);
    }
  };

  const sendChatMessage = useCallback(async (text) => {
    if (!text.trim() || isAiThinking) return;
    const userMessage = { role: 'user', content: text };
    setMessages((prev) => [...prev, userMessage]);
    setIsAiThinking(true);
    try {
      const res = await fetch(`${BACKEND}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ message: text, thread_id: threadId }),
      });
      const data = await res.json();
      setMessages((prev) => [...prev, { role: 'assistant', content: data.reply }]);
    } catch {
      setMessages((prev) => [...prev, { role: 'assistant', content: 'Error: Failed to fetch response.' }]);
    } finally {
      setIsAiThinking(false);
    }
  }, [isAiThinking, threadId]);

  const handleAskAi = (query) => {
    setSearchQuery('');
    setSearchFocused(false);
    setChatModalOpen(true);
    sendChatMessage(query);
  };

  const handleSearchKeyDown = (e) => {
    const entriesForNav = q ? matchedEntries : sortedEntries.slice(0, 4);
    const hasAi = !!q;
    const totalItems = entriesForNav.length + (hasAi ? 1 : 0);

    if (!showDropdown || totalItems === 0) {
      if (e.key === 'Escape') searchInputRef.current?.blur();
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setSearchSelectedIdx((prev) => (prev < totalItems - 1 ? prev + 1 : 0));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setSearchSelectedIdx((prev) => (prev > 0 ? prev - 1 : totalItems - 1));
        break;
      case 'Enter': {
        e.preventDefault();
        const idx = searchSelectedIdx >= 0 ? searchSelectedIdx : 0;
        if (idx < entriesForNav.length) {
          openEntry(entriesForNav[idx].id);
        } else if (hasAi) {
          handleAskAi(q);
        }
        break;
      }
      case 'Escape':
        e.preventDefault();
        setSearchFocused(false);
        searchInputRef.current?.blur();
        break;
    }
  };

  const handleSearchFocus = () => {
    clearTimeout(blurTimer.current);
    setSearchFocused(true);
    setSearchSelectedIdx(-1);
  };

  const handleSearchBlur = () => {
    blurTimer.current = setTimeout(() => setSearchFocused(false), 150);
  };

  const entryTitle = (entry) => {
    const c = entry.content ?? entry.title ?? '';
    return c.length > 40 ? c.slice(0, 40) + '…' : c;
  };

  const dropdownEntries = q ? matchedEntries.slice(0, 4) : sortedEntries.slice(0, 4);

  return (
    <div className="app">
      {/* HEADER */}
      <header className="header">
        <button className="mobile-toggle" onClick={() => setSidebarOpen((o) => !o)} aria-label="Toggle sidebar">
          ☰
        </button>
        <div className="header-app-name">Journal</div>
        <div className="header-center">
          <div className="search-bar">
            <span className="search-icon">🔍</span>
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search entries or ask AI..."
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setSearchSelectedIdx(-1); }}
              onFocus={handleSearchFocus}
              onBlur={handleSearchBlur}
              onKeyDown={handleSearchKeyDown}
            />
          </div>
        </div>
          <div className="header-right">
            <span className="header-user">{user?.email}</span>
            <button className="settings-btn" onClick={logout} aria-label="Sign out" title="Sign out">🚪</button>
          </div>
      </header>

      {/* SEARCH DROPDOWN */}
      {showDropdown && (
        <div className="search-dropdown">
          {dropdownEntries.length > 0 && (
            <div className="search-section">
              <div className="search-section-header">ENTRIES</div>
              {dropdownEntries.map((entry, i) => {
                const content = entry.content ?? entry.title ?? '';
                const isHover = i === searchSelectedIdx;
                return (
                  <div
                    key={entry.id}
                    className={`search-row${isHover ? ' hover' : ''}`}
                    onMouseDown={() => openEntry(entry.id)}
                  >
                    <span className="search-row-icon" />
                    <span className="search-row-title">
                      {content.length > 50 ? content.slice(0, 50) + '…' : content}
                    </span>
                    <span className="search-row-date">{shortDate(entry.created_at ?? entry.date)}</span>
                  </div>
                );
              })}
            </div>
          )}
          {q && (
            <div className="search-section">
              {dropdownEntries.length > 0 && <div className="search-section-divider" />}
              <div className="search-section-header">ASK AI</div>
              <div
                className={`search-row search-row-ai${dropdownEntries.length === 0 && searchSelectedIdx === 0 ? ' hover' : ''}${dropdownEntries.length > 0 && searchSelectedIdx === dropdownEntries.length ? ' hover' : ''}`}
                onMouseDown={() => handleAskAi(q)}
              >
                <span className="search-row-icon search-row-icon-ai">✦</span>
                <span className="search-row-title search-row-title-ai">Ask AI: {q}</span>
              </div>
            </div>
          )}
          {!q && dropdownEntries.length === 0 && (
            <div className="search-section" style={{ padding: '20px', textAlign: 'center', color: 'var(--text-tertiary)', fontSize: '0.85rem' }}>
              No entries yet
            </div>
          )}
        </div>
      )}

      {/* BODY */}
      <div className="body">
        {/* LEFT SIDEBAR */}
        <aside className={`sidebar${sidebarOpen ? ' open' : ''}`}>
          <div className="sidebar-header">
            <button className="new-entry-btn" onClick={handleNewEntry}>
              + New Entry
            </button>
          </div>
          <div className="sidebar-list">
            {isLoadingEntries ? (
              <Skeleton count={6} />
            ) : sortedEntries.length === 0 ? (
              <p style={{ padding: '16px', textAlign: 'center', color: 'var(--text-tertiary)', fontSize: '0.8rem' }}>
                No entries yet. Write your first one!
              </p>
            ) : (
              sortedEntries.map((entry) => {
                const content = entry.content ?? entry.title ?? '';
                const firstLine = content.split('\n')[0] || content;
                const rest = content.slice(firstLine.length).trim();
                return (
                  <div
                    key={entry.id}
                    className={`entry-card${entry.id === selectedId ? ' selected' : ''}`}
                    onClick={() => openEntry(entry.id)}
                  >
                    <span className="entry-card-date">{shortDate(entry.created_at ?? entry.date)}</span>
                    <div className="entry-card-title">
                      {firstLine.length > 40 ? firstLine.slice(0, 40) + '…' : firstLine}
                    </div>
                    <div className="entry-card-preview">
                      {rest ? (rest.length > 60 ? rest.slice(0, 60) + '…' : rest) : 'No additional content'}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* CENTER PANEL */}
        <main className="center">
          {isNewEntry ? (
            <div className="center-scroll">
              <textarea
                className="entry-view-content-editable"
                value={journalContent}
                onChange={(e) => setJournalContent(e.target.value)}
                placeholder="Write your thoughts..."
                autoFocus
                style={{ minHeight: '300px' }}
              />
              <div className="entry-actions">
                <button className="save-btn" onClick={handleSaveEntry} disabled={isSavingEntry}>
                  {isSavingEntry ? 'Saving...' : 'Save Entry'}
                </button>
                <button onClick={() => setIsNewEntry(false)}>Cancel</button>
              </div>
            </div>
          ) : selectedEntry ? (
            <div className="center-scroll">
              <div className="entry-view-date">
                {formatDate(selectedEntry.created_at ?? selectedEntry.date)}
              </div>
              {isEditing ? (
                <textarea
                  className="entry-view-content-editable"
                  value={editedContent}
                  onChange={(e) => setEditedContent(e.target.value)}
                  autoFocus
                />
              ) : (
                <div className="entry-view-content">{selectedEntry.content ?? selectedEntry.title}</div>
              )}
              <div className="entry-actions">
                {isEditing ? (
                  <>
                    <button className="save-btn" onClick={handleSaveEntry}>Save</button>
                    <button onClick={() => setIsEditing(false)}>Cancel</button>
                  </>
                ) : (
                  <button onClick={handleEditToggle}>Edit</button>
                )}
                <button className="delete-btn" onClick={() => handleDeleteEntry(selectedEntry.id)}>
                  Delete
                </button>
              </div>
            </div>
          ) : (
            <div className="center-empty">
              <div className="center-empty-icon">📖</div>
              <div className="center-empty-text">Select an entry or write a new one</div>
            </div>
          )}
        </main>
      </div>

      {/* CHAT MODAL */}
      {chatModalOpen && (
        <div className="chat-overlay" onClick={() => setChatModalOpen(false)}>
          <div className="chat-modal" onClick={(e) => e.stopPropagation()}>
            <div className="chat-modal-header">
              <span>AI Journal Agent</span>
              <button className="chat-modal-close" onClick={() => setChatModalOpen(false)}>✕</button>
            </div>
            <div className="chat-modal-messages">
              {messages.length === 0 ? (
                <div className="chat-modal-empty">Ask anything about your journal</div>
              ) : (
                messages.map((msg, i) => (
                  <div key={i} className={`chat-modal-bubble ${msg.role}`}>
                    {msg.content}
                  </div>
                ))
              )}
              {isAiThinking && (
                <div className="chat-modal-bubble assistant thinking">
                  <span className="spinner-sm" /> Thinking...
                </div>
              )}
            </div>
            <form className="chat-modal-input" onSubmit={(e) => { e.preventDefault(); if (!chatInput.trim()) return; sendChatMessage(chatInput); setChatInput(''); }}>
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask your memory agent..."
              />
              <button type="submit" className="chat-send-btn" disabled={isAiThinking}>
                {isAiThinking ? <span className="spinner" /> : '➤'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
