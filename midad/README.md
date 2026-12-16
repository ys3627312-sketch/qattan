# مِداد — ارفع مادتك واسمع شرحها

A single-page study app: upload a PDF, it is split into lessons in the browser, and any lesson can be explained (Gemini) and read aloud sentence by sentence with the spoken sentence highlighted.

- Static files only. No server, no database, no build step.
- PDF text extraction runs in the browser with pdf.js (CDN). The file is never uploaded anywhere.
- The Gemini API key is typed in the app settings and kept in that browser's localStorage. It is not in this code and is sent only to Google.
- Speech uses the browser's built-in SpeechSynthesis, so it is free and needs no key.
- With no key the app still extracts, splits, searches and reads aloud; only the written explanation needs the key.

Files: `index.html`, `styles.css`, `app.js`.
