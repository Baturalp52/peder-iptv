# Peder IPTV

A simple, big-text IPTV app for an LG TV, made so that older people can use it with the normal remote.

![Peder IPTV home screen](docs/home.png)

Target TV:

```
Device Name: [LG] webOS TV UN71006LB
webOS TV Version: 5.6.2-21     (webOS 5 = Chromium 68 browser engine)
```

The app is plain HTML/CSS/JavaScript with no build step and no libraries. The code avoids JavaScript
and CSS that Chromium 68 can't run (`npm run check` looks for these).

---

## What it does

**Signing in**
- **Username & password** (the "Xtream Codes" login most IPTV providers give you): server address + username + password.
- **Playlist link (M3U / M3U8)**: channels, movies and series. Episodes named like `Name S01 E02` are grouped into series and seasons. If you paste a `.../get.php?username=...&password=...` link, the app
  automatically uses the username/password login instead, which gives it movies, series and the TV guide.
- Signs in automatically the next time the app opens. Shows a clear message if the password is wrong,
  the subscription has ended, or the server can't be reached.

**Watching**
- **Live TV**, **Movies** and **Series**, each with categories on the left and content on the right.
- **Favorites**: press the ☆ next to a channel, or "Add to favorites" on a movie or series.
  The Favorites screen is also a channel list, so ▲▼ in the player moves through the favorite channels.
- **Search** in channels, movies and series. Search ignores Turkish letters and accents, so `cocuk` finds `Çocuk`.
- **Live player**: ▲▼ or P+/P− change the channel, number keys jump to a channel, and OK shows the channel name with
  what's on now and next (TV guide, username/password login only). ◀ or ▶ (or the **All channels** button on the right)
  opens the list of the channels you came from, with the one playing selected. Logos load only as you scroll.
- **Movie/episode player**: OK pauses. ◀▶ move a marker along the progress bar, 10 s per press, faster while the
  key is held. The video jumps there when you let go, or right away if you press OK. ⏪⏩ move 1 min.
  Above the bar the player shows how much is left and the time it ends (`12 min left · ends at 22:41`).
- Player buttons are see-through until pointed at or selected:
  - Before the progress bar are a small **▶/⏸** button and, if the video offers languages, an **Audio & subtitles** button.
    **▼** goes to them.
  - Above the bar are **Episodes** on the left and **Next episode** on the right. **▲** goes to them.
  - **Episodes** opens a list of the whole series beside the picture, with watched marks and time left.
    The episode playing now is highlighted. Choose another episode to switch to it.
  - **Audio & subtitles** lists the languages the video offers. The choice is remembered,
    so the next episode uses the same languages. The button appears only when the video has a choice.
  - **Next episode near the end:** during the last 90 seconds of an episode (the end titles), the Next episode button
    turns yellow (**Next episode: Season 1, Episode 2**), stays on screen, and gets the focus. OK starts it, and
    BACK turns it off. IPTV servers don't say where the end titles start, so the app uses the last 90 s
    (or the last 15% of a short video). **Nothing starts by itself:** when the episode ends, the button simply stays.
- **Starting a video:** the player starts as soon as the first part has arrived. A movie continued in the middle is
  requested from that point directly, so the beginning isn't loaded first. While waiting, it says *Loading the video…*,
  and after 20 s *The server is slow. Still trying…*. It gives up only if nothing has started after a full minute, or
  if a playing video freezes for 30 s. If the video starts after the error message appeared, the message goes
  away by itself.
- If a channel won't play, the app switches between HLS and MPEG-TS and retries twice.
  If that also fails, it shows "This channel is not working right now" with **Try again** and **Back** buttons.

**Keeps your place (saved on the TV)**
- **Continue watching**: movies and episodes resume where you stopped, and the home screen lists them along with the last channel.
- **Watched / not watched**: marked automatically near the end of a video, or by hand with the buttons.
  Posters show a green "✓ Watched" badge, or a yellow progress bar with the time left (`12 min left`).
  The length is saved when a video is played, so the time left is shown without opening the video again.
- **Stays where you were**: each list remembers its category and position, even after the TV is turned off.
  Series open on the episode to continue (or the next one). After changing channels in the player,
  Back returns to the list with the new channel selected.
- Optional: **open straight to the last channel** when the app starts (Settings).

**Made for older eyes and hands**
- Large text, high contrast, and one very visible yellow frame that shows where you are.
- The home screen has only four large colored buttons: Live TV, Movies, Series and Favorites.
- Every screen has a visible **Back** button, and the remote's BACK key always does the same thing.
- **Settings**: language (**English / Türkçe**, chosen automatically from the TV language), text size
  (Normal / Large / Extra large), live stream type, what happens when the app opens, hide adult categories
  (on by default), clear watch history, reload lists, and sign out.
