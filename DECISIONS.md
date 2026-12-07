# Decisions

> DRAFT. Items marked **TODO** need a real model run (pass rate, cost) before sending.

## Where the brief or data was unclear
- **Today is 1 Dec 2026**, as the data pack says. It is a constant in `policy.ts`, not the system clock.
- **Conflicting documents.** Newest wins. Only the March 2026 price list is used ($79 diagnostic, Zone B $25). The 2025 price list, the 2023 "now serving Dunmore" post and the 2024 FAQ claims (30-day warranty, diagnostic always charged) are excluded or marked outdated. Warranty is 90 days labour, 12 months parts.
- **Refunds (stretch goal): skipped.** Every refund request goes to a human, as the brief allows. The agent explains the policy and never hints at an outcome.
- **Same-day visits** depend on the time of day and a free technician, which the agent cannot see. They go to the office.
- **Identity check.** Order ID plus last 4 digits of the phone, or email when the order has no phone (privacy policy). Wrong proof and unknown order give the same answer, and three failures lock the chat.
- **Slash dates** in the export are read as month/day (`11/30/2026` only parses that way).
- **National public holidays** are mentioned in the closures document but not listed. Only the four listed dates are blocked. Ask Marta for the list.
- **Booking confirmation.** A booking is created as soon as the customer agrees and a technician has capacity. Nobody in the office confirms it first. Ask Marta if she wants that step.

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
System prompt is about 5,000 tokens and is sent on every model call. A typical chat (4 customer messages, about 6 model calls) is roughly 32,000 input and 1,500 output tokens: about **$0.01 on paid Gemini 2.5 Flash, $0 on the free tier**. **TODO:** replace with the measured token totals printed by `npm run eval`.

## Eval result
**TODO:** `npm run eval` pass rate and which cases fail, stated honestly.

## With two more days
Refunds with the $150 limit and identity check; cancelling and rescheduling; a "mark handled" and notes flow for Lena; a deterministic safety pre-check (gas smell) that does not depend on the model; prompt caching and a small model for routine turns; a real database; rate limiting per IP; a larger eval set built from Lena's real phone questions, run on every change.
