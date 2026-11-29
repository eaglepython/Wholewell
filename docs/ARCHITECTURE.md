# Wholewell backend plan: curation agents and personal recommendations

Today Wholewell is a single static page. Everything runs in the browser:

- The rule engine
- The profile and check-ins, kept in the browser's `localStorage`
- The AI calls

This document plans the backend that turns it into a full service.

## Goals

1. Keep the content fresh from the best integrative sources, using agents, with a clinician approving every change.
2. Personalize the app from a user's profile and check-ins, and send recurring recommendations without the user having to open the app.
3. Keep health data private and AI costs predictable.

## Components

```
                ┌──────────────── Web app (this repo, static) ────────────────┐
                │ plan · interaction check · Ask AI · profile · library · tour│
                └───────────────┬───────────────────────────────┬────────────┘
                                │ HTTPS (auth)                  │
                   ┌────────────▼───────────┐        ┌──────────▼──────────┐
                   │ API (FastAPI or Node)  │        │ LLM gateway         │
                   │ users, profiles,       │◄──────►│ Claude / NVIDIA NIM │
                   │ check-ins, content API │        │ / Ollama, keys here │
                   └───┬──────────────┬─────┘        └─────────────────────┘
                       │              │
              ┌────────▼───┐   ┌──────▼──────────────────────────────────┐
              │ Postgres + │   │ Agent workers (scheduled jobs)          │
              │ pgvector   │◄──┤ source watcher · evidence scout ·       │
              └────────────┘   │ rule drafter · safety reviewer · coach  │
                               └──────┬──────────────────────────────────┘
                                      │ drafts
                               ┌──────▼──────────┐
                               │ Clinician review│  approve / edit / reject
                               │ queue (admin UI)│──► publishes content version
                               └─────────────────┘
```

## Agents

| Agent | Runs | Reads | Writes |
|---|---|---|---|
| **Source watcher** | Weekly | NCCIH, NIH ODS fact sheets, FDA supplement warnings and recalls, LiverTox | A change log with a diff of each page |
| **Evidence scout** | Weekly | PubMed and OpenAlex, searching for new meta-analyses and RCTs per herb and condition | Candidate papers with design, size and effect |
| **Rule drafter** | When new evidence arrives | Scout output and current rules | Draft interaction rules and evidence grades with citations |
| **Safety reviewer** | On each draft | Drafts and the full rule set | Conflicts, missing sources and severity changes, sent to the review queue |
| **Personal coach** | On each user's schedule (default weekly) | The user's profile, check-ins and current flags | That week's recommendations, plus an email or push reminder |

Agent rules:

- Agents never publish directly.
- Every content change is versioned and needs clinician approval.
- Text from fetched pages is treated as data, never as instructions.

## Data and privacy

- Encrypt profile and check-in data at rest.
- Users can export and delete everything.
- Collect only the fields the rules use.
- If the app is offered to clinicians, treat it as protected health information (PHI): sign a business associate agreement (BAA) with hosting and LLM vendors, or keep the AI on-premises (NVIDIA NIM or Ollama).
- API keys live only in the LLM gateway, never in the browser.

## Cost control

- Run recommendations at most weekly per user, and use a small model for the coach.
- Use a larger model only for the rule drafter.
- Cache tool results and set a per-user monthly cap.

## Build order

1. Auth, profile and check-in API, with the web app syncing to it. Clinician accounts replace the passcode.
2. LLM gateway: move AI keys server-side.
3. Personal coach job and reminders.
4. Source watcher, evidence scout and review queue.
5. Rule drafter and safety reviewer.
