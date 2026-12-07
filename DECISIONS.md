# Decisions

## Where the brief or data was unclear
- **Conflicting documents:** newest wins. Only the March 2026 price list is used; the 2025 list and 2023 Dunmore post are excluded, and the 2024 FAQ is marked outdated (30-day warranty; policy says 90 days labour, 12 months parts).
- **Same-day visits** need availability the agent cannot see, so they go to the office.
- **Identity:** order ID plus last 4 phone digits (email if no phone). Wrong proof and unknown order look the same. Three failures lock the chat, five lock the order for 24 hours.
- **For Marta:** which public holidays do you close on (only the listed dates are blocked)? Should the office confirm bookings before they count?
- **Model:** `gemini-3.5-flash-lite`; the larger Flash allowed only 20 free requests a day.
- **Safety nets in code,** added after evals caught the model skipping safety advice, not handing over a refund, claiming a handover it had not made and returning nothing. They match phrases, so new wording can slip past.

## What I cut, and why
To keep a solid core: refunds (every request goes to a person), cancel/reschedule (policy explained, office does it), "mark handled", streaming, customer accounts, email/SMS. No vector search: the chosen documents fit in the prompt.

## Problems found in the client's data
- **Duplicates:** `TW-1005` identical twice; `TW-1042` twice with different status (newer kept).
- **Mixed formats:** four date styles (slash dates read as month/day), status spellings, amounts (`"178,00"`), paid flags, phones, `Tom A.` / `Dev`, a padded lowercase id (`tw-1017 `). Normalised on load.
- **Missing values:** zone on `TW-1004` (derived) and `TW-1012` (out of area), amount on `TW-1015`, paid flag on `TW-1052`, some phones and emails.
- **Stale content:** old fees and Zone C, expired `SPRING15`, "chat planned for 2027".
- **Untrusted text:** documents and order text are data, not instructions. Hidden HTML comments are stripped; internal order notes never reach the model.
- **Private data:** technicians' personal numbers are in the roster, which the model never sees.

## Cost of one conversation
About 9,000 input and 60 output tokens per customer message (measured). At $0.30 / $2.50 per million (third-party price listings), a 4-message chat is **about $0.01**.

## How far to trust the evals
Last full run on the final code: **20/20** (earlier runs: 16, 17, 20, 19, 19). Real use will be worse:
- I fixed the code while watching these same cases; there is no held-out set.
- Output varies: after one 20/20, a later run failed the refund case.
- Checks are pattern matches; they do not judge tone or catch every wrong statement.
- Two cases changed: the closed-day case now insists on 25 December (it had wrongly failed a date the customer accepted), and an order lookup without proof now fails only if something is verified.

## With two more days
Held-out cases from Lena's real phone questions, run repeatedly. Refunds with the $150 limit. Cancel and reschedule. "Mark handled". Meaning-based checks instead of phrase matching. Prompt caching, a real database, rate limiting.