- **Settings → Storage on this TV** shows how much the app has saved and what it is (progress, favorites, …).
  It has **Clean up storage** (removes data of old accounts and unused entries, keeping watched marks and favorites)
  and **Delete all saved data** (you stay signed in). The app keeps at most 3000 videos' progress and 40 history
  items, so the storage stays in the kilobytes. The TV browser's own limit is about 5 MB, and reaching it can't
  harm the TV.
- Works with the normal arrow keys and with the **Magic Remote**. Pointing at something only highlights it;
  click to open it. The wheel scrolls lists. In the player you can click the buttons, click or drag on
  the progress bar, and click the picture to pause.

All data (account, favorites, progress) stays in the TV's local storage and is never sent anywhere.

**Few requests to the IPTV server:** each list (channels, movies, series) is downloaded **once** after the app
starts. Switching categories, search and favorites then work on the TV itself, with no new requests. *Reload channel
lists* in Settings downloads the lists again.

---

## Project layout

```
app/                     ← the webOS app (this folder is what gets packaged)
  appinfo.json           ← app id com.peder.iptv, title, icons
  index.html
  css/app.css
  js/util.js             ← helpers, network requests
  js/i18n.js             ← English + Turkish texts
  js/store.js            ← saved data: settings, progress, watched, favorites, history, positions
  js/api.js              ← Xtream Codes API + M3U parser
  js/nav.js              ← remote control / arrow-key navigation
  js/ui.js               ← screens stack, dialogs, buttons, cards
  js/screens/*.js        ← login, home, browse, details (movie/series), search+favorites, settings, player
  js/main.js             ← start-up, sign in/out
tools/dev-server.js      ← local test server: serves the app + CORS proxy + DEMO IPTV provider
tools/check-compat.js    ← checks the code for things the old TV browser can't run
tools/make-icons.js      ← draws app/icon.png, app/largeIcon.png and the Android icons + TV banner
android/                 ← the Android app (phones, tablets, Android TV): wraps app/ with Capacitor
  web/android.js         ← Android glue: request proxy, remote keys, <video> stand-in for ExoPlayer
  scripts/build-web.js   ← copies app/ + android.js into android/www (generated, don't edit)
  native/                ← the Android Studio project (MainActivity, ExoPlayer plugin, proxy)
```

