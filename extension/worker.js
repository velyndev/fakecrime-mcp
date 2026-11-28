import { ORIGIN } from './allowlist.js';
import { createRelay } from './relay.js';
import { createServers, PORTS } from './servers.js';
import { signedIn } from './session.js';

// How often a sleeping worker is woken to look for servers. A server that finds no extension
// waits a little longer than this before it reports that none is connected.
const ALARM_MINUTES = 0.5;
const LOOK_MS = 5_000;
// Chrome stops a service worker after 30 seconds without activity, and a message on a socket
// counts as activity. Its documentation recommends 20 seconds between keepalive messages.
const KEEPALIVE_MS = 20_000;

const STATES = {
  off: {
    badge: 'off',
    color: '#6b7280',
    title: 'fakecrime-mcp: not connected. Start your assistant, then wait up to 30 seconds.',
  },
  on: { badge: 'on', color: '#15803d', title: 'fakecrime-mcp: connected' },
  signedOut: {
    badge: '!',
    color: '#b91c1c',
    title: 'fakecrime-mcp: sign in to fakecrime.bio in this browser',
  },
};

const servers = createServers({
  ports: PORTS,
  open: (url) => new WebSocket(url),
  answer,
  changed: showState,
});
const relay = createRelay({ ready: readyTab, send: sendToTab });

let signedOut = false;
let shown;
let lastTab = Promise.resolve();

async function answer(message) {
  const reply = await relay(message);
  if (reply?.type === 'response') {
    const known = signedIn(message.path, reply);
    if (known !== undefined) {
      signedOut = !known;
      showState();
    }
  }
  return reply;
}

// Nothing is set while the state stays the same. A call to an extension API counts as activity,
// so setting the badge after every look would keep the worker from ever going idle.
function showState() {
  const state = !servers.isConnected() ? 'off' : signedOut ? 'signedOut' : 'on';
  if (state === shown) return;
  shown = state;
  const { badge, color, title } = STATES[state];
  chrome.action.setBadgeText({ text: badge });
  chrome.action.setBadgeBackgroundColor({ color });
  chrome.action.setTitle({ title });
}

// One at a time, so that two requests arriving together neither open two tabs nor inject the
// content script twice.
function readyTab() {
  lastTab = lastTab.then(findTab, findTab);
  return lastTab;
}

async function findTab() {
  try {
    const tabs = await chrome.tabs.query({ url: `${ORIGIN}/*` });
    const tab =
      tabs.find(({ discarded }) => !discarded) ??
      tabs[0] ??
      (await chrome.tabs.create({ url: ORIGIN, active: false }));
    // A discarded tab keeps its place in the tab strip while its page is unloaded.
    if (tab.discarded) await chrome.tabs.reload(tab.id);
    await loaded(tab.id);

    // The manifest puts the script into pages loaded while the extension is installed. A tab that
    // was open before that, or before the extension was reloaded, has no script that answers.
    const listening = await chrome.tabs.sendMessage(tab.id, { type: 'ping' }).catch(() => false);
    if (!listening) {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    }
    return tab.id;
  } catch (error) {
    throw new Error(
      `The fakecrime-mcp extension could not use a fakecrime.bio tab (${error.message}). ` +
        'Open https://fakecrime.bio in the browser that has the extension, then try again.',
    );
  }
}

async function loaded(tabId) {
  while ((await chrome.tabs.get(tabId)).status !== 'complete') {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function sendToTab(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    throw new Error(
      'The fakecrime.bio tab was closed or left the page before the site answered. A change ' +
        'may still have gone through, so check the page before sending it again.',
    );
  }
}

chrome.alarms.create('look', { periodInMinutes: ALARM_MINUTES });
chrome.alarms.onAlarm.addListener(servers.look);
chrome.runtime.onStartup.addListener(servers.look);
setInterval(servers.look, LOOK_MS);
setInterval(servers.keepAlive, KEEPALIVE_MS);
showState();
servers.look();
