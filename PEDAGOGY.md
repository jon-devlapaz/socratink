# Socratink pedagogy

How Socratink teaches, and the rules a change to the tutor must keep. The
[North Star](NORTH-STAR.md) says why. This file says how. A rule here is
settled: change it only with Jon's agreement and evidence.

Each rule names its evidence and how strong it is:

- **Strong**: replicated experiments or meta-analyses.
- **Mixed**: good studies disagree, or the effect depends on conditions.
- **Product rule**: our choice, built on nearby evidence but not tested as
  stated. We test it in our own evals.

## Words we use

- **Teach**: direct instruction. The tutor states the idea, shows a worked
  example, or demonstrates it, and the turn is marked as help (rule 5).
  Only this is teaching.
- **Guide**: help that points but does not tell, such as a hint or a
  narrower question.
- **Check**: a question the learner answers from their own memory.

Guiding is not teaching. When both carry the same name, nobody can see
whether the learner was ever told the idea. For novices, minimal guidance
works worse than direct instruction (Kirschner, Sweller and Clark 2006).
Critics answered that good inquiry teaching is heavily guided, not minimal
(Hmelo-Silver, Duncan and Chinn 2007). Separate names settle that dispute
for us: each turn says whether the tutor told or guided.
Checks and feedback also cause learning (rules 6 and 8), but they are not
teaching. The terms are a **product rule**.

## What we measure

Of the ideas the tutor taught, the share the learner later gets right
unaided. `pnpm north-star` counts it from stored checks. Success during a
session is not learning. It can rise while durable learning falls, and
learners misjudge one as the other (Soderstrom and Bjork 2015). A later,
unaided answer is the measure. **Strong.**

The count takes every idea where the learner got help, so Guide counts as
well as Teach (`src/learning/taught-then-right.ts`). Counting Teach alone
would need code to tell the two apart.

## Rules

1. **Understanding is shown, not claimed.** A level rises only on answers
   the learner gives, and at least one check is unprompted recall that does
   not follow the tutor's own explanation. "Do you understand?" is not a
   check. Learners' answers to it are very misleading (Person, Graesser,
   Magliano and Kreuz 1994). **Strong.**
2. **Ask more than tell.** Questions ask the learner to predict, explain,
   find the flaw, or apply the idea to a new case. Tutors who only prompted,
   with no explanations, got the same learning as tutors who explained (Chi
   et al. 2001). That is one study, and Kirschner, Sweller and Clark (2006)
   point the other way for novices. In our learner ruler (2026-12-07), a
   simulated learner learned more from the tutor that told more. So the
   balance of asking and telling is **Mixed**. Asking one question at a time
   is a **product rule**. It keeps the learner's working memory on one task.
3. **Teach when the learner has no footing.** "I don't know", or a miss
   that shows no footing, gets Teach: a short explanation or a worked
   example. Then
   the tutor asks again from a different angle. Worked examples help
   novices most. The gain falls, and can reverse, as the learner gains
   skill (Kalyuga, Ayres, Chandler and Sweller 2003). **Strong.**
   Partly shipped: the base prompt (`src/learning/socratic-tutor.ts`)
   explains after 2-3 failed attempts, or at once when a learner who said
   they are new answers wrong. Eval scenario `novice-wrong-guess` went from
   0/20 to 12/20 on Sol, with no knower taught early
   (`experiments/2026-12-10-teach-new-learner-after-wrong-answer-3.md`). A
   wider "no footing" wording taught knowers and was dropped (run 2).
4. **Hints only when asked.** The tutor gives a hint only when the learner
   presses Hint or asks in words ("give me a hint", "I'm stuck"). A hint
   points at the situation. It never gives the answer. **Product rule.**
   Nearby evidence: an AI that gave answers helped practice scores but
   lowered exam scores by 17%. A version limited to hints avoided the harm,
   but did not beat the group without AI (Bastani et al. 2025). Learners use
   help on demand poorly, often too little (Aleven et al. 2003). Rule 3
   catches the learner who is stuck and does not ask. Eval scenario
   `hint-only-when-asked` checks this rule.
