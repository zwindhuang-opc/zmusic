# Trae — CentralizedHub default rules
# (one copy per project; shared template lives at centralizedhub/ide-shared)

Rules:
  - Prefer editing existing files. Create files only when necessary.
  - Shared tooling goes into @centralizedhub/* packages under centralizedhub.
  - Don't hardcode ports 3000-8000; use @centralizedhub/port-manager.
  - All i18n text must translate consistently (no mixed EN/ZH).
  - Screenshots go under project-local screenshots/<version>/ subfolders.
  - Do NOT commit IDE caches: .trae/cache, .vscode/Cache, .idea/workspace.xml
  - Use Trae Solo / Trae workflow. Cursor/VSCode/CodeBuddy defaults are kept minimal.
  - UX first: user convenience is the top priority for every UI decision.
  - Every text a user submits (prompt/lyrics/commands) MUST be saved to input
    history at submit time — even when generation fails or credits are
    insufficient (useInputHistory hook + localStorage).
  - Keep global keyboard shortcuts enabled and documented (see
    hooks/useKeyboardShortcuts.js): Ctrl+Enter generate, Ctrl+K focus input,
    Alt+↑/↓ browse input history, Ctrl+P recent inputs, Ctrl+H history
    panel, Ctrl+Z/Y recall input, Esc close overlays. Show a hint bar in UI.
  - Never surface raw stack traces/tracebacks to end users — map known errors
    to friendly messages (see friendlyTtsError in freemusic.controller.js).
