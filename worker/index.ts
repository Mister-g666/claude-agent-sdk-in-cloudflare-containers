import { Hono } from "hono";
import { Container } from "@cloudflare/containers";

export class AgentContainer extends Container {
  defaultPort = 8081;
  sleepAfter = "5m";

  constructor(ctx: DurableObjectState<{}>, env: any) {
    super(ctx, env);
    console.log("[Container] Initializing with env vars:", {
      ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY || env.CLAUDE_CODE_OAUTH_TOKEN || "",
      MODEL: env.MODEL || "claude-sonnet-4-5",
    });
    this.envVars = {
      ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY || env.CLAUDE_CODE_OAUTH_TOKEN || "",
      MODEL: env.MODEL || "claude-sonnet-4-5",
    };
  }

  override onStart() {
    console.log("[Container] Started", {
      timestamp: new Date().toISOString(),
      port: this.defaultPort,
      sleepAfter: this.sleepAfter
    });
  }

  override onStop(status: any) {
    console.log("[Container] Stopped", {
      reason: status?.reason,
      exitCode: status?.exitCode,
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

type Bindings = {
  AGENT_CONTAINER: DurableObjectNamespace<AgentContainer>;
  ANTHROPIC_API_KEY?: string;
  CLAUDE_CODE_OAUTH_TOKEN?: string;
  MODEL?: string;
  ASSETS: any;
};

const app = new Hono<{ Bindings: Bindings }>();

app.get("/health", (c) => {
  return c.json({
    status: "healthy",
    hasApiKey: !!(c.env?.ANTHROPIC_API_KEY || c.env?.CLAUDE_CODE_OAUTH_TOKEN),
    hasContainer: !!c.env?.AGENT_CONTAINER,
    timestamp: new Date().toISOString(),
  });
});

app.post("/query", async (c) => {
  try {
    if (!c.env.ANTHROPIC_API_KEY && !c.env.CLAUDE_CODE_OAUTH_TOKEN) {
      return c.json({ error: "ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN must be set" }, 500);
    }

    const body = await c.req.json().catch(() => ({}));
    const prompt = body.query || body.prompt;
    const accountId = body.accountId || "default";

    if (!prompt) {
      return c.json({ error: "No prompt provided" }, 400);
    }

    const id = c.env.AGENT_CONTAINER.idFromName(accountId);
    const instance = c.env.AGENT_CONTAINER.get(id);

    await instance.startAndWaitForPorts({
      ports: [8081],
      startOptions: {
        envVars: {
          SESSION_GROUP_ID: accountId,
        }
      },
    });

    const containerRes = await instance.fetch(
      new Request("http://container.internal/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt })
      })
    );

    return c.newResponse(containerRes.body, containerRes);
  } catch (error: any) {
    console.error("[Query Error]", error);
    return c.json({ error: error.message }, 500);
  }
});

app.post("/queryv2", async (c) => {
  try {
    if (!c.env.ANTHROPIC_API_KEY && !c.env.CLAUDE_CODE_OAUTH_TOKEN) {
      return c.json({ error: "ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN must be set" }, 500);
    }

    const body = await c.req.json().catch(() => ({}));
    const prompt = body.query || body.prompt;
    const accountId = body.accountId || "default";
    let sessionId = body.sessionId;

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
          ANTHROPIC_API_KEY: c.env.ANTHROPIC_API_KEY || c.env.CLAUDE_CODE_OAUTH_TOKEN || "",
          MODEL: c.env.MODEL || "claude-sonnet-4-5",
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
            catch(e){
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
  } catch (error: any) {
    console.error("[Query V2 Error]", error);
    return c.json({ error: error.message }, 500);
  }
});

// Asset routes (must be last to avoid catching API routes)
app.get("/", (c) => c.env.ASSETS.fetch(c.req.raw));
app.get("/*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
