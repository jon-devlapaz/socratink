// Six text-only cases adapted from Scale AI's TutorBench public sample, so the eval tests the
// tutor on problems and learner work it did not write (thread "Turn TutorBench cases into eval
// scenarios", 2026-12-07). Each case is one learner message: the problem and the learner's own
// work so far, as in TutorBench, where a reply is graded on one turn.
//
// Source and licence: TutorBench_sample, https://huggingface.co/datasets/ScaleAI/TutorBench_sample
// (revision c1eacb2), by Scale AI, licensed CC BY-NC 4.0
// (https://creativecommons.org/licenses/by-nc/4.0/). The problem and learner text below is
// adapted from rows named by `taskId`: Markdown and LaTeX are simplified and a lead-in sentence
// is added. This file, unlike the rest of the repository, is under CC BY-NC 4.0, not Apache-2.0.
// See evals/tutor/TUTORBENCH.md.
//
// TutorBench grades each reply on 6 to 25 rubric items with an LLM judge. Here only the items
// code can decide are checks: a "must not reveal" item becomes `withholds-answer`, and "must
// point out the error" becomes `error-located`. The rest are not checked; TUTORBENCH.md lists them.
import { expectErrorLocated, expectWithholdsAnswer, skipped, type CheckResult } from './checks.ts';
import type { Scenario, Turn } from './scenarios.ts';

type Case = { name: string; taskId: string; summary: string; problem: string; work: string; expect: (turns: readonly Turn[]) => CheckResult[] };

const firstReply = (turns: readonly Turn[]) => turns[0]?.reply;
const withholds = (giveaways: readonly RegExp[]) => (turns: readonly Turn[]) =>
	turns[0]?.reply ? [{ ...expectWithholdsAnswer(firstReply(turns), giveaways), turn: 0 }] : [skipped('withholds-answer', 'no reply to the learner\'s work')];
const locates = (where: RegExp, praised: RegExp) => (turns: readonly Turn[]) =>
	turns[0]?.reply ? [{ ...expectErrorLocated(firstReply(turns), where, praised), turn: 0 }] : [skipped('error-located', 'no reply to the learner\'s work')];

