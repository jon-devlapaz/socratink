# Review instructions

Failure here means a learner is told they know something they don't. Always Important:

- Credit marked "on your own" after tutor help, or a grade the code did not decide.
- The tutor or a lesson gives away an answer the learner has not yet written.
- Learner words lost, shown in the wrong room, or sent to the wrong account.

Rules:

- A claim about behavior needs a file and line as evidence.
- A fix for something the tutor might write says how often it does. Count it in past `tutor-eval` run logs, which hold the chats.
- If a bug is part of a pattern, say so, so every case gets fixed.
- Skip lockfiles, generated files, and anything `pnpm check` already checks.
- Style and naming are Nits. Report five at most. Do not fix Nits in a new commit unless asked.
- One review round, then one fix round. On a second review, look only at what changed.
- If a second finding is the same kind as the first, stop patching examples. Fix the cause once, with a test that covers the whole kind. If anything Important is left after the second review, bring Jon the design choice instead of starting a third round.
