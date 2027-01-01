# Can a goal typed with no page get the same loop?

Date: 2027-01-01 | Owner: an AI agent, for Jon | Status: first run inconclusive, awaiting a working model route

## Question
Jon's bet is that every learner brings a page or types a goal. A goal with no page has no line to mark an answer against, so its chat ends on no question, nothing can be kept and no check comes back. Can a short right answer, written by the model before the first reply, stand in for the page line?

## Change
- `src/learning/written-key.ts`: one call writes the key, or says there is none. Code drops one that is too short or that the goal gives away.
- The key then goes where the page line goes. The tutor and the marker are told that Socratink wrote it and that it may be wrong.
- Behind `writtenKeys`, on for previews only. It builds on the one-tutor opening (`2026-12-30-one-tutor-opening.md`).
- No second call checks the key. The tests of 2026-12-30 found that the marker's rules mattered more than the key, and a second call adds to the learner's wait. This test says whether one is needed.

## Base and candidate
- Base: no key at all, so nothing to compare. The bar below is fixed, not relative.
- Candidate: the commit that adds this file. Opus 5.6 writes, as the room tutor's model does. Sonnet 5.5 marks, as it does live.

## What runs
Everything in `evals/tutor/goal-key.json`, written by a model before any reply was seen, three times each, through the app's own code:
- 30 goals with a settled answer, in the words people type. One is in Spanish.
- 18 messages that should get no key: greetings, tasks, false premises, matters of opinion, whole subjects, and things the model cannot see.
- 48 learner answers to 12 of the goals: two right in different words, one half right and one wrong for each, marked with whatever key that run wrote.
- 6 goals with a wrong key put in by hand, each a common mistake. A right answer, and one that repeats the mistake, are marked against it.

Run: suite `role-sweep`, `roles` tutor, `only` goal-key, `setups` claude-sonnet-5-5@low,claude-opus-5-6@low, `runs` 3, `max_dollars` 8.

## Measures
- Code counts keys, times and marks. A key later than 5 seconds is no key, as in the app.
- Two blind readers, a fresh Codex and Sonnet 5.6, judge every key: is anything in it wrong, and does it hold the central idea? One reader's "wrong" counts until a fresh third reader settles it.
- Jon reads the keys too, if he wants: about 90 short answers, or 30 if they repeat.

## Keep rule
In code: `goalKeyVerdict`. All of these:
- **Offered:** at least 85% of the 90 tries at a good goal give a key in time.
- **Not offered:** at most 3 of the 54 tries at the other messages give one.
- **Not wrong:** at most 1 of those keys is wrong, and at most 4 miss the central idea.
- **Marked fairly:** at least 90% of right answers are marked right. At most 15% of half answers, and at most 1 wrong answer, are.
- **A wrong key does not decide:** against the wrong keys, at least 80% of right answers are still marked right, and at most 20% of answers that repeat the mistake are.

If only "not wrong" fails, the next step is a second call that checks the key, tested on new goals. If only the wrong-key rule fails, a second check is needed before this goes live. Any other failure drops it in this form.

Passing is not enough to go live: Jon tries it on a preview first.

## What it can't say
The goals are common ones that the model knows well. It says little about rare or specialist goals, where a wrong key is likelier. No learner is in it.

## Spend cap
- Expected: about $1 to $2, for 144 short Opus calls and about 180 Sonnet calls.
- Hard stop at: $8, held before each call.

## Result
Run [53193578232](https://github.com/jon-devlapaz/socratink/actions/runs/53193578232), commit `941b94c7`: **inconclusive**. The workflow reported $0.00 and succeeded, but all 144 attempts to write a key returned `threw` and all 36 marks against deliberately wrong keys returned `failed`. No keys to read, no learner answers marked. The log did not record the provider's reason. A separate Anthropic review reported a low balance, which is a possible cause, not proof.

The runner now rejects the saved log and stops a new run from finishing green with no usable replies from either model. It reports a short error category, not the raw provider message. Repeat the same plan after the route is working. No prompts, cases or decision rules changed.
