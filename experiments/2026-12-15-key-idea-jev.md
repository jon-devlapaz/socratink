# Jev checks key ideas, as a veto beside the grader (10 designs)

Date: 2026-12-15 | Owner: Jon | Status: planned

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
- `evals/key-idea-jev/dry-set.json`: 14 answers to the 4 Tokens room questions = 28 key-idea items (8 scenario answers, 6 authored traps and half-right answers), plus 20 attempt items (19 scored, 1 diagnostic). Synthetic only. Labels are Claude's, not Jon's.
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
Fill after the run.
- Workflow run ids:
- Resolved model:
- Per design at 0.7: false present x/18, missed x/10, flips x, escalated x, veto cost x (grader alone x)
- Designs carried to phase 2:
- Attempt: non-answers called attempts x/8, attempts called non-answers x/11
- Decision and one-line reason:
