# RSVP Reader

Speed-read PDFs one word at a time using **Rapid Serial Visual Presentation (RSVP)**.

**Open the app: https://rforouzanfar.github.io/rsvp-reader/**

Drop in a PDF and the app flashes its text word by word in a fixed spot on the screen. Your eyes stop jumping across lines, so you can read faster than you normally would. One letter of each word (the *optimal recognition point*) is highlighted and always sits on the same center line, so your eye never has to search for where the next word starts.

PDFs are read on your device and never uploaded anywhere.

## Get the app

| Platform | How |
| --- | --- |
| **Any browser** (desktop, tablet, phone) | Open https://rforouzanfar.github.io/rsvp-reader/. After the first visit it also works offline. |
| **iPhone / iPad** | Open the link in Safari, tap **Share**, then **Add to Home Screen**. It opens full screen like an app and works offline. A native iOS app is also included; see [Building the native apps](#building-the-native-apps). |
| **Android** | Download [`rsvp-reader.apk`](https://github.com/rforouzanfar/rsvp-reader/releases/latest/download/rsvp-reader.apk) on your phone and open it. Android will ask you to allow installs from your browser the first time. Or open the web link in Chrome and choose **Install app**. |

Each browser or app keeps its own library. Reading positions can be kept in step; see [Syncing between devices](#syncing-between-devices).

## Features

- **PDF import**: drag and drop or pick one or more PDFs. Text is extracted locally with [pdf.js](https://mozilla.github.io/pdf.js/).
- **Clean text**: page numbers and running headers/footers are removed, words hyphenated across lines (and pages) are rejoined, ligatures are expanded, and paragraphs are detected.
- **Pivot-aligned display**: each word is positioned so its recognition point lines up with the guide marks.
- **Adjustable speed**: 100–1200 words per minute.
- **Smart pauses**: optional extra time at commas, sentence ends, paragraph breaks, long words and numbers.
- **Ease-in**: the first few words after pressing play are a little slower.
- **1–3 words per flash**: multi-word frames never cross a sentence boundary.
- **Context view**: when you pause, the surrounding text appears with the current word highlighted. Tap or click any word to continue from there.
- **Navigation**: step by word or by sentence, scrub with the progress bar, or jump to a page.
- **Library**: documents and your position in each are saved on the device, so you can close the app and pick up where you left off.
- **Optional sync**: pick up where you left off on another device.
- **Made for phones too**: tap the word to play or pause, the screen stays awake while you read, and the layout respects the notch and home indicator.
- **Focus mode**: controls fade while you read. Light and dark themes, and a choice of fonts and text sizes.

## Syncing between devices

Sync is off until you connect it. It stores reading positions in a secret gist in your own GitHub account.

1. On the first device, open **Sync reading progress** in the library, follow the link to create a GitHub token (it is pre-filled with only the *Gists* permission), and paste the token in.
2. Press **Copy setup code**, and paste that code into the same box on each other device.
3. Add the same PDFs on each device. PDFs themselves don't sync; a file is recognized by its contents, so its name doesn't matter.

Progress syncs when you pause, about once a minute while playing, and when you return to the app. The most recent reading position wins. If another device has moved on in the document you have open, you're asked before anything jumps.

**What is stored:** for each PDF, a SHA-256 fingerprint of the file, a word position, the word count and a time. Titles, file names and text are never sent. Secret gists are unlisted but not encrypted: anyone who has the link can read these numbers, and someone who has the same PDF could recognize its fingerprint.

**The token:** the setup code contains it, so treat the code like a password. Each device keeps the token in the app's local storage, where other sites on the same `github.io` address could read it. It can read and change all your gists, but not your repositories. When it expires, paste a new one on each device. To stop a lost device, revoke the token on GitHub.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| <kbd>Space</kbd> or <kbd>K</kbd> | Play / pause |
| <kbd>←</kbd> / <kbd>→</kbd> | Previous / next word |
| <kbd>Shift</kbd> + <kbd>←</kbd> / <kbd>→</kbd> | Previous / next sentence |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Speed up / slow down by 25 wpm |
| <kbd>Home</kbd> | Back to the beginning |
| <kbd>Esc</kbd> | Back to the library |

## Development

Requires Node.js 20.16 or newer.

```bash
npm install
npm run dev
```

Then open the URL Vite prints (usually http://localhost:5173).

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server with hot reload |
| `npm run build` | Type-check and build the static site into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Run the test suite once |
| `npm run typecheck` | Type-check without building |
| `npm run android` | Build, sync, and open the Android project in Android Studio |
| `npm run ios` | Build, sync, and open the iOS project in Xcode |
| `npm run cap:sync` | Build and copy the web app into both native projects |
| `npm run icons` | Regenerate all icons and splash screens (needs `rsvg-convert`) |

### Deployment

GitHub Actions does the publishing:

- **`pages.yml`**: every push to `main` runs the tests, builds, and deploys to GitHub Pages.
- **`mobile.yml`**: every push builds an unsigned Android APK and compiles the iOS app for the simulator. Pushing a version tag also signs the APK and attaches it to a GitHub Release:

  ```bash
  npm version minor      # bumps package.json (the Android version follows it) and tags vX.Y.Z
  git push --follow-tags
  ```

  The iOS version is `MARKETING_VERSION` in `ios/App/App.xcodeproj` (or set it in Xcode under *General → Identity*).

### Building the native apps

The iOS and Android apps are [Capacitor](https://capacitorjs.com/) shells around the same web build, so all reader logic is shared.

**Android**: needs [Android Studio](https://developer.android.com/studio) (which includes the SDK) and JDK 21. Run `npm run android`, then press Run with a phone connected or an emulator selected. To build the APK from the command line: `npm run cap:sync && cd android && ./gradlew assembleDebug`.

Released APKs are signed with a private key that is not in this repository. The release job reads it from two repository secrets, `ANDROID_KEYSTORE_BASE64` (a PKCS12 keystore with the alias `rsvp-reader`) and `ANDROID_KEYSTORE_PASSWORD`. Keep an offline backup: without the key, new versions can't install over old ones.

> **Upgrading from v0.1.0:** that version was signed with a debug key that was published in this repository, so it should not be trusted. Uninstall it before installing a newer version. This removes the library stored in the Android app.

**iOS**: needs a Mac with [Xcode](https://apps.apple.com/app/xcode/id497799835) 16 or newer. Run `npm run ios`, select your iPhone or a simulator, and press Run. To install on your own iPhone, sign in with your Apple ID under *Signing & Capabilities* and pick your team. A free Apple ID works, but the app has to be reinstalled every 7 days. TestFlight and the App Store require the [Apple Developer Program](https://developer.apple.com/programs/). Dependencies come through Swift Package Manager, so CocoaPods isn't needed.

## How it works

```
PDF ──pdf.js──▶ text items ──extract.ts──▶ lines & paragraphs ──text.ts──▶ tokens ──player.ts──▶ one frame at a time
                                            (gap analysis)        (cleanup,          (timing.ts decides
                                                                    flags)             how long each shows)
```

| File | Responsibility |
| --- | --- |
| `src/pdf.ts` | Loads a PDF with pdf.js in a web worker (lazy-loaded on first import). |
| `src/extract.ts` | Groups text items into lines and detects paragraph breaks from vertical spacing. |
| `src/furniture.ts` | Finds page numbers and running headers/footers by their position on the page. |
| `src/text.ts` | Repairs hyphenation and tokenizes words with sentence, clause and paragraph flags. |
| `src/timing.ts` | Finds the pivot letter and computes how long each frame stays on screen. |
| `src/player.ts` | The RSVP engine: play, pause, seek, chunking and sentence navigation. No DOM code. |
| `src/storage.ts` | IndexedDB library of documents and reading positions. |
| `src/settings.ts` | User preferences, kept in `localStorage`. |
| `src/progress.ts` | Progress records and how they merge. |
| `src/sync.ts` | Sync engine: each device writes its own file and reads everyone's. |
| `src/gist.ts` | GitHub Gist client. |
| `src/hash.ts` | SHA-256 fingerprints that identify a PDF. |
| `src/platform.ts` | Native and installed-app glue: keep the screen awake, Android back button, offline service worker. |
| `src/service-worker.js` | Caches the app for offline use (the build fills in the file list). |
| `src/main.ts` | UI wiring: views, rendering, keyboard shortcuts and drag-and-drop. |
| `android/`, `ios/` | Native projects generated by Capacitor. |

The pivot letter uses the common RSVP rule of thumb: the 1st letter for 1-letter words, the 2nd for 2–5 letters, the 3rd for 6–9, the 4th for 10–13, and the 5th for longer words.

Supported platforms: iOS 15+, Android 6+ with an up-to-date Android System WebView, and current desktop browsers.

## Limitations

- **Scanned PDFs** contain images, not text. Run them through OCR first (for example, macOS Preview's or Adobe Acrobat's text recognition).
- **Complex layouts** such as multi-column papers, tables, sidebars and footnotes are read in the order the PDF stores them, which isn't always the visual order.
- **Password-protected PDFs** aren't supported yet.
- Languages written without spaces between words (for example Chinese or Japanese) aren't split into words.

## Tests

The text pipeline, timing, player and sync have unit tests; sync is tested with several simulated devices sharing a simulated GitHub. `tests/extract.test.ts` also generates a real PDF with [pdf-lib](https://pdf-lib.js.org/) and runs it through pdf.js to check header removal, page-number removal, hyphenation repair and paragraph detection from start to finish.
