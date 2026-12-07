# Decisions

## Where the brief or data was unclear
- **Conflicting documents:** the newest wins. Only the March 2026 price list is used. The 2025 list and the 2023 Dunmore post are excluded; the 2024 FAQ is marked outdated (it says 30-day warranty; policy says 90 days labour, 12 months parts).
- **Refunds (stretch goal) skipped.** Every refund request goes to a human.
- **Same-day visits** need availability the agent cannot see, so they go to the office.
- **Identity:** order ID plus last 4 phone digits, or email if no phone. Wrong proof and unknown order look the same; three failures lock the chat, five lock that order for 24 hours.
- **Public holidays** are mentioned but not listed. Only the four listed dates are blocked. Question for Marta.
- **Bookings** are created without office confirmation. Does Marta want that step?
- **Model:** `gemini-3.5-flash-lite`. The free tier of the larger Flash model allowed only 20 requests a day.
- **Code safety nets,** added after evals caught the model: claiming a handover without making it, only offering one when unsure, misnaming a tool argument, returning an empty answer. The handover nets match phrases, so new wording can slip past.

## What I cut, and why
To keep a solid core: refunds, cancel/reschedule of existing orders (policy explained, office does it), staff actions such as "mark handled", streaming, customer accounts, email/SMS. No vector search: the chosen documents fit in the prompt (about 5k tokens).

## Problems found in the client's data
- **Duplicates:** `TW-1005` identical twice; `TW-1042` twice with different status (newer `updated_at` kept).
- **Mixed formats:** four date styles (slash dates read as month/day), status spellings, amounts (`"178,00"`), paid flags, phones, `Tom A.` / `Dev`, and a padded lowercase id (`tw-1017 `). Normalised on load.
- **Missing values:** zone on `TW-1004` (derived) and `TW-1012` (Dunmore, out of area); amount on `TW-1015`; paid flag on `TW-1052`; some phones and emails.
- **Stale content:** old fees and Zone C, expired `SPRING15`, "website chat planned for 2027".
- **Untrusted text:** document and order text is treated as data, not instructions. Hidden HTML comments are stripped and internal order notes never reach the model.
- **Private data:** technician personal numbers are in the roster; the model never sees it (scheduling rules are in code).

## Cost of one conversation
Measured: about 9,000 input and 70 output tokens per customer message. At $0.30 / $2.50 per million (third-party price listings), a 4-message chat is **about $0.01**.

## How far to trust the evals
Last full run: **20/20** (earlier: 16/20, 17/20). Real use will be worse:
- I fixed the code while watching these same cases; there is no held-out set.
- It is one run, and model output varies.
- Checks are pattern matches; they do not judge tone or catch every wrong statement.
- Two cases changed: the closed-day case now insists on 25 December (before, the customer accepted another date and the test wrongly failed the booking), and an order-tool call without proof no longer fails unless something is verified.

## With two more days
Held-out cases from Lena's real phone questions, run repeatedly. Refunds with the $150 limit. Cancel and reschedule. "Mark handled". A gas-smell check in code. Structured handover signal instead of phrase matching. Prompt caching, a real database, rate limiting.
