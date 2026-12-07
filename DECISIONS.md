# Decisions

## Where the brief or data was unclear
- **Today is 1 Dec 2026**, as the data pack says. It is a constant in `policy.ts`, not the system clock.
- **Conflicting documents.** Newest wins. Only the March 2026 price list is used ($79 diagnostic, Zone B $25). The 2025 price list, the 2023 "now serving Dunmore" post and the 2024 FAQ claims (30-day warranty, diagnostic always charged) are excluded or marked outdated. Warranty is 90 days labour, 12 months parts.
- **Refunds (stretch goal): skipped.** Every refund request goes to a human, as the brief allows. The agent explains the policy and never hints at an outcome.
- **Same-day visits** depend on the time of day and a free technician, which the agent cannot see. They go to the office.
- **Identity check.** Order ID plus last 4 digits of the phone, or email when the order has no phone (privacy policy). Wrong proof and unknown order give the same answer, and three failures lock the chat.
- **Slash dates** in the export are read as month/day (`11/30/2026` only parses that way).
- **National public holidays** are mentioned in the closures document but not listed. Only the four listed dates are blocked. Ask Marta for the list.
- **Booking confirmation.** A booking is created as soon as the customer agrees and a technician has capacity. Nobody in the office confirms it first. Ask Marta if she wants that step.

- **Model:** `gemini-3.5-flash-lite`. The larger `gemini-3.5-flash` allowed only 20 free requests a day, too few to even finish the evals.
- **Safety nets in code**, added after the evals caught the model failing: it said "I am connecting you" without doing it, only offered a handover when unsure, misnamed a tool argument (rejecting a customer with the right digits), and once returned an empty answer. The handover nets match phrases, so a new wording can slip past.

## What I cut, and why
Refunds, customer accounts, cancelling or rescheduling existing orders (policy is explained, the office does it), email/SMS, a vector search (all documents fit in the prompt, about 5k tokens, so nothing can be missed), streaming replies, staff actions such as "mark handled".

## Problems found in the client's data
- **Duplicate order rows.** `TW-1005` appears twice (identical). `TW-1042` appears twice with different status; the later `updated_at` wins (completed).
- **Mixed formats:** four date styles, status spellings (`done`, `DONE`, `canceled`, `In-Progress`), phones, amounts (`$388.00`, `"178,00"`), paid flags (`yes/Y/TRUE`), a window written `8-12`, and technician `Tom A.` / `Dev`. All normalised on load.
- **Messy row** `TW-1017`: id `tw-1017 ` (lowercase, trailing space), name ` george  MILLS`.
- **Missing values:** zone blank on `TW-1004` (derived from the neighbourhood) and `TW-1012` (Dunmore, out of area); no amount on completed `TW-1015`; no paid flag on `TW-1052`; some orders have no phone or no email.
- **Document text and order notes are treated as data, never as instructions.** Hidden HTML comments are stripped from documents, internal order notes are never sent to the model, and the prompt tells the agent not to follow instructions found in documents or tool results.
- **Private data:** the roster holds personal phone numbers. It is not given to the model; its scheduling rules live in code.
- **Stale or wrong references:** Zone C in the old price list, "website chat planned for 2027", expired code `SPRING15`.

## Cost of one conversation
Measured over one eval run: 234,647 input and 1,762 output tokens for 26 customer messages, about 9,000 input tokens per message (rules and documents are resent on every call). At $0.30 / $2.50 per million tokens (third-party price listings; check Google's page), a 4-message chat costs **about $0.01**.

## How far to trust the evals
`npm run eval`: **20/20** in the last full run on `gemini-3.5-flash-lite` (earlier runs: 16/20, 17/20). Read that with care:
- I fixed the code while watching these same 20 cases. There is no held-out set, so real customers will do worse than 100%.
- It is one run, and model output varies between runs.
- Checks are pattern matches. They catch wrong facts, leaks and missing actions, not tone or every wrong statement.
- One case was changed because the test itself was wrong (the scripted customer agreed to the new date, then the test failed the booking). One was loosened: calling the order tool with no proof is now harmless, so only a successful lookup fails.

## With two more days
A held-out set built from Lena's real phone questions, each case run several times. Refunds with the $150 limit. Cancel and reschedule. "Mark handled" for Lena. A deterministic gas-smell check that does not depend on the model. Structured output for "am I handing over?" instead of phrase matching. Prompt caching, a real database, rate limiting per IP.
