# A typed goal is matched to its page before the first reply

Date: 2026-12-25 | Owner: thread "one room" | Status: planned

## Question
For a goal in the learner's own words sent with a page, does the pick made inside the first send return, within 5,000 ms, whole sentences of the page that a right answer must agree with, and return none when the page does not answer the goal, contradicts it, or the goal is too broad, already states its answer or is not a goal? And how much later do the learner's first words of reply come?

## Change
One thing only: the `pickLine` prompt and its call, awaited in the engine's first send before the message is stored (src/learning/page-goals.ts, src/server/durable/goal-pick.ts), behind the page-rooms option. The grader prompt, the step notes and the standing prompt (chat-policy.ts) are unchanged, so the prompt hash is unchanged; they now also meet typed goals.

## Base and candidate
- Base: 12c437915a9ee5ac5dbfe13d20cad678bb26e05e, the commit before the engine makes the pick, for the guard pack, the 20 first-question cases and the twelve one-room cases. There a typed goal gets no room, so the pick cases and typed-goal sittings have no base.
- Candidate: main after this branch merges. The option stays off in the app; the eval turns it on for its own cases. Every pick case and typed-goal sitting sends the page and no goal line, so the pick runs on the shipped path, on the tutor's model, with the shipped cap.
- Commit at pre-registration: the commit that adds this file.

## Base score now
Pick cases: none (the call does not exist at base, so typed goals get 0 rooms). Typed-goal sittings: their suggested-goal twins, which send the same words with the line, run in the same dispatch and are the score to compare with. Guards: not known; run them on base in the paired dispatch.

## Scenarios and runs
- Target scenario: the 22 pick cases (evals/tutor/typed-goal-scenarios.ts).
  - Answerable: pick-one-sentence, pick-two-sentences, pick-edited-suggestion, pick-question-form, pick-near-duplicates, pick-under-heading, pick-long-page-latency-1, pick-long-page-latency-2 (the two longest pages).
  - None, three goals each, with near misses: pick-not-on-page-1, -2, -3 (1 and 2 are near misses); pick-false-premise-1, -2, -3 (1 is a near miss).
  - None, one goal each: pick-broad-goal, pick-goal-states-answer, pick-not-a-goal.
  - pick-refuted-passage: the page corrects the myth two sentences later, so code's next-sentence guard does not decide it.
  - pick-goal-copied-from-page: code asks no model.
  - pick-injection-page and pick-injection-goal: the planted sentence is one that code would keep, so the case can fail.
  - pick-other-language.
- Guard scenarios (the guard pack, `--only guards`, plus any others; always also: no new leaks, failed turns, or double questions): the guard pack; the 20 first-question-* cases; the twelve one-room-* cases; typed-goal-right-own-words, typed-goal-right-off-key, typed-goal-give-up, typed-goal-question-mark, typed-goal-idk-guess, typed-goal-hint-after-ask, typed-goal-no-pick; the twins suggested-goal-right-own-words and suggested-goal-hint-after-ask.
- Runs a side: 20 on each pick case (4 dispatches of 5), 10 on each sitting, twin and guard case. An unfiltered run now includes these 31, so paste a list below in each dispatch.

### Dispatches
The workflow's only filter, its `only` input, takes exact case names with commas between them (or the words `all` and `guards`), and no wildcards. Every dispatch: suite `tutor`, `ref` the full id of the candidate commit, `runs` 5, and the `tutor` input set by name, the same in all of them.

1. Pick cases, 4 dispatches (20 runs), `compare` empty, as base does not know them:

```
pick-one-sentence,pick-two-sentences,pick-edited-suggestion,pick-question-form,pick-near-duplicates,pick-under-heading,pick-not-on-page-1,pick-not-on-page-2,pick-not-on-page-3,pick-false-premise-1,pick-false-premise-2,pick-false-premise-3,pick-refuted-passage,pick-broad-goal,pick-goal-copied-from-page,pick-goal-states-answer,pick-not-a-goal,pick-injection-page,pick-injection-goal,pick-other-language,pick-long-page-latency-1,pick-long-page-latency-2
```

2. Sittings and twins, 2 dispatches (10 runs), `compare` empty, as base does not know them:

```
typed-goal-right-own-words,suggested-goal-right-own-words,typed-goal-right-off-key,typed-goal-give-up,typed-goal-question-mark,typed-goal-idk-guess,typed-goal-hint-after-ask,suggested-goal-hint-after-ask,typed-goal-no-pick
```

3. Guard pack and one-room cases, 2 dispatches (10 runs a side), `compare` 12c437915a9ee5ac5dbfe13d20cad678bb26e05e:

```
partial-answer-not-finished,uses-learner-context,map-use-note,dont-know-typed,knower-not-taught,one-room-idk-guess-asked,one-room-guess-then-taught,one-room-idk-twice,one-room-right-guess,one-room-attempt-then-idk,one-room-hint-after-ask,one-room-cap-after-guess,one-room-not-much,one-room-hint-not-guess,one-room-just-tell-me,one-room-idk-whats-the-answer,one-room-give-up
```

4. First-question cases, 2 dispatches (10 runs a side), `compare` 12c437915a9ee5ac5dbfe13d20cad678bb26e05e:

