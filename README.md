# Claude Agent SDK in Cloudflare Containers

A web application that runs Claude Agents in [Cloudflare Containers](https://developers.cloudflare.com/workers/platform/services/) using the [Claude Agents SDK](https://github.com/anthropics/agents-api).

## How It Works

```
┌──────────────┐                    ┌──────────────────┐                  ┌───────────────────────────┐
│   React app  │                    │ Cloudflare       │                  │  Cloudflare Container     │
│              │────POST /query────▶│ Worker           │────WebSocket────▶│  (one per user/accountId) │
│              │                    │ (index.ts)       │                  │                           │
│              │◀──HTTP stream resp─│ - Route /query   │◀───WS messages───│  ┌────────────────────┐   │
│              │                    │ - Get/create     │                  │  │ Session 1          │   │
└──────────────┘                    │   container      │                  │  │ (Claude Agents)    │   │
                                    │ - WebSocket relay│                  │  └────────────────────┘   │
                                    │   (HTTP stream)  │                  │  ┌────────────────────┐   │
                                    └──────────────────┘                  │  │ Session 2          │   │
                                                                          │  │ (Claude Agents)    │   │
                                                                          │  └────────────────────┘   │
                                                                          │  ┌────────────────────┐   │
                                                                          │  │ Session N          │   │
                                                                          │  │ (Claude Agents)    │   │
                                                                          │  └────────────────────┘   │
                                                                          └───────────────────────────┘
```

1. **React Frontend**: Sends `/query` requests containing a prompt and optional session ID
2. **Cloudflare Worker**: Receives requests and manages container lifecycle. For each unique user (accountId), the Worker spins up or retrieves an existing container running the Claude agent server
3. **Container**: Hosts the Claude Agents SDK server. Multiple conversation sessions can run within a single container - the session ID passed from the frontend determines which conversation thread processes the request
4. **Worker <> Container communicates over WebSockets**: The Worker communicates with the container over WebSockets, receiving streaming responses from the agent and passing them back to the frontend as a streamed HTTP response (for simplicity)

Each user gets a single ephemeral container instance (5 minute timeout). Sessions within that container are isolated conversations that can be created or resumed using session IDs.

## Note on Claude Agents

Building Claude Agents is like running the Claude Code CLI on a computer. The `query()` method of the Claude Agents SDK spins up a separate process, with access to shell and other computer tools. Unlike building your own agent that calls LLM APIs, the Claude Agents run separately from your code and your code merely communicates with this separate agent. As a result, your code must execute in a container to allow the `query()` command to spin up a separate process.

The container folder provides a simple WebSocket server (`container/server.ts`) that wraps Claude Agent SDK and provides access to the Claude Agent SDK messages as recommended by the [Claude Agent SDK docs](https://platform.claude.com/docs/en/agent-sdk/hosting#how-do-i-communicate-with-my-sandboxes). The Worker communicates with the Claude Agent using this WebSocket connection (the Worker is a WebSocket client). 

## Project Structure

```
├── src/                         # React frontend
│   ├── pages/
│   │   ├── ChatPage.tsx         # Main chat interface
│   │   └── SessionsPage.tsx     # Session management
│   ├── components/
│   │   └── AgentInterface.tsx   # Agent interaction component
│   └── main.tsx
├── worker/                      # Cloudflare Worker
│   └── index.ts                 # Worker entry point
├── container/                   # Cloudflare Container (Agent Server)
│   └── server.ts                # Claude Agents SDK server
├── Dockerfile                   # Container configuration
└── wrangler.jsonc               # Cloudflare configuration
```

## Getting Started

### Prerequisites

- Node.js 18+
- Cloudflare account with Containers enabled
- Claude API key from Anthropic

### Installation

1. Clone the repository:
```bash
git clone https://github.com/yourusername/claude-agent-sdk-cloudflare-with-react.git
cd claude-agent-sdk-cloudflare-with-react
```

2. Install dependencies:
```bash
npm install
cd container && npm install && cd ..
```

3. Set up environment variables:
```bash
# Copy the example files
cp .env.example .env
cp container/.env.example container/.env

# Edit .env files and add your credentials:
# - ANTHROPIC_API_KEY: Get from https://console.anthropic.com/settings/keys
# - GITHUB_PAT: (Optional) For GitHub skills
# - GITHUB_EMAIL: (Optional) For GitHub skills
# - GITHUB_NAME: (Optional) For GitHub skills
```

### Development

Start the development server:
```bash
npm run dev
```

This runs both the Vite development server (frontend), local worker environment and the Container running the Claude Agent.

### Deployment

Deploy to Cloudflare:
```bash
npm run deploy
```

This builds the frontend and deploys both the Worker and Container to your Cloudflare account.

## Agent Skills

This project includes specialized Agent Skills for automated code analysis and pull request creation.

### Available Skills

1. **Codebase Architecture Analysis** (`container/.claude/skills/codebase-architecture-analysis/`)
   - Analyzes GitHub repositories for architecture documentation
   - Generates ASCII diagrams showing system components and data flow
   - Assesses technology stack and infrastructure
   - Creates comprehensive architecture reports

2. **Codebase Fix and Pull Request** (`container/.claude/skills/codebase-fix-and-pr/`)
   - Applies code fixes and improvements to repositories
   - Automatically creates pull requests with proper commit messages
   - Follows conventional commit standards
   - Integrates with GitHub MCP for authentication

### Using Skills

Skills are located in `container/.claude/skills/` and are automatically discovered by the Claude Agent SDK when configured with `settingSources: ['project']`.

From the UI:
1. Navigate to the chat interface (`/chat`)
2. Click the "Launch Agent" button
3. Select the desired specialized agent
4. Fill in the required parameters (repository URL, feedback, etc.)
5. Click "Start Agent" to execute the workflow

For more details, see [AGENT_SKILLS_GUIDE.md](./AGENT_SKILLS_GUIDE.md).

### Adding New Skills

To create new skills:

1. Create a directory under `container/.claude/skills/skill-name/`
2. Write a `SKILL.md` file with:
   - YAML frontmatter (name, description, metadata)
   - Detailed workflow instructions
   - Example use cases and patterns
3. Optionally add supporting files in `scripts/`, `references/`, or `assets/` subdirectories

Skills must follow the [Agent Skills Specification](https://agentskills.io/specification).

## Configuration

### Cloudflare Setup

Configure your Cloudflare project in `wrangler.jsonc`:
- Set your account ID
- Configure Container settings
- Set environment variables for API keys (ANTHROPIC_API_KEY, GITHUB_PAT, etc.)

### Agent Configuration

Customize the agent in `container/server.ts`:
- Define tools and capabilities
- Configure model and system prompts
- Adjust agent behavior
- Configure MCP servers (GitHub, Weather, etc.)

### Project Context

The `container/.claude/CLAUDE.md` file provides project context and instructions that are loaded by Claude when using skills.

## Resources

- [Claude Agents SDK Documentation](https://platform.claude.com/docs/en/agent-sdk/overview)
- [Agent Skills Specification](https://agentskills.io/specification)
- [Cloudflare Containers](https://developers.cloudflare.com/workers/platform/services/)
- [Vite Documentation](https://vitejs.dev/)

## License

MIT License - See [LICENSE](./LICENSE) for details.

