import { Hono } from "hono";
import { Container } from "@cloudflare/containers";

export class AgentContainer extends Container {
  defaultPort = 8081;
  sleepAfter = "5m";

  constructor(ctx: DurableObjectState<object>, env: Env) {
    super(ctx, env);
    console.log("[Container] Initializing with env vars:", {
      ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY || "",
      MODEL: env.MODEL || "claude-haiku-4-5",
      GITHUB_EMAIL: env.GITHUB_EMAIL || "",
      GITHUB_NAME: env.GITHUB_NAME || "",
      GITHUB_PAT: env.GITHUB_PAT || "",
    });
    this.envVars = {
      ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY || "",
      MODEL: env.MODEL || "claude-haiku-4-5",
      GITHUB_EMAIL: env.GITHUB_EMAIL || "",
      GITHUB_NAME: env.GITHUB_NAME || "",
      GITHUB_PAT: env.GITHUB_PAT || "",
    };
  }

  override onStart() {
    console.log("[Container] Started", {
      timestamp: new Date().toISOString(),
      port: this.defaultPort,
      sleepAfter: this.sleepAfter
    });
  }

  override onStop(): void {
    console.log("[Container] Stopped", {
      timestamp: new Date().toISOString()
    });
  }

  override onError(error: unknown) {
    console.error("[Container] Error", {
      error: error instanceof Error ? error.message : String(error),
      timestamp: new Date().toISOString()
    });
  }
}

const app = new Hono<{ Bindings: Env }>();

app.get("/health", (c) => {
  return c.json({
    status: "healthy",
    hasApiKey: !!c.env?.ANTHROPIC_API_KEY,
    hasContainer: !!c.env?.AGENT_CONTAINER,
    timestamp: new Date().toISOString(),
  });
});

app.get("/config", (c) => {
  return c.json({
    requiresApiKey: !c.env?.ANTHROPIC_API_KEY,
    requiresGithubEmail: !c.env?.GITHUB_EMAIL,
    requiresGithubName: !c.env?.GITHUB_NAME,
    requiresGithubPat: !c.env?.GITHUB_PAT,
    skills: [
      { name: "codebase-architecture-analysis", description: "Analyzes codebase structure and generates ASCII diagrams" },
      { name: "codebase-fix-and-pr", description: "Fixes bugs and creates pull requests automatically" },
      { name: "configure-git-cli", description: "Configures git credentials for repository access" },
      { name: "skill-test", description: "Internal tool for testing skill execution" }
    ],
    mcpServers: [
      { name: "github", description: "Access to GitHub repositories, issues, and pull requests" },
      { name: "weather", description: "Retrieves real-time weather information" }
    ]
  });
});

app.post("/query", async (c) => {
  try {
    console.log("[Query V2] Incoming request");
    const body = await c.req.json().catch(() => ({}));
    const prompt = body.query || body.prompt;
    const accountId = body.accountId || body.credentials.GITHUB_EMAIL || `anonymous-${crypto.randomUUID()}`;
    let sessionId = body.sessionId;
    const credentials = body.credentials || {};

    // Check for API key - either from credentials or environment
    const apiKey = credentials.anthropicApiKey || c.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return c.json({ error: "ANTHROPIC_API_KEY must be provided" }, 400);
    }

    if (!prompt) {
      return c.json({ error: "No prompt provided" }, 400);
    }

    const id = c.env.AGENT_CONTAINER.idFromName(accountId);
    console.log("[Query V2] Using account ID (container id):", accountId.toString(), id.toString());
    const instance = c.env.AGENT_CONTAINER.get(id);

    await instance.startAndWaitForPorts({
      ports: [8081],
      startOptions: {
        envVars: {
          ANTHROPIC_API_KEY: apiKey,
          MODEL: c.env.MODEL || "claude-haiku-4-5",
          GITHUB_EMAIL: credentials.githubEmail || c.env.GITHUB_EMAIL || "",
          GITHUB_NAME: credentials.githubName || c.env.GITHUB_NAME || "",
          GITHUB_PAT: credentials.githubPat || c.env.GITHUB_PAT || "",
        },
      },
    });

    console.log("[Query V2] Starting WebSocket connection to container");

    // Create a ReadableStream that connects to WebSocket and streams responses
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          const containerUrl = "http://container.internal/ws";
          
          // Use Cloudflare Workers WebSocket API
          const resp = await instance.fetch(containerUrl, {
            headers: {
              Upgrade: "websocket",
            },
          });
          
          // If the WebSocket handshake completed successfully, then the
          // response has a `webSocket` property.
          const ws = resp.webSocket;
          if (!ws) {
            throw new Error("server didn't accept WebSocket");
          }
          
          // Call accept() to indicate that you'll be handling the socket here
          ws.accept();
          
          const closeStream = (error?: Error) => {
            try{
              if (error) {
                controller.enqueue(encoder.encode(JSON.stringify({ error: error.message }) + "\n"));
              }
              controller.close();
              ws.close();
            }
            catch{
              console.log("Close stream error");
            }
          };

          console.log("[Query V2] WebSocket connected to container");
          ws.send(JSON.stringify({ prompt, sessionId }));

          ws.addEventListener("message", (event) => {
            try {
              console.log("[Query V2] WebSocket message received");

              const message = JSON.parse(event.data);
              console.log("[Query V2] Message:", message);
              
              if (message.error) {
                closeStream(new Error(message.error));
                return;
              }

              // Capture session ID from first session_created message
              if (message.type === "session_created" && message.claudeSessionId) {
                sessionId = message.claudeSessionId;
              }

              // Stream each message as a JSON line
              controller.enqueue(encoder.encode(JSON.stringify(message) + "\n"));

              if (message.type === "complete") {
                closeStream();
              }
            } catch (e) {
              console.error("[Query V2] Failed to parse message:", e);
            }
          });

          ws.addEventListener("close", () => {
            console.log("[Query V2] WebSocket closed");
            if (controller.desiredSize !== null) {
              closeStream();
            }
          });

          ws.addEventListener("error", (event) => {
            console.error("[Query V2] WebSocket error:", event);
            closeStream(new Error("WebSocket connection failed"));
          });

          // Timeout after 5 minutes
          setTimeout(() => {
            closeStream(new Error("Query timeout"));
          }, 5 * 60 * 1000);
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          console.error("[Query V2 Stream Error]", errorMessage);
          controller.enqueue(encoder.encode(JSON.stringify({ error: errorMessage }) + "\n"));
          controller.close();
        }
      },
    });

    return c.newResponse(stream, {
      headers: {
        "Content-Type": "application/x-ndjson",
        "Transfer-Encoding": "chunked",
      },
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error("[Query V2 Error]", errorMessage);
    return c.json({ error: errorMessage }, 500);
  }
});

export default app;
