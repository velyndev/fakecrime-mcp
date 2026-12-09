# fakecrime-mcp

Let your AI assistant edit your [fakecrime.bio](https://fakecrime.bio) page. Ask for a change in plain language, and the assistant makes it for you: new links, another font, a different background, a song, a badge order.

fakecrime-mcp is an [MCP](https://modelcontextprotocol.io/) server with a small browser extension. It works with Claude, ChatGPT, Codex, Gemini, Cursor, VS Code and any other assistant that supports MCP. It is a community project, not made by fakecrime, and a change on the site can break it.

## What it can change

Almost everything on the bio part of your dashboard:

- **Profile**
  - Username, slug, description and location
  - How your join date shows
  - Aliases: add, rename, remove, or swap one with your slug (the old address keeps working)
  - Where the view count and user ID show, the reveal screen and the watermark
- **Look**
  - Layout, colors, font, the box and its border
  - Background, banner and avatar styling
  - Username effects, page overlay, enter animation, cursor and click effects
  - Blur and text of the reveal screen
  - Music player: its form, playback order and cover animation
  - Browser tab title and the embed people see when you share your link
- **Links:** add links that open a URL, copy a text or start an email. Change the icon, style, title, description or color
- **Showcases:** embedded cards for a Discord server or profile, a song, album, playlist, artist or video
- **Tags:** text and color
- **Songs:** upload the audio with a cover, background and link, or swap any of those later
- **All of those lists:** hide, show, reorder and delete items
- **Badges**
  - Reorder, hide, recolor and sync from your linked Discord account
  - Custom badges you own: rename, set an icon, give them to other users or take them back
- **Files:** avatar, banner, background, favicon, share image, custom font, custom cursor and link icons. Upload from a link or from a file on your computer, or remove them
- **Image host**
  - Settings: the domain of your upload links, their file names, the link preview and the Discord webhook
  - Upload images and videos, list your uploads, delete them one at a time
- **Stats (read only):** views over time, and views by referrer, country and device

It can't create or delete custom badges, add the site's own badges, or change account settings such as email and password.

Things you can ask:

- "What does my fakecrime bio look like right now?"
- "Switch to a pixel-art font and make the theme dark red."
- "Add links to my GitHub and my Discord server, and put GitHub first."
- "Where did my views come from this week?"

Your plan's limits still apply. The site refuses what your plan does not include, and the assistant tells you why.

## How it works

The server runs on your computer. The browser extension makes each change from your own fakecrime.bio tab, the way the dashboard does, so you stay signed in where you already are. Keep the browser open while you use the assistant. If no fakecrime.bio tab is open, the extension opens one in the background.

## Supported assistants

Any assistant that supports MCP works. These are the common ones:

| Assistant                               | Works                                                       |
| --------------------------------------- | ----------------------------------------------------------- |
| Claude Code                             | Yes                                                         |
| Claude Desktop                          | Yes                                                         |
| Claude on claude.ai and the mobile apps | Yes, through a [public URL](#web-and-mobile-assistants)     |
| ChatGPT desktop app                     | Yes                                                         |
| ChatGPT on the web                      | Yes, through a public URL, on plans with custom MCP servers |
| Codex CLI and IDE extension             | Yes                                                         |
| Gemini CLI                              | Yes                                                         |
| Antigravity CLI and IDE                 | Yes                                                         |
| Grok Build                              | Yes                                                         |
| Grok on grok.com                        | Yes, through a public URL                                   |
| Cursor                                  | Yes                                                         |
| VS Code with GitHub Copilot             | Yes                                                         |
| Devin Desktop (formerly Windsurf)       | Yes                                                         |
| DeepSeek                                | Through Claude Code or Codex running a DeepSeek model       |

Desktop apps, editors and command-line tools start the server on your computer, which is the easy setup. Web and mobile apps run on the vendor's servers and need the extra step under [Web and mobile assistants](#web-and-mobile-assistants).

The extension runs in Chrome, Brave and Edge.

## Install

### What you do

Your AI agent can do most of the install. These steps need you:

1. Install [Node.js](https://nodejs.org/) 22.12 or newer, if you don't have it.
2. Ask your agent: "Install fakecrime-mcp from https://github.com/velyndev/fakecrime-mcp". It follows the steps for agents below.
3. Load the extension in Chrome, Brave or Edge: open `chrome://extensions`, switch on **Developer mode**, click **Load unpacked** and choose the `fakecrime-mcp/extension` folder in your home folder (on Windows `C:\Users\<your name>\fakecrime-mcp\extension`).
4. Sign in to [fakecrime.bio](https://fakecrime.bio) in that browser.
5. Restart your assistant app if the agent asks you to.

The extension's toolbar badge shows where things stand:

| Badge | Meaning                                                                          |
| ----- | -------------------------------------------------------------------------------- |
| `off` | No server found yet. It can take up to 30 seconds after you start the assistant. |
| `on`  | Connected and ready.                                                             |
| `!`   | Connected, but the browser is signed out of fakecrime.bio.                       |

### Steps for AI agents

1. **Check Node.js.** Run `node --version`. It must be 22.12 or newer. If it is missing or older, ask the user to install it from nodejs.org, then continue.

2. **Download and unpack the latest release** into the user's home folder. This creates `fakecrime-mcp` there and replaces an older copy.

   Windows (PowerShell):

   ```powershell
   Invoke-WebRequest https://github.com/velyndev/fakecrime-mcp/releases/latest/download/fakecrime-mcp.zip -OutFile "$env:TEMP\fakecrime-mcp.zip"
   Expand-Archive "$env:TEMP\fakecrime-mcp.zip" -DestinationPath $env:USERPROFILE -Force
   ```

   macOS and Linux:

   ```bash
   curl -fsSL https://github.com/velyndev/fakecrime-mcp/releases/latest/download/fakecrime-mcp.zip -o /tmp/fakecrime-mcp.zip
   unzip -oq /tmp/fakecrime-mcp.zip -d ~
   ```

   The folder holds `dist/cli.js` (the server, with no dependencies to install) and `extension/` (the browser extension).

3. **Add the server to the user's assistant.** The command is `node` with one argument: the absolute path of `dist/cli.js`, for example `C:\Users\<name>\fakecrime-mcp\dist\cli.js` or `/home/<name>/fakecrime-mcp/dist/cli.js`. Write the full path, not `~`. In a file that already lists other servers, add `fakecrime` next to them.

   Most clients take this JSON:

   ```json
   {
     "mcpServers": {
       "fakecrime": {
         "command": "node",
         "args": ["C:\\Users\\<name>\\fakecrime-mcp\\dist\\cli.js"]
       }
     }
   }
   ```

   | Client                     | Where                                                                                                                                                                  |
   | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | Claude Code                | `claude mcp add --scope user fakecrime -- node <path>`                                                                                                                 |
   | Claude Desktop             | `claude_desktop_config.json` in `%APPDATA%\Claude` (Windows), `~/Library/Application Support/Claude` (macOS) or `~/.config/Claude` (Linux). The user restarts the app. |
   | Codex, ChatGPT desktop app | `codex mcp add fakecrime -- node <path>` (both read `~/.codex/config.toml`)                                                                                            |
   | Gemini CLI                 | `~/.gemini/settings.json`                                                                                                                                              |
   | Antigravity                | `~/.gemini/config/mcp_config.json`                                                                                                                                     |
   | Cursor                     | `~/.cursor/mcp.json`                                                                                                                                                   |
   | VS Code with Copilot       | `~/.copilot/mcp-config.json`, with `"type": "stdio"` in the entry                                                                                                      |
   | Devin Desktop              | `%APPDATA%\devin\mcp_config.json` (Windows) or `~/.config/devin/mcp_config.json`                                                                                       |
   | Grok Build                 | `grok mcp add fakecrime -- node <path>`                                                                                                                                |
   | Anything else              | A stdio server started with `node <path>`                                                                                                                              |

4. **Hand over to the user.** You can't load a browser extension yourself. Tell the user to do steps 3 to 5 of "What you do", and give them the full path of the `extension` folder.

5. **Check the setup** once the user is done:

   ```
   node <path> status
   ```

   It waits up to 30 seconds for the extension, then prints `Extension: connected` and the fakecrime account the browser is signed in as. Then ask the assistant to "read my fakecrime bio" as a final test.

### Update

Run step 2 again. Then the user clicks the reload button on the extension's card on `chrome://extensions` and restarts the assistant.

## Web and mobile assistants

Claude on claude.ai, ChatGPT on the web and Grok on grok.com can't start a program on your computer. They need a public URL. Run the server in HTTP mode on the computer where your browser runs:

```
node <path> --http
```

It prints a URL with a random access token, which changes on every start. To keep it, set `FAKECRIME_MCP_TOKEN` to a long random string first. Then make port 3939 reachable with a tunnel such as [cloudflared](https://developers.cloudflare.com/tunnel/downloads/):

```
cloudflared tunnel --url http://localhost:3939
```

Your connector URL is the tunnel address plus `/mcp/<token>`, for example `https://<name>.trycloudflare.com/mcp/<token>`. Add it as a custom connector with no sign-in at [claude.ai/customize/connectors](https://claude.ai/customize/connectors), [chatgpt.com/plugins](https://chatgpt.com/plugins) (Add custom MCP server) or [grok.com/connectors](https://grok.com/connectors).

Anyone with that URL can edit your page, so keep it private. In this mode uploads take links only, not files from your computer.

## Troubleshooting

**"The browser extension is not connected."** Check that the browser is running, that the extension is switched on at `chrome://extensions`, and wait 30 seconds after starting the assistant. `node <path> status` shows what the server sees.

**"The browser is signed out of fakecrime.bio."** Sign in to fakecrime.bio in the browser that has the extension. If you use several browser profiles, the extension has to be in the profile you're signed in with. Switch it off in the others.

**A browser check, or a 403 from fakecrime.bio.** Open fakecrime.bio in that browser, pass the check there, and ask again.

**The server doesn't show up in the assistant.** Check that the path in the config is absolute and points to `dist/cli.js`, check the file for JSON or TOML errors, and restart the app. Running `node <path>` yourself shows any error it prints (stop it with Ctrl+C).

**The assistant says the site gets too many requests.** The server slows down when fakecrime.bio asks it to. Wait the time it names, then ask again.

## Development

```
git clone https://github.com/velyndev/fakecrime-mcp.git
cd fakecrime-mcp
npm install
npm test
```

`npm run build` compiles to `dist`, and `npm run release` builds the release folder in `release/fakecrime-mcp`. The `extension` folder is plain JavaScript, so you can load it in the browser as it is.

To publish a release, raise the version in `package.json` and `extension/manifest.json` and push to `main`. The Release workflow tests the code and publishes `fakecrime-mcp.zip` for every version that has no release yet.

## License

MIT. See [LICENSE](LICENSE).
