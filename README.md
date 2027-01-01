# VisitPrep

**[Try it: visit-prep-mu.vercel.app](https://visit-prep-mu.vercel.app)**

An AI agent that prepares a doctor's visit. It reads the patient's record, including phone notes and letters, and writes a brief. Every statement links to its source, and nothing is saved until a person approves it.

All patients are made up. VisitPrep is a demo, not a medical product. Never enter details of a real patient.

![The brief on the right says that ibuprofen does not go together with the blood thinner apixaban. A line leads to the sentence in a letter that mentions the ibuprofen.](web/public/preview.jpg)

- `web/`: website (Angular)
- `api/`: agent, medical rules and API (Express, TypeScript, MongoDB)
- `docs/patients.md`: the six patients and the problems hidden in their records

## How it works

The AI reads and writes. Plain code decides what must not be missed, and a person decides what gets saved.

1. **Read.** The agent reads the record. Facts that only free text mentions, such as a pregnancy in a phone note, go to the rules. A keyword search catches what the AI misses.
2. **Check.** 19 medical rules look for risks and overdue checks and suggest what to ask. No brief is finished without them, and each one links to its guideline.
3. **Write.** The agent writes the brief and names the record lines behind every statement.
4. **Prove.** Code compares every statement with its sources: dates, numbers and medicines have to match. What does not match goes back to the agent once, then it is left out. Every new letter or call gets a line, even if the agent forgets it.
5. **Approve.** A person approves, edits or removes every line. Safety lines cannot be approved all at once.

Letters come from outside, so the agent treats their text as information and never as an instruction. One of the six records contains a letter that tries to give the agent orders. The agent ignores them, and a rule warns the reader.

### What it does not do

- The check compares numbers, dates and medicines. It cannot tell whether other words are right, for example "has a fracture". That is why a person approves every line.
- The rules cover what these six patients need. They are far from complete.
- The limits for falling hemoglobin are our own, because no guideline names a number.

The records are [FHIR R4](https://hl7.org/fhir/R4/) bundles, the format that medical software uses to exchange data.

## Run it on your computer

You need Node.js 22 to 26. MongoDB is optional: without it, approved lines are kept in memory.

1. Start the API.

   ```bash
   cd api
   npm install
   npm run dev
   ```

2. Start the website in a second terminal.

   ```bash
   cd web
   npm install
   npm start
   ```

3. Open http://localhost:4300 and choose a patient. "Open the brief" shows one that the agent prepared earlier.

To let the agent prepare visits, it needs an AI model. It runs on the free daily amount of [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/):

1. In the Cloudflare dashboard open **Workers AI** and choose **Use REST API**.
2. Choose **Create a Workers AI API Token** and copy the token. Copy the **Account ID** from the same page.
3. Copy `api/.env.example` to `api/.env` and add both.

## Put it online

On Vercel, `vercel.json` runs both parts as one project: `/api` goes to the API, everything else to the website. It also sends the security headers. If the page has to reach a new address, add it to the `Content-Security-Policy` there. The project needs `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and `MONGODB_URI` as environment variables. Pushing to `main` deploys it.

## Limits

- Each visitor can prepare five visits a day.
- One preparation usually takes 5 to 15 seconds and about 55 of the 10,000 free units a day. If the AI model is slow, a second one gets the same question, and the faster answer counts. All visitors together can use 2,000 (`AI_UNITS_PER_DAY`). After that, the website shows the briefs prepared earlier.
- Approved lines belong to one browser and are deleted after 24 hours.

## Tests

- `npm test` in `api/` checks the records, the rules, the agent and the API without calling an AI.
- `npm test` in `web/` checks how lines are reviewed and saved.
- `npm run evals -- --all` in `api/` lets the real AI prepare all six visits and grades the result. This uses about 3 % of the free daily amount. With `--save`, runs without a mistake become the examples on the website.

On December 27, 2026 the agent (GLM 4.7 Flash) prepared all six visits without a mistake: every hidden problem found, none invented.

To work without any AI, start the stand-in with `npx tsx scripts/stand-in.ts` and the API with `AI_API_URL=http://localhost:8788/v1 AI_MODEL=stand-in npm run dev`.
