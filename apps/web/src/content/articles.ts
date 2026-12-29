export interface Article {
  slug: string; title: string; description: string; author: string; body: string;
  /** YYYY-MM-DD. null = a draft: it has no page and is not in the sitemap. */
  publishedOn: string | null;
}

/**
 * Cohort's own articles (GS9). Each needs real experience added by Ritwick or a member, and their OK, before a date is set.
 * [ADD: …] marks where that goes.
 */
export const ARTICLES: Article[] = [
  {
    slug: "notice-period-buyout-explained",
    title: "Notice period buyout: how it works and what to ask first",
    description: "What a notice period buyout is, how companies usually work out the amount, and the questions to settle in writing before you resign.",
    author: "Cohort", publishedOn: null,
    body: `A notice period buyout means you leave before your notice ends and money covers the days you do not work. Sometimes you pay it. Sometimes your new employer does.

It is only possible if your contract or your current employer allows it. So read your appointment letter first.

## How the amount is usually worked out

Companies usually take a daily rate from your monthly pay and multiply it by the days left. The detail that changes the bill is which pay they use: basic pay only, or gross pay.

An example. Say your notice is 60 days, you work 20 of them, and your employer uses a gross monthly pay of ₹90,000 over 30 days. That is ₹3,000 a day for 40 days, or ₹1,20,000. If your basic pay is ₹45,000 and they use that instead, it is ₹60,000.

## Ask your current employer

1. Does my contract allow a buyout, or is it the manager's choice?
2. Is it worked out on basic or gross pay?
3. Can I use leftover leave to shorten the notice?
4. What will my relieving letter say, and when will I get it?

## Ask your new employer

1. Will you pay the buyout? Up to how much?
2. Do you pay it directly, or pay me back after I join?
3. Do I have to return it if I leave within a year?
4. Is tax taken from it?

Get each answer by email. A verbal "we will take care of it" is hard to claim later.

## When it is not worth it

Waiting can be the better choice if your new employer will hold the job, or if leaving early would delay your relieving letter. Many employers ask for that letter when you join.

[ADD: a real story from Ritwick or a member. What was the notice, who paid, and what would they do differently?]

*This is general information, not legal or tax advice. Your contract decides what applies to you.*`,
  },
  {
    slug: "what-to-ask-after-a-job-rejection",
    title: "What to ask after a job rejection, with a message you can copy",
    description: "A short, polite message to send after a rejection, the questions that get useful answers, and what to do with the reply.",
    author: "Cohort", publishedOn: null,
    body: `Most rejections say very little. One short message can sometimes tell you what to change before the next interview.

Send it within two or three days, to the person who wrote to you. Ask one or two questions, not five.

## A message you can copy

> Hi [name], thank you for letting me know, and for the time you and the team gave me. I would like to do better next time. Was there one skill or area where I fell short for this role? If a role that fits me better opens later, I would be glad to hear from you. Regards, [your name]

## Questions that get useful answers

- Was there one skill you needed to see more of?
- Was it my experience, or how I explained it?
- Would you consider me for a similar role at a different level?

## Questions to skip

- "Why was I rejected?" It sounds like an argument, so people avoid it.
- "Who did you hire?" They cannot tell you.
- "Can you reconsider?" It almost never works, and it ends the conversation.

## What to do with the answer

**They name a skill.** Compare it with the last five job ads you liked. If it appears in three or more, work on it now.

**They say someone had more experience.** Look at roles asking for one or two years less, or show the same experience with clearer results.

**They do not reply.** That is common, and it is not about you. Move on after one message.

If you applied on Cohort, look at your application first. Companies here have to give a reason with every rejection.

[ADD: one real piece of feedback Ritwick or a member received, and what changed because of it.]`,
  },
];
