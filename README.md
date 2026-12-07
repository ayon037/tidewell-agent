# Tidewell support agent

A chat assistant for Tidewell Appliance Repair plus a staff page for the office.
Next.js 15, React 19, TypeScript. The model is Gemini `gemini-3.5-flash-lite`, behind one small adapter file.

- **Customer chat** (`/`): answers from the client's documents, checks order status, books visits, hands over to the office.
- **Staff page** (`/staff`, password protected): every chat with its full transcript, every handover with a reason and summary, every booking. Refreshes every 10 seconds.

## Run it on a new machine

Needs Node 20 or newer.

```bash
nvm use                        # if you use nvm; picks Node 20 from .nvmrc
npm install
cp .env.example .env.local     # then edit: add GEMINI_API_KEY and a STAFF_PASSWORD
npm run dev                    # http://localhost:3000   (staff page: /staff, any username)
```

Get a Gemini key at https://aistudio.google.com/apikey. A free key works for trying it out, but the free tier has
daily request limits. For a deployed app, turn on billing, or customers will see "technical problem" once the limit is hit.

## Tests and evals

```bash
npm test          # 37 fast tests, no API key, no network: data cleaning, rules, tools, agent loop
npm run eval      # 20 test conversations against the real model; prints the pass rate
```

`npm run eval -- --only gas-smell,vellmar` runs a subset. If your free tier rate-limits you, add `EVAL_DELAY_MS=6000`.
Results are saved to `evals/results/latest.json`. Cases live in `evals/cases.ts` and are written to be read by a non-developer.

## How it fits together

```
src/lib/policy.ts      business rules from the documents (zones, holidays, roster, windows)
src/lib/orders.ts      reads orders.csv and cleans it (dates, statuses, duplicates, amounts)
src/lib/docs.ts        which documents the agent may read, and removal of hidden text
src/lib/tools.ts       the four tools. Identity checks, service area, capacity are enforced HERE
src/lib/scheduling.ts  open slots and technician assignment
src/lib/prompt.ts      system prompt (rules + documents + live session state)
src/lib/agent.ts       the model/tool loop for one customer message
src/lib/safety.ts      safety advice that is added even if the model leaves it out
src/lib/llm/           provider adapter (Gemini)
src/lib/store.ts       chats, handovers, bookings (JSON file)
src/app/               chat page, staff page, API routes, basic-auth middleware
data/                  the client's data pack, unchanged
```

The model chooses which tool to call. The tool code decides whether it is allowed, so a clever customer message
cannot talk the agent past an identity check, a closed day or a service-area rule.

## Deploy

State is a JSON file in `DATA_DIR`, so the host needs a **persistent disk**. Serverless hosts that wipe the disk
(for example Vercel) will lose chats between requests. Use a host with a disk or a container:

```bash
docker build -t tidewell-agent .
docker run -p 3000:3000 -e GEMINI_API_KEY=... -e STAFF_PASSWORD=... -e DATA_DIR=/data -v tidewell-data:/data tidewell-agent
```

On Render, Railway or Fly: deploy this repo with the Dockerfile, mount a volume at `/data`, set the three env vars above.

## Environment variables

| Name | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Model access (required) |
| `GEMINI_MODEL` | Default `gemini-3.5-flash-lite` |
| `STAFF_PASSWORD` | Password for `/staff` (HTTP basic auth, any username). Staff page refuses everyone if unset |
| `DATA_DIR` | Where `store.json` lives. Default `.data` |