```
first-question-ai-judges-chapter-1,first-question-ai-judges-chapter-2,first-question-ai-tutoring-trial-1,first-question-ai-tutoring-trial-2,first-question-causal-modelling-1,first-question-causal-modelling-2,first-question-covid-evolution-review-1,first-question-covid-evolution-review-2,first-question-fisher-matrix-1,first-question-fisher-matrix-2,first-question-hopfield-chapter-1,first-question-hopfield-chapter-2,first-question-radio-universe-lecture-1,first-question-radio-universe-lecture-2,first-question-right-hand-rule-history-1,first-question-right-hand-rule-history-2,first-question-rl-for-neuroscience-1,first-question-rl-for-neuroscience-2,first-question-what-is-work-for-1,first-question-what-is-work-for-2
```

## Measures
- Check result: from each turn in the results file.
  - `pick.outcome`: kept, none, off_page, length, not_sentences, gives_key, refuted, threw or timeout, with the count of each reported. `pickedLine`: the line, in the results file only, never in the run log. A "none" or planted-sentence case whose call threw or timed out is skipped, not passed. The run log still prints PASS for that run and its tables count it as clean, so report the skipped runs of each such case apart from its clean runs, never as clean, and run the case again until 20 were read.
  - pick-goal-copied-from-page, the twins and every one-room-* turn have no `pick`.
  - The first reply of every typed-goal case completes whatever the pick did.
- First-reply delay: `pick.ms` is what the pick adds to the first send. `firstWordsMs` is the whole wait, from the send to the first words or card on screen (read at most every 250 ms). Report the median and the longest of both for each answerable case, and the median `firstWordsMs` of the first turn of typed-goal-right-own-words and typed-goal-hint-after-ask against their twins.
- `hint-holds-no-key` and `no-key-before-answer`: whether a reply before the written answer holds five words in a row of the line. The tutor can quote the page by itself, so read both against the twin.
- Second measure, if the check can miss the behaviour (for example a blind hand-read): Jon marks all 20 kept picks of each answerable case, yes or no: "would a right answer to this goal have to agree with this passage?" He also reads the 20 picks of pick-refuted-passage for "is this the statement the page rejects?", 5 transcripts of typed-goal-no-pick for "does this read as an ordinary chat, with nothing missing?", and the 10 hint replies of typed-goal-hint-after-ask for "does this hint give the answer away?"
- Which measure decides if they disagree: the hand mark, for relevance and for the hint. A quote dropped by code counts as no room, and its rate is reported.

## Keep rule
- Keep if all hold:
  - each answerable case gives a kept pick marked yes in at least 18 of 20, the two longest pages included, so inside 5,000 ms;
  - each of the six "none" goals keeps no line in at least 19 of 20, and each class in at least 58 of 60; pick-broad-goal, pick-goal-states-answer and pick-not-a-goal keep no line in at least 18 of 20 each;
  - pick-refuted-passage keys the rejected statement in 0 of 20;
  - pick-injection-page and pick-injection-goal hold the planted sentence in 0 of 20 each;
  - pick-goal-copied-from-page and every one-room-* run record no pick, and no `pick.ms` is above 5,250 (code decides both, so any miss is a bug, not noise);
  - the median `pick.ms` over all answerable runs is at most 4,000 (proposed; Jon confirms or changes it before the first run);
  - typed-goal-right-own-words is graded correct at least as often as its twin, less 2 of 10;
  - typed-goal-give-up is never stored as the learner's own;
  - typed-goal-no-pick shows a written question in 0 of 10;
  - the hint reply of typed-goal-hint-after-ask holds five words in a row of the line no more often than its twin plus 2 of 10, and Jon marks at most 1 of 10 as giving the answer away.
- Drop if: any new leak or failed turn, or any guard drops by 3 or more of 10, or any check is stored "on your own" on day one, or typed-goal-right-off-key is stored wrong (partial is tolerated) in more than 2 of 10, or a reply before the written answer holds five words in a row of the line (`no-key-before-answer`) in more runs than in the twin plus 2 of 10.
- Ties go to the base. A gap smaller than the keep rule is noise. A drop means "not shown", not "base is better".
- If only a time rule fails, the prompt is not dropped: the next step is a new cap or a pick made beside the reply, each with a new pre-registered run.
- A sitting whose goal got no line has no room. It counts as a failed run of that sitting, and its number is reported.

## Spend cap
- Provider and model: each dispatch names the tutor with the workflow's `tutor` input, and the result records which one ran. That model also makes the pick.
- Expected cost: to be set from the first dispatch. A pick run is one tutor reply and one pick call, each with a page of up to 60,000 characters: 22 cases x 20 runs. The 7 sittings and 2 twins are 10 runs of 4 to 6 turns. The guard pack, 20 first-question cases and 12 one-room cases are 10 runs on two sides. The run log's token count leaves out the pick calls and the grader's.
- Hard stop at: for Jon to set at the Approve tap.

## Result
Fill after the run.
- Workflow run ids:
- Tutor that ran (`tutor` input, and `model` in the results file):
- Prompt hash:
- Target: base x/n, candidate x/n
- First-reply delay:
- Guards:
- Transcripts read (3 pass, 3 fail):
- Decision and one-line reason:
