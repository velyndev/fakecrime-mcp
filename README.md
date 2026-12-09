# fakecrime-mcp

fakecrime-mcp is a [Model Context Protocol](https://modelcontextprotocol.io/) (MCP) server for [fakecrime.bio](https://fakecrime.bio), the bio-link site. It lets an AI assistant read and edit your bio page: profile text, colors, fonts, effects, links, badges, music and images. It can also manage your custom badges, read the view statistics of your page, change the settings of your fakecrime image host, upload to it and tidy its gallery. You install a small browser extension, connect the server to your assistant once, then ask for changes in plain language.

This is a community project. It is not an official fakecrime product, and it is not affiliated with or endorsed by fakecrime. fakecrime has no public API, so the changes are made from your own browser, through the same web endpoints as the dashboard. It can stop working when the site changes.

## Contents

- [What you can ask for](#what-you-can-ask-for)
- [How it works](#how-it-works)
- [Requirements](#requirements)
- [Step 1: Install the browser extension](#step-1-install-the-browser-extension)
- [Step 2: Connect your assistant](#step-2-connect-your-assistant)
- [Remote mode (HTTP)](#remote-mode-http)
- [Commands](#commands)
- [Tools](#tools)
- [Notes for AI agents](#notes-for-ai-agents)
- [Security](#security)
- [Limitations](#limitations)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [License](#license)

## What you can ask for

Once the server is connected, you talk to your assistant as usual. For example:

- "What does my fakecrime bio look like right now?"
- "Change my description to 'night owl, mostly online' and set my location to Berlin."
- "Which fonts can I use? Switch to one that looks like pixel art and make the theme color dark red."
- "Add links to my GitHub and my Discord server, and put GitHub first."
- "Use https://example.com/avatar.png as my avatar."
- "Where did my views come from this week?"

The assistant picks the tools. fakecrime still decides what your plan allows.

## How it works

Your assistant asks the fakecrime-mcp server for a change. The server runs on your computer and passes the request to the browser extension over a connection that stays on your computer. The extension makes the change from your own fakecrime.bio tab, the way the dashboard does, and hands the site's answer back. You stay signed in where you already are, in your browser, and the server never sees your password or your sign-in.

The browser has to be running while you use the assistant. If no fakecrime.bio tab is open, the extension opens one in the background.

## Requirements

- A fakecrime account.
- A Chromium browser (Chrome, Brave or Edge) in which you are signed in to [fakecrime.bio](https://fakecrime.bio).
- [Node.js](https://nodejs.org/) 22.12 or newer.
- [Git](https://git-scm.com/downloads). The package is installed straight from GitHub, and npm uses Git to fetch it. Windows does not come with Git, so install Git for Windows first.
- An assistant that supports MCP. Step 2 lists the common ones.

Check Node.js and Git in a terminal. On Windows, use PowerShell or Command Prompt.

```
node --version
git --version
```

The server itself needs no installation. `npx` (part of Node.js) downloads the package from GitHub and builds it the first time you run it. That first start takes longer than later ones.

Every command in this README carries the option `--allow-git=root`. npm 12 and newer fetch a package from Git only when that option allows it. Older npm versions take the same command. It was tested with npm 10.9, 11.20 and 12.2.

## Step 1: Install the browser extension

The extension is what reaches fakecrime.bio. It makes each request from your own fakecrime.bio tab, in the browser where you are signed in. You install it once.

1. Copy the extension to your computer:

   ```
   npx -y --allow-git=root github:velyndev/fakecrime-mcp extension
   ```

   The command prints the folder it used. That is `fakecrime-mcp/extension` in your home folder, on Windows `C:\Users\<your name>\fakecrime-mcp\extension`. To use another folder, add its path at the end of the command.

2. Open `chrome://extensions` in Chrome, Brave or Edge.
3. Switch on **Developer mode**.
4. Click **Load unpacked** and choose the folder from step 1.
5. Open [fakecrime.bio](https://fakecrime.bio) in that browser and sign in.

Leave the folder where it is. The browser loads the extension from it every time it starts.

The extension has a button in the toolbar, inside the extensions menu (the puzzle piece) unless you pin it. Its badge tells you where things stand, and its tooltip says the same in a sentence:

| Badge | Meaning                                                                     |
| ----- | --------------------------------------------------------------------------- |
| `off` | Not connected. No fakecrime-mcp server is running, or it was not found yet. |
| `on`  | Connected to a running server.                                              |
| `!`   | Connected, and the browser is signed out of fakecrime.bio.                  |

A server runs while an assistant that you connected in step 2 is running. The extension can take up to half a minute to notice a server that has just started.

To check the whole chain from a terminal, run:

```
npx -y --allow-git=root github:velyndev/fakecrime-mcp status
```

`status` starts a server of its own, waits up to half a minute for the extension, and then prints whether the extension is connected and which account the browser is signed in as.

To renew the copy later, run the `extension` command again and click the reload button on the extension's card on `chrome://extensions`.

## Step 2: Connect your assistant

An assistant reaches the server in one of two ways:

- **Local.** The assistant's app starts the server on your computer and talks to it directly. Desktop apps, editors and command-line tools work this way. This is the simpler setup.
- **Remote.** The assistant runs on the vendor's servers and can only call a URL. Web and mobile apps work this way. You run the server in HTTP mode and make it reachable from the internet, as described under [Remote mode (HTTP)](#remote-mode-http).

| Assistant                                                             | Connection             | Where you set it up                |
| --------------------------------------------------------------------- | ---------------------- | ---------------------------------- |
| [Claude Desktop](#claude-desktop)                                     | Local                  | `claude_desktop_config.json`       |
| [Claude Code](#claude-code)                                           | Local                  | `claude mcp add`                   |
| [Claude on the web and mobile](#claude-on-the-web-and-mobile)         | Remote                 | Custom connector                   |
| [ChatGPT desktop app](#chatgpt-desktop-app)                           | Local                  | Settings, MCP servers              |
| [ChatGPT on the web](#chatgpt-on-the-web)                             | Remote                 | Plugins, Add custom MCP server     |
| [Codex CLI and IDE extension](#codex-cli-and-ide-extension)           | Local                  | `~/.codex/config.toml`             |
| [Gemini CLI](#gemini-cli)                                             | Local                  | `~/.gemini/settings.json`          |
| [Antigravity CLI and IDE](#antigravity-cli-and-ide)                   | Local                  | `~/.gemini/config/mcp_config.json` |
| [Grok on grok.com](#grok-on-grokcom)                                  | Remote                 | Connectors, Custom                 |
| [Grok Build](#grok-build)                                             | Local                  | `~/.grok/config.toml`              |
| [DeepSeek](#deepseek)                                                 | Through another client | See the section                    |
| [Cursor](#cursor)                                                     | Local                  | `~/.cursor/mcp.json`               |
| [VS Code with GitHub Copilot](#vs-code-with-github-copilot)           | Local                  | `~/.copilot/mcp-config.json`       |
| [Devin Desktop (formerly Windsurf)](#devin-desktop-formerly-windsurf) | Local                  | `~/.config/devin/mcp_config.json`  |
| [Any other MCP client](#any-other-mcp-client)                         | Either                 | See the section                    |

Things that apply to every client:

- These steps match each vendor's documentation as of November 2026. Menus and file formats change, so every section links the vendor's own page.
- In the paths below, `~` means your home folder. On Windows that is `%USERPROFILE%`, usually `C:\Users\<your name>`.
- If a configuration file already contains other servers, add the `fakecrime` entry next to them. Do not replace the whole file.
- Do step 1 before you connect a client. The first start builds the package, and some clients give a new server only a few seconds to start. Running `extension` or `status` in a terminal gets that slow first start out of the way.
- Keep the browser with the extension running while you use the assistant.
- To test the connection, ask the assistant: "Read my fakecrime bio." It should call `get_bio`. Many clients ask you to approve a tool before it runs.

### Claude Desktop

1. Open the Claude Desktop settings from the app's own menu (the Claude menu in the menu bar, not the settings inside the chat window).
2. Go to **Developer** and click **Edit Config**. This opens `claude_desktop_config.json`:

   | System  | File                                                              |
   | ------- | ----------------------------------------------------------------- |
   | Windows | `%APPDATA%\Claude\claude_desktop_config.json`                     |
   | macOS   | `~/Library/Application Support/Claude/claude_desktop_config.json` |
   | Linux   | `~/.config/Claude/claude_desktop_config.json`                     |

3. Add the server:

   ```json
   {
     "mcpServers": {
       "fakecrime": {
         "command": "npx",
         "args": ["-y", "--allow-git=root", "github:velyndev/fakecrime-mcp"]
       }
     }
   }
   ```

4. Save the file, quit Claude Desktop completely and start it again.
5. To confirm, click the button for adding files and connectors in the message box, open **Connectors**, then **Manage connectors**. `fakecrime` should be in the list.

If the server does not appear, read `mcp-server-fakecrime.log` in `%APPDATA%\Claude\logs` on Windows, `~/Library/Logs/Claude` on macOS or `~/.config/Claude/logs` on Linux.

Official docs: [Connect to local MCP servers](https://modelcontextprotocol.io/docs/develop/connect-local-servers)

### Claude Code

Run this in a terminal:

```
claude mcp add --transport stdio --scope user fakecrime -- npx -y --allow-git=root github:velyndev/fakecrime-mcp
```

`--scope user` makes the server available in all your projects. Without it, the server is added for the current project only.

Check the result:

```
claude mcp list
```

Inside Claude Code, `/mcp` shows the same status.

Official docs: [Connect Claude Code to tools via MCP](https://code.claude.com/docs/en/mcp)

### Claude on the web and mobile

Claude on claude.ai and in the mobile apps cannot start a program on your computer. It connects to a URL from Anthropic's servers, so the server must be reachable from the public internet. Set up [Remote mode (HTTP)](#remote-mode-http) first and have your `https://.../mcp/<token>` URL ready.

1. Go to [claude.ai/customize/connectors](https://claude.ai/customize/connectors).
2. Select **Add**, then **Add custom connector**.
3. Enter a name and paste your URL as the remote MCP server URL, then click **Continue**.
4. For **Authentication**, choose **No sign-in**. The token in the URL is what protects the server.
5. Click **Add**.

On the Free plan you can add one custom connector. On Team and Enterprise plans, an Owner adds the connector under **Organization settings > Connectors**, and members then connect to it.

Some organizations see a **Request headers** section in this dialog (Anthropic marks it as beta). If you have it, you can enter the plain `/mcp` URL and add an `authorization` header with the value `Bearer <token>` instead of putting the token in the URL.

Official docs: [Add a connector that isn't in the directory](https://claude.com/docs/connectors/custom/add-unlisted), [Get started with custom connectors using remote MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

### ChatGPT desktop app

The ChatGPT desktop app can start local MCP servers. It shares its MCP configuration with the Codex CLI and the Codex IDE extension.

1. Open **Settings**, then select **MCP servers**.
2. Select **Add server**.
3. Enter the name `fakecrime`, choose **STDIO**, and enter this command:

   ```
   npx -y --allow-git=root github:velyndev/fakecrime-mcp
   ```

4. Save the server, then select **Restart**.

Type `/mcp` in the composer to see the configured servers.

Official docs: [Model Context Protocol, ChatGPT and Codex](https://learn.chatgpt.com/docs/extend/mcp)

### ChatGPT on the web

ChatGPT on the web does not read local configuration. It connects to a URL from OpenAI's servers. Set up [Remote mode (HTTP)](#remote-mode-http) first and have your `https://.../mcp/<token>` URL ready.

1. Go to [chatgpt.com/plugins](https://chatgpt.com/plugins).
2. Select the plus button, then **Add custom MCP server**.
3. Enter a name. Under **Connection**, paste your URL as the **Server URL**.
4. For authentication, choose **No authentication**. OpenAI's docs list OAuth, No authentication, and OAuth or no authentication. There is no option for a fixed bearer header, which is why the token goes in the URL.
5. Review the risk warning and select **I understand and want to continue**.
6. Select **Create as a plugin**, then install the plugin before you use it in a conversation.

By default, ChatGPT asks for confirmation before it runs a tool that changes something.

Which plans can do this: OpenAI's help article says custom MCP server connections with full MCP support are available to Business, Enterprise and Edu workspaces on ChatGPT web, and that Pro users can connect custom MCP servers with read and fetch permissions. In a Business workspace, only admins and owners can create the plugin. The article does not mention the Free, Go or Plus plans. Check it for what your account allows.

Instead of a public URL, you can select **Tunnel** in step 3 and use OpenAI's Secure MCP Tunnel. You run OpenAI's `tunnel-client` on your computer. It makes outbound connections to OpenAI only, and the server gets no public address. It can start a local server itself through its `--mcp-command` option, so HTTP mode is not needed. The command to give it is:

```
npx -y --allow-git=root github:velyndev/fakecrime-mcp
```

The tunnel requires an OpenAI Platform organization with the Tunnels role and an API key. Follow OpenAI's guide for the setup.

Official docs: [Add custom MCP server](https://developers.openai.com/api/docs/guides/developer-mode), [Connecting custom MCP servers in ChatGPT](https://help.openai.com/articles/12584461), [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)

### Codex CLI and IDE extension

Run this in a terminal:

```
codex mcp add fakecrime -- npx -y --allow-git=root github:velyndev/fakecrime-mcp
```

Or edit `~/.codex/config.toml` yourself:

```toml
[mcp_servers.fakecrime]
command = "npx"
args = ["-y", "--allow-git=root", "github:velyndev/fakecrime-mcp"]
startup_timeout_sec = 120
```

Codex gives a server 10 seconds to start by default. `startup_timeout_sec` raises that limit, which helps if the first start still has to build the package.

Check the result:

```
codex mcp list
```

Inside Codex, `/mcp` shows the configured servers.

Official docs: [Model Context Protocol, ChatGPT and Codex](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)

### Gemini CLI

Google's notice on the Gemini CLI docs says Antigravity CLI replaced Gemini CLI for unpaid-tier and Google One users on June 18, 2026. If Gemini CLI does not work for your account, use the [Antigravity](#antigravity-cli-and-ide) section.

Add the server to `~/.gemini/settings.json`:

```json
{
  "mcpServers": {
    "fakecrime": {
      "command": "npx",
      "args": ["-y", "--allow-git=root", "github:velyndev/fakecrime-mcp"]
    }
  }
}
```

Start Gemini CLI and run `/mcp` to see the server and its tools. From a terminal you can also run:

```
gemini mcp list
```

In a folder you have not trusted, Gemini CLI shows local servers as disconnected.

Official docs: [MCP servers with Gemini CLI](https://geminicli.com/docs/tools/mcp-server/)

### Antigravity CLI and IDE

Add the server to the global file `~/.gemini/config/mcp_config.json`. For a single workspace, use `.agents/mcp_config.json` inside it.

```json
{
  "mcpServers": {
    "fakecrime": {
      "command": "npx",
      "args": ["-y", "--allow-git=root", "github:velyndev/fakecrime-mcp"]
    }
  }
}
```

To find and check the file from inside the product:

- CLI: type `/mcp` and press Enter to open the MCP manager, where you can see the status and reload the configuration.
- IDE: click **...** at the top of the agent side panel, select **MCP Servers**, then **Manage MCP Servers**, then **View raw config**.
- App: click **Customizations**, then **Installed**, and scroll to **MCP Servers**. **Copy Config File Path** gives you the location of the file.

Official docs: [Model Context Protocol (MCP) in Antigravity](https://antigravity.google/docs/mcp), [Migrating from Gemini CLI](https://antigravity.google/docs/cli/gcli-migration)

### Grok on grok.com

Grok on grok.com connects to a URL from xAI's servers. xAI's docs say the server must be reachable over the public internet. Set up [Remote mode (HTTP)](#remote-mode-http) first and have your `https://.../mcp/<token>` URL ready.

1. Go to [grok.com/connectors](https://grok.com/connectors).
2. Click **New Connector** and select **Custom**.
3. Paste your URL as the server URL.

Grok asks for a sign-in only if the server requires one. This server does not, because the token is part of the URL.

If you use a tunnel and its address changes after a restart, remove the connector in Grok and add it again with the new URL.

Official docs: [Grok connectors](https://docs.x.ai/grok/connectors), [Tunneling a local MCP server](https://docs.x.ai/grok/connectors/custom-mcp-tunneling)

### Grok Build

Grok Build is xAI's command-line agent. It starts local servers. Run this in a terminal:

```
grok mcp add fakecrime -- npx -y --allow-git=root github:velyndev/fakecrime-mcp
```

Or edit `~/.grok/config.toml` yourself:

```toml
[mcp_servers.fakecrime]
command = "npx"
args = ["-y", "--allow-git=root", "github:velyndev/fakecrime-mcp"]
startup_timeout_sec = 120
```

Grok Build gives a server 30 seconds to start by default. `startup_timeout_sec` raises that limit.

Check the result:

```
grok mcp list
grok mcp doctor fakecrime
```

Official docs: [MCP servers in Grok Build](https://docs.x.ai/build/features/mcp-servers)

### DeepSeek

DeepSeek's documentation describes no way to add an MCP server to the DeepSeek chat app or to chat.deepseek.com. To use a DeepSeek model with this server, run an MCP-capable client on DeepSeek's API. DeepSeek publishes setup guides for several clients, including these two:

- [Claude Code with DeepSeek](https://api-docs.deepseek.com/quick_start/agent_integrations/claude_code/)
- [Codex with DeepSeek](https://api-docs.deepseek.com/quick_start/agent_integrations/codex/)

Follow DeepSeek's guide to point the client at a DeepSeek model. You need a DeepSeek API key for that. Then add fakecrime-mcp exactly as described in the [Claude Code](#claude-code) or [Codex](#codex-cli-and-ide-extension) section. The MCP setup is the same no matter which model the client uses.

### Cursor

Add the server to `~/.cursor/mcp.json` to use it in every project, or to `.cursor/mcp.json` inside one project:

```json
{
  "mcpServers": {
    "fakecrime": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "--allow-git=root", "github:velyndev/fakecrime-mcp"]
    }
  }
}
```

Open **Customize** in the Cursor sidebar to see the server and switch it on or off. By default, Cursor asks for approval before it uses an MCP tool. If the server does not connect, open the Output panel and select **MCP Logs**.

Official docs: [Model Context Protocol in Cursor](https://cursor.com/docs/context/mcp)

### VS Code with GitHub Copilot

1. Select **Copilot** in the chat's **Session Target** dropdown.
2. Open the Command Palette (Ctrl+Shift+P, or Shift+Cmd+P on macOS) and run **MCP: Add Server**.
3. Choose **Command (stdio)** and enter this command:

   ```
   npx -y --allow-git=root github:velyndev/fakecrime-mcp
   ```

4. Enter `fakecrime` as the server ID.
5. As the destination, select **Global**, then **Copilot Global**.
6. Review and accept the trust request if VS Code shows one.

The guided flow writes to `~/.copilot/mcp-config.json`. You can also edit that file yourself:

```json
{
  "mcpServers": {
    "fakecrime": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "--allow-git=root", "github:velyndev/fakecrime-mcp"],
      "tools": ["*"]
    }
  }
}
```

To see the server's output, run **MCP: List Servers**, select the server and choose **Show Output**.

Older guides describe a `servers` object in `.vscode/mcp.json`. The VS Code docs assign that format to the Local harness, which they mark as deprecated.

Official docs: [Use MCP servers in VS Code](https://code.visualstudio.com/docs/copilot/customization/mcp-servers), [MCP configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration)

### Devin Desktop (formerly Windsurf)

Windsurf was renamed to Devin Desktop in June 2026. Add the server to your user configuration file:

| System       | File                              |
| ------------ | --------------------------------- |
| Windows      | `%APPDATA%\devin\mcp_config.json` |
| macOS, Linux | `~/.config/devin/mcp_config.json` |

```json
{
  "mcpServers": {
    "fakecrime": {
      "command": "npx",
      "args": ["-y", "--allow-git=root", "github:velyndev/fakecrime-mcp"]
    }
  }
}
```

To confirm, open **Customize** in the agent sidebar, go to the **MCPs** tab and set **Install MCPs for** to **This computer**. The list shows the servers that are loaded. By default, the agent asks for approval before it calls an MCP tool.

Official docs: [MCP in Devin Desktop](https://docs.devin.ai/desktop/cascade/mcp), [MCP configuration](https://docs.devin.ai/cli/extensibility/mcp/configuration)

### Any other MCP client

For a client that starts local servers (stdio), configure this command:

```
npx -y --allow-git=root github:velyndev/fakecrime-mcp
```

In clients that take the command and its arguments separately, the command is `npx` and the arguments are `-y`, `--allow-git=root` and `github:velyndev/fakecrime-mcp`.

For a client that only accepts a URL, start the server in HTTP mode. If the client can send a header, use this URL and header:

```
http://127.0.0.1:3939/mcp
Authorization: Bearer <token>
```

If the client has no field for a header, put the token in the URL:

```
http://127.0.0.1:3939/mcp/<token>
```

`<token>` is the server's access token. The next section explains where it comes from and how to make the URL reachable from outside your computer.

## Remote mode (HTTP)

Use this mode for assistants that only accept a URL. Start the server with `--http`:

```
npx -y --allow-git=root github:velyndev/fakecrime-mcp --http
```

Run it on the computer where your browser runs. The server reaches the extension over a local connection, so the two cannot be on different machines.

By default it listens on `127.0.0.1`, port `3939`. Change that with `--port` and `--host`:

```
npx -y --allow-git=root github:velyndev/fakecrime-mcp --http --port 3939 --host 127.0.0.1
```

The transport is MCP Streamable HTTP. The endpoint is `POST /mcp`, and a request body can be up to 4 MB. Every request is answered with a plain JSON body. The server keeps no session between requests and opens no event stream, so any other method on `/mcp` gets a 405.

### The bearer value

Every request needs a bearer value, and the value the server accepts is its access token. A client sends it as the header `Authorization: Bearer <token>` or, if it can only store a URL, as a path segment: `/mcp/<token>`. If a request has both, the header counts. A request without the token gets a 401, and the server does nothing further for it.

With the token, the server acts through the browser on the computer it runs on (step 1). Your sign-in stays in that browser, and an assistant hosted by a vendor only ever holds the token.

The token comes from the environment variable `FAKECRIME_MCP_TOKEN`. If you do not set it, the server makes up a random token at startup and prints it once, as a URL that is ready to paste. Such a token is valid for that run only, so the URL changes with every start.

To keep the same URL across restarts, set the variable yourself before you start the server. Use a long random string of letters and digits.

Windows (PowerShell):

```powershell
$env:FAKECRIME_MCP_TOKEN = "replace-with-a-long-random-string"
npx -y --allow-git=root github:velyndev/fakecrime-mcp --http
```

macOS, Linux:

```bash
FAKECRIME_MCP_TOKEN="replace-with-a-long-random-string" npx -y --allow-git=root github:velyndev/fakecrime-mcp --http
```

### Making the server reachable

`127.0.0.1` can only be reached from your own computer. The assistants marked Remote in the table in step 2 call the URL from their vendor's servers, so they need a public address, and some of them accept an HTTPS address only.

A tunnel program gives you a temporary public HTTPS address and forwards requests from it to a port on your computer. With a Cloudflare quick tunnel you need no account:

```
cloudflared tunnel --url http://localhost:3939
```

`cloudflared` prints an address ending in `trycloudflare.com`. Your connector URL is that address plus `/mcp/<token>`:

```
https://<name>.trycloudflare.com/mcp/<token>
```

Install `cloudflared` from [Cloudflare's downloads page](https://developers.cloudflare.com/tunnel/downloads/), or with a package manager.

Windows:

```
winget install --id Cloudflare.cloudflared
```

macOS:

```
brew install cloudflared
```

ngrok works the same way but needs an ngrok account and auth token first:

```
ngrok http 3939
```

### What a tunnel exposes

- The tunnel forwards requests to port 3939 on your computer. That port is the fakecrime-mcp server and nothing else. The tunnel does not expose your files or any other port.
- The address is public. Anyone can send requests to it. A request to `/mcp` without your access token is refused, and the server asks nothing of your browser and downloads nothing for it. `/healthz` is the one path that answers without the token, and all it returns is `{"status":"ok"}`.
- Anyone who has the full URL including the token can use every tool in the table below on your account. Treat the URL like a password. Stop the server, or start it with a different token, to cut off access.
- The tunnel provider relays the requests, so it can see them, including the URL. Cloudflare's own documentation says about quick tunnels: "Anyone with the URL can access your local service."
- Quick tunnels are meant for testing. Cloudflare gives no uptime guarantee, and the address changes every time you start one. After a restart you have to update the URL in your assistant.
- The server, the tunnel and the browser all have to keep running. If one of them stops, the assistant's tool calls fail.

In HTTP mode, uploads accept URLs only. The server does not read file paths from its own disk in this mode.

## Commands

Every command is run through `npx`:

```
npx -y --allow-git=root github:velyndev/fakecrime-mcp
npx -y --allow-git=root github:velyndev/fakecrime-mcp serve
npx -y --allow-git=root github:velyndev/fakecrime-mcp --http --port 3939 --host 127.0.0.1
npx -y --allow-git=root github:velyndev/fakecrime-mcp extension
npx -y --allow-git=root github:velyndev/fakecrime-mcp extension <folder>
npx -y --allow-git=root github:velyndev/fakecrime-mcp status
```

- With no arguments, or with `serve`, the server runs on stdio. This is what desktop and command-line clients start. You do not normally run it yourself.
- `--http` runs the Streamable HTTP server for clients that only accept a URL. `--port` (default `3939`) and `--host` (default `127.0.0.1`) are optional. The server accepts its access token only.
- `extension` copies the browser extension to `fakecrime-mcp/extension` in your home folder, or to the folder you name, and prints the three steps to load it. Run it again to renew the copy. It refuses a folder that holds other files.
- `status` shows whether the extension is connected and which account the browser is signed in as. The extension can take up to half a minute to notice a server that has just started, and `status` waits that long for it. It exits with code 1 when the extension does not connect or the browser is signed out.

`--help` (or `-h`) prints the usage text, and `--version` (or `-v`) prints the version:

```
npx -y --allow-git=root github:velyndev/fakecrime-mcp --help
```

The server reads one environment variable:

| Variable              | Meaning                                                                                |
| --------------------- | -------------------------------------------------------------------------------------- |
| `FAKECRIME_MCP_TOKEN` | The access token for `--http`. When it is not set, each start uses a new random token. |

Every running server also listens on `127.0.0.1` for the extension, on the first free port from 24120 to 24124. That is one port for each assistant app that runs the server at the same time. A server that has an extension connected tells it which other ports of the range have a server, so the extension joins those without trying empty ports. A server that has no extension connected moves to a lower port of that range once one has become free, because an extension with no server looks on the lowest port only.

## Tools

| Area          | Tool                       | What it does                                                                                                                                                                       |
| ------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read          | `get_bio`                  | Reads the current page, grouped into the sections profile, design, effects, metadata, assets, links, showcases, tags, songs, badges and account. Single sections can be requested. |
| Read          | `get_options`              | Lists the values the site accepts for choice settings such as fonts, layouts and effects, the limits of the other fields, and the tags for formatted text.                         |
| Read          | `get_views`                | Reads the view statistics of the dashboard: views over time for each range it charts, and the views by referrer, country and device. The site updates these numbers periodically.  |
| Profile       | `update_profile`           | Changes username, slug, description, location and how the join date is shown.                                                                                                      |
| Profile       | `update_visibility`        | Changes where the view count and the user ID are shown, and turns the reveal screen and the watermark on or off.                                                                   |
| Profile       | `add_alias`                | Adds an alias, another name under which the page is reachable, and returns its id.                                                                                                 |
| Profile       | `rename_alias`             | Renames an alias. The old name stops leading to the page.                                                                                                                          |
| Profile       | `remove_alias`             | Removes an alias.                                                                                                                                                                  |
| Profile       | `swap_alias_with_slug`     | Makes an alias the slug. The old slug becomes an alias, so the old address keeps working.                                                                                          |
| Look          | `update_design`            | Changes layout, colors, font, the box and its border, the background, the banner and the avatar styling.                                                                           |
| Look          | `update_effects`           | Changes the username effects, the page overlay, the page enter animation, the cursor, the click effects, and the blur and text of the reveal screen.                               |
| Look          | `update_metadata`          | Changes the browser tab title and the embed shown where your link is shared. The embed is read first and sent back whole with the changes.                                         |
| Look          | `update_music_player`      | Changes the form of the music player, the playback order and the cover animation.                                                                                                  |
| Lists         | `add_link`                 | Adds a link that opens a URL, copies a text or starts an email, and returns its id.                                                                                                |
| Lists         | `update_link`              | Changes what a link does, or its icon, style, title, description or color. The link is read first and sent back whole with the changes.                                            |
| Lists         | `add_showcase`             | Adds a showcase: an embedded card for a Discord server or profile, or for a song, album, playlist, artist or video. Returns its id.                                                |
| Lists         | `update_showcase`          | Changes the type, content or title of a showcase. The showcase is read first and sent back whole with the changes.                                                                 |
| Lists         | `add_tag`                  | Adds a tag, with a color if you want one, and returns its id.                                                                                                                      |
| Lists         | `update_tag`               | Changes the text or the color of a tag.                                                                                                                                            |
| Lists         | `add_song`                 | Adds a song by uploading its audio file, with an optional cover, background and link, and returns its id.                                                                          |
| Lists         | `update_song`              | Changes the name or link of a song.                                                                                                                                                |
| Lists         | `remove_item`              | Permanently deletes a link, showcase, tag or song.                                                                                                                                 |
| Lists         | `set_item_hidden`          | Hides or shows a link, showcase, tag or song without deleting it.                                                                                                                  |
| Lists         | `reorder_items`            | Moves the given links, showcases, tags or songs to the front, in the order given. The others keep their order.                                                                     |
| Badges        | `reorder_badges`           | Moves the given badges to the front, in the order given. The others keep their order.                                                                                              |
| Badges        | `set_badge_hidden`         | Hides or shows a badge.                                                                                                                                                            |
| Badges        | `set_badge_color`          | Sets or resets the color of a custom badge.                                                                                                                                        |
| Badges        | `sync_discord_badges`      | Updates your badges from the Discord account linked to your fakecrime account.                                                                                                     |
| Custom badges | `get_custom_badges`        | Lists your custom badges, the ones you own and the ones you were given, each with its entry id and its custom badge id.                                                            |
| Custom badges | `get_custom_badge`         | Reads one custom badge: its name, its icon, the users who have it and whether you own it.                                                                                          |
| Custom badges | `rename_custom_badge`      | Renames a custom badge you own.                                                                                                                                                    |
| Custom badges | `upload_custom_badge_icon` | Uploads an image as the icon of a custom badge you own.                                                                                                                            |
| Custom badges | `remove_custom_badge_icon` | Removes the icon of a custom badge you own.                                                                                                                                        |
| Custom badges | `add_custom_badge_user`    | Gives a custom badge you own to another user, by their slug. It stays hidden on their page until they show it. A badge holds up to 10 users.                                       |
| Custom badges | `remove_custom_badge_user` | Takes a custom badge away from a user, or removes one you were given from your own page. You cannot undo the second yourself.                                                      |
| Files         | `upload_asset`             | Uploads a file as the avatar, banner, background, favicon, embed image, font or cursor. It replaces the file that is there.                                                        |
| Files         | `remove_asset`             | Removes the avatar, banner, background, favicon, embed image, custom font or custom cursor.                                                                                        |
| Files         | `upload_link_icon`         | Uploads an image as the custom icon of a link.                                                                                                                                     |
| Files         | `remove_link_icon`         | Removes the custom icon of a link, so that the link shows its platform icon again.                                                                                                 |
| Files         | `upload_song_file`         | Replaces the audio file, cover or background of a song.                                                                                                                            |
| Files         | `remove_song_file`         | Removes the cover or background of a song. The audio file can only be replaced.                                                                                                    |
| Image host    | `get_imagehost_config`     | Reads your image host settings. Of the Discord webhook it tells only whether one is set.                                                                                           |
| Image host    | `update_imagehost_config`  | Changes your image host settings: the address of upload links, their file names, their link preview and the Discord webhook.                                                       |
| Image host    | `upload_to_imagehost`      | Uploads an image or video to your image host and returns its link.                                                                                                                 |
| Image host    | `list_imagehost_uploads`   | Lists the uploads in your image host gallery, newest first, with their ids, links, types, sizes and dates.                                                                         |
| Image host    | `delete_imagehost_upload`  | Permanently deletes one upload, by its id.                                                                                                                                         |

Every tool rejects arguments it does not know, so a misspelled argument name is an error and is not silently ignored.

A badge has two ids. The entry id is the badge on your own page, which `set_badge_hidden`, `set_badge_color` and `reorder_badges` take. A custom badge also has a custom badge id for the badge itself, which the custom badge tools take. `get_custom_badges` returns both.

The site creates an item without reporting its id. The add tools read the list before and after and return the id that is new. When that is not exactly one id, they say so. A new link, showcase, tag or song goes to the front of its list.

`get_options` reads its lists from the site where the site provides them and says which ones those were. The others come from a copy built into the server, which is always the case for fonts, link icons and image host domains.

## Notes for AI agents

This section is for the model that uses the tools. The server sends the same guidance as its MCP instructions.

- Read the page with `get_bio` before you change it. Its sections carry the ids the other tools take.
- Call `get_options` before you choose a font, layout or effect, and use the values exactly as listed.
- Change only what the user asked for.
- Ask for confirmation before you delete or remove anything or change the username or the slug. Changing the slug frees the old URL immediately.
- After a change, give the user the address of their page, `https://fakecrime.bio/<slug>`.
- When the site rejects a request, relay its error message as it is.
- When a tool reports that requests are on hold or being paced, stop calling tools and wait for the time it names.
- When a tool reports that file paths are not accepted, pass files as URLs. That is the case when the server runs in HTTP mode.
- The tools act through the user's own browser, where the user is signed in to fakecrime.bio. When a tool reports that the browser extension is not connected, that the browser is signed out or that the site asks for a browser check, tell the user what it says. Never ask for a password or any other credential.

## Security

- The server holds no credential. No password and no cookie is copied, stored or sent anywhere by the server or by the extension. Every request is made by your browser, in your own fakecrime.bio tab, with the sign-in the browser already has.
- The extension makes a request only when its method and path are on this list. The list is checked inside the extension, so it holds no matter what asks:

  | Method     | Path                                               | Used for                                                       |
  | ---------- | -------------------------------------------------- | -------------------------------------------------------------- |
  | `GET`      | `/api/session`                                     | Which account the browser is signed in as                      |
  | `GET`      | `/dashboard`                                       | Reading the view statistics                                    |
  | `GET`      | `/bio` and everything below it                     | Reading the bio pages of the dashboard, custom badges included |
  | `GET`      | `/imagehost/configuration`                         | Reading the image host settings page                           |
  | `GET`      | `/imagehost/gallery`                               | Reading the list of image host uploads                         |
  | any method | `/api/bio` and everything below it                 | Reading and editing the bio and the custom badges              |
  | `PATCH`    | `/api/imagehost/configuration`                     | Changing the image host settings                               |
  | `POST`     | `/api/imagehost/upload`                            | Uploading to the image host                                    |
  | `DELETE`   | `/api/imagehost/gallery/<id>`, with exactly one id | Deleting one image host upload                                 |

  Every other request is refused with an error and never sent. The account settings are not on the list. Neither is `/api/imagehost/gallery` without an id, the route that deletes every upload: the extension refuses it for every method. A full address is refused, so no other website can be reached, and so is a path that contains `..`.

- The extension passes a request on exactly as the server describes it: the method, the path, the body, and the headers `Accept`, `RSC` for a page and `Content-Type` for a JSON body. It adds nothing. Of the answer it returns the status, the final address, the body, and the headers `content-type`, `retry-after` and `cf-mitigated`.
- The extension takes work only over connections that it opens itself, to `127.0.0.1`, which is your own computer, on the ports 24120 to 24124. It listens for nothing, and no website can give it work.
- The server accepts a connection on those ports only from this extension. The browser states which extension is connecting, and a web page cannot fake that statement. The extension is recognised by its ID, `aglmdobdikpbdfbbcjelljplagdknmmc`, which is the same on every computer and is shown on its card on `chrome://extensions`.
- A program that already runs on your computer under your account could listen on one of those ports and give the extension work. It would be held to the same list of paths.
- The extension asks the browser for these permissions:

  | Permission                                         | Why                                                                                         |
  | -------------------------------------------------- | ------------------------------------------------------------------------------------------- |
  | Access to `https://fakecrime.bio`                  | To make requests from your fakecrime.bio tab, and to find that tab among the open ones      |
  | Access to `http://127.0.0.1`, ports 24120 to 24124 | To connect to the fakecrime-mcp server on your computer                                     |
  | `scripting`                                        | To put its script into a fakecrime.bio tab that was open before the extension was installed |
  | `alarms`                                           | To wake up every 30 seconds and look for a server                                           |

  It has no access to any other site, to your browsing history, to your downloads or to the browser's saved passwords.

- To switch all of this off, turn the extension off on `chrome://extensions`, or remove it there. Without it the server can reach nothing.
- The server deliberately has no tools for email, password, the Discord connection, sessions, account deletion, resetting the bio, invites or purchases. It also has no tool that reads or resets the upload secret of the image host, and none that deletes all image host uploads at once: `delete_imagehost_upload` takes one id.
- An upload tool takes a file only when its file extension is on the list for that tool. Anything else is refused before the file is opened or downloaded.

  | Kind       | Extensions                                         | Used for                                                                                        |
  | ---------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
  | Image      | `png` `jpg` `jpeg` `gif` `webp` `avif` `svg` `ico` | Every image upload                                                                              |
  | Video      | `mp4` `webm` `mov`                                 | Avatar, banner, background, song background and image host uploads, which also take every image |
  | Audio      | `mp3` `wav` `ogg` `m4a` `flac` `aac`               | Song audio                                                                                      |
  | Font       | `ttf` `otf` `woff` `woff2`                         | Custom font                                                                                     |
  | Cursor     | `png` `gif` `cur`                                  | Custom cursor                                                                                   |
  | Badge icon | `png` `jpg` `jpeg` `gif` `webp`                    | Icon of a custom badge                                                                          |

- A file can be up to 100 MB, a custom badge icon up to 2 MB and a cursor up to 1 MB. Larger files are refused before anything is sent to fakecrime, and the extension refuses a file over 100 MB as well. The site has limits of its own and refuses what exceeds them.
- With a local connection, the server runs on your computer, and upload tools can read a file from it when the assistant passes the file's path. The list of file extensions is what keeps other files, such as keys or documents, from being uploaded. Network paths such as `\\server\share` are never read.
- When an upload is given as a URL, the server downloads the file itself. It takes `http` and `https` links only, follows at most 3 redirects and gives the download 60 seconds. A link without a file extension is accepted when its server names the content type of an accepted kind.
- Downloads are refused from addresses that are not public: loopback, private, link-local, carrier NAT and unique-local ranges, also when a redirect leads there. The address is checked before the connection is made, so a DNS server that changes its answer in between can get past the check.
- In HTTP mode, uploads accept URLs only, not paths on the server's disk.
- In HTTP mode, the server accepts its access token and nothing else. A request without it is refused before anything is asked of the browser or downloaded.
- In HTTP mode, the access token lets its holder use every tool on your account. Keep the token and any URL that contains it private.
- `get_imagehost_config` returns only the settings that `update_imagehost_config` can change. It never returns the Discord webhook URL, only whether one is set.
- Whatever the tools return, such as your bio's text and settings, goes to the assistant you connected, like everything else in that conversation.

## Limitations

- This is not an official integration. The server depends on the endpoints the fakecrime dashboard uses, and a change on the site can break it without notice.
- The extension runs in Chromium browsers: Chrome, Brave and Edge. Other browsers are not supported.
- The browser has to be running while the assistant works, with the extension switched on and you signed in to fakecrime.bio. The extension opens a fakecrime.bio tab in the background when none is open, and it leaves that tab open.
- The extension can take up to half a minute to notice a server that has just started. A tool call made before that waits for the extension, for 35 seconds at most.
- Five servers can run at the same time, one for each assistant app. A sixth does not start.
- The site enforces its plan limits. It rejects what your plan does not allow, and the assistant is told why.

  |           | Free | Premium |
  | --------- | ---- | ------- |
  | Links     | 5    | 50      |
  | Showcases | 1    | 10      |
  | Tags      | 5    | 25      |
  | Songs     | 1    | 10      |

- Some design options are available with Premium only.
- There are no tools for email, password, the Discord connection, sessions, account deletion, resetting the bio, invites, the shop or orders.
- Badges can be reordered, hidden, recolored (custom badges only) and synced from Discord. A custom badge you own can be renamed, given an icon, and given to or taken from other users. Custom badges cannot be created or deleted, and the site's own badges cannot be added or removed.
- `get_views` returns what the dashboard page carries. The series over all time, which the dashboard loads separately, is not included, and the numbers are as fresh as the site makes them.
- `list_imagehost_uploads` returns the uploads that the gallery page carries. Uploads are deleted one at a time.
- The site takes a link, a showcase and the embed only as a whole. To change one field, the server reads the item first and sends it back complete, so such a change costs two requests, and the same goes for tags and songs.
- When the site refuses a value, it answers "This field is required." or "Choose one of the options." without saying which field it means. The assistant is told exactly that and nothing more.
- Uploads are limited to the file types and sizes listed under [Security](#security). In HTTP mode they must be given as URLs.
- The server never repeats a request on its own. When fakecrime.bio does not answer in time, a change may or may not have gone through, and the assistant is told to check the page before sending it again.
- The server paces its own requests to fakecrime.bio. It sends one at a time, up to 5 in a burst and then one every 2 seconds, which is 30 a minute. A call that would wait more than 30 seconds for its turn fails instead. When the site answers that it is getting too many requests, the server sends nothing for as long as the site says (30 seconds if it names no time, 5 minutes at most). When the site's protection refuses a request, the server sends nothing for 60 seconds. During such a hold every call fails at once and names the time left. This does not prevent the site from limiting you. It limits what the server asks for and makes it stop when told to.
- The bio page is read at most once in 10 seconds while nothing is changed through the server, so `get_bio` can lag that far behind a change you make in the browser. An item update that builds on such a reading sends the item back as it was read.
- Assistants that only accept a URL need the server to be reachable from the internet. See [Remote mode (HTTP)](#remote-mode-http).

## Troubleshooting

**The assistant says the browser extension is not connected.** The server found no extension to work with. Check these in order:

1. The browser is running. The extension only works while it is.
2. On `chrome://extensions`, the fakecrime-mcp card is there and switched on. If it is missing, do step 1 again.
3. The badge on the extension's toolbar button. `off` right after you started your assistant is normal: the extension can take up to half a minute to notice a new server. Wait and ask again.
4. `status` in a terminal. It waits for the extension and tells you what it found:

```
npx -y --allow-git=root github:velyndev/fakecrime-mcp status
```

If the card on `chrome://extensions` shows an ID other than `aglmdobdikpbdfbbcjelljplagdknmmc`, the folder was changed. Run the `extension` command again and click the reload button on the card.

**The assistant says the browser is signed out of fakecrime.bio.** Open [fakecrime.bio](https://fakecrime.bio) in the browser that has the extension and sign in, then ask again. The extension's badge shows `!` while it knows that you are signed out. If you are signed in and the message stays, the extension may be running in a different browser profile than the one you are signed in with. See the entry about profiles below.

**The assistant reports a browser check, or that fakecrime.bio refused a request before it reached the site (HTTP 403).** Both answers come from the protection in front of fakecrime.bio, not from fakecrime's own application. For a browser check, open fakecrime.bio in the browser that has the extension, complete the check there and ask again. For a plain refusal, check that the site opens in that browser and try again later. Either way the request was turned away before your sign-in was looked at, so signing in again does not help. The server sends nothing for the next 60 seconds, and a call made in that time names the seconds left.

**You use more than one browser, or more than one browser profile.** Every profile has its own extensions and its own sign-in to fakecrime.bio. Install the extension in the profile in which you are signed in to the account you want to edit, and keep that profile running. If the extension is switched on in several profiles or browsers at once, all of them connect, and the server works with the one that has been connected longest. That can be an account you did not mean. Switch the extension off in the others.

**The extension's card on `chrome://extensions` has an Errors button, and the entry reads "WebSocket connection to 'ws://127.0.0.1:24120/' failed".** That entry is a look for a server at a moment when none was running. While no server is connected, the extension looks on port 24120, first after 5 seconds and then less often, until it looks about twice a minute. When nothing listens there, the browser writes the entry itself. The extension can neither prevent nor remove it. It is harmless: nothing is broken, and the extension connects within half a minute of a server starting. While a server is connected, the extension makes no such looks, because that server names the ports where the others listen.

**The server does not start and says that none of the ports 24120 to 24124 is free.** Every running fakecrime-mcp server takes one of these five ports. Close an assistant app that runs the server, or end leftover `node` processes of it, then start again.

**The assistant reports that fakecrime.bio is getting too many requests, that requests are on hold, or that the server is pacing its requests.** The server limits how fast it calls fakecrime.bio, and it stops for a while when the site tells it to slow down. The message names the time to wait. Wait that long and ask again. A call that was put on hold or turned down by the pacing was never sent.

**The assistant reports that a page does not carry the data the server reads.** fakecrime.bio has changed something the server depends on. There is nothing to fix on your side. The server needs an update.

**An option is refused as Premium only, or a limit is reached.** The site rejected the change because your plan does not include it. The assistant passes on the site's message. Pick a different option, or remove an item before you add another.

**The assistant reports that the site said "This field is required." or "Choose one of the options.", and names no field.** That is all the site says when it refuses a value. Ask the assistant to read the current values with `get_bio`, look up the allowed ones with `get_options` and try again with values from there.

**The first start is slow, or the client reports that the server failed to start.** The first `npx` start downloads and builds the package. Run `status` once in a terminal and wait for it to finish, then restart your client. If your client has a startup limit, raise it, for example `startup_timeout_sec` in Codex and Grok Build.

**`node` or `npx` is not found, or Node.js is too old.** Install Node.js 22.12 or newer from [nodejs.org](https://nodejs.org/). Then close and reopen your terminal and your assistant's app so they pick up the new installation.

```
node --version
```

**The `npx` command fails with an error that mentions `git`.** npm needs Git to fetch the package from GitHub. Install [Git](https://git-scm.com/downloads) and try again.

**The `npx` command fails with `EALLOWGIT` and says that fetching packages of type "git" is disabled.** The command that ran lacks `--allow-git=root`. npm 12 and newer do not fetch a package from a Git repository without it. Compare your command, and the arguments in your client's configuration, with the ones in this README. The option comes right after `-y`:

```
npx -y --allow-git=root github:velyndev/fakecrime-mcp status
```

**PowerShell says `npx.ps1` cannot be loaded because running scripts is disabled.** Run the same command in Command Prompt, or type `npx.cmd` in place of `npx`.

**The server does not show up in your client.** Check the configuration file for JSON or TOML syntax errors, then quit the client completely and start it again. Run the server command yourself to see any error it prints. It waits for input when it works, so stop it with Ctrl+C.

```
npx -y --allow-git=root github:velyndev/fakecrime-mcp
```

**A remote assistant gets a 401.** The URL or header does not carry the access token of the running server. If you started the server without `FAKECRIME_MCP_TOKEN`, it printed a new token at startup.

**A remote assistant cannot reach the server.** The `--http` server and the tunnel both have to be running. If you restarted a quick tunnel, its address changed. If you restarted the server without `FAKECRIME_MCP_TOKEN`, its token changed. In both cases, update the URL in your assistant. To test the tunnel on its own, open its address with `/healthz` at the end in a browser. It answers `{"status":"ok"}` when the server is reachable:

```
https://<name>.trycloudflare.com/healthz
```

## Development

```
git clone https://github.com/velyndev/fakecrime-mcp.git
cd fakecrime-mcp
npm install
npm run build
npm test
```

`npm install` already builds once. `npm run build` writes the compiled server to `dist`, `npm run typecheck` checks the sources together with the tests, and `npm run format` runs Prettier. The browser extension is the `extension` folder as it is, plain JavaScript without a build step, so you can load that folder in the browser directly. To run your local build:

```
node dist/cli.js status
```

## License

MIT. See [LICENSE](LICENSE). Copyright (c) 2026 velyn.