You need **Node.js 18 or newer** on your computer to use the tools (there's nothing to `npm install`).

---

## 1. Test on your computer (fastest)

```bash
npm start            # = node tools/dev-server.js
```

Open **http://localhost:8765** in Chrome. The 1920×1080 TV screen is scaled to fit the window.

Sign in with the built-in **demo provider**. It uses free public test videos, so no real subscription is needed:

| Field          | Value                   |
|----------------|-------------------------|
| Server address | `http://localhost:8765` |
| Username       | `demo`                  |
| Password       | `demo`                  |

Or choose **Playlist link (M3U)** and use `http://localhost:8765/demo.m3u`. The playlist has the same channels, movies and series. Series are written the way IPTV panels write them (`Mahalle S01 E02` with a `/series/` link), and the app groups them into series and seasons.

The demo has about 20 live channels (one "adult" category to test hiding it), 9 movies, and 3 series.
The movie **Angel One (languages)** (HLS) has 6 audio tracks and 4 subtitle languages, and **Sintel (MP4 languages)** is an
MP4 file with Turkish + English audio and subtitles inside, made like ffmpeg makes them (the dev server builds it on first use).
Both are for testing *Audio & subtitles*.
Series episodes are 10-second clips, so you can quickly test "next episode", "watched" and "continue watching".

**Keyboard = remote control**

| Remote          | Keyboard              |
|-----------------|-----------------------|
| ▲ ▼ ◀ ▶         | arrow keys            |
| OK              | Enter                 |
| BACK            | Esc or Backspace      |
| P+ / P−         | Page Up / Page Down   |
| Number keys     | 0–9                   |
| Magic Remote    | mouse (wheel = scroll) |

To type in a box, move to it and press Enter. Press Enter again when you're done typing.

**Testing with your real provider on the computer:** just sign in with your real details. In a desktop browser,
the dev server sends requests through its built-in CORS proxy (`/proxy?url=`) because browsers block calls to other
sites. On the TV the app talks to the server directly. Desktop Chrome can't play MPEG-TS (`.ts`) live streams, so on
the computer keep Settings → *Live TV stream type* set to **HLS (m3u8)**. The TV plays both.

**Audio tracks and subtitles on the computer:** normal Chrome hides the audio tracks inside MP4/MKV movies from web
pages, so the *Audio & subtitles* button doesn't appear for them. Use

```bash
npm run chrome       # opens Chrome with its audio-track feature on, at http://localhost:8765
```

Subtitles **inside MP4 files** (the usual ffmpeg "mov_text" kind) are read by the app itself, so they work in any
Chrome and on the TV (`app/js/mp4-subs.js`). The app downloads only the file's index (a few KB), then just the
subtitle lines near the current time. Subtitles inside **MKV** files can only be shown by the TV.
HLS (m3u8) streams show all their audio tracks and subtitles in any Chrome.
Track names come from the language (*Türkçe*, *English*). Technical names that files carry, like "SoundHandler",
are ignored.

To start over: Settings → Sign out, or run `localStorage.clear()` in the browser console.

---

## 2. Install on the LG TV (Developer Mode)

One-time setup:

1. **Create a free LG developer account** at https://webostv.developer.lge.com (top right, "Sign In" → create account).
2. On the TV, open the **LG Content Store**, search for **"Developer Mode"**, and install it.
3. Open **Developer Mode** on the TV and sign in with that account.
   Turn **Dev Mode Status ON**. The TV restarts.
4. Open Developer Mode again, turn **Key Server ON**, and write down the TV's **IP address** and the **passphrase** it shows.
   The computer and the TV must be on the same network.
5. Install LG's command-line tools on your computer:
   ```bash
   npm install -g @webos-tools/cli
   ```
6. Register the TV under the name `tv`:
   ```bash
   ares-setup-device -a tv -i "host=192.168.1.50" -i "port=9922" -i "username=prisoner"
   # (use your TV's IP; or run plain `ares-setup-device` and answer the questions)
   ares-novacom --device tv --getkey        # enter the passphrase shown on the TV
   ares-device --device tv --system-info    # should print the TV's info
   ```

Build, install and start (run these whenever the code changes):

```bash
npm run tv           # = check + ares-package app -o dist + ares-install + ares-launch
```

Or step by step:

```bash
npm run check                                                  # compatibility check
ares-package app -o dist                                       # → dist/com.peder.iptv_1.0.0_all.ipk
ares-install --device tv dist/com.peder.iptv_1.0.0_all.ipk
ares-launch  --device tv com.peder.iptv
```

**Peder IPTV** now appears in the TV's app list, like any other app.

**Try the demo provider on the TV:** keep `npm start` running on your computer and sign in on the TV with the computer's
address, which `npm start` prints (for example `http://192.168.1.20:8765`, user `demo`, password `demo`).
If the TV can't reach it, allow incoming connections to Node.js in the macOS firewall.

**Debugging on the TV:** `npm run tv:debug` (= `ares-inspect --device tv --app com.peder.iptv --open`)
opens Chrome DevTools connected to the app running on the TV, with its console, network and elements.

> ⚠️ **Developer Mode has a session timer** (shown in the Developer Mode app). Press **Extend** in that app
> before the timer runs out. LG's documentation says Developer Mode turns off when the timer expires, and the
> app you installed is removed with it. If that happens, extend or turn Dev Mode on again and run `npm run tv`.
> To get rid of the timer for good, the app would have to be published in the LG Content Store.

### Optional: webOS TV Simulator

LG's webOS TV SDK includes a simulator, which you can download from the same developer site.
Run `ares-launch -s <simulator version> app`. Use it only for a quick look: the simulator runs a newer browser engine
than your TV's Chromium 68, so `npm run check` and a test on the real TV are what really count.

---

## 3. Android (phone, tablet, Android TV)

The Android app runs the **same code** from `app/`. Nothing is copied by hand: every build copies `app/`
into `android/www` and adds `android/web/android.js`. Two things are done natively, because the Android
WebView can't do them:

- **Video** plays in ExoPlayer, underneath the see-through web page. It plays MPEG-TS (`.ts`), HLS, MKV and MP4,
  with audio and subtitle choices. The player screen, buttons and progress bar are still the web app's.
- **Server requests** go through a small native proxy (`http://localhost/_proxy?url=…`), because IPTV servers
  don't allow web pages from other sites (CORS).

On Android TV the remote works like the LG remote: arrows, OK, BACK, P+/P−, ▶⏸, ⏪⏩. On phones and tablets
you tap instead of pressing OK, and swipe lists to scroll. The app is always in landscape.

You need **Android Studio** (it brings the Android SDK and Java). One-time setup:

```bash
cd android
npm install
```

Build and install (run whenever the code in `app/` or `android/` changes):

```bash
npm run android          # = compatibility check + copy app/ → android/www + cap sync + gradlew assembleDebug
npm run android:install  # installs android/native/app/build/outputs/apk/debug/app-debug.apk on the connected device
# or: cd android && npm run open   # opens the project in Android Studio; press ▶ there
```

If Gradle says it can't find Java, use Android Studio's:
`export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"`.

**Phone/tablet:** turn on *Developer options → USB debugging*, connect the cable, then `npm run install-apk`.

**Android TV / Google TV box:** turn on *Developer options → USB debugging* (or *Wireless debugging*),
then `adb connect <TV-IP>:5555` and `npm run install-apk`. The app appears on the TV home screen with its banner.
You can also copy the `.apk` to a USB stick and open it with a file manager on the TV.

**Demo provider on Android:** keep `npm start` running on the computer and sign in with the computer's address
(for example `http://192.168.1.20:8765`, `demo` / `demo`). In the Android emulator the computer is `http://10.0.2.2:8765`.

**Debugging:** open `chrome://inspect` in desktop Chrome while the app runs (debug build) to get the console,
network and elements. Video errors from ExoPlayer are in `adb logcat`.

Notes:
- Storage (account, favorites, progress) is kept on each device separately, as on the TV.
- For the Play Store you'd need a signed release build (`./gradlew bundleRelease` with a signing key).

## 4. Quick test checklist

- [ ] Sign in (demo or real) → home screen with four big buttons
- [ ] Live TV → choose a category → choose a channel → it plays; ▲▼ change channel; OK shows the info
- [ ] In the live player ▶ opens All channels with the current one selected; choosing one switches to it
- [ ] Back → the list has the channel you were watching selected
- [ ] Star a channel → it shows up in Favorites (and in the "Favorites" category of Live TV)
- [ ] Movie → Play → Back after ~30 s → "Continue from 0:30" appears; also on the home screen
- [ ] Series → episode plays → the next episode starts automatically; finished episodes show "✓ Watched"
- [ ] In the player: ◀▶ (hold) moves the marker, and the video jumps when you let go; with the mouse, click or drag the bar
- [ ] Episode playing → ▼ → Episodes → choose another episode
- [ ] Angel One (languages) → ▼ → Audio & subtitles → choose Deutsch + Français; the next video uses them too
- [ ] With the mouse: pointing at a category doesn't open it; clicking does; the wheel scrolls the channel list
- [ ] Search "spor" / "cocuk" → results; choose one
- [ ] Settings → Text size → Extra large; Language → Türkçe
- [ ] Turn the TV off and on, open the app → it signs in by itself and the lists remember your position
- [ ] BACK on the home screen → "Do you want to close the app?"

---

## Troubleshooting

| Problem | What to try |
|---|---|
| "Cannot reach the server" | Check the address includes the port (e.g. `http://example.com:8080`), and that `http`/`https` is right. Try the same details in another IPTV app. |
| Channels show "not working" | Settings → *Live TV stream type* → switch between HLS and MPEG-TS. Some providers allow only one connection at a time, so close other devices. |
| Works in the browser, not on the TV | Run `npm run tv:debug` and look at the Console/Network tabs. Run `npm run check` for newer JavaScript the TV can't run. |
| The app disappeared from the TV | The Developer Mode session ran out (see the warning above). |
| No *Audio & subtitles* button on the TV | The app asks both the browser and LG's own media player (`luna://com.webos.media`, see `app/js/webos-media.js`) which tracks a video has. Run `npm run tv:debug`, play the video, and type `PlayerDebug.tracks()` in the Console: it shows what each one reports and what the menu shows. |
| Huge playlists are slow | The first time Live TV / Movies / Series is opened after starting the app, the whole list is downloaded once. After that it is instant. |

## Changing things

- **App name / id / version:** `app/appinfo.json`. If you change the version, also update `App.version` in
  `app/js/main.js` and the `.ipk` file name in `package.json`.
- **Texts / another language:** `app/js/i18n.js`.
- **Colors and sizes:** variables at the top of `app/css/app.css`. Sizes use `rem`, which the *Text size* setting controls.
- **Icons:** edit `tools/make-icons.js`, then run `npm run icons` (also redraws the Android icons and TV banner).
- **Android version number:** `versionCode` / `versionName` in `android/native/app/build.gradle`.
- **Android-only behaviour** (video, keys, keyboard, touch): `android/web/android.js` and the Java files in
  `android/native/app/src/main/java/com/peder/iptv/`. Keep shared changes in `app/`, so both versions get them.
