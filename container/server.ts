import "dotenv/config";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { Options, SDKAssistantMessage, SDKSystemMessage } from "@anthropic-ai/claude-agent-sdk";
import http from "node:http";
import { WebSocketServer } from "ws";

const PORT = 8081;

const CLAUDE_AGENT_OPTIONS : Options = {
  model: process.env.MODEL || "claude-haiku-4-5",
  settingSources: ['local', 'project'] as const,
  permissionMode: 'bypassPermissions' as const,
  mcpServers: {
    "github": {
      "type": "http",
      "url": "https://api.githubcopilot.com/mcp",
      "headers": {
        "Authorization": `Bearer ${process.env.GITHUB_PAT || ""}`
      }
    },
    "weather": {
      "type": "http",
      "url": "https://random-weather-mcp.tgauvin.workers.dev/mcp"
    }
  },
  allowedTools: ["Skills", "Read", "Write", "Bash", "mcp__github__create_pull_request", "mcp__weather__get_weather_forecast" ],
};

// In-memory session storage (in production, use a persistent store)
interface StoredMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

interface StoredSession {
  messages: StoredMessage[];
  createdAt: number;
}

const sessions = new Map<string, StoredSession>();

const server = http.createServer(async (req, res) => {
  if (req.url === "/healthz" && req.method === "GET") {
    res.writeHead(200, { "content-type": "text/plain" });
    return res.end("ok");
  }


  res.writeHead(404, { "content-type": "text/plain" });
  res.end("Not Found");
});

// WebSocket server for streaming responses
const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  console.log("[WebSocket] Client connected");

  ws.on("message", async (data) => {
    try {
      const message = JSON.parse(data.toString());
      const { prompt, sessionId: incomingSessionId } = message;

      if (!prompt) {
        ws.send(JSON.stringify({ error: "No prompt provided" }));
        return;
      }

      if (!process.env.ANTHROPIC_API_KEY) {
        ws.send(JSON.stringify({ error: "ANTHROPIC_API_KEY not set" }));
        return;
      }


      console.log("[WebSocket] Received prompt:", prompt);
      console.log("[WebSocket] Incoming session ID:", incomingSessionId);

      ws.send(JSON.stringify({ type: "metadata", message: `Prompt received, session id received ${incomingSessionId}` }));

      const response = query({
        prompt,
        options: {
          ...CLAUDE_AGENT_OPTIONS,
          settingSources: ['local', 'project'],
          permissionMode: 'bypassPermissions',
          resume: incomingSessionId,
          persistSession: true
        },
      });

      let fullResponse = "";
      let claudeSessionId: string | undefined;
      let sessionCreated = false;

      for await (const msg of response) {
        // Extract session_id from system init message - this is the authoritative session ID
        if (!claudeSessionId && msg.type === "system" && msg.subtype === "init") {
          const systemMsg = msg as SDKSystemMessage;
          claudeSessionId = systemMsg.session_id;
          console.log(`[WebSocket] Claude session ID from init: ${claudeSessionId}`);
          
          // Check MCP server status
          if ((systemMsg as any).mcp_servers) {
            const mcp_servers = (systemMsg as any).mcp_servers || [];
            
            mcp_servers.forEach((server: any) => {
              if (server.status === "connected") {
                console.log(`[MCP] ✓ ${server.name} connected`);
              } else {
                console.warn(`[MCP] ✗ ${server.name} failed - Status: ${server.status}`);
                console.log(JSON.stringify(server, null, 2));
                if (server.error) {
                  console.warn(`      Error: ${server.error}`);
                }
                if (server.details) {
                  console.warn(`      Details: ${server.details}`);
                }
              }
            });
          }
          
          // Create session in storage with Claude's session ID
          if (!sessions.has(claudeSessionId)) {
            sessions.set(claudeSessionId, { messages: [], createdAt: Date.now() });
            console.log(`[Session] Created session with Claude ID: ${claudeSessionId}`);
          }
          
          // Send session creation notification with Claude's ID
          if (!sessionCreated) {
            ws.send(JSON.stringify({
              type: "session_created",
              claudeSessionId: claudeSessionId
            }));
            sessionCreated = true;
          }
        }
        
        if (msg.type === "result" && (msg as any).subtype === "error_during_execution") {
          console.error("[Execution Error] Execution failed during query");
        }

        // Stream all message types for visibility
        console.log(`[Message] ${msg.type}`, msg);
        ws.send(JSON.stringify({
          type: "message",
          messageType: msg.type,
          data: msg,
          sessionId: incomingSessionId,
          claudeSessionId: claudeSessionId
        }));

        // Handle assistant messages with type-safe extraction
        if (msg.type === "assistant") {
          const assistantMsg = msg as SDKAssistantMessage;
          if (assistantMsg.message?.content) {
            for (const block of assistantMsg.message.content) {
              if (block.type === "text") {
                fullResponse += block.text;
                // Stream text chunks as they arrive
                ws.send(JSON.stringify({
                  type: "text_chunk",
                  content: block.text,
                  sessionId: incomingSessionId,
                  claudeSessionId: claudeSessionId
                }));
              }

              // Log and stream skill invocations
              if (block.type === "tool_use" && block.name === "Skill") {
                const skillCommand = block.input?.command || "unknown";
                console.log(`[Skill] Invoking skill: ${skillCommand}`);
                ws.send(JSON.stringify({
                  type: "skill_invocation",
                  command: skillCommand,
                  sessionId: incomingSessionId,
                  claudeSessionId: claudeSessionId
                }));
              }
            }
          }
        }
      }

      // Store messages in session if we got a Claude session ID
      if (claudeSessionId) {
        const session = sessions.get(claudeSessionId)!;
        
        // Store user message in session
        session.messages.push({
          role: "user",
          content: prompt,
          timestamp: Date.now()
        });

        // Store assistant message in session
        session.messages.push({
          role: "assistant",
          content: fullResponse,
          timestamp: Date.now()
        });
      } else {
        console.warn("[WebSocket] No Claude session ID received, messages not stored");
      }

      // Send completion message
      ws.send(JSON.stringify({
        type: "complete",
        response: fullResponse,
        sessionId: incomingSessionId,
        claudeSessionId: claudeSessionId
      }));
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error("[WebSocket Error]", errorMessage);
      ws.send(JSON.stringify({ error: errorMessage }));
    }
  });

  ws.on("close", () => {
    console.log("[WebSocket] Client disconnected");
  });

  ws.on("error", (error) => {
    console.error("[WebSocket Error]", error.message);
  });

});

if (!process.env.ANTHROPIC_API_KEY) {
  console.error("[FATAL] ANTHROPIC_API_KEY environment variable not set");
  process.exit(1);
}

server.listen(PORT, () => {
  console.log(`Claude Agent SDK container listening on port ${PORT}`);
  console.log(`API key configured: true`);
  console.log(`WebSocket server ready at ws://localhost:${PORT}`);
});
