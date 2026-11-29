# Wholewell

Wholewell is a single-page web app for integrative health. It turns a short case description into lifestyle and complementary options for common conditions, and it checks herbs and supplements against the person's medicines.

> **Preview, not for clinical use.** Wholewell gives general information from public sources. It can miss interactions and does not know anyone's full health picture. It is not medical advice, a diagnosis or a treatment plan.

## What it does

- **Two modes.**
  - **For me** (the default): plain language, safety labels, an urgent-symptom banner, a supplement safety checklist and questions to bring to a doctor.
  - **For clinicians**: dosing, evidence grades and guideline detail. This mode is locked behind a passcode (see below).
- **Interaction checker.** Covers about 100 medicines (brand and generic names), 30 herbs and supplements, and about 50 interaction rules. Each rule has a severity, a mechanism, an action and a source.
- **Conditions.** Insomnia, generalized anxiety, high blood pressure, type 2 diabetes and IBS.
- **Ask AI tab.** Answers questions about the current case using the page's own interaction rules and cited guidance (see "AI setup").
- **Guided tour and mode descriptions.** A short tour runs on the first visit, with different steps for personal and clinician mode. A description card explains each mode. Replay it any time from **Guide**.
- **Profile and personalized safety.** Age, pregnancy, breastfeeding, kidney or liver disease, upcoming surgery and bleeding risk add personal flags (sources: NCCIH, NIH ODS, LiverTox, ASA). Goals feed the plan, and a wellness snapshot scores sleep, movement, food and stress.
- **Weekly check-ins and AI recommendations.** Users log sleep, stress, energy, gut comfort, blood pressure and glucose, and see trends. The AI writes that week's recommendations from the profile, the trends and the safety checks. It runs on request, or weekly on open if the user turns that on.
- **Learn and self-check.** Validated GAD-2 and PHQ-2 screeners plus a quick sleep check, 2-minute lessons with quizzes, badges, a weekly check-in streak and n-of-1 experiments that compare before and during.
- **Community (preview).** Topic circles and structured experience posts. Every herb mentioned gets an evidence label and a safe-to-try badge, checked against the reader's own medicines and profile. Posts are pre-moderated for crisis words, cure claims, doses and selling. Sample posts are shown until accounts launch, and the user's own posts stay on the device. The backend model is in [docs/COMMUNITY.md](docs/COMMUNITY.md).
- **Trusted resources.** A curated library (NCCIH, NIH ODS, MSK About Herbs, Cochrane, LiverTox, FDA, PubMed and more). It also has a live research feed when a research connector is available.
- **Responsive.** Works on phones from 360 px wide and on desktops, in light and dark mode.

## Run it

It is one HTML file with no build step.

```bash
# any static server works; crypto features need http://localhost or https
python3 -m http.server 8000
# then open http://localhost:8000
```

### Publish on GitHub Pages

1. Go to **Settings → Pages**.
2. Choose **Deploy from a branch**, select `main` and `/ (root)`.
3. The site appears at `https://<user>.github.io/wholewell/`.

## AI setup

Open the **Ask AI** tab and expand **AI settings**. There are three providers.

| Provider | When to use | Notes |
|---|---|---|
| Built-in assistant | When the page runs inside a host app that provides an assistant | Nothing to configure. The assistant can call the page's tools (case, interactions, guidance, paper search). |
| Ollama (local) | Private, free, runs on your own computer | Install [Ollama](https://ollama.com), run `ollama pull llama3.1`, and allow the site's origin, for example `OLLAMA_ORIGINS="https://<user>.github.io" ollama serve`. Server URL: `http://localhost:11434/v1`. |
| OpenAI-compatible | Any `/v1/chat/completions` server (NVIDIA NIM, vLLM, LM Studio, hosted APIs) | An API key typed here stays in this browser's storage. Do not use a paid key on a public site; put a small backend proxy in front instead. |

With Ollama or an OpenAI-compatible server, the page computes the interaction and guidance results first and puts them in the system prompt, so smaller local models still answer from the checked rules.

## Privacy

In this static version, the profile, check-ins and recommendations are stored only in the browser (`localStorage`). Nothing is uploaded, except the text sent to whichever AI provider the user picks. **Clear all data** in the profile tab removes it.

## Clinician passcode

Clinician mode asks for a passcode once per browser session. Only the SHA-256 hash of the passcode is in the page (`CLIN_HASH` in `index.html`).

To change it:

```bash
printf %s 'your-new-passcode' | sha256sum
```

Paste the hash into `CLIN_HASH`.

This is a soft gate for a static page, not real access control. Anyone can read the page source, and a short passcode can be guessed from its hash. For real clinician accounts, add sign-in on a server.

## Sources and licensing

- **Rules and guidance come from public sources:** NCCIH, NIH Office of Dietary Supplements, FDA, ACP and AASM, NICE CG113, ACC/AHA 2017, ADA Standards of Care 2025 and ACG 2021.
- **Some wellness and safety notes are paraphrased** from published integrative medicine and nutrition books, cited by chapter.
- **No textbook text is reproduced.** Before a public launch, confirm you have the rights to every book-derived source you rely on.
- **Evidence grades (A/B/C/I) are a draft.** They need review by a licensed clinician.

## Before a real launch

- [ ] Clinician review of the rules and of a set of test cases
- [ ] Terms of use and privacy pages
- [ ] A regulatory check: in the US, FDA clinical decision support guidance; in the EU, MDR software rules
- [ ] A backend for AI keys and for clinician sign-in
- [ ] An accessibility pass (screen reader, keyboard, contrast)
- [ ] Licensing review of book-derived content

## Roadmap

- More conditions and supplements
- Saving and sharing cases
- More languages
- Free-text parsing with the AI for messy case notes
- Backend with curation agents, accounts and scheduled recommendations: see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
