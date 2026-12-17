# Listen

[Open Listen](https://alyoshalatyntsev.github.io/listen/). There is one public room. Anyone with the link can see the participants, edit the queue and use the shared controls. Track details, including broadcast titles, can remain in the last 60 plays. **Invite** copies the same address for everyone.

## Play

Paste a YouTube video link and choose **Add**. The first item starts in the player. Further items go to the queue. Each device plays its own [YouTube embed](https://developers.google.com/youtube/iframe_api_reference). If a browser needs a click, **Join playback** catches up to the room. Videos that disallow embedding must be opened on YouTube.

Use the timeline, ±15 seconds, Previous and Next, or the native YouTube controls. Space toggles playback and the left and right arrows move 15 seconds when focus is outside the controls. Select a queued item to play it now, or use its menu to move or remove it. Selecting a previously played item adds it again. **Undo** restores the most recent cleared queue ahead of any new additions. The queue holds 60 items.

Spotify track and episode links open in Spotify. You can add a title and artist to identify a link in the queue. A Spotify Jam invitation opens the shared session in Spotify. A link added directly to the queue can remain in the history. Use **Next** to move on after an external item.

## Broadcast

A broadcast takes over the player when a source starts playing. The previous item goes to the front of the queue with its position and paused state saved. Changes in the source replace the broadcast item. Choosing **Stop** or leaving the page returns the room to the queue. There is one active broadcaster at a time. Listeners can pause their own YouTube audio and rejoin.

### YouTube or YouTube Music in desktop Chrome

Only the broadcaster needs the extension.

1. Download and unzip [Listen YouTube](listen-youtube.zip), or use the `extension` directory in this repository.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the directory containing `manifest.json`. See [Chrome’s instructions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).
3. Reload Listen, start a video in another tab of that Chrome profile, then choose **Broadcast → YouTube tab → Start broadcast**.

The extension checks regular YouTube and YouTube Music tabs while broadcasting. It follows the playing video and reports its ID, title, channel, playback position, duration, speed and play state. The broadcaster can use the Listen controls to pause, resume or seek the original tab. No audio or video is uploaded.

### Spotify for Mac

The [Mac download](listen-mac.zip) includes Swift source, its app metadata and an installer. On macOS 13 or newer with Apple’s command line tools installed, unzip it and run `Install.command` once. This builds `~/Applications/Listen Broadcast.app` locally and registers its URL scheme.

Start a track in the Spotify desktop app. Choose **Broadcast → Spotify on Mac**, optionally paste a [Spotify Jam invitation](https://support.spotify.com/us/article/jam/), then open Listen Broadcast and confirm sharing. macOS may request permission to read Spotify through Automation. The helper shares the current title, artist, link, artwork URL, playback position, duration and play state while paired. Stop from the page or the menu bar. An invitation supplied here is cleared when broadcasting ends.

Spotify handles audio and playback controls in its own app. Remote Jam listeners need Premium. See [Spotify’s developer policy](https://developer.spotify.com/policy).

## Maintenance

The static site runs on GitHub Pages. Firebase Realtime Database stores a single transactional `listen/state` value, connection presence under `listen/peers` and short-lived helper pairings under `listen/pair`. The shared database rules are in [whiteboard/database.rules.json](../whiteboard/database.rules.json). A local preview connects to the same public room unless the database configuration is changed.

From the repository root, use `node --test listen/tests/*.mjs` with Node 22 or newer. After changing the Chrome extension or the Mac helper, run `python3 listen/package.py` and commit both updated ZIP files alongside their sources.