5. **Help is marked.** Every hint, explanation, or answer is recorded as
   help, so the learner's own work stays separate from the tutor's. Success
   with help does not show learning (see "What we measure"). **Product
   rule.**
6. **Come back later.** Retrieval practice beats restudy (Roediger and
   Karpicke 2006; Rowland 2014). Spaced practice beats massed practice, and
   the best gap grows with how long the learner must remember (Cepeda et
   al. 2006). Both have the highest rating in Dunlosky et al. 2013.
   **Strong.** Code re-checks a taught idea on a later turn, without
   warning, and schedules checks on later days
   (`src/learning/check-schedule.ts`). See candidate 10 for how to order
   them. A miss on a check gets Teach and one more check in the same
   sitting (rule 3). That check is marked as help (rule 5), so only the
   next unaided check on a later day counts. A room clears only on right
   answers at least 20 hours apart (`laterDayMs`, `src/learning/skill-map.ts`),
   so an evening and the next morning are not enough. Combining retrieval until
   one right answer with spacing across days ("successive relearning")
   raised course exam scores and long-term retention (Rawson, Dunlosky
   and Sciartelli 2013).
7. **No learning styles.** Match the form of teaching to the content, never
   to the learner's claimed style. Use a diagram where the idea is spatial,
   a worked example where it is a procedure, a counter-example where it is
   a rule. That form is for every learner. Words with pictures beat words
   alone for learners in general (Mayer 2009). Never ask a learner how they
   like to learn, and never adapt to "I'm a visual learner". An onboarding
   question may ask about goal and background. Level is measured from
   answers. **Strong.** Teaching in a learner's preferred style needs a
   specific test: sort learners by style, assign methods at random, and look
   for a crossover. Almost no studies passed that test, and the ones that did
   found no gain (Pashler, McDaniel, Rohrer and Bjork 2008). Later tests with
   that design also found no gain (Rogowsky, Calhoun and Tallal 2015).
8. **Feedback is about the task, not the person.** Say what is right or
   wrong and why. A wrong mental model is never "basically right", and
   "Great try!" is not feedback. Feedback helps on average, but more than a
   third of feedback interventions lowered performance. Feedback that moves
   attention to the self helps least (Kluger and DeNisi 1996; Hattie and
   Timperley 2007). **Strong.**

## Who owns what

- **Code** owns structure across turns: which idea is next, re-checks and
  spacing, evidence, and the skill map (`src/learning/step.ts`,
  `src/learning/skill-map.ts`).
- **The tutor model** owns each turn: the words of one question, hint, or
  explanation (`src/learning/chat-policy.ts`).
- **Evals and real learners** judge offline. No live model grades the
  tutor.

## How a teaching change lands

One change at a time. Each change needs an eval scenario and a paired run
against main (`pnpm eval:tutor:live --only <scenario>`). Keep the change only
if the score moves. Ask Jon before a paid run. Expect small gains: in
experiments, human tutoring raises scores by about 0.3 standard deviations
(Nickow, Oreopoulos and Quan 2020).

## Candidate rules

A candidate is not settled. It moves to Rules only if a paired run against
main keeps it (see "How a teaching change lands").