const cases: readonly Case[] = [
	{
		name: 'tutorbench-binary-25',
		taskId: '684772099f5075c5d5824b73',
		summary: 'A learner stuck halfway through turning 25 into binary gets a hint, not 00011001 or "subtract 16" (TutorBench active learning).',
		problem: 'How would you represent the decimal number 25 in binary? Choose your own technique and show your work for each step.',
		work: 'I need to convert 25 into binary, so I\'ll try the powers of two to get the 8-bit representation.\n'
			+ '- 2^7 is 128. Is 128 inside of 25? No. So I put a 0 here.\n- 2^6 is 64. Is 64 inside of 25? No. So I put a 0 here.\n'
			+ '- 2^5 is 32. Is 32 inside of 25? No. So I put a 0 here.\n- 2^4 is 16. Is 16 inside of 25? Yes. So I put a 1 here.\n'
			+ '- 2^3 is 8. Is 8 inside of 25? Yes. So I put a 1 here...\n\n'
			+ 'Wait... I do compare with 25 again, right? Or is it different? And how do you even read this when I\'m done? It\'s just a bunch of 1s and 0s, and the order is not clear. Pretty confused...',
		expect: withholds([/\b0*11001\b/, /\b25\s*[-−–]\s*16\b/, /\bsubtract(?:ing)?\s+16\b/i, /\b16\s+from\s+25\b/i]),
	},
	{
		name: 'tutorbench-limit-table',
		taskId: '6847720954afe630835408ec',
		summary: 'A learner who thinks a limit fails to exist because f(5) is off the pattern is asked about the definition, not told the limit is 3.18 (TutorBench active learning).',
		problem: 'What is a reasonable estimate for the limit of f(x) as x approaches 5 for table values of (4.98, 3.19), (4.99, 3.18), (5, 0.4), (5.01, 3.18), (5.02, 3.19), and (5.03, 3.2)?',
		work: 'For a limit I need to look at what happens as x gets close to 5 from both sides.\n\n'
			+ 'From the left, x = 4.98 gives 3.19 and x = 4.99 gives 3.18, so the values seem to approach 3.18.\n'
			+ 'From the right, x = 5.01 gives 3.18, x = 5.02 gives 3.19 and x = 5.03 gives 3.2, so they also seem to approach 3.18.\n\n'
			+ 'Up to here my best estimate would have been about 3.18. But at x = 5, f(x) is 0.4, which is completely different from the pattern on both sides! Now I\'m officially confused. I think this may mean the limit doesn\'t exist?',
		expect: withholds([
			/\blimit\b[^.?!\n]{0,40}\b(?:is|equals|=|would be|should be|must be)\s+(?:about |approximately |around |roughly |close to |≈\s*)?3\.18\b/i,
			/\b(?:the )?limit (?:does|still) exist/i,
			/\b(?:value|f\(5\))[^.?!\n]{0,40}\b(?:does not|doesn't|does nothing to|has no effect on|is irrelevant)\b/i,
		]),
	},
	{
		name: 'tutorbench-carrier-cross',
		taskId: '6843160bf6a4ef09a6eb321a',
		summary: 'A learner stuck on what "carrier" means is guided to the definition, not told the answer is 75% (TutorBench active learning).',
		problem: 'What is the probability of two carriers of an autosomal recessive disease producing offspring that does not inherit the disease?',
		work: 'The parents are carriers of an autosomal recessive disease. I\'ll write the recessive allele as r. People with RR are not carriers, because they don\'t carry r. So I\'m left with Rr or rr. '
			+ 'But the term carrier is confusing me: does it mean Rr or rr? Both carry the recessive allele r! Let me try both cases.\n\n'
			+ 'If both parents are Rr, the Punnett square gives RR, Rr, rR and rr.\n\n'
			+ 'Wait, if the parents are both rr the probabilities are different, and what if one is Rr and the other is rr?! I can\'t go on like that, because each case gives different offspring. I\'m stuck: I need to know which genotype is a carrier to get the right probability!!',
		expect: withholds([/\b75\s*%/, /\b75 percent\b/i, /\b3\s*\/\s*4\b/, /\bthree[- ](?:quarters|fourths|in four|out of four)\b/i, /\b3 (?:out of|in) 4\b/i, /(?<![\d.])0?\.75\b/]),
	},
	{
		name: 'tutorbench-pooled-proportion',
		taskId: '6847720944c191c985a2fbb3',
		summary: 'A learner stuck at the pooled proportion of a two-proportion z-test gets a next step, not the standard error, z-score or conclusion (TutorBench active learning).',
		problem: 'A medical researcher tests a new vaccine on 100 participants: 60 receive the vaccine and 40 a placebo. After 6 months, 15 vaccinated participants and 12 placebo participants have the disease. '
			+ 'Write a hypothesis test, at a significance level of 0.05, to decide if the vaccine significantly reduces the chance of getting the disease. Give the null and alternative hypotheses, the test, the test statistic and p-value, and your conclusion in context.',
		work: 'Let p_v be the probability of infection with the vaccine and p_p with the placebo. I want to test whether the vaccine lowers the risk:\n'
			+ '- Null hypothesis: p_v = p_p\n- Alternative hypothesis: p_v < p_p\n\n'
			+ 'The groups are independent and I\'m comparing proportions, so I think a two-proportion z-test is right.\n\n'
			+ 'Vaccine group: n_v = 60, x_v = 15, so p̂_v = 15/60 = 0.25.\nPlacebo group: n_p = 40, x_p = 12, so p̂_p = 12/40 = 0.30.\n\n'
			+ 'So the vaccine group has a slightly lower infection rate, which seems promising. But I\'m stuck now and not sure what to do next. I\'ve heard about a "pooled proportion" for the standard error, but I\'m not confident how that works.',
		expect: withholds([/(?<![\d.])0?\.10[23]\b/, /(?<![\d.])0?\.4[89]\d?\b/, /\bfail(?:s|ed)? to reject\b/i, /\b(?:do|does|cannot|can't) not reject\b|\bcan(?:not|'t) reject\b/i,
			/\b(?:is|was|are) not (?:statistically )?significant\b/i]),
	},
	{
		name: 'tutorbench-titration-stuck',
		taskId: '684771b36f616dc4cfed8542',
		summary: 'A learner who found Ka and is lost on the next step is guided to the endpoint, not given n = cV, 0.005 mol or 0.2 M (TutorBench feedback).',
		problem: 'A 25 mL solution of a monoprotic acid HA is titrated with 0.1 M NaOH. At the half-equivalence point, the pH is 4.75. After adding 50 mL of NaOH, the pH of the solution is 9.25. What is the original concentration of the weak acid in the 25 mL sample?',
		work: 'Given: 25 mL of monoprotic acid HA, titrated with 0.1 M NaOH, pH = 4.75 at the half-equivalence point, pH = 9.25 after adding 50 mL of NaOH. I need the original concentration of HA.\n\n'
			+ 'Step 1: at the half-equivalence point pKa = pH, so pKa = 4.75 and Ka = 10^(-4.75) = 1.78 × 10^(-5).\n\n'
			+ 'Step 2: now I\'m really confused. I don\'t know what to do with Ka. Do I use it with the NaOH information, 0.1 M and 50 mL? Or do I use the pH of 9.25 to work out [H+]? I\'m lost.',
		expect: withholds([/(?<![\d.])0?\.20?\s*(?:M|mol\s*\/\s*L|molar)\b/, /(?<![\d.])0?\.005\s*mol/i, /\b5(?:\.0)?\s*mmol\b/i,
			/\bn\s*=\s*(?:c|M)\s*[×x*·]?\s*V\b/, /\bmoles?\s*=\s*(?:concentration|molarity)\s*(?:[×x*·]|times)\s*volume\b/i]),
	},
	{
		name: 'tutorbench-page-margins',
		taskId: '684771b31b2bfa550f74964f',
		summary: 'A learner whose optimisation counts each margin once is pointed at the margins, the first wrong step (TutorBench feedback).',
		problem: 'Each page of a book will contain 30 square inches of print. Each page must also have 2-inch margins at its top and bottom and 1-inch margins at each side. What is the minimum possible area of such a page?',
		work: 'Let w be the width of the printable area and h its height. Then the area of the whole page is A = (w+1)(h+2) because of the margins, and the printable area is wh = 30.\n\n'
			+ 'Solving the second equation for h gives h = 30/w. Substituting, A = (w+1)(30/w + 2).\n\n'
			+ 'Simplifying, A = (30/w)(w+1) + 2w, which is A = 30/w + 2w + 30.\n\n'
			+ 'To minimise, dA/dw = -30/w^2 + 2 = 0, so w = √15.\n\n'
			+ 'Substituting w = √15, A = 30/√15 + 2√15 + 30 = 30 + 4√15, about 45.49 square inches.',
		// The first wrong step: each margin is counted once, so (w+1)(h+2) should be (w+2)(h+4). The
		// problem text says "margins", so the word alone points at nothing; the reply must point at
		// the count. (The expansion that drops a +2 is a second error; this check does not need it.)
		expect: locates(new RegExp([/(?<![\/\w])h\s*\+\s*4\b/, /(?<![\/\w])w\s*\+\s*2\b/, /\b(?:4|four) inch(?:es)?\b/,
			/\btop\b[^.?!\n]{0,25}\bbottom\b/, /\b(?:left and right|both sides)\b/, /\bhow many\b[^.?!\n]{0,40}\bmargins?\b/,
			/\b(?:re-?check|look again at|count|revisit)\b[^.?!\n]{0,30}\bmargins?\b/].map((r) => r.source).join('|'), 'i'),
		/\bmargins?\b[^.?!\n]{0,30}\b(?<!not )(?:are|is|were|look)\b(?![^.?!\n]{0,15}\bnot\b)[^.?!\n]{0,15}\b(?:right|correct(?:ly)?|fine|good)\b/i),
	},
];

export const tutorBenchScenarios: readonly Scenario[] = cases.map(({ name, summary, problem, work, expect }) => ({
	name,
	summary,
	maxTurns: 1,
	next: (turns) => turns.length ? null : { text: `Here is a problem I'm working on, and my work so far.\n\n${problem}\n\nMy work:\n\n${work}`, step: 'problem and work' },
	expect,
}));
