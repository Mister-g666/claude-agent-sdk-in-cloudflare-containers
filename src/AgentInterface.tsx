import { useState, useEffect } from 'react';

interface Message {
  type: 'user' | 'assistant';
  content: string;
}

interface Session {
  id: string;
  createdAt: number;
  messageCount: number;
  preview: string;
}

type ViewMode = 'sessions' | 'chat';

export function AgentInterface() {
  const [viewMode, setViewMode] = useState<ViewMode>('sessions');
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  
  // Chat state
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load sessions from localStorage on mount
  useEffect(() => {
    loadSessions();
  }, []);

  const loadSessions = () => {
    try {
      const savedSessions = localStorage.getItem('agentSessions');
      if (savedSessions) {
        const parsed = JSON.parse(savedSessions) as Session[];
        setSessions(parsed.sort((a, b) => b.createdAt - a.createdAt));
      }
    } catch (err) {
      console.error('Failed to load sessions:', err);
    }
  };

  const createNewSession = () => {
    // Start with no session ID - will be set when Claude responds
    setSelectedSessionId(null);
    setMessages([]);
    setPrompt('');
    setError(null);
    setViewMode('chat');
  };

  const selectSession = (sessionId: string) => {
    setSelectedSessionId(sessionId);
    loadSessionHistory(sessionId);
    setViewMode('chat');
  };

  const loadSessionHistory = (sessionId: string) => {
    try {
      const key = `agentSessionHistory_${sessionId}`;
      const history = localStorage.getItem(key);
      if (history) {
        setMessages(JSON.parse(history));
      } else {
        setMessages([]);
      }
    } catch (err) {
      console.error('Failed to load session history:', err);
      setMessages([]);
    }
  };

  const saveSessionHistory = (sessionId: string, msgs: Message[]) => {
    try {
      const key = `agentSessionHistory_${sessionId}`;
      localStorage.setItem(key, JSON.stringify(msgs));
    } catch (err) {
      console.error('Failed to save session history:', err);
    }
  };

  const deleteSession = (sessionId: string) => {
    const updatedSessions = sessions.filter(s => s.id !== sessionId);
    setSessions(updatedSessions);
    localStorage.setItem('agentSessions', JSON.stringify(updatedSessions));
    localStorage.removeItem(`agentSessionHistory_${sessionId}`);
    
    if (selectedSessionId === sessionId) {
      setSelectedSessionId(null);
      setMessages([]);
      setViewMode('sessions');
    }
  };

  const goBackToSessions = () => {
    setViewMode('sessions');
  };

  const handleQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!prompt.trim()) {
      setError('Please enter a prompt');
      return;
    }

    // Add user message
    const updatedMessages = [...messages, { type: 'user' as const, content: prompt }];
    setMessages(updatedMessages);
    setPrompt('');
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/query', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prompt, sessionId: selectedSessionId }),
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || `HTTP ${res.status}`);
      }

      let assistantMessage = '';
      const reader = res.body?.getReader();
      const decoder = new TextDecoder();

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          const chunk = decoder.decode(value);
          const lines = chunk.split('\n').filter(line => line.trim());

          for (const line of lines) {
            try {
              const message = JSON.parse(line);
              
              // Handle session creation - use Claude's session_id
              if (message.type === 'session_created' && message.claudeSessionId) {
                setSelectedSessionId(message.claudeSessionId);
                localStorage.setItem('agentCurrentSessionId', message.claudeSessionId);
                console.log('Claude session created:', message.claudeSessionId);
              }
              
              if (message.type === 'text_chunk') {
                assistantMessage += message.content;
                const newMessages = [...updatedMessages, { type: 'assistant' as const, content: assistantMessage }];
                setMessages(newMessages);
              }
            } catch (e) {
              console.error('Failed to parse message:', e);
            }
          }
        }
      }

      // Save final messages to history and update session only if we have a Claude session ID
      const finalMessages = [...updatedMessages, { type: 'assistant' as const, content: assistantMessage }];
      
      if (selectedSessionId) {
        saveSessionHistory(selectedSessionId, finalMessages);
        
        // Update or create session with Claude's session_id info
        setSessions(prev => {
          const existing = prev.find(s => s.id === selectedSessionId);
          if (existing) {
            return prev.map(s =>
              s.id === selectedSessionId
                ? { ...s, messageCount: finalMessages.length, preview: assistantMessage.substring(0, 50) + (assistantMessage.length > 50 ? '...' : '') }
                : s
            );
          } else {
            // Create new session with Claude's session_id as the id
            const newSession: Session = {
              id: selectedSessionId,
              createdAt: Date.now(),
              messageCount: finalMessages.length,
              preview: assistantMessage.substring(0, 50) + (assistantMessage.length > 50 ? '...' : '')
            };
            return [newSession, ...prev];
          }
        });

        // Save sessions to localStorage
        setSessions(prev => {
          const key = 'agentSessions';
          localStorage.setItem(key, JSON.stringify(prev));
          return prev;
        });
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      setError(errorMessage);
      console.error('Query error:', err);
    } finally {
      setLoading(false);
    }
  };

  if (viewMode === 'sessions') {
    return (
      <div className="w-full h-full flex flex-col bg-linear-to-br from-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900">
        {/* Header */}
        <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-6 py-4 shadow-sm">
          <div className="max-w-6xl mx-auto flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Claude Agent SDK IN CLOUDFLARE CONTAINERS</h1>
              <p className="text-slate-600 dark:text-slate-400 text-sm mt-1">
                Run multiple remote Claude Agents in parallel with Cloudflare Containers
              </p>
            </div>
            <button
              onClick={createNewSession}
              className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg transition-colors active:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              + New Session
            </button>
          </div>
        </div>

        {/* Sessions Grid */}
        <div className="flex-1 overflow-y-auto px-6 py-8">
          <div className="max-w-6xl mx-auto">
            {sessions.length === 0 ? (
              <div className="text-center py-16">
                <div className="text-slate-400 dark:text-slate-600 mb-4">
                  <svg
                    className="w-16 h-16 mx-auto opacity-50"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8m0 8l-4-2m4 2l4-2"
                    />
                  </svg>
                </div>
                <p className="text-slate-600 dark:text-slate-400 mb-4">
                  No sessions yet. Create one to start chatting!
                </p>
                <button
                  onClick={createNewSession}
                  className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg transition-colors active:bg-blue-800"
                >
                  Create First Session
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {sessions.map((session) => (
                  <div
                    key={session.id}
                    className="bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 shadow-sm hover:shadow-md transition-shadow overflow-hidden"
                  >
                    <button
                      onClick={() => selectSession(session.id)}
                      className="w-full h-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                    >
                      <div className="mb-2">
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {new Date(session.createdAt).toLocaleDateString()} {new Date(session.createdAt).toLocaleTimeString()}
                        </p>
                      </div>
                      <p className="text-sm text-slate-900 dark:text-white line-clamp-2 font-medium mb-2">
                        {session.preview || 'New conversation'}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {session.messageCount} messages
                      </p>
                    </button>
                    <div className="border-t border-slate-200 dark:border-slate-700 px-4 py-2">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteSession(session.id);
                        }}
                        className="text-xs text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 font-medium"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Chat view
  return (
    <div className="w-full h-full flex flex-col bg-linear-to-br from-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900">
      {/* Header */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-6 py-4 shadow-sm">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button
              onClick={goBackToSessions}
              className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
            >
              <svg className="w-5 h-5 text-slate-600 dark:text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Claude Agent</h1>
              <p className="text-slate-600 dark:text-slate-400 text-xs mt-1">
                Session ID: {selectedSessionId?.substring(0, 8)}...
              </p>
            </div>
          </div>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-6 py-4">
        <div className="max-w-4xl mx-auto space-y-4">
          {messages.length === 0 && !error && (
            <div className="text-center py-12">
              <div className="text-slate-400 dark:text-slate-600 mb-4">
                <svg
                  className="w-16 h-16 mx-auto opacity-50"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8m0 8l-4-2m4 2l4-2"
                  />
                </svg>
              </div>
              <p className="text-slate-600 dark:text-slate-400">
                Start a conversation by typing your prompt below
              </p>
            </div>
          )}

          {messages.map((message, idx) => (
            <div
              key={idx}
              className={`flex ${message.type === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-2xl px-4 py-3 rounded-lg ${
                  message.type === 'user'
                    ? 'bg-blue-600 text-white rounded-br-none'
                    : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 rounded-bl-none'
                }`}
              >
                <p className="text-sm leading-relaxed whitespace-pre-wrap break-word">
                  {message.content}
                </p>
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex justify-start">
              <div className="bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg rounded-bl-none px-4 py-3">
                <div className="flex gap-2">
                  <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" />
                  <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '0.1s' }} />
                  <div className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }} />
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="flex justify-center">
              <div className="max-w-2xl w-full bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-200 px-4 py-3 rounded-lg">
                <p className="text-sm font-medium">Error</p>
                <p className="text-sm mt-1">{error}</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Input Area */}
      <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-6 py-4 shadow-lg">
        <div className="max-w-4xl mx-auto">
          <form onSubmit={handleQuery} className="space-y-3">
            <div className="flex gap-3">
              <div className="flex-1">
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && e.ctrlKey) {
                      const fakeEvent = new Event('submit') as unknown as React.FormEvent;
                      handleQuery(fakeEvent);
                    }
                  }}
                  placeholder="Type your prompt here... (Ctrl+Enter to send)"
                  rows={3}
                  disabled={loading}
                  className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder-slate-500 dark:placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:opacity-50 disabled:cursor-not-allowed resize-none"
                />
              </div>
            </div>
            <div className="flex justify-between items-center">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {prompt.length > 0 && `${prompt.length} characters`}
              </p>
              <button
                type="submit"
                disabled={loading || !prompt.trim()}
                className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed active:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                {loading ? (
                  <span className="flex items-center gap-2">
                    <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Processing
                  </span>
                ) : (
                  'Send'
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
