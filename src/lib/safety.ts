/**
 * Safety instructions from operations/emergency-and-safety.md. The model usually gives them, but a
 * customer with a flooding kitchen must get them every time, so they are added in code when missing.
 */
interface Rule {
  /** The customer is describing this danger. */
  trigger: RegExp;
  /** The reply already covers it. */
  covered: RegExp;
  advice: string;
}

const GAS: Rule = {
  trigger: /\bsmell\w*\b[^.?!]{0,20}\bgas\b|\bgas\b[^.?!]{0,10}\b(?:leak|smell)/i,
  covered: /911|gas emergency/i,
  advice: "Please leave the building now, do not touch switches or flames, and call the gas emergency line or 911 from outside.",
};

const OTHERS: Rule[] = [
  {
    trigger: /\bflood|\bleak/i,
    covered: /valve/i,
    advice: "For the water: turn off the supply valve to the appliance, and unplug it if it is safe to reach the plug.",
  },
  {
    trigger: /\bburning smell|\bsmells? (?:like )?(?:something )?burning|\bsmok(?:e|ing)\b|\bsparks?\b|\bon fire\b/i,
    covered: /breaker|unplug/i,
    advice: "Please unplug the appliance or switch it off at the breaker and do not use it. If there is a fire, call 911.",
  },
  {
    trigger: /\belectric(?:al)? shock|\bgot (?:a |an )?shock|\bshocked me\b|\bgave me a shock/i,
    covered: /medical/i,
    advice: "If anyone is hurt, get medical help first. Keep the appliance unplugged.",
  },
];

export const isShock = (text: string) => OTHERS[2].trigger.test(text);

/** Advice the reply is missing for the dangers the customer described. */
export function missingSafetyAdvice(customerText: string, reply: string): string[] {
  // A gas leak is not a water leak: gas advice replaces the rest.
  const rules = GAS.trigger.test(customerText) ? [GAS] : OTHERS;
  return rules.filter((r) => r.trigger.test(customerText) && !r.covered.test(reply)).map((r) => r.advice);
}
