# RSVP Reader

Speed-read PDFs one word at a time using **Rapid Serial Visual Presentation (RSVP)**.

Drop in a PDF and the app flashes its text word by word in a fixed spot on the screen. Your eyes stop jumping across lines, so you can read faster than you normally would. One letter of each word (the *optimal recognition point*) is highlighted and always sits on the same center line, so your eye never has to search for where the next word starts.

Everything runs in your browser. PDFs are never uploaded anywhere.

## Features

- **PDF import**: drag and drop or pick one or more PDFs. Text is extracted locally with [pdf.js](https://mozilla.github.io/pdf.js/).
- **Clean text**: page numbers and running headers/footers are removed, words hyphenated across lines (and pages) are rejoined, ligatures are expanded, and paragraphs are detected.
- **Pivot-aligned display**: each word is positioned so its recognition point lines up with the guide marks.
- **Adjustable speed**: 100–1200 words per minute.
- **Smart pauses**: optional extra time at commas, sentence ends, paragraph breaks, long words and numbers.
- **Ease-in**: the first few words after pressing play are a little slower.
- **1–3 words per flash**: multi-word frames never cross a sentence boundary.
- **Context view**: when you pause, the surrounding text appears with the current word highlighted. Click any word to continue from there.
- **Navigation**: step by word or by sentence, scrub with the progress bar, or jump to a page.
- **Library**: documents and your position in each are saved in the browser (IndexedDB), so you can close the tab and pick up where you left off.
- **Focus mode**: controls fade while you read. Light and dark themes, and a choice of fonts and text sizes.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| <kbd>Space</kbd> or <kbd>K</kbd> | Play / pause |
| <kbd>←</kbd> / <kbd>→</kbd> | Previous / next word |
| <kbd>Shift</kbd> + <kbd>←</kbd> / <kbd>→</kbd> | Previous / next sentence |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Speed up / slow down by 25 wpm |
| <kbd>Home</kbd> | Back to the beginning |
| <kbd>Esc</kbd> | Back to the library |

## Getting started

Requires Node.js 20.16 or newer.

```bash
npm install
npm run dev
```

Then open the URL Vite prints (usually http://localhost:5173).

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server with hot reload |
| `npm run build` | Type-check and build a static site into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Run the test suite once |
| `npm run test:watch` | Run tests in watch mode |
| `npm run typecheck` | Type-check without building |

The build is a fully static site with relative asset paths, so `dist/` can be hosted anywhere (GitHub Pages, Netlify, an S3 bucket, or opened from a local web server).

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
| `src/text.ts` | Strips page furniture, repairs hyphenation, and tokenizes words with sentence, clause and paragraph flags. |
| `src/timing.ts` | Finds the pivot letter and computes how long each frame stays on screen. |
| `src/player.ts` | The RSVP engine: play, pause, seek, chunking and sentence navigation. No DOM code. |
| `src/storage.ts` | IndexedDB library of documents and reading positions. |
| `src/settings.ts` | User preferences, kept in `localStorage`. |
| `src/main.ts` | UI wiring: views, rendering, keyboard shortcuts and drag-and-drop. |

The pivot letter uses the common RSVP rule of thumb: the 1st letter for 1-letter words, the 2nd for 2–5 letters, the 3rd for 6–9, the 4th for 10–13, and the 5th for longer words.

## Limitations

- **Scanned PDFs** contain images, not text. Run them through OCR first (for example, macOS Preview's or Adobe Acrobat's text recognition).
- **Complex layouts** such as multi-column papers, tables, sidebars and footnotes are read in the order the PDF stores them, which isn't always the visual order.
- **Password-protected PDFs** aren't supported yet.
- Languages written without spaces between words (for example Chinese or Japanese) aren't split into words.

## Tests

The text pipeline, timing and player have unit tests. `tests/extract.test.ts` also generates a real PDF with [pdf-lib](https://pdf-lib.js.org/) and runs it through pdf.js to check header removal, page-number removal, hyphenation repair and paragraph detection from start to finish.
