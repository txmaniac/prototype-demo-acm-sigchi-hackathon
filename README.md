# Prawns Koliwada

A Next.js implementation of the Prawns Koliwada conversational interface with responsive drawers, chat history, file attachment, voice input, summary nodes, safe rich Markdown responses, and a backend-controllable three-stage composer halo.

The current progressive-prompting iteration focuses on Level 1. A user's initial prompt opens a prompt-specific context map whose active branches are assembled and highlighted in a live preview before inference.

## Local development

```sh
npm install
npm run dev
```

Then open `http://localhost:3000`.

## Production

```sh
npm run build
npm start
```

The project follows Vercel's standard Next.js layout and requires no custom build configuration when imported into Vercel.
