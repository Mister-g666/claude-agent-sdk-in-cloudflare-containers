import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

interface Session {
  id: string;
  createdAt: number;
  messageCount: number;
  preview: string;
}

export function SessionsPage() {
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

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
    navigate('/chat');
  };

  const selectSession = (sessionId: string) => {
    navigate(`/chat/${sessionId}`);
  };

  const deleteSession = (sessionId: string) => {
    const updatedSessions = sessions.filter(s => s.id !== sessionId);
    setSessions(updatedSessions);
    localStorage.setItem('agentSessions', JSON.stringify(updatedSessions));
    localStorage.removeItem(`agentSessionHistory_${sessionId}`);
  };

  return (
    <div className="w-full h-full flex flex-col bg-linear-to-br from-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900">
      {/* Header */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-6 py-4 shadow-sm">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Claude Agent</h1>
            <p className="text-slate-600 dark:text-slate-400 text-sm mt-1">
              Manage and access your conversation sessions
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
                  className="bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 shadow-sm hover:shadow-md transition-shadow overflow-hidden flex flex-col"
                >
                  {/* Header with date and delete button */}
                  <div className="flex items-center justify-between px-4 py-2 border-b border-slate-200 dark:border-slate-700">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {new Date(session.createdAt).toLocaleDateString()} {new Date(session.createdAt).toLocaleTimeString()}
                    </p>
                    <button
                      onClick={() => setDeleteConfirm(session.id)}
                      className="p-1 hover:bg-red-100 dark:hover:bg-red-950/40 rounded transition-colors text-red-600 dark:text-red-400"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  </div>

                  {/* Content */}
                  <button
                    onClick={() => selectSession(session.id)}
                    className="flex-1 text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                  >
                    <p className="text-sm text-slate-900 dark:text-white line-clamp-2 font-medium mb-2">
                      {session.preview || 'New conversation'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {session.messageCount} messages
                    </p>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {deleteConfirm && (
        <div className="fixed inset-0 bg-black/50 z-40 flex items-center justify-center">
          <div className="bg-white dark:bg-slate-800 rounded-lg shadow-lg p-6 max-w-sm mx-4 z-50">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-2">
              Delete Session?
            </h2>
            <p className="text-slate-600 dark:text-slate-400 mb-6">
              This will permanently delete this session and all its messages. This action cannot be undone.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setDeleteConfirm(null)}
                className="flex-1 px-4 py-2 bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white font-medium rounded-lg hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  deleteSession(deleteConfirm);
                  setDeleteConfirm(null);
                }}
                className="flex-1 px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-medium rounded-lg transition-colors"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