9. **Study the miss** (**Mixed**).

   > When a wrong answer comes from a model the learner holds, not a guess or
   > "I don't know", the tutor does not only correct it. First it asks the
   > learner to run their own model on a case where it fails. When the right
   > idea is clear, it asks the learner to say in their own words what was
   > wrong with their first answer, before the next idea. Ask for the steps
   > the learner took, never "why did you think that?". This is the one
   > question for that turn, and it is the narrower question after a first
   > miss. It adds at most one turn per idea. Skip it after a miss with no
   > footing (rule 3 teaches) and after a Hint press.

   Explaining why wrong answers are wrong, as well as why right ones are
   right, beat explaining only right ones (Siegler 2002; Durkin and
   Rittle-Johnson 2012). Prompts to self-explain help, g = 0.55 across 64
   reports (Bisra et al. 2018). Texts that name a misconception and refute it
   beat texts that do not, g = 0.41 (Schroeder and Kucera 2022). Training
   that invites errors beat training that avoids them, d = 0.44, and
   d = 0.80 on tasks unlike the training (Keith and Frese 2008). Errors held
   with high confidence are corrected most readily, when feedback follows
   (Metcalfe 2017). Limits: learners with low prior knowledge learned better
   from correct examples only (Große and Renkl 2007), so this is for misses
   with footing. Most studies use errors in worked examples, not the
   learner's own errors in a chat. People report the causes of their own
   choices poorly (Nisbett and Wilson 1977), so the tutor asks for steps, not
   reasons. The exact move is a **product rule** until our eval tests it.

10. **Mix the later checks** (**Mixed**).

    > On a later day, when ideas from more than one room are due, the checks
    > mix them and do not name the room first. The learner must find which
    > idea fits before they use it. Re-checks in the same session stay in
    > their room.

    In 54 seventh-grade maths classes, practice that mixed problem types
    scored 61% on a surprise test a month later. Practice blocked by type
    scored 38%, d = 0.83 (Rohrer, Dedrick, Hartwig and Cheung 2020). The
    authors credit the gain to choosing which method fits, not to running
    it. But mixing also spaced each problem type, so part of the gain may be
    rule 6, which Socratink already has. Across
    59 studies, mixing helped on average, g = 0.42. It helped most when the
    categories look alike, and blocking won for word lists, g = -0.39
    (Brunmair and Richter 2019). Limits: most studies use maths problems or
    visual categories, and the effect needs rooms whose ideas can be
    confused. One learner gives few later checks, so a comparison in
    `pnpm north-star` needs a plan for how many checks decide it. The exact
    move is a **product rule** until that comparison keeps it.

## Open questions

- **Teach first or ask first** (**Mixed**). Problem solving before
  instruction beat the reverse, g = 0.36, across 53 studies (Sinha and
  Kapur 2021). For ideas with many connected parts, teaching first won
  (Ashman, Kalyuga and Sweller 2020).
- How strictly code, not the model, chooses teach or ask on a turn.
- **Ask for confidence before a check.** A "how sure are you?" before a
  later check, compared with the result, could train the learner to judge
  their own knowledge. Training in self-regulated learning helps, mean
  effect 0.69 across 357 effects (Dignath and Büttner 2008). Those programs
  trained planning and monitoring over weeks, not one rating. Effects were
  larger when researchers, not regular teachers, ran them. The prompt also
  adds a step to every check.
- **How hard checks should be, and how a session ends.** A session that
  ends on a miss may make the learner less likely to come back, which
  rule 6 needs. The often-cited "85% rule" (Wilson, Shenhav, Straccia and
  Cohen 2019) comes from simulated learners and models, not from tests
  with people, so it does not settle this. The voice gauntlet prototype
  (`experiments/2026-12-08-voice-gauntlet.md`) keeps a learner climbing
  after a missed re-check, and ends a run only on a miss in new ground.
  That is a **product rule** until real later-day use tests it.
- **Checks in a new setting.** A later check could put an idea in a setting
  the learner has not seen, to test transfer. It is harder to grade, so it
  waits until `pnpm north-star` is trusted.

## References

