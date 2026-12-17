# Listen

[Open the shared player](https://alyoshalatyntsev.github.io/listen/). Everyone who opens the link goes straight to the same public room. Anyone can listen, broadcast, edit the queue and see the last 60 playable items.

## Play

The Play and Broadcast cards list everyone currently in the room. Tap your highlighted name to change your name or avatar.

Choose **Add new**, paste a YouTube video link and choose **Add**. The first item starts in the player. Further items go to the queue. Each device plays its own [YouTube embed](https://developers.google.com/youtube/iframe_api_reference). If a browser needs a click, **Join playback** catches up to the room. Videos that disallow embedding must be opened on YouTube.

Use the timeline, ±15 seconds, Previous and Next, or the native YouTube controls. Space toggles playback and the left and right arrows move 15 seconds when focus is outside the controls. Select a queued item to play it now, or use its menu to move or remove it. Selecting a previously played item adds it again. **Undo** restores the most recent cleared queue ahead of any new additions. The queue holds 60 items.

Spotify track and episode links open in Spotify. You can add a title and artist to identify a link in the queue. A Spotify Jam invitation opens the shared session in Spotify. A link added directly to the queue can remain in the history. Use **Next** to move on after an external item.

## Broadcast

1. Open the room in desktop Chrome or Edge and start playing sound in another tab or app.
2. Choose **Broadcast → Choose audio**. Select the tab, enable **Share tab audio** and confirm. For a desktop app, use a window or entire screen only if your browser offers audio for it. Sharing system audio can include other apps, notifications and calls.
3. Other visitors open the same page and click **Play live audio**. The broadcaster sees a listener count and the live input level.

The browser requires a [fresh selection](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia) each time. The picker may mention screen sharing. Listen immediately stops the video track and sends only audio. It never requests the microphone. A cancelled picker or a selection without an audio track leaves playback alone. The browser, operating system or media provider may restrict audio sharing. You can always add a playable YouTube link to the queue.

One person broadcasts at a time. The interrupted item goes to the front of the queue with its position and paused state saved. **Mute broadcast** silences the stream for everyone. **Pause** affects only the listener who pressed it. Resuming returns to live sound. Stop from the page or browser, close the source tab or leave Listen to return to the queue. Live audio has no replay, track links or shared seeking. Use the source app to change tracks.

[WebRTC](https://webrtc.org/getting-started/peer-connections) connects each listener directly to the broadcaster. The two peers can learn each other’s network addresses. The site has no media relay. Some firewalls and restrictive networks can prevent a direct connection.

## Optional Spotify track details

For Macs already using the separate Listen Broadcast app, [the Spotify details link](https://alyoshalatyntsev.github.io/listen/#spotify) opens the same room with **Broadcast** set to share track information. This optional mode shows the title, artist, artwork and position. Confirm the request on your Mac. The Mac helper reads Spotify only during sharing. Use a [Spotify Jam invitation](https://support.spotify.com/us/article/jam/) for shared audio in Spotify. Remote Jam listeners need Premium. Stop from Listen or the Mac menu bar.

The normal [Listen link](https://alyoshalatyntsev.github.io/listen/) uses browser audio sharing and needs no installation.

## Maintenance

GitHub Pages serves the static site. Firebase Realtime Database stores the shared playback state in `listen/state`, tab presence in `listen/peers`, short-lived connection requests and encrypted WebRTC signaling in `listen/live`, and optional Mac pairing data in `listen/pair`. Audio and video never enter the database. See [the shared rules](../whiteboard/database.rules.json). A local preview connects to the same public room unless the database configuration is changed.

From the repository root, run `node --test listen/tests/*.mjs` with Node 22 or newer. If updating the separate Mac helper, rebuild its source archive with `python3 listen/package.py`.
