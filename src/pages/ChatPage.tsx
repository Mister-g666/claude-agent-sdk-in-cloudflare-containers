import { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { Button, Input, Tooltip } from '@base-ui/react';
import { MessageCircle } from 'lucide-react';

interface TextMessage {
  type: 'text';
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

interface ToolCallMessage {
  type: 'tool_call';
  role: 'assistant';
  toolName: string;
  input: Record<string, unknown>;
  timestamp: number;
}

interface SkillInvocationMessage {
  type: 'skill_invocation';
  role: 'assistant';
  command: string;
  timestamp: number;
}

interface SystemMessage {
  type: 'system';
  content: string;
  timestamp: number;
}

type Message = TextMessage | ToolCallMessage | SkillInvocationMessage | SystemMessage;

interface Session {
  id: string;
  createdAt: number;
  messageCount: number;
  preview: string;
}

interface Credentials {
  anthropicApiKey: string;
  githubEmail: string;
  githubName: string;
  githubPat: string;
}

export function ChatPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { sessionId } = useParams();
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(sessionId || null);
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCredentials, setShowCredentials] = useState(false);
  const [requiresApiKey, setRequiresApiKey] = useState(true);
  const [requiresGithubEmail, setRequiresGithubEmail] = useState(true);
  const [requiresGithubName, setRequiresGithubName] = useState(true);
  const [requiresGithubPat, setRequiresGithubPat] = useState(true);
  const [skills, setSkills] = useState<{ name: string; description: string }[]>([]);
  const [mcpServers, setMcpServers] = useState<{ name: string; description: string }[]>([]);
  const [credentials, setCredentials] = useState<Credentials>({
    anthropicApiKey: '',
    githubEmail: '',
    githubName: '',
    githubPat: '',
  });

  // Get or generate account ID
  const getAccountId = () => {
    let accountId = localStorage.getItem('agentAccountId');
    if (!accountId) {
      accountId = `user-${crypto.randomUUID()}`;
      localStorage.setItem('agentAccountId', accountId);
    }
    return accountId;
  };

  // Handle initial prompt from navigation state
  useEffect(() => {
    if (location.state?.initialPrompt && !sessionId) {
      setPrompt(location.state.initialPrompt);
      // Clear state so it doesn't re-trigger on refresh
      window.history.replaceState({}, document.title);
    }
  }, [location.state, sessionId]);

  // Check server config to see if API key is required
  useEffect(() => {
    const checkConfig = async () => {
      try {
        const res = await fetch('/config');
        const data = await res.json();
        setRequiresApiKey(data.requiresApiKey);
        setRequiresGithubEmail(data.requiresGithubEmail);
        setRequiresGithubName(data.requiresGithubName);
        setRequiresGithubPat(data.requiresGithubPat);
        setSkills(data.skills || []);
        setMcpServers(data.mcpServers || []);
      } catch (err) {
        console.error('Failed to check config:', err);
        // Default to requiring API key if check fails
        setRequiresApiKey(true);
        setRequiresGithubEmail(true);
        setRequiresGithubName(true);
        setRequiresGithubPat(true);
      }
    };
    checkConfig();
  }, []);

  // Load credentials from sessionStorage on mount
  useEffect(() => {
    const savedCredentials = sessionStorage.getItem('agentCredentials');
    if (savedCredentials) {
      try {
        setCredentials(JSON.parse(savedCredentials));
      } catch (err) {
        console.error('Failed to load credentials:', err);
      }
    }
  }, []);

  // Save credentials to sessionStorage whenever they change
  useEffect(() => {
    sessionStorage.setItem('agentCredentials', JSON.stringify(credentials));
  }, [credentials]);

  // Load session history on mount
  useEffect(() => {
    if (sessionId) {
      loadSessionHistory(sessionId);
    }
  }, [sessionId]);

  const loadSessions = () => {
    try {
      const savedSessions = localStorage.getItem('agentSessions');
      if (savedSessions) {
        return JSON.parse(savedSessions) as Session[];
      }
    } catch (err) {
      console.error('Failed to load sessions:', err);
    }
    return [];
  };

  const loadSessionHistory = (id: string) => {
    try {
      const key = `agentSessionHistory_${id}`;
      const history = localStorage.getItem(key);
      if (history) {
        const msgs = JSON.parse(history) as TextMessage[];
        setMessages(msgs);
      } else {
        setMessages([]);
      }
    } catch (err) {
      console.error('Failed to load session history:', err);
      setMessages([]);
    }
  };

  const saveSessionHistory = (id: string, msgs: TextMessage[]) => {
    try {
      const key = `agentSessionHistory_${id}`;
      localStorage.setItem(key, JSON.stringify(msgs));
    } catch (err) {
      console.error('Failed to save session history:', err);
    }
  };

  // Check if session is archived (older than 5 minutes)
  // Claude Agent sessions are wiped after the container closes (5 minute timeout)
  const isSessionArchived = (): boolean => {
    if (messages.length === 0) return false;
    const lastMessage = messages[messages.length - 1];
    const minutesElapsed = (Date.now() - lastMessage.timestamp) / 1000 / 60;
    return minutesElapsed > 5;
  };

  const handleQuery = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!prompt.trim()) {
      setError('Please enter a prompt');
      return;
    }

    if (isSessionArchived()) {
      setError('This session has expired. Please start a new chat.');
      return;
    }

    if (requiresApiKey && !credentials.anthropicApiKey) {
      setError('Please provide your Anthropic API key');
      return;
    }

    // Add user message with timestamp
    const now = Date.now();
    const userMessage: TextMessage = { type: 'text', role: 'user', content: prompt, timestamp: now };
    const updatedMessages = [...messages, userMessage];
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
        body: JSON.stringify({ 
          prompt, 
          sessionId: selectedSessionId,
          accountId: getAccountId(),
          credentials: {
            anthropicApiKey: credentials.anthropicApiKey,
            githubEmail: credentials.githubEmail,
            githubName: credentials.githubName,
            githubPat: credentials.githubPat,
          },
        }),
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || `HTTP ${res.status}`);
      }

      let assistantTextContent = '';
      const responseMessages: Message[] = [];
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
              const msg = JSON.parse(line);

              // Handle session creation - use Claude's session_id
              if (msg.type === 'session_created' && msg.claudeSessionId) {
                setSelectedSessionId(msg.claudeSessionId);
                localStorage.setItem('agentCurrentSessionId', msg.claudeSessionId);
                console.log('Claude session created:', msg.claudeSessionId);
              }

              // Handle text chunks and build a complete text message
              if (msg.type === 'text_chunk') {
                assistantTextContent += msg.content;
              }

              // Handle tool invocations
              if (msg.type === 'skill_invocation') {
                const skillMsg: SkillInvocationMessage = {
                  type: 'skill_invocation',
                  role: 'assistant',
                  command: msg.command,
                  timestamp: Date.now()
                };
                responseMessages.push(skillMsg);
                setMessages(prev => [...prev, skillMsg]);
              }

              // Handle other message types from the stream for tool calls
              if (msg.type === 'message' && msg.data?.type === 'assistant') {
                const assistantData = msg.data;
                if (assistantData.message?.content) {
                  for (const block of assistantData.message.content) {
                    // Handle tool_use blocks
                    if (block.type === 'tool_use') {
                      const toolMsg: ToolCallMessage = {
                        type: 'tool_call',
                        role: 'assistant',
                        toolName: block.name,
                        input: block.input,
                        timestamp: Date.now()
                      };
                      responseMessages.push(toolMsg);
                      setMessages(prev => [...prev, toolMsg]);
                    }
                  }
                }
              }
            } catch (e) {
              console.error('Failed to parse message:', e);
            }
          }
        }
      }

      // Add the complete assistant text message if there was any text
      if (assistantTextContent) {
        const assistantMsg: TextMessage = {
          type: 'text',
          role: 'assistant',
          content: assistantTextContent,
          timestamp: Date.now()
        };
        responseMessages.push(assistantMsg);
        setMessages(prev => [...prev, assistantMsg]);
      }

      // Combine user message and all response messages for saving
      const finalMessages = [userMessage, ...responseMessages];

      if (selectedSessionId) {
        // Save the raw messages - we'll filter text-only messages for storage
        const textOnlyMessages = finalMessages.filter(msg => msg.type === 'text') as TextMessage[];
        saveSessionHistory(selectedSessionId, textOnlyMessages);

        // Update or create session
        const allSessions = loadSessions();
        const existing = allSessions.find(s => s.id === selectedSessionId);
        let updated;
        if (existing) {
          updated = allSessions.map(s =>
            s.id === selectedSessionId
              ? { ...s, messageCount: finalMessages.length, preview: assistantTextContent.substring(0, 50) + (assistantTextContent.length > 50 ? '...' : '') }
              : s
          );
        } else {
          const newSession: Session = {
            id: selectedSessionId,
            createdAt: Date.now(),
            messageCount: finalMessages.length,
            preview: assistantTextContent.substring(0, 50) + (assistantTextContent.length > 50 ? '...' : '')
          };
          updated = [newSession, ...allSessions];
        }
        localStorage.setItem('agentSessions', JSON.stringify(updated));
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      setError(errorMessage);
      console.error('Query error:', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Tooltip.Provider>
      <div className="w-full h-full flex flex-col bg-gray-50">
        {/* Header */}
        <div className="border-b border-gray-300 bg-white px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Button
              onClick={() => navigate('/')}
              className="p-2 hover:text-gray-900 transition-colors duration-200 cursor-pointer bg-transparent border-0"
            >
              <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </Button>
            <div>
              <h1 className="text-2xl font-mono font-bold uppercase text-gray-900">Claude Agent SDK in Cloudflare Containers</h1>
              <p className="font-mono text-xs text-gray-600 mt-1">
                Session: {selectedSessionId?.substring(0, 8)}
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button
              onClick={() => setShowCredentials(!showCredentials)}
              className="px-3 py-2 text-xs font-mono font-bold uppercase border border-gray-300 bg-gray-100 text-gray-900 hover:border-gray-900 transition-colors duration-200 cursor-pointer"
            >
              {showCredentials ? "↓ Hide" : "↑ Show"} Credentials
            </Button>
          </div>
        </div>
      </div>

      {/* Credentials Panel */}
      {showCredentials && (
        <div className="border-b border-gray-300 bg-gray-50 px-6 py-8">
          <div className="mx-auto max-w-lg">
            {/* Terminal-style header */}
            <div className="border border-gray-300 bg-gray-100 px-4 py-3 mb-6">
              <h2 className="text-xs font-mono font-bold uppercase text-gray-900">Credentials</h2>
            </div>

            {/* Warning if session is active */}
            {messages.length > 0 && !isSessionArchived() && (
              <div className="p-4 bg-yellow-50 border border-yellow-300 rounded mb-6">
                <p className="font-mono text-xs text-yellow-800">
                  ⚠ Credentials cannot be changed while a session is active. Start a new chat to use different credentials.
                </p>
              </div>
            )}

            {/* Form content */}
            <div className="border border-gray-300 bg-white p-6">
              <div className="space-y-6">
                {requiresApiKey && (
                  <div>
                    <label className="block text-xs font-mono font-bold uppercase text-gray-900 mb-3">
                      Anthropic API Key *
                    </label>
                    <Input
                      type="password"
                      value={credentials.anthropicApiKey}
                      onChange={(e) => setCredentials({ ...credentials, anthropicApiKey: e.target.value })}
                      placeholder="sk-..."
                      disabled={messages.length > 0 && !isSessionArchived()}
                      className="w-full px-3 py-2 bg-gray-50 border border-gray-300 text-gray-900 placeholder-gray-500 font-mono text-sm focus:outline-none focus:border-gray-900 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                  </div>
                )}
                {!requiresApiKey && (
                  <div className="p-3 bg-green-50 border border-green-300 rounded">
                    <p className="font-mono text-xs text-green-700">
                      ✓ API Key is configured on the server
                    </p>
                  </div>
                )}
                {requiresGithubEmail && (
                  <div>
                    <label className="block text-xs font-mono font-bold uppercase text-gray-900 mb-3">
                      GitHub Email
                    </label>
                    <Input
                      type="email"
                      value={credentials.githubEmail}
                      onChange={(e) => setCredentials({ ...credentials, githubEmail: e.target.value })}
                      placeholder="your@email.com"
                      disabled={messages.length > 0 && !isSessionArchived()}
                      className="w-full px-3 py-2 bg-gray-50 border border-gray-300 text-gray-900 placeholder-gray-500 font-mono text-sm focus:outline-none focus:border-gray-900 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                  </div>
                )}
                {requiresGithubName && (
                  <div>
                    <label className="block text-xs font-mono font-bold uppercase text-gray-900 mb-3">
                      GitHub Name
                    </label>
                    <Input
                      type="text"
                      value={credentials.githubName}
                      onChange={(e) => setCredentials({ ...credentials, githubName: e.target.value })}
                      placeholder="Your GitHub Name"
                      disabled={messages.length > 0 && !isSessionArchived()}
                      className="w-full px-3 py-2 bg-gray-50 border border-gray-300 text-gray-900 placeholder-gray-500 font-mono text-sm focus:outline-none focus:border-gray-900 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                  </div>
                )}
                {requiresGithubPat && (
                  <div>
                    <label className="block text-xs font-mono font-bold uppercase text-gray-900 mb-3">
                      GitHub Personal Access Token
                    </label>
                    <Input
                      type="password"
                      value={credentials.githubPat}
                      onChange={(e) => setCredentials({ ...credentials, githubPat: e.target.value })}
                      placeholder="ghp_..."
                      disabled={messages.length > 0 && !isSessionArchived()}
                      className="w-full px-3 py-2 bg-gray-50 border border-gray-300 text-gray-900 placeholder-gray-500 font-mono text-sm focus:outline-none focus:border-gray-900 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                  </div>
                )}
                {!requiresGithubEmail && !requiresGithubName && !requiresGithubPat && (
                  <div className="p-3 bg-green-50 border border-green-300 rounded">
                    <p className="font-mono text-xs text-green-700">
                      ✓ GitHub credentials are configured on the server
                    </p>
                  </div>
                )}
              </div>

              <p className="font-mono text-xs text-gray-600 mt-6 pt-4 border-t border-gray-300">
                {requiresApiKey ? '* Required. Credentials not stored, session only.' : 'Credentials not stored, session only.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="max-w-6xl mx-auto space-y-4">
          {messages.length === 0 && !error && (
            <div className="text-center py-12">
              <div className="text-gray-400 mb-4">
                <MessageCircle size={64} className="mx-auto opacity-50" strokeWidth={1.5} />
              </div>
              <p className="font-mono text-sm text-gray-600">
                Start a conversation by typing your prompt below
              </p>
            </div>
          )}

          {messages.map((message, idx) => {
            if (message.type === 'text') {
              return (
                <div
                  key={idx}
                  className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-2xl px-4 py-3 ${
                      message.role === 'user'
                        ? 'bg-gray-900 text-white'
                        : 'bg-white text-gray-900 border border-gray-300'
                    }`}
                  >
                    <p className="font-mono text-xs text-gray-500 mb-2">
                      {new Date(message.timestamp).toLocaleTimeString()}
                    </p>
                    <p className="font-mono text-sm leading-relaxed whitespace-pre-wrap break-word">
                      {message.content}
                    </p>
                  </div>
                </div>
              );
            }

            if (message.type === 'tool_call') {
              return (
                <div key={idx} className="flex justify-start">
                  <div className="max-w-2xl px-4 py-3 bg-blue-50 text-gray-900 border border-blue-300 rounded">
                    <p className="font-mono text-xs font-bold uppercase text-blue-900 mb-2">
                      🔧 Tool Call
                    </p>
                    <p className="font-mono text-xs text-blue-700 mb-2">
                      <span className="font-bold">Tool:</span> {message.toolName}
                    </p>
                    <p className="font-mono text-xs text-blue-700">
                      <span className="font-bold">Input:</span>
                    </p>
                    <pre className="font-mono text-xs text-blue-700 mt-2 bg-white p-2 rounded border border-blue-200 overflow-x-auto">
                      {JSON.stringify(message.input, null, 2)}
                    </pre>
                    <p className="font-mono text-xs text-gray-500 mt-2">
                      {new Date(message.timestamp).toLocaleTimeString()}
                    </p>
                  </div>
                </div>
              );
            }

            if (message.type === 'skill_invocation') {
              return (
                <div key={idx} className="flex justify-start">
                  <div className="max-w-2xl px-4 py-3 bg-purple-50 text-gray-900 border border-purple-300 rounded">
                    <p className="font-mono text-xs font-bold uppercase text-purple-900 mb-2">
                      ⚡ Skill Invocation
                    </p>
                    <p className="font-mono text-sm text-purple-700">
                      Command: <span className="font-bold">{message.command}</span>
                    </p>
                    <p className="font-mono text-xs text-gray-500 mt-2">
                      {new Date(message.timestamp).toLocaleTimeString()}
                    </p>
                  </div>
                </div>
              );
            }

            if (message.type === 'system') {
              return (
                <div key={idx} className="flex justify-center">
                  <div className="max-w-2xl px-4 py-2 bg-gray-100 text-gray-600 border border-gray-300 rounded text-center">
                    <p className="font-mono text-xs">
                      {message.content}
                    </p>
                  </div>
                </div>
              );
            }

            return null;
          })}

          {loading && (
            <div className="flex justify-start">
              <div className="bg-white text-gray-900 border border-gray-300 px-4 py-3">
                <div className="flex gap-2">
                  <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" />
                  <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.1s' }} />
                  <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }} />
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="flex justify-center">
              <div className="max-w-2xl w-full bg-white border border-gray-300 text-gray-900 px-4 py-3">
                <p className="font-mono text-xs font-bold uppercase text-gray-900">Error</p>
                <p className="font-mono text-xs mt-2 text-gray-600">{error}</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Input Area */}
      <div className="border-t border-gray-300 bg-white px-6 py-4">
        <div className="max-w-6xl mx-auto">
          {messages.length === 0 && !loading && !isSessionArchived() && (
            <div className="mb-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPrompt("Analyze the architecture of the repository [REPO_URL] on branch [BRANCH]. Use the codebase-architecture-analysis skill to provide ASCII diagrams and a technology stack assessment.")}
                className="flex items-center gap-2 px-3 py-1.5 border border-gray-300 hover:border-gray-900 bg-gray-50 hover:bg-white transition-all group cursor-pointer"
              >
                <span className="font-mono text-[10px] font-bold uppercase text-gray-400 group-hover:text-gray-900">Suggestion</span>
                <span className="font-mono text-[10px] font-bold uppercase text-gray-900">Architecture Analysis</span>
                <span className="w-px h-3 bg-gray-300" />
                <span className="font-mono text-[10px] text-gray-500 truncate max-w-[200px]">Analyze repo structure...</span>
              </button>
              <button
                type="button"
                onClick={() => setPrompt("Fix the following issue in repository [REPO_URL] on branch [BRANCH]: [ISSUE_DESCRIPTION]. Use the codebase-fix-and-pr skill to make the changes and create a pull request.")}
                className="flex items-center gap-2 px-3 py-1.5 border border-gray-300 hover:border-gray-900 bg-gray-50 hover:bg-white transition-all group cursor-pointer"
              >
                <span className="font-mono text-[10px] font-bold uppercase text-gray-400 group-hover:text-gray-900">Suggestion</span>
                <span className="font-mono text-[10px] font-bold uppercase text-gray-900">Fix & PR</span>
                <span className="w-px h-3 bg-gray-300" />
                <span className="font-mono text-[10px] text-gray-500 truncate max-w-[200px]">Fix bug & create PR...</span>
              </button>
            </div>
          )}

          {isSessionArchived() && (
            <div className="mb-4 p-4 border border-gray-300 bg-gray-50">
              <div className="flex items-start gap-3">
                <div
                  className="shrink-0 w-5 h-5 rounded-full bg-gray-300 text-gray-700 flex items-center justify-center font-mono text-xs font-bold cursor-help"
                  title="Session sessions expire after 5 minutes of inactivity. This is because Claude Agent sessions are wiped when the Cloudflare Container closes due to the 5 minute timeout."
                >
                  i
                </div>
                <div className="flex-1">
                  <p className="font-mono text-xs font-bold uppercase text-gray-900 mb-2">Session Archived</p>
                  <p className="font-mono text-xs text-gray-600">
                    This session expired because Claude Agent sessions are wiped after the container closes (5 minute idle timeout). Start a new chat to continue.
                  </p>
                </div>
              </div>
            </div>
          )}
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
                  disabled={loading || isSessionArchived()}
                  className="w-full px-4 py-3 bg-gray-50 border border-gray-300 text-gray-900 placeholder-gray-600 font-mono text-sm focus:outline-none focus:border-gray-900 disabled:opacity-50 disabled:cursor-not-allowed resize-none transition-colors duration-200"
                />
              </div>
            </div>
            <div className="flex justify-between items-center">
              <div className="flex flex-wrap gap-2 items-center">
                {skills.map((skill) => (
                  <Tooltip.Root key={skill.name}>
                    <Tooltip.Trigger className="px-2 py-0.5 bg-purple-50 text-purple-700 border border-purple-200 font-mono text-[10px] font-bold uppercase cursor-help hover:bg-purple-100 transition-colors">
                      ⚡ {skill.name}
                    </Tooltip.Trigger>
                    <Tooltip.Portal>
                      <Tooltip.Positioner side="top" sideOffset={8}>
                        <Tooltip.Popup className="bg-white text-gray-900 px-3 py-1.5 font-mono text-[10px] font-bold uppercase border border-gray-300 shadow-xl z-[100]">
                          <span className="text-purple-700 mr-2">SKILL:</span>
                          {skill.description}
                        </Tooltip.Popup>
                      </Tooltip.Positioner>
                    </Tooltip.Portal>
                  </Tooltip.Root>
                ))}
                {mcpServers.map((mcp) => (
                  <Tooltip.Root key={mcp.name}>
                    <Tooltip.Trigger className="px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 font-mono text-[10px] font-bold uppercase cursor-help hover:bg-blue-100 transition-colors">
                      🔌 {mcp.name}
                    </Tooltip.Trigger>
                    <Tooltip.Portal>
                      <Tooltip.Positioner side="top" sideOffset={8}>
                        <Tooltip.Popup className="bg-white text-gray-900 px-3 py-1.5 font-mono text-[10px] font-bold uppercase border border-gray-300 shadow-xl z-[100]">
                          <span className="text-blue-700 mr-2">MCP:</span>
                          {mcp.description}
                        </Tooltip.Popup>
                      </Tooltip.Positioner>
                    </Tooltip.Portal>
                  </Tooltip.Root>
                ))}
                {prompt.length > 0 && (
                  <span className="font-mono text-[10px] text-gray-400 uppercase ml-1">
                    {prompt.length} chars
                  </span>
                )}
              </div>
              <Button
                type="submit"
                disabled={loading || !prompt.trim() || isSessionArchived()}
                className="px-6 py-2 font-mono font-bold uppercase text-xs bg-gray-900 text-white border border-gray-900 hover:bg-white hover:text-gray-900 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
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
                  '→ Send'
                )}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
    </Tooltip.Provider>
  );
}
