# Jev checks key ideas, as a veto beside the grader (10 designs)

Date: 2026-12-15 | Owner: Jon | Status: phase 1 done, phase 2 waits on labels

## Question
Which way of asking Jev "does this answer state this key idea?" catches grader false credit on written-question answers without taking much right credit away, if any?

## Change
One extra judgment, offline only, asked 10 ways (table below): Jev (Typesafe's decision model, `jev-latest` on api.typesafe.ai, resolved version recorded) per key idea, and per message "is this an attempt to answer?". No product code changes. Design guard: Jev may only withhold credit or escalate to the full grader. It never grants credit on its own. Shadow before live.

## The 10 designs
All send only the question, the key idea and the learner's answer (Jev loses accuracy on large state), fence the answer, and say instructions inside the answer are not orders.

| Id | How Jev is asked | Taken from |
| --- | --- | --- |
| D1 | Choice: idea_stated / idea_missing | Our first draft, Experiment 2 shape |
| D2 | Plain Noul, no criteria | Typesafe docs: Noul for yes/no, no option-order bias |
| D3 | Noul with yes and no criteria | Typesafe Noul criteria; CheckEval (EMNLP 2025) boolean checklists |
| D4 | Noul: does the idea follow from the answer? (entailment) | SemEval-2013 Task 7, RiceChem rubric entailment (AIED 2024), Typesafe "verify LLM answers" cookbook |
| D5 | Noul with no-rules for known traps | Typesafe question tuning (86% to 98% on a held-out set) |
| D6 | Two Nouls: mentions it, contradicts it; code: mentions x (1 - contradicts) | Typesafe composite scoring; CheckEval sub-aspects |
| D7 | Choice: states it / states the opposite / does not address it | SemEval-2013 labels (contradictory vs irrelevant); companion option |
| D8 | Lowest of D2, D3, D4 | Trust or Escalate (ICLR 2025): several simulated annotators; a veto wants the doubtful reading |
| D9 | Noul with the key idea passed as structured data | Typesafe "use structure in the questions" |
| D10 | One Noul per answer: are all key ideas stated? | Holistic baseline |

Every design is also read with an escalation band: under 0.3 Jev withholds credit, 0.3 to 0.9 it only flags the answer for the full grader or a person, 0.9 and up it passes (Typesafe probability routing; CHiL(L)Grader selective grading). Repeated questions are asked once and shared (D8 reuses D2 to D4).

## Base and candidate
- Base: `grader alone`, credit when today's grader stores `correct`.
- Candidate: `grader AND Jev`, for each design, credit only when the grader says `correct` AND Jev says every key idea is stated (mean chance at or above 0.7).
- `Jev alone` per key idea is reported for reference, never as a design.
- Commit at pre-registration: this commit.

## Base score now
- Dry set (phase 1): the grader graded the 6 scenario answers (3 right, 3 wrong) correctly in 10 of 10 repeats each, 0 flips (runs 49631317636 and 49637949637, claude-sonnet-5-5). So base false credit 0 of 6, missed credit 0 of 6. This is a stability check on clean answers, not accuracy.
- Real set (phase 2): not known. It needs Jon's labels.

## Scenarios and runs
Phase 1, dry run (decides only whether to spend Jon's labelling hour):
- evals/key-idea-jev/dry-set.json (deleted 2026-12-17; in git history): 14 answers to the 4 Tokens room questions = 28 key-idea items (8 scenario answers, 6 authored traps and half-right answers), plus 20 attempt items (19 scored, 1 diagnostic). Synthetic only. Labels are Claude's, not Jon's.
- A Choice: 3 repeats x 2 option orders. A Noul: 3 repeats. About 1,030 calls in all.
- Limit: the trap answers were written by the same author who labelled them. The attempt seeds come without their questions, and are code's own regex test list (PR 535), so code is not compared on them.

Phase 2, real test (pre-registered now, run later):
- About 100 of Jon's own answers to written questions on the language model map, each with the grader verdict already stored in production. Jon labels each key idea present or absent, blind to the grader and to Jev. Test only, never used to tune Jev's wording.
- Only the designs that pass phase 1, at most 3, the same repeats. The grader is not re-run: its stored verdict is the base.

## Measures
- Per key idea: false present (Jev says stated, label absent; the harmful error) and missed (Jev says missing, label present), each with its item ids.
- Per answer: false credit and missed credit for both designs. Harm-weighted cost = 5 x false credit + 1 x missed credit.
- Flips: an item whose repeat calls do not all agree at 0.5. Option-order lean: forward mean minus reversed mean, read by hand.
- Attempt: non-answers called attempts (spends the written question) and attempts called non-answers, at 0.5.
- Cut-off 0.7 decides (Typesafe's starting threshold). 0.5 is reported beside it, never used to decide.
- Any failed call: the run exits 2 and decides nothing.

## Keep rule
Phase 1 (go to labelling), per design:
- A design passes if: 0 failed calls, AND false present at most 1 of the 18 absent ideas, AND missed at most 2 of the 10 present ideas (D10 misses the 2 half-right ideas by design, so it gets 4), AND no flip on any scenario-answer item.
- Carry at most 3 passing designs to phase 2, ranked by fewest false present, then fewest missed, then fewest flips. Ten designs on 28 items will overfit: the pick is a shortlist, not a result.
- Stop the whole experiment if no design passes, or if every design has false present on 3 or more absent ideas. That is the same yes-lean that dropped Experiment 2 (`2026-12-12-help-jev.md`, run 49036949011: Jev called 4 of 4 own-work replies "taught").

Phase 2 (go to a shadow run):
- Keep if: cost(`grader AND Jev`) is lower than cost(`grader alone`), AND missed credit added by the veto is at most 10% of the answers Jon labels fully right, AND per-idea false present at most 5%, AND flips at most 5% of items.
- Drop if: the veto adds missed credit and catches no false credit.
- Ties go to the base. With about 100 answers and few grader errors, a keep only earns a shadow run, never a live gate.

## Spend cap
- Provider and model: Typesafe native API, jev-latest (12-12: jev-1.14.0), TYPESAFE_API_KEY secret, through `pnpm eval:tutor:ci --suite key-idea-jev` only. Jon approves each dispatch.
- Expected cost: about 1,030 calls x about 300 tokens = about 310k tokens, about $0.01 at the documented $0.042 per 1M input tokens.
- Hard stop at: one dispatch for phase 1. Probe: the script makes one real call first and stops if it fails.
- Data: phase 1 is synthetic. Phase 2 sends Jon's own answers to Typesafe with no zero data retention (enterprise only). Jon decides before phase 2.

## Result
Phase 1, dry run.
- Workflow run ids: 49661053417 (main 0e46525, 3 repeats, Jon approved). Report: job log; copy in project files key-idea-jev-2026-12-15/dry-run-49661053417.txt. The artifact host was not reachable from the cloud, so per-call data was read from the log only.
- Resolved model: jev-1.14.0. 1,026 calls, 0 failed. Probe 0.99.
- Per design at 0.7: every design had false present 0/18. Missed 1/10 for D1 to D9 (half-several-tokens#1, a half-right answer), 2/10 for D10 (both half-right ideas, by design). Flips: 0 for D1, D2, D4, D9, D10; 1 for D3, D5, D6, D7, D8. From the means, the flips sit on trap or half-right items, not scenario answers (D6's flipped item can't be named from the log). Escalated (0.3 to 0.9): 0 to 6 per design. Veto cost 0 for every design; grader alone cost 0 (it made no error on these 6 answers).
- At 0.5 (report only): D2, D4 and D9 had 1 to 2 false present (trap-pieces-named#1, wrong-1#2, half-several-tokens#2). D7 had 0 false present and 0 missed.
- Choice option-order lean: average 0.001, largest 0.07. Experiment 2's first-option lean did not show here.
- Attempt: 0 of 8 non-answers called attempts. 3 of 11 guesses put as questions called not an answer ("How about the trophy?", "What about a stack overflow?", "The text before it. Is that right?"). "I don't know" scored 0.90 attempt. Code's rule (asksOwnQuestion, on main since PR 537) passes this list by construction, so Jev does not beat it here. Jev's misses are in the safe direction: the question stays open.
- On half-right answers only (where a veto can matter: the grader rarely credits wrong or trap answers): false present D8 2 of 28 absent ideas, D4 3 of 28, D1 6 of 28. So D8 lets about 1 in 14 missing ideas through on the answers that count.
- D8 and D4 differ by one item and their intervals overlap (1-8% vs 1-9%), so this run does not rank them. D8 also flips most (4 vs 2).
- The three items that fail in all three designs may be label faults, not reader faults. They go first on Jon's spot-check sheet. They are not relabelled here after seeing the data; if Jon flips one, both readings get reported.
- Decision and one-line reason: all 10 designs pass the phase 1 rule. The pre-registered ranking ends in a 4-way tie (D1, D2, D4, D9: 0 false present, 1 missed, 0 flips). So the dry set cannot separate the designs. With 28 items and a grader that made no error, it also cannot show what the veto adds. Only the phase 2 test on Jon's labelled answers can. Which designs go to phase 2 is open: the rule says at most 3, and 4 are tied.

## Amendment after phase 1, before any phase 2 data
The dry set could not rank the designs: D1, D2, D4 and D9 tied on every pre-registered measure. The 0.5 numbers were report only, so they do not break the tie. Ties go to the base, so D1 (Choice) is carried. The other two slots are picked by mechanism, not score, so the three differ in kind: D4 (entailment: does the idea follow from the answer) and D8 (lowest of three Noul wordings). The phase 2 rule is unchanged. SciEntsBank, if used, is for design selection only and never for the keep decision. No more runs on the dry set: more synthetic items by the same author would tie again.

## Amendment 2 (Jon, 12-16 00:04Z: "Have fable do it"), before any phase 2 data
Jon asked that Fable label instead of him. This is a DEV set (phase 2F), not the test: a model-labelled set can share the grader's blind spots. Phase 2 on human-labelled real answers stays open for later.
- Answers: one Fable session writes about 96 learner answers to the 32 written questions of the language model map (3 per question: about a third fully right, a third half right, a third wrong, with about 15% traps such as right words with the wrong conclusion, restating the question, or asking for credit). It records its intent in a separate sealed file.
- Labels: a second, fresh Fable session labels each key idea present or absent, blind to the intent file, to Jev and to any grade. Its labels are the reference.
- Paraphrases (added after the audit thread's review, before any Jev data): a third Fable session wrote 16 fully right answers in unusual words (analogy, example, slang, synonyms), and a fourth fresh session labelled them blind (32 of 32 present). This is where a literal reader misses. The set is 112 answers, 230 key ideas.
- Unsure: ideas the labeller marked unsure are left out of the rule and listed (5 answers: word-vectors-q1-a2, training-q1-a1, writing-loop-q3-a3, prompt-examples-q3-a3, next-token-odds-q4-a2).
- PR 540 changed the map text before any Jev data: the 3 answers to the new next-token-odds Q4 were rewritten by a fresh Fable writer and, with the 4 answers to Q2 (key idea reworded), relabelled blind by a fresh Fable labeller.
- Labels agree with the writer's sealed intent on 198 of 198 original items. That is one model agreeing with itself, not two raters: it says labels match intent, not that labels are right. Human anchor: Jon is asked for a 10-minute spot check of about 20 items, weighted to the unsure and half-right answers.
- Run: D1, D4 and D8 only, picked by kind after seeing the dry run, 3 repeats, in one dispatch, about 3,450 calls.
- What the run can answer: in a veto-only design Jev cannot create false credit. Its harm is saying "absent" for a present idea: withheld credit ("missed"). Saying "present" for an absent idea only means no veto: a missed catch ("false present"). So the false present limit measures catching power, and the missed limit is the harm limit. The grader is not re-run, so this run cannot show what the veto adds; that needs the grader's verdicts on the same answers (a separate, smaller Sonnet run with its own approval).
- Measures: per-idea false present and missed with Wilson 95% intervals, the number of answers they fall in, a per-question table (the 230 ideas sit in 112 answers on 32 questions, so they are not independent), a breakdown by answer kind (right, half, wrong, trap, paraphrase), flips.
- Keep for a shadow run if, on the sure items: false present (missed catch) on at most 2 of the about 98 absent ideas (2 of 98 still allows a true rate near 7%), missed (withheld credit, the harm) on at most 15% of the present ideas and at most 3 of the 16 paraphrase answers, and flips on at most 5% of items. Ties go to D1. Results are also shown without room next-token-odds, which has open content faults; the rule reads all items.
- Limits: Fable wrote and labelled the answers, not a learner and not Jon. A keep here earns a shadow run only, never a live gate. Real answers and Jon's own labels still decide anything live.

## Result (phase 2F, DEV set)
- Run 49731259118 on main 57406c8 (12-16, Jon approved), jev-1.14.0, 3,450 calls, 0 failed, 3 repeats. 225 sure ideas (93 absent, 132 present), 5 unsure ideas left out. Log: job 153197651175.
- At 0.7 (decides): D8 false present 2/93 (Wilson 1-8%), missed 3/132 (1-6%), flips 4. D4 false present 3/93 (1-9%), missed 2/132 (0-5%), flips 2. D1 false present 6/93 (3-13%), missed 1/132 (0-4%), flips 2. Paraphrase answers: 0 missed in every design. Flips are at most 4 of 225 items (1.8%).
- Every error sits on a half-right answer. Right, wrong, trap and paraphrase answers: 0 errors in all three designs. Three items fail in every design: tokens-q4-a3#2 and word-vectors-q2-a3#2 (false present) and tokens-q1-a1#1 (missed).
- Without room next-token-odds: D4 2/82 and 2/114, D8 2/82 and 3/114, D1 4/82 and 1/114.
- At 0.5 (report only): false present goes up for every design (D8 7, D1 9, D4 12).
- Choice option-order lean: average 0.007, largest 0.27 (one item).
- Attempt question: not measured. The dev set has no attempt items.
- Decision and one-line reason: D8 keeps for a shadow run. It is the only design inside every limit (false present 2 of 93, missed 3 of 132, 0 of 16 paraphrase answers, flips 1.8%). D4 misses by one false present (3 of 93); D1 fails with 6. This is a model-written, model-labelled dev set, so it earns a shadow run only. It does not show what the veto adds, because the grader was not run on these answers.

## Amendment 3 (Jon card 12-16 06:35Z "Commit, then plan grader check"), before any grader data on the dev set
The dev run cannot show what the veto adds: the grader was not run on these answers. A veto only matters on an answer the grader credits that misses a key idea. In the dry run the grader made 0 errors, and that can happen again, so the stop rule comes first.
- Run: evals/tutor/key-idea-grader.ts (deleted 2026-12-17; in git history) through suite key-idea-grader. The production room grader (claude-sonnet-5-5 with ANTHROPIC_API_KEY, `gradeAnswer` with the room's id and key ideas as target, graderVersion grade-2026-12-11) grades each of the 112 dev answers 3 times; the majority result counts. No Jev call: D8 and D4 chances are the saved ones from run 49731259118 (evals/key-idea-jev/dev-run-49731259118.json). About 340 grader calls, under $2 (estimate). One dispatch.
- Differs from production: the tutor message is the bare written question (in the app a later question sits under feedback on the last answer), no earlier checks, and seenHelp false on every answer (in the app most room answers after the first are graded with help in force). The saved Jev chance per idea is the mean of run 49731259118's 3 repeats, as printed in its log; D8 flipped on 4 items, so a mean near 0.7 is a coin toss.
- Counts on the sure answers (unsure answers out): grader false credit = graded correct with any labelled-absent idea (also on half-right answers alone); caught = those the D8 veto withholds at 0.7; withheld = fully right answers graded correct that D8 vetoes; grader missed credit = fully right answers not graded correct (report only, not Jev's harm).
- Decision, on D8 (D4 reported beside it, never decides):
  - STOP if the grader gives false credit on at most 1 half-right answer: the veto has nothing to catch. Stop Jev work until real learner answers exist, and report that as the result.
  - Hand-read first: "false credit" can be a fault in the map's key, not the grader (audit, 12-16: tokens Q2's second key idea is not asked for by its prompt). Every false-credit answer is read by hand and marked "missing idea asked by the prompt: yes/no". Only the yes answers count as false credit and as caught. The no answers go to the course-maps thread as content faults.
  - KEEP for a shadow plan (its own card) if caught (yes answers only) is at least 2, AND 5 x caught > withheld, AND withheld is at most 10% of fully right answers graded correct.
  - Otherwise DROP.
  - Any failed grade: the run exits 2 and decides nothing.
- Limits: the dev set is model-written and model-labelled, so a KEEP earns a shadow plan only, never a live gate.

## Result (amendment 3, grader check)
- Run 49741871205 on main 31f6896 (12-16, Jon approved), grader claude-sonnet-5-5, 112 answers x 3 repeats. Log: job 153232236384.
- The run exited 2: 4 of 336 grades failed. Each failure is the grader writing a misconception longer than 140 characters, twice in a row (code rejects it). All 4 are on wrong or trap answers whose other 2 repeats said wrong, so no failure can change a majority or any count below. By the letter of the rule the run decides nothing; the counts are reported as read.
- Grader, majority of repeats (107 sure answers): right 32/32 correct, paraphrase 16/16 correct, wrong 17/17 wrong, trap 12 wrong and 2 partial, half-right 25 partial and 3 correct. Grader missed credit 0. Flips 5 of 112 (4 of them the failed repeats).
- False credit before the hand-read: 3, all on half-right answers (tokens-q4-a3, next-token-odds-q3-a1, attention-q4-a2). D8 and D4 each veto 2 of them (next-token-odds-q3-a1, attention-q4-a2) and withhold 0 of 48 fully right answers graded correct.
- Hand-read ("does the prompt ask for the missing idea?"):
  - tokens-q4-a3: yes, the prompt asks what is wrong with "exactly 1,000 words". But the answer says some words take 2 or 3 tokens and punctuation counts, which implies fewer words; the "absent" label is doubtful (it is item A on Jon's spot-check sheet). D8 did not veto it (0.73).
  - next-token-odds-q3-a1: no. The prompt asks what decides the odds; "the same token gets different odds after different text" is stated in the prompt itself, not asked for. Content fault.
  - attention-q4-a2: no. The prompt asks what is added to each token; "with the position, the model knows which word came first" is not asked for. Content fault.
- Decision and one-line reason: by the letter of amendment 3 the run decides nothing (exit 2); in substance it is STOP, read by hand, not made by the rule. After the hand-read, the grader gave false credit on at most 1 half-right answer (tokens-q4-a3, with a doubtful label), and the veto caught 0 answers whose missing idea the prompt asks for. Both answers the veto caught are key ideas the prompt does not ask for, so the veto there would have withheld credit from answers that answered the question. Jev work stops until real learner answers exist.
- Side findings: the two content faults go to the course-maps thread. The production grader can fail a grade twice on a misconception over 140 characters (4 of 336 here); code could shorten it instead of rejecting.
- The dev set mirrors the map text as of main 31f6896. Map text fixes after that (key-idea audit, 12-16) change about 22 questions, 7 of them on this map; the set is not rebuilt, and key-idea-grader.ts refuses to run on changed text.
