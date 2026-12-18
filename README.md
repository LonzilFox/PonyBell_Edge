# Pony Bell

Pony Bell is an unofficial Microsoft Edge extension for Pony Town. It plays distinct sounds for whispers, party messages, nearby chat and changes in connection status. It works with a background tab or a minimized window. The controls are in Simplified Chinese.

## Install

1. Extract the project to a permanent folder. No build tools are required.
2. Open `edge://extensions/` in Edge and enable **Developer mode**.
3. Select **Load unpacked** and choose the **PonyBell** folder containing `manifest.json`.
4. Pin the bell to the toolbar. Refresh [Pony Town](https://pony.town/) and enter the game.
5. Expand the chat log. Select **Local** and enable nearby, private and party messages in the game filters.
6. To reduce interruptions, add `https://pony.town/` to the sites that always stay active in the Edge system and performance settings.

## Update an existing installation

Copy the entire contents of the new `PonyBell` folder into the folder you originally loaded. Replace matching files and include all new files. The original path should still lead directly to `manifest.json`. Open `edge://extensions/`, click **Reload** on Pony Bell, then refresh all open Pony Town tabs. Keeping the same installation and folder preserves saved preferences.

## Set up alerts

Open the bell menu to adjust the master switch, volume and individual alerts. The play button beside each sound starts a preview. Automatic alerts use background-only mode by default. Turn that option off to hear new messages while you are playing in the foreground.

Expand the settings section to enter a minimum interval for each sound. The interval accepts decimal seconds from 0 through 86400. Set it to zero to allow immediate repeats. Simultaneous indicators for the same message can produce a single sound. Whispers take priority over nearby chat.

| Alert | Default interval in seconds |
| --- | ---: |
| Personal | 1 |
| Party | 1 |
| Local | 1 |
| Disconnect | 20 |
| Reconnecting | 0 |
| Recovered | 0 |

The optional Local keyword field accepts comma-separated terms. Leave it empty to include all nearby messages. Enter your display name to ignore messages from that name. Preferences save automatically.

## Check a silent alert

1. Use the five-second audio test and switch to another app. This checks the extension player. Check the Edge volume mixer and audio output device if the preview is silent.
2. With the chat log open, switch to another app and have someone send a fresh whisper. Opening a channel or reloading old chat history should stay silent.
3. Open the bell menu and check the latest result under the background-only switch. It shows the event time, alert type and outcome. Common reasons for silence include foreground mode, an alert interval, a filter or a disabled switch.
4. Expand the message and audio diagnostics. The displayed row count can stay at 100 while messages change. Check whether the detection counter goes up. If it stays flat, check the game filters and refresh the game page. If playback fails, try the direct preview or reset the background player. Use the copy button to share recent diagnostic events.

## Background operation and privacy

The optional background activity setting asks Edge to keep the tab loaded and exposes a visible page state to the game. The browser or operating system can still suspend the tab. The extension never controls your character, prevents server-side inactivity logout or reconnects for you.

Chat detection relies on rendered chat lines, supported message popups and unread markers. An alert cannot be inferred from content that exists only inside the game canvas. Connection alerts use visible game notices, browser connectivity and tab responsiveness. A stalled tab can trigger a warning even if the server is still online.

Audio files are bundled with the extension and play separately from the game. The extension leaves the game's music settings alone. Message comparisons run on the game page. Chat text and sender names are excluded from diagnostics. Preferences stay in local extension storage and recent diagnostics stay in session storage. The extension sends no chat or diagnostic data to external services.
