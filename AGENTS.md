# AGENTS.md — AI Coding Agent Guidelines & Repository Invariants (Quozen)

This document defines operational guidelines, architectural constraints, and non-negotiable invariants for AI coding agents working on **Quozen**.

---

## Critical Repository Invariants (Do Not Break)

1. **Security-First Priority & Zero-Vulnerability Policy (NON-NEGOTIABLE)**:
   - Run `npm audit --audit-level=high` before committing, pushing, or declaring a task complete. If optional maintainer SDLC tooling (`gitleaks`, `semgrep`, or `verify-gates.sh`) is installed, run it as well.
   - Never hardcode API keys, tokens, or secrets; never stage `.env` or `.env.test` (use `.env.example` with placeholders only).
   - Never probe local network ports (e.g., Ollama `localhost:11434`) unless explicitly enabled by user settings.

2. **Strict Isomorphic Isolation of `@quozen/core`**:
   - `packages/core` MUST remain 100% isomorphic TypeScript runnable in Node.js, Workers, and browsers—never import DOM APIs (`window`, `document`, `localStorage`), React, or Vite.
   - Keep `packages/ai-services` decoupled from `packages/core` so offline deterministic parsing runs with zero external GenAI dependencies.

3. **Human-in-the-Loop AI Confirmation & Local-First UX**:
   - Neither symbolic AI nor GenAI may auto-commit directly to the ledger; always populate the interactive draft confirmation dialog before writing.
   - Preserve zero success toasts for instant local RxDB writes, UI blocking for remote cloud operations (`>300ms`), and passive sync diagnostics.

4. **Test-Driven Development (`Red -> Green -> Refactor`)**:
   - Write failing unit/integration tests *before* modifying production logic.
   - Never delete, skip (`.skip`), or weaken assertions in existing tests to force a passing suite.

5. **GitFlow Branching & Protected `main` Policy**:
   - `main` is a protected branch. Direct commits or pushes to `main` are forbidden.
   - Implement all changes on dedicated branches (`feature/<name>`, `fix/<name>`, `refactor/<name>`, `chore/<name>`) and open a Pull Request.
   - **Staging Pointer Invariant:** `staging` is an ephemeral Vercel `preview.*` pointer—push PR commits for UAT via `git push --force-with-lease origin HEAD:refs/heads/staging` (never commit directly to or open PRs against `staging`), and let `.github/workflows/sync-staging.yml` unconditionally reset `origin/staging` to `origin/main` on every merge to `main`.

6. **No Ephemeral Plans or Generated Data in Git**:
   - Do not commit `implementation_plan.md`, `.DS_Store`, `changes.patch`, or `.sqlite`/`.sqlite3`/`.ndjson`/`.db` artifacts.
   - Official documentation belongs in `docs/`, Architectural Decision Records in `docs/adr/`, and optional Tier A living specs in `openspec/` (if used).

7. **Zero Workstation Path / PII Leakage (NON-NEGOTIABLE)**:
   - Tracked files MUST NEVER contain absolute local workstation paths (OS user home directories or `file:///` URIs) or personal PII.

8. **Accessibility & Localization (WCAG 2.2 + `en`/`es`)**:
   - Maintain WCAG 2.2 compliance (`44x44px` touch targets, `aria-live="polite"` sync status announcements, keyboard `:focus-visible`).
   - Keep English (`en`) and Spanish (`es`) locale dictionaries 100% synchronized.

---

## Verification Command Registry

```bash
# Standard baseline verification (required for all contributors)
npm run check
npm run test:all:non-interactive
npm run build
npm audit --audit-level=high

# Optional maintainer SDLC quality gates (if qozara/agent-harness is installed)
# ~/.config/agent-harness/core/scripts/verify-gates.sh "$(pwd)"
```

---

## Key File Map

| System Component | File Path |
| :--- | :--- |
| Core Isomorphic SDK (`@quozen/core`) | `packages/core/` |
| GenAI Escalation Adapter (`@quozen/ai-services`) | `packages/ai-services/` |
| React PWA Web Application | `apps/webapp/` |
| Serverless OpenAPI REST API | `apps/api/` |
| Interactive Terminal CLI | `apps/cli/` |
| Architecture Decision Records | `docs/adr/` |
| Package Manifest & Scripts | `package.json` |