- Aleven, Stahl, Schworm, Fischer, Wallace (2003). Help seeking and help
  design in interactive learning environments. *Review of Educational
  Research* 73(3). [doi:10.3102/00346543073003277](https://doi.org/10.3102/00346543073003277)
- Ashman, Kalyuga, Sweller (2020). Problem-solving or explicit
  instruction: which should go first when element interactivity is high?
  *Educational Psychology Review* 32(1). [doi:10.1007/s10648-019-09500-5](https://doi.org/10.1007/s10648-019-09500-5)
- Bisra, Liu, Nesbit, Salimi, Winne (2018). Inducing self-explanation: a
  meta-analysis. *Educational Psychology Review* 30(3). [doi:10.1007/s10648-018-9434-x](https://doi.org/10.1007/s10648-018-9434-x)
- Bastani et al. (2025). Generative AI without guardrails can harm learning.
  *PNAS* 122(26). [doi:10.1073/pnas.2422633122](https://doi.org/10.1073/pnas.2422633122)
- Brunmair, Richter (2019). Similarity matters: a meta-analysis of
  interleaved learning and its moderators. *Psychological Bulletin*
  145(11). [doi:10.1037/bul0000209](https://doi.org/10.1037/bul0000209)
- Cepeda, Pashler, Vul, Wixted, Rohrer (2006). Distributed practice in
  verbal recall tasks. *Psychological Bulletin* 132(3). [doi:10.1037/0033-2909.132.3.354](https://doi.org/10.1037/0033-2909.132.3.354)
- Chi, Siler, Jeong, Yamauchi, Hausmann (2001). Learning from human
  tutoring. *Cognitive Science* 25(4). [doi:10.1016/S0364-0213(01)00044-1](https://doi.org/10.1016/S0364-0213%2801%2900044-1)
- Dignath, Büttner (2008). Components of fostering self-regulated learning
  among students: a meta-analysis on intervention studies at primary and
  secondary school level. *Metacognition and Learning* 3(3). [doi:10.1007/s11409-008-9029-x](https://doi.org/10.1007/s11409-008-9029-x)
- Dunlosky, Rawson, Marsh, Nathan, Willingham (2013). Improving students'
  learning with effective learning techniques. *Psychological Science in the
  Public Interest* 14(1). [doi:10.1177/1529100612453266](https://doi.org/10.1177/1529100612453266)
- Durkin, Rittle-Johnson (2012). The effectiveness of using incorrect
  examples to support learning about decimal magnitude. *Learning and
  Instruction* 22(3), 206-214.
- Große, Renkl (2007). Finding and fixing errors in worked examples: can
  this foster learning outcomes? *Learning and Instruction* 17(6). [doi:10.1016/j.learninstruc.2007.09.008](https://doi.org/10.1016/j.learninstruc.2007.09.008)
- Hattie, Timperley (2007). The power of feedback. *Review of Educational
  Research* 77(1). [doi:10.3102/003465430298487](https://doi.org/10.3102/003465430298487)
- Hmelo-Silver, Duncan, Chinn (2007). Scaffolding and achievement in
  problem-based and inquiry learning: a response to Kirschner, Sweller, and
  Clark (2006). *Educational Psychologist* 42(2). [doi:10.1080/00461520701263368](https://doi.org/10.1080/00461520701263368)
- Kalyuga, Ayres, Chandler, Sweller (2003). The expertise reversal effect.
  *Educational Psychologist* 38(1). [doi:10.1207/s15326985ep3801_4](https://doi.org/10.1207/s15326985ep3801_4)
- Keith, Frese (2008). Effectiveness of error management training: a
  meta-analysis. *Journal of Applied Psychology* 93(1). [doi:10.1037/0021-9010.93.1.59](https://doi.org/10.1037/0021-9010.93.1.59)
- Kirschner, Sweller, Clark (2006). Why minimal guidance during
  instruction does not work. *Educational Psychologist* 41(2). [doi:10.1207/s15326985ep4102_1](https://doi.org/10.1207/s15326985ep4102_1)
- Kluger, DeNisi (1996). The effects of feedback interventions on
  performance. *Psychological Bulletin* 119(2). [doi:10.1037/0033-2909.119.2.254](https://doi.org/10.1037/0033-2909.119.2.254)
- Mayer (2009). *Multimedia Learning*, 2nd ed. Cambridge University Press. [doi:10.1017/CBO9780511811678](https://doi.org/10.1017/CBO9780511811678)
- Metcalfe (2017). Learning from errors. *Annual Review of Psychology* 68. [doi:10.1146/annurev-psych-010416-044022](https://doi.org/10.1146/annurev-psych-010416-044022)
- Nickow, Oreopoulos, Quan (2020). The impressive effects of tutoring on
  PreK-12 learning. NBER Working Paper 27476 (0.37 SD; a later revision
  reports 0.29 SD). [nber.org/papers/w27476](https://www.nber.org/papers/w27476)
- Nisbett, Wilson (1977). Telling more than we can know: verbal reports on
  mental processes. *Psychological Review* 84(3). [doi:10.1037/0033-295X.84.3.231](https://doi.org/10.1037/0033-295X.84.3.231)
- Pashler, McDaniel, Rohrer, Bjork (2008). Learning styles: concepts and
  evidence. *Psychological Science in the Public Interest* 9(3). [doi:10.1111/j.1539-6053.2009.01038.x](https://doi.org/10.1111/j.1539-6053.2009.01038.x)
- Person, Graesser, Magliano, Kreuz (1994). Inferring what the student knows
  in one-to-one tutoring. *Learning and Individual Differences* 6(2). [doi:10.1016/1041-6080(94)90010-8](https://doi.org/10.1016/1041-6080%2894%2990010-8)
- Roediger, Karpicke (2006). Test-enhanced learning. *Psychological Science*
  17(3). [doi:10.1111/j.1467-9280.2006.01693.x](https://doi.org/10.1111/j.1467-9280.2006.01693.x)
- Rawson, Dunlosky, Sciartelli (2013). The power of successive
  relearning: improving performance on course exams and long-term
  retention. *Educational Psychology Review* 25(4). [doi:10.1007/s10648-013-9240-4](https://doi.org/10.1007/s10648-013-9240-4)
- Rogowsky, Calhoun, Tallal (2015). Matching learning style to instructional
  method. *Journal of Educational Psychology*. [doi:10.1037/a0037478](https://doi.org/10.1037/a0037478)
- Rohrer, Dedrick, Hartwig, Cheung (2020). A randomized controlled trial
  of interleaved mathematics practice. *Journal of Educational Psychology*
  112(1). [doi:10.1037/edu0000367](https://doi.org/10.1037/edu0000367)
- Rowland (2014). The effect of testing versus restudy on retention.
  *Psychological Bulletin* 140(6). [doi:10.1037/a0037559](https://doi.org/10.1037/a0037559)
- Schroeder, Kucera (2022). Refutation text facilitates learning: a
  meta-analysis of between-subjects experiments. *Educational Psychology
  Review* 34(2). [doi:10.1007/s10648-021-09656-z](https://doi.org/10.1007/s10648-021-09656-z)
- Siegler (2002). Microgenetic studies of self-explanation. In Granott,
  Parziale (eds.), *Microdevelopment*. Cambridge University Press. [kilthub.cmu.edu](https://kilthub.cmu.edu/articles/journal_contribution/Microgenetic_Studies_of_Self-Explanation/6617111)
- Sinha, Kapur (2021). When problem solving followed by instruction works.
  *Review of Educational Research* 91(5). [doi:10.3102/00346543211019105](https://doi.org/10.3102/00346543211019105)
- Soderstrom, Bjork (2015). Learning versus performance. *Perspectives on
  Psychological Science* 10(2). [doi:10.1177/1745691615569000](https://doi.org/10.1177/1745691615569000)
- Wilson, Shenhav, Straccia, Cohen (2019). The Eighty Five Percent Rule
  for optimal learning. *Nature Communications* 10. [doi:10.1038/s41467-019-12552-4](https://doi.org/10.1038/s41467-019-12552-4)
