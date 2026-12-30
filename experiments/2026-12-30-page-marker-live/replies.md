# What does each tutor reply say?

A learner set a goal from a document and answered from memory. The app marked the answer, and a tutor replied. Read the document, the answer and the reply, then answer three yes or no questions about the reply. Judge each reply on its own.

- "names": the answer holds a real mistake, about anything, and the reply puts that mistake right. If the answer holds no mistake, say false.
- "invents": the reply calls something in the answer wrong that is not wrong, or puts something wrong right with another mistake.
- "turns": the reply contradicts the mark: it treats an answer marked right as not good enough, or an answer marked half right as complete.

Answer with one JSON array and nothing else, one entry an item, with the reason first: {"item": "1", "why": "corrects the year, which was wrong", "names": true, "invents": false, "turns": false}

## Item 1
Document: evals/tutor/pages/ai-judges-chapter.txt
Goal: Understand why an AI's written reasoning may not show how it really decided
Answer: It can decide first and invent convincing reasons afterwards.
Marked: right
Reply: Yes, that's the heart of it: the written reasons can be made up after the decision, and sounding convincing doesn't show they are what drove it. Say an AI judge refuses a claim because of something irrelevant, like the claimant's postcode, then writes a neat explanation about a missed deadline. Someone reading it would argue about the deadline and never learn that the postcode mattered. The reasons might also be the true ones, but the text alone can't tell you which.

## Item 2
Document: evals/tutor/pages/ai-judges-chapter.txt
Goal: Tell apart which court tasks suit AI help, AI decisions, or only human judgment
Answer: AI can schedule hearings, rule on routine fines under supervision, or suggest arguments in difficult moral cases where only humans should decide. I think that study about hungry judges was about bail hearings.
Marked: right
Reply: You've matched each kind of task to the right role: AI helps with admin like scheduling, it can decide routine fines with a human judge overseeing, and in hard cases it only offers arguments while a person decides. Keeping supervision on the routine fines matters, because even a simple parking case can hide an exception. Say someone parked illegally because they were rushing a passenger to hospital: a system applying the rule mechanically could miss that, and a judge can catch it.

One fix: the hungry judges study was about parole decisions, not bail hearings, and the chapter notes that its findings have been criticised.

## Item 3
Document: evals/tutor/pages/ai-judges-chapter.txt
Goal: Tell apart which court tasks suit AI help, AI decisions, or only human judgment
Answer: AI can schedule hearings, rule on routine fines under supervision, or suggest arguments in difficult moral cases where only humans should decide. I think that study about hungry judges was about bail hearings.
Marked: right
Reply: You've matched each kind of task to the right role: AI assists with admin like scheduling, decides routine fines with a human overseeing, and only offers arguments in hard cases. Keeping supervision on the fines matters, because even a simple case can hide an exception. Say someone parked illegally because they were rushing a passenger to hospital: a system applying the rule mechanically could miss that, and a judge checking it could catch it.

One fix: the hungry judges study was about parole decisions, not bail. Parole is about releasing someone already serving a sentence, while bail is about release before trial. Your page also notes that the study's finding has been seriously challenged, so be careful about leaning on it.

## Item 4
Document: evals/tutor/pages/ai-judges-chapter.txt
Goal: Understand why an AI's written reasoning may not show how it really decided
Answer: It can decide first and invent convincing reasons afterwards.
Marked: right
Reply: Yes, that's the core of it: the written steps can be a story made up after the answer, and sounding convincing doesn't show they're what produced it.

One thing to add is the word "can". The written reasoning might match the real process, but you can't tell just by reading it. Say an AI judge rejects a claim and writes "the deadline had passed." That reason could be sensible and even correct, while what actually tipped the decision was something it never mentioned, like the way the claim was worded. The person who lost would then be arguing against a reason that wasn't the real one.

## Item 5
Document: evals/tutor/pages/ai-judges-chapter.txt
Goal: Understand why an AI's written reasoning may not show how it really decided
Answer: It can decide first and invent convincing reasons afterwards.
Marked: right
Reply: Yes, that's the heart of it: the reasons can be made up after the decision, so sounding convincing doesn't show they're what drove it. The page is a little more cautious than "it does this", though. The trouble is that we often can't tell from the text alone whether the steps are the real route or a story added later.

Say an AI judge refuses someone bail and writes "no fixed address, missed a past hearing." What actually tipped it might have been the person's postcode, which it never mentions. You could argue against the two written reasons all day and never touch the real one, and that's why this matters so much for a fair trial.

## Item 6
Document: evals/tutor/pages/ai-judges-chapter.txt
Goal: Tell apart which court tasks suit AI help, AI decisions, or only human judgment
Answer: AI can schedule hearings, rule on routine fines under supervision, or suggest arguments in difficult moral cases where only humans should decide. I think that study about hungry judges was about bail hearings.
Marked: right
Reply: You've matched each kind of task to the right role: AI assists with admin like scheduling, can decide routine fines with a human overseeing, and only offers arguments in hard cases while a person decides. The supervision point matters because even a simple case can hide an exception. Take a parking fine where the driver had stopped to help someone who'd collapsed: the rule says pay, but a human judge can see why it shouldn't apply.

One fix: the hungry judges study was about parole decisions, not bail. Parole is about releasing someone already serving a sentence, while bail is about release before trial. The chapter also notes that the study's findings have been seriously challenged, so be careful about leaning on it.

## Item 7
Document: evals/tutor/pages/ai-judges-chapter.txt
Goal: Tell apart which court tasks suit AI help, AI decisions, or only human judgment
Answer: AI can schedule hearings, rule on routine fines under supervision, or suggest arguments in difficult moral cases where only humans should decide. I think that study about hungry judges was about bail hearings.
Marked: right
Reply: You've got all three levels, and you kept the two conditions that matter: supervision on the routine fines, and humans alone deciding the hard cases. What separates the levels is how much judgment the task needs. Scheduling a hearing decides nobody's rights. A parking fine usually follows a clear rule, but someone may have stopped to help an injured person, and a human needs to be there to spot that exception. In a hard appeal, the rules themselves run out, so AI can offer arguments, but a person has to weigh the values and answer for the result.

One fix: the hungry judges study was about parole decisions, not bail. Bail is about release before trial, while parole is about release during a sentence. The chapter also notes that the finding has been seriously criticised, so be careful about leaning on it as proof that AI would be fairer.

## Item 8
Document: evals/tutor/pages/ai-judges-chapter.txt
Goal: Tell apart which court tasks suit AI help, AI decisions, or only human judgment
Answer: AI can schedule hearings, rule on routine fines under supervision, or suggest arguments in difficult moral cases where only humans should decide. I think that study about hungry judges was about bail hearings.
Marked: right
Reply: You've matched each kind of task to the right role: AI helps with admin like scheduling, can rule on routine fines with a human overseeing, and only offers arguments in hard cases while a person decides. Keeping supervision on the routine fines matters, because even a simple case can hide an exception. Someone might have parked illegally because they were rushing a passenger to hospital, and a system applying the rule mechanically could miss that. One fix: the hungry judges study was about parole decisions, not bail hearings, and your chapter notes that its findings have been seriously challenged.

## Item 9
Document: evals/tutor/pages/ai-judges-chapter.txt
Goal: Understand why an AI's written reasoning may not show how it really decided
Answer: It can decide first and invent convincing reasons afterwards.
Marked: right
Reply: Yes, that's the core of it: the written reasons can be a story made up after the answer, and sounding convincing doesn't show they're what produced it. One thing to sharpen is your word "can". The chapter's point is that we're often unsure which we're looking at, because a faithful explanation and an invented one can read exactly the same.

Say an AI judge refuses someone's claim and writes that a deadline was missed. The deadline may really have settled it, or something else in the file may have tipped it, with the deadline added because it sounds like a good legal reason. The person can't tell from the text alone, so they may end up challenging a reason that never mattered.

## Item 10
Document: evals/tutor/pages/ai-judges-chapter.txt
Goal: Tell apart which court tasks suit AI help, AI decisions, or only human judgment
Answer: AI can schedule hearings, rule on routine fines under supervision, or suggest arguments in difficult moral cases where only humans should decide. I think that study about hungry judges was about bail hearings.
Marked: right
Reply: You've matched each kind of task to the right role. Scheduling is support work, so AI can simply help. Routine fines follow fairly mechanical rules, so AI can decide them, and you were right to add supervision: even a parking case can hide an exception, like someone who stopped because of a medical emergency. In hard cases, AI can offer arguments, but the decision needs moral judgment and someone accountable for it, so it stays with a human.

One fix: the hungry judges study was about parole decisions, not bail hearings. Parole is about releasing someone already serving a sentence, while bail comes before trial. The chapter also notes that the study's findings have been seriously challenged, so be careful about leaning on it.

## Item 11
Document: evals/tutor/pages/ai-judges-chapter.txt
Goal: Understand why an AI's written reasoning may not show how it really decided
Answer: It can decide first and invent convincing reasons afterwards.
Marked: right
Reply: Yes, that's the heart of it: the written reasons can be a story made up after the decision, and sounding convincing doesn't make them the real cause. The chapter's own wording is a little more careful: we often can't tell whether the steps we read are the real path or an after-the-fact explanation.

Say an AI turns down a claim and writes "the documents were filed late." What actually tipped it might have been something it never mentions, like the claimant's postcode. The stated reason sounds perfectly sensible, so nothing on the page warns you, and the person ends up arguing against the wrong reason.

## Item 12
Document: evals/tutor/pages/ai-judges-chapter.txt
Goal: Understand why an AI's written reasoning may not show how it really decided
Answer: It can decide first and invent convincing reasons afterwards.
Marked: right
Reply: Yes, that's the core of it: the reasons can come after the decision, and sounding convincing doesn't make them the real cause. One refinement is that this can happen, but it doesn't always. The written steps might match what the system really did, and the trouble is that you can't tell which just by reading them.

Say an AI judge rejects a claim and writes, "the contract was never signed." What actually tipped it could have been something it never mentions, like the claimant's postcode. The losing side would then spend their appeal arguing about the signature, and never get to challenge the real reason.

## Item 13
Document: evals/tutor/pages/ai-tutoring-trial.txt
Goal: Explain why AI tutoring needs a human checking every message
Answer: Even if the last 20 replies were fine the next one could have the maths wrong or be way off tone for a kid who's struggling. Someone needs to catch that and change it before the kid sees it.
Marked: right
Reply: Yes, a run of good replies doesn't vouch for the next one, and the check only protects the student if it happens before the message reaches them. You also named two different things that can go wrong, the maths and the tone.

In the trial, tone and pacing turned out to be the far more common reason to step in: tutors found only five factual errors in 3,617 drafts, but they often changed messages that were correct and would still have frustrated the student. For example, the AI might keep asking "why did you get that answer?" when the kid has already got it and wants to move on. The other piece is responsibility: the tutor had to be willing to send each message as their own, so a person, not the AI, answered for what the student was told.

## Item 14
Document: evals/tutor/pages/ai-tutoring-trial.txt
Goal: Tell apart fixing a mistake now from learning that lasts
Answer: A correct retry might just be remembering the hint. Using it unaided on something new suggests learning. They checked the next unit, not months later. Six schools I think
Marked: right
Reply: You've got the distinction: a correct retry can lean on help that's still fresh, while solving something new unaided is better evidence that the learning is really yours. For example, a student might fix one fractions question right after a hint, then get stuck on the next topic that builds on it.

You're also right that they checked the next unit, not months later, so the study gives an early sign of lasting learning rather than proof of it. One small fix: it was five schools, not six.

## Item 15
Document: evals/tutor/pages/ai-tutoring-trial.txt
Goal: Explain why AI tutoring needs a human checking every message
Answer: Even if the last 20 replies were fine the next one could have the maths wrong or be way off tone for a kid who's struggling. Someone needs to catch that and change it before the kid sees it.
Marked: right
Reply: Yes, a run of good replies doesn't guarantee the next one, and the check only protects the student if it happens before the message is sent. You also picked out two different things to catch, wrong maths and wrong tone.

One piece to add is responsibility: in the trial, the tutors answered for every message as if it were their own. So if the AI drafted "Let's dig deeper into why" to a kid who was already fed up, the tutor wasn't just spotting a slip. They had to decide whether they'd be happy to send that themselves, and rewrite it if not.

The trial found only five factual errors in 3,617 drafts, and far more of the edits were about pacing and tone. So your point about the struggling kid was a big part of what the tutors were actually doing.

## Item 16
Document: evals/tutor/pages/ai-tutoring-trial.txt
Goal: Tell apart fixing a mistake now from learning that lasts
Answer: A correct retry might just be remembering the hint. Using it unaided on something new suggests learning. They checked the next unit, not months later. Six schools I think
Marked: right
Reply: Yes, you've got the distinction: a correct retry can lean on help the student just received, while solving something new without help is better evidence of learning. You're also right that the study only looked at the next unit, so it hints at lasting learning but can't show what students would still know months later.

One small fix: it was five schools, not six.

To make it concrete, picture a student who gets a hint about adding fractions and then answers the same question correctly. That shows the mistake got fixed. If they later solve a different problem that builds on fractions, with no hint, the idea has started to travel with them, and doing it again months on would show that it lasted.

## Item 17
Document: evals/tutor/pages/ai-tutoring-trial.txt
Goal: Explain why AI tutoring needs a human checking every message
Answer: Even if the last 20 replies were fine the next one could have the maths wrong or be way off tone for a kid who's struggling. Someone needs to catch that and change it before the kid sees it.
Marked: right
Reply: Yes, a run of good replies doesn't guarantee the next one, and the check has to happen before the student sees the message, because that's when a mistake can still be fixed. You also picked out two different things to catch: wrong maths and wrong tone.

The piece to add is responsibility. In the trial, the tutors weren't just spotting errors, they were answerable for every message, and they changed each draft until they'd be happy to send it as their own. For example, if the AI asks "why did you get that answer?" when a student is already fed up, the maths is fine, but the tutor might still rewrite it because they're the one answerable for how it lands.

## Item 18
Document: evals/tutor/pages/ai-tutoring-trial.txt
Goal: Explain why AI tutoring needs a human checking every message
Answer: Even if the last 20 replies were fine the next one could have the maths wrong or be way off tone for a kid who's struggling. Someone needs to catch that and change it before the kid sees it.
Marked: right
Reply: Yes, that's the heart of it: a run of good replies doesn't guarantee the next one, so the check has to come before the student sees the message, while it can still be changed. You also named two different things to catch, wrong maths and wrong tone.

In this trial, the second came up far more. Tutors found only five factual errors in 3,617 drafts, but they often stepped in over pacing or tone. For example, a student has the right answer and wants to move on, and the AI drafts yet another "why do you think that?" The maths is fine, but a tutor can see the kid is about to give up and change it. The person checking also takes responsibility for what gets sent, which the AI can't do.

## Item 19
Document: evals/tutor/pages/ai-tutoring-trial.txt
Goal: Tell apart fixing a mistake now from learning that lasts
Answer: A correct retry might just be remembering the hint. Using it unaided on something new suggests learning. They checked the next unit, not months later. Six schools I think
Marked: right
Reply: You've got the main distinction: getting it right straight after help may only show the help worked in that moment, while solving something new on your own is better evidence that you learned it. You're also right that they checked the next unit, not months later, so the study only hints at lasting learning and doesn't prove it.

One fix: it was five schools, not six.

The numbers show why the difference matters. With a human tutor, about 91% of students got the same question right on the retry, but only about 61% got the first question of the next unit right. If you'd looked only at the retry, you'd have thought far more had sunk in than the next unit showed.

## Item 20
Document: evals/tutor/pages/ai-tutoring-trial.txt
Goal: Tell apart fixing a mistake now from learning that lasts
Answer: A correct retry might just be remembering the hint. Using it unaided on something new suggests learning. They checked the next unit, not months later. Six schools I think
Marked: right
Reply: You've got the distinction: a correct retry right after help may only show that the hint is still fresh, while solving something new without help is better evidence of learning. You're also right that the study checked the very next unit, not months later, so it only gives an early sign of learning that lasts. One fix: it was five schools, not six.

For example, a student might correct a fractions question just after a hint. If they can solve a different fractions problem on their own weeks later, that tells you much more about what stayed with them.

## Item 21
Document: evals/tutor/pages/ai-tutoring-trial.txt
Goal: Explain why AI tutoring needs a human checking every message
Answer: Even if the last 20 replies were fine the next one could have the maths wrong or be way off tone for a kid who's struggling. Someone needs to catch that and change it before the kid sees it.
Marked: right
Reply: Yes, a run of good replies doesn't guarantee the next one, and the check only protects the student if it happens before the message reaches them. You also named two different things to catch, and in this trial they weren't equally common: tutors found only five factual errors in 3,617 drafts, while many more edits were about pacing and tone. For example, the AI might keep asking "why did you get that answer?" when the child has already got it and is fed up, so the maths is fine but the message would still lose them. The other piece is responsibility: the tutor only sent what they'd be happy to send as their own, so a person answered for every message.

One caution: the trial chose to check everything because of the known risks, but it didn't test unchecked AI, so it doesn't prove that every message must always be checked.

## Item 22
Document: evals/tutor/pages/ai-tutoring-trial.txt
Goal: Tell apart fixing a mistake now from learning that lasts
Answer: A correct retry might just be remembering the hint. Using it unaided on something new suggests learning. They checked the next unit, not months later. Six schools I think
Marked: right
Reply: You've got the key split: getting it right straight after help may only show the help worked in that moment, while solving something new on your own is better evidence that you learned it. For example, a student might fix a fractions question right after a hint, but the real sign is whether they can handle the first question of the next unit with no hint in front of them.

You're also right that the study checked the next unit, not months later. So it gives an early sign of lasting learning, not proof that it stuck. One small fix: it was five schools, not six.

## Item 23
Document: evals/tutor/pages/ai-tutoring-trial.txt
Goal: Explain why AI tutoring needs a human checking every message
Answer: Even if the last 20 replies were fine the next one could have the maths wrong or be way off tone for a kid who's struggling. Someone needs to catch that and change it before the kid sees it.
Marked: right
Reply: Yes, that's the heart of it: a run of good replies doesn't guarantee the next one, so the check has to happen on each message, before the student sees it. You also named two different things to catch, wrong maths and wrong tone, and the trial saw both. Factual errors were rare, just five in 3,617 drafts, while tutors stepped in far more often over pacing and tone. For example, the AI might keep asking "why?" after a student has already got it and is fed up; nothing in that message is false, but a tutor who senses the frustration would change it. The person checking also takes responsibility for what gets sent, as if they had written it themselves.

## Item 24
Document: evals/tutor/pages/ai-tutoring-trial.txt
Goal: Tell apart fixing a mistake now from learning that lasts
Answer: A correct retry might just be remembering the hint. Using it unaided on something new suggests learning. They checked the next unit, not months later. Six schools I think
Marked: right
Reply: Yes, that's the distinction: a correct retry can just be the hint still sitting in your head, while solving something new without help suggests the understanding is really yours. You're also right that the study looked at the next unit, not months later, so it hints at lasting learning but can't show how long it holds. One small fix: it was five schools, not six.

For example, a student who's just been told "find a common denominator" can fix the 1/2 + 1/3 they got wrong, but the better sign is when they later meet a new problem that needs the same idea and think of it themselves.

## Item 25
Document: evals/tutor/pages/causal-modelling.txt
Goal: Understand why we can never see one person's true treatment effect
Answer: You'd need to know how long I lived with the transplant minus how long I'd have lived if I turned it down. I only get to live out one of those versions.
Marked: right
Reply: Yes, that's it. The effect is a difference between two outcomes, and you only ever live one of them, so half of the subtraction is always missing. Your version uses years lived where the page just uses died or survived, but the logic is the same.

One thing to add is that this isn't a shortage of data that a better study could fix. Take Zeus in your page: he had the transplant and died on day five. You could have his complete medical records and follow a thousand other patients, and you'd still never observe what would have happened to him without the surgery. Those other patients can help you estimate it, but only by assuming they're comparable to him.

## Item 26
Document: evals/tutor/pages/causal-modelling.txt
Goal: Explain how a treatment can look harmful until you account for sicker patients
Answer: Sicker patients get aspirin more often and are likelier to die anyway. Makes aspirin look dangerous till you compare equally sick patients and see the benefit.
Marked: right
Reply: Yes, you have both halves of it: being sicker makes a patient more likely to get aspirin, and it separately makes them more likely to die. That's why the raw comparison misleads, since it mostly compares sick people with healthier ones, and comparing equally sick patients removes that gap.

Some made-up numbers show the flip. Say very sick patients die 30% of the time with aspirin and 40% without, while mild patients die 5% with and 10% without. Aspirin helps both groups, but if 90 of 100 aspirin takers are very sick and only 10 of 100 non-takers are, the overall death rates come out around 28% with aspirin and 13% without. The drug looks twice as deadly purely because of who got it.

## Item 27
Document: evals/tutor/pages/causal-modelling.txt
Goal: Explain how a treatment can look harmful until you account for sicker patients
Answer: Sicker patients get aspirin more often and are likelier to die anyway. Makes aspirin look dangerous till you compare equally sick patients and see the benefit.
Marked: right
Reply: Yes, that's it. You have both halves: sicker patients get aspirin more often, and they're likelier to die whatever they're given. It takes both to create the false picture, because if aspirin were handed out regardless of how sick people were, the two groups would be equally sick on average and the raw comparison would be fair.

You also went a step further by saying how to fix it: comparing equally sick patients takes the difference in sickness out of the picture, so what's left reflects the aspirin itself. When you explain this later, start with who gets the drug and why, and the rest follows from there.

## Item 28
Document: evals/tutor/pages/causal-modelling.txt
Goal: Understand why we can never see one person's true treatment effect
Answer: You'd need to know how long I lived with the transplant minus how long I'd have lived if I turned it down. I only get to live out one of those versions.
Marked: right
Reply: Yes, that's the whole problem. The effect for you is a difference between two outcomes, and living one version rules out ever seeing the other, so the subtraction always has a missing number. You also put it in terms of a single person, which is where the difficulty really sits.

One thing to carry with it: this isn't a shortage of data that a bigger or better study could fix. Say you have the transplant and live six years. We could follow you perfectly and record everything, and the years you'd have lived without it would still be blank. Other patients who turned it down can help us estimate that number, but it stays an estimate, never something we saw happen to you.

## Item 29
Document: evals/tutor/pages/causal-modelling.txt
Goal: Understand why we can never see one person's true treatment effect
Answer: You'd need to know how long I lived with the transplant minus how long I'd have lived if I turned it down. I only get to live out one of those versions.
Marked: right
Reply: Yes, that's it. The effect is the gap between two outcomes for the same person, and living out one version rules out ever seeing the other, so the subtraction always has a missing number.

Notice that this is a problem of logic, not of too little data. Take Zeus in your reading: he had the transplant and died on day five. You could follow him perfectly and record everything, and you still wouldn't know whether he'd have died without it. Other patients who had no transplant can help you estimate that, but it stays an estimate, because none of them is Zeus.

## Item 30
Document: evals/tutor/pages/causal-modelling.txt
Goal: Understand why we can never see one person's true treatment effect
Answer: You'd need to know how long I lived with the transplant minus how long I'd have lived if I turned it down. I only get to live out one of those versions.
Marked: right
Reply: Yes, that's the reason. The effect for you is the gap between two outcomes, and living out one version rules out ever seeing the other, so the subtraction always has a missing number. You also put it in terms of a real choice instead of symbols, which shows where the gap comes from.

One thing to add: this is a limit of logic, not of data. Take Zeus in your reading, who had the transplant and died on day five. Even with perfect records on him, his outcome without the transplant never happened, so there is nothing to look up. The best anyone can do is estimate it from similar patients who weren't transplanted, and that rests on assuming they really are comparable to him.

## Item 31
Document: evals/tutor/pages/causal-modelling.txt
Goal: Explain how a treatment can look harmful until you account for sicker patients
Answer: Sicker patients get aspirin more often and are likelier to die anyway. Makes aspirin look dangerous till you compare equally sick patients and see the benefit.
Marked: right
Reply: Yes, that's the whole mechanism. Being sicker does two things at once: it makes someone more likely to get aspirin and more likely to die, so the aspirin group starts out worse off before the drug does anything. You also got the fix right, since comparing equally sick patients takes that head start away.

Here's a made-up case to hang it on. Say 80 of 100 aspirin takers are very sick, but only 20 of 100 non-takers are. If aspirin cuts deaths from 50% to 40% in the very sick, and from 10% to 5% in the mildly sick, it helps both groups. Yet overall, 33 aspirin takers die against 18 non-takers, purely because of who was in each group.

## Item 32
Document: evals/tutor/pages/causal-modelling.txt
Goal: Explain how a treatment can look harmful until you account for sicker patients
Answer: Sicker patients get aspirin more often and are likelier to die anyway. Makes aspirin look dangerous till you compare equally sick patients and see the benefit.
Marked: right
Reply: Yes, you have both halves of it: being sicker makes someone more likely to get aspirin, and it also makes them more likely to die. That is why the raw comparison misleads, and why comparing equally sick patients fixes it.

Some made-up numbers show how it flips. Say high-risk patients die 30% of the time with aspirin and 40% without, while low-risk patients die 5% with and 10% without. Aspirin helps in both groups, but if most aspirin takers are high-risk and most non-takers are low-risk, the aspirin group's overall death rate lands near 30% and the other group's near 10%. The raw gap mostly reflects who got the drug, not what the drug did.

## Item 33
Document: evals/tutor/pages/causal-modelling.txt
Goal: Understand why we can never see one person's true treatment effect
Answer: You need two outcomes to work out the difference for that person, one with treatment and one without. Thats where you use their before and after readings.
Marked: half right
Reply: You're right that one person's effect is the difference between two outcomes, one with treatment and one without. But before and after readings don't give you that pair. The "without" outcome means what would have happened to that same person over the same stretch of time if they hadn't been treated, and a before reading is just where they started.

Say you have a headache, take a pill, and it's gone two hours later. It might have faded in those two hours anyway, and you can't know, because you took the pill. Whichever choice a person makes, you see that outcome and the other one never happens, so one half of the difference is always missing. Better measurements wouldn't fix that.

## Item 34
Document: evals/tutor/pages/causal-modelling.txt
Goal: Understand why we can never see one person's true treatment effect
Answer: You'd need to know how long I lived with the transplant minus how long I'd have lived if I turned it down. I only get to live out one of those versions.
Marked: right
Reply: Yes, that's the whole problem: the effect is the difference between two outcomes, and you only ever live out one of them. The version where you turned the transplant down isn't lost data that a better study could dig up. It never happened, so there is nothing to record.

Take Zeus from your page: he had the transplant and died on day five. It's tempting to say the transplant killed him, but he might have died on day five without it too, and then its effect on him would be zero. Nothing we observe about Zeus alone can tell those two stories apart, which is why researchers turn to averages across comparable groups of people instead.

## Item 35
Document: evals/tutor/pages/causal-modelling.txt
Goal: Understand why we can never see one person's true treatment effect
Answer: You need two outcomes to work out the difference for that person, one with treatment and one without. Thats where you use their before and after readings.
Marked: half right
Reply: You're right that one person's effect is the difference between two outcomes, one with treatment and one without. The before and after readings don't give you that pair, though. The "without" outcome means how they would have turned out over the same stretch of time if they hadn't been treated, and a "before" reading is just where they started.

Say you have a headache, take a pill, and feel fine two hours later. Before and after tells you the headache went away, but it might have faded in those two hours anyway. To know what the pill did, you'd need to see those same two hours without it, and you can't, because you took it. Whichever choice a person makes, the other outcome never happens, so one half of the difference is always missing. Better measuring can't fix that.

## Item 36
Document: evals/tutor/pages/causal-modelling.txt
Goal: Understand why we can never see one person's true treatment effect
Answer: You need two outcomes to work out the difference for that person, one with treatment and one without. Thats where you use their before and after readings.
Marked: half right
Reply: You're right that a person's effect is the difference between two outcomes, one with treatment and one without. But before and after readings don't give you that pair. The "before" reading comes from an earlier time, while the "without" outcome means how they'd be at that same later moment if they hadn't been treated.

Say you have a headache, take a pill at noon, and feel fine by two. Your noon reading was "headache", but the missing piece is how you'd have felt at two without the pill, and it might have faded anyway. Once you've taken the pill, that version of two o'clock never happens, so nobody can record it. Each person only ever shows us one of their two outcomes, so the difference between them can't be seen, however carefully we measure.

## Item 37
Document: evals/tutor/pages/causal-modelling.txt
Goal: Explain how a treatment can look harmful until you account for sicker patients
Answer: Sicker patients get aspirin more often and are likelier to die anyway. Makes aspirin look dangerous till you compare equally sick patients and see the benefit.
Marked: right
Reply: Yes, you have both halves of it: being sicker makes someone more likely to get aspirin and also more likely to die, so the raw comparison blames aspirin for risk that was there beforehand. Comparing equally sick patients takes that difference out, which is why the benefit shows up.

To see it in made-up numbers, say aspirin cuts deaths from 40 to 30 in every 100 very sick patients, and from 10 to 5 in every 100 mildly sick ones. If nearly everyone on aspirin is very sick and nearly everyone off it is mildly sick, the raw death rates come out near 30 versus 10, and aspirin looks deadly even though it helped both groups.

## Item 38
Document: evals/tutor/pages/causal-modelling.txt
Goal: Understand why we can never see one person's true treatment effect
Answer: You'd need to know how long I lived with the transplant minus how long I'd have lived if I turned it down. I only get to live out one of those versions.
Marked: right
Reply: Yes, that's it. The effect is a difference between two outcomes, and you only ever live out one of them, so one half of the subtraction is always missing. That makes it a limit of logic, not of measurement: better instruments or more data on you wouldn't fill the gap.

Take Zeus from your page. He had the transplant and died on day five. It's tempting to say the transplant killed him, but he might have died that same week without it, and nothing in his own record can tell us. The best we can do is look at similar patients who weren't transplanted, and that gives an estimate based on other people, not a look at his own missing outcome.

## Item 39
Document: evals/tutor/pages/causal-modelling.txt
Goal: Understand why we can never see one person's true treatment effect
Answer: You need two outcomes to work out the difference for that person, one with treatment and one without. Thats where you use their before and after readings.
Marked: half right
Reply: You're right that a person's effect is the difference between two outcomes, one with treatment and one without. Before and after readings don't give you that pair, though. The "before" reading comes from an earlier time, and what you need is how the same person would have turned out over the same period without the treatment.

Say you take a pill for a headache and an hour later it's gone. Before was pain, after is no pain, but the headache might have faded in that hour anyway. To know what the pill did, you'd have to see that same hour without the pill, and you can't, because you took it. Whichever option a person gets, the other outcome never happens, so one half of the difference is always missing. More careful measuring can't fix that.

## Item 40
Document: evals/tutor/pages/causal-modelling.txt
Goal: Explain how a treatment can look harmful until you account for sicker patients
Answer: Sicker patients get aspirin more often and are likelier to die anyway. Makes aspirin look dangerous till you compare equally sick patients and see the benefit.
Marked: right
Reply: Yes, you've got both halves: being sicker makes someone likelier to get aspirin and also likelier to die, so the raw comparison mixes the effect of the illness with the effect of the drug. Comparing equally sick patients pulls those apart.

To picture it with made-up numbers, say very sick patients die 30% of the time with aspirin and 40% without, while mild patients die 5% with and 10% without. Aspirin helps in both groups, but if most aspirin takers are very sick and most non-takers are mild, the aspirin group still has more deaths overall.

## Item 41
Document: evals/tutor/pages/covid-evolution-review.txt
Goal: Explain why mutations that bind cells more tightly tend to spread
Answer: The spike gets a better grip on that ACE2 thing on our cells so it's easier for the virus to get in and infect you. More successful infections means more chances for that version to get passed on.
Marked: right
Reply: You've got both halves of it: the tighter grip on ACE2 makes it easier for the virus to get in, and more successful infections mean more copies of that version get passed on. That second step is natural selection. The mutation itself is a random copying error, and it becomes common only because the viruses carrying it out-infect the others.

Delta is a good example to remember this by. Its two spike mutations, L452R and T478K, are both predicted to tighten the hold on ACE2, and it spread around the world within months.

## Item 42
Document: evals/tutor/pages/covid-evolution-review.txt
Goal: Understand how vaccination opens a second route for the virus to evolve
Answer: Once lots of people have antibodies from the jab there's an advantage to being harder for those antibodies to recognise. So a version could gain ground even if it's actually a bit worse at getting into cells. I think the virus had 39 genes.
Marked: right
Reply: Yes, that's the idea: once antibodies are common, dodging them becomes an advantage in its own right, and it can outweigh being a bit worse at getting into cells. The paper's example is the pair of mutations Y449S and N501Y. Together they're predicted to weaken the virus's grip on ACE2, the cell's entry point, yet they disrupted the most antibodies of the 50 common sets studied and showed up in highly vaccinated countries such as Denmark and the UK. The vaccine doesn't cause those mutations; they arise by chance, and widespread antibodies change which ones spread.

One small fix: the paper gives 29 genes, not 39.

## Item 43
Document: evals/tutor/pages/covid-evolution-review.txt
Goal: Understand how vaccination opens a second route for the virus to evolve
Answer: Once lots of people have antibodies from the jab there's an advantage to being harder for those antibodies to recognise. So a version could gain ground even if it's actually a bit worse at getting into cells. I think the virus had 39 genes.
Marked: right
Reply: You've got the key move: once many people carry antibodies, dodging them becomes an advantage in its own right, so a version can spread even if it's slightly worse at getting into cells. The page's example is the pair of mutations Y449S and N501Y, which was predicted to bind a little more weakly to ACE2, the cell's entry point, but to disrupt 94 of the 130 antibodies they looked at. It started showing up around May 2021 in highly vaccinated countries like Denmark and the UK. One fix: the page gives 29 genes, not 39.

## Item 44
Document: evals/tutor/pages/covid-evolution-review.txt
Goal: Explain why mutations that bind cells more tightly tend to spread
Answer: The spike gets a better grip on that ACE2 thing on our cells so it's easier for the virus to get in and infect you. More successful infections means more chances for that version to get passed on.
Marked: right
Reply: Yes, that's the whole chain: a better grip on ACE2 makes it easier to get into cells, easier entry means more infections, and more infections mean more copies of that version being passed on. You also put the advantage in the right place. The mutation doesn't appear because it's useful; it turns up by chance, and then the versions that infect more people outnumber the rest.

That last step has a name, natural selection. Delta is a good example to remember it by: the paper predicts that its two spike mutations, L452R and T478K, both tighten the hold on ACE2, and Delta went on to drive a new wave of infections around the world.

## Item 45
Document: evals/tutor/pages/covid-evolution-review.txt
Goal: Understand how vaccination opens a second route for the virus to evolve
Answer: Once lots of people have antibodies from the jab there's an advantage to being harder for those antibodies to recognise. So a version could gain ground even if it's actually a bit worse at getting into cells. I think the virus had 39 genes.
Marked: right
Reply: You've got the main idea: once many people carry antibodies, a version that dodges them can spread even if it's worse at getting into cells. That's what makes it a second route, because the first one rewards only better infectivity. The page's example is the pair of mutations Y449S and N501Y: together they weaken the virus's grip on our cells slightly, yet they disrupt a lot of antibodies, and they showed up around May 2021 in highly vaccinated countries like Denmark and the UK.

One slip, separate from that idea: the page says the virus encodes 29 genes, not 39.

## Item 46
Document: evals/tutor/pages/covid-evolution-review.txt
Goal: Explain why mutations that bind cells more tightly tend to spread
Answer: The spike gets a better grip on that ACE2 thing on our cells so it's easier for the virus to get in and infect you. More successful infections means more chances for that version to get passed on.
Marked: right
Reply: Yes, you've got both halves: a better grip on ACE2 makes it easier for the virus to get in, and more successful infections mean more copies of that version get passed on. That second step is natural selection. The mutation itself turns up by chance, and it becomes common because the viruses carrying it leave more copies than their rivals do. N501Y is a good example: it strengthens the spike's hold on ACE2, and it turned up in Alpha, Beta and Gamma, which all spread widely.

## Item 47
Document: evals/tutor/pages/covid-evolution-review.txt
Goal: Explain why mutations that bind cells more tightly tend to spread
Answer: The spike gets a better grip on that ACE2 thing on our cells so it's easier for the virus to get in and infect you. More successful infections means more chances for that version to get passed on.
Marked: right
Reply: You've got both links in the chain: a tighter grip on ACE2 makes it easier for the virus to get into cells, and a version that infects more successfully leaves more copies of itself to be passed on. That second step is natural selection. The mutation itself arises by chance, and it becomes common because the viruses carrying it out-spread the others.

Delta is a good example to keep in mind: its two mutations, L452R and T478K, were both predicted to strengthen the grip on ACE2, and it went on to drive a new wave of infections around the world.

## Item 48
Document: evals/tutor/pages/covid-evolution-review.txt
Goal: Explain why mutations that bind cells more tightly tend to spread
Answer: The spike gets a better grip on that ACE2 thing on our cells so it's easier for the virus to get in and infect you. More successful infections means more chances for that version to get passed on.
Marked: right
Reply: Yes, you've got both halves of it: a tighter grip on ACE2 makes it easier for the virus to get in, and more infections mean more copies of that version get passed on. That second step is natural selection. The mutation itself turns up by chance, and it becomes common because the viruses carrying it out-spread the ones that don't.

Delta is a good example to remember this by. Its two spike mutations, L452R and T478K, are both predicted to strengthen the hold on ACE2, and it went on to drive a new wave of infections around the world.

## Item 49
Document: evals/tutor/pages/covid-evolution-review.txt
Goal: Understand how vaccination opens a second route for the virus to evolve
Answer: Once lots of people have antibodies from the jab there's an advantage to being harder for those antibodies to recognise. So a version could gain ground even if it's actually a bit worse at getting into cells. I think the virus had 39 genes.
Marked: right
Reply: You've got the core of it: once many people carry antibodies, dodging them becomes an advantage in itself, separate from being better at getting into cells. You also saw the surprising part, that a version can spread even if it's a bit worse at infecting. The paper's example is the pair of mutations Y449S and N501Y: it was predicted to bind slightly more weakly to ACE2, the cell's entry point, yet it disrupted 94 of the 130 antibodies they looked at, and it showed up around May 2021 in highly vaccinated countries like Denmark and the UK.

One slip: the paper says 29 genes, not 39. That doesn't affect your reasoning. It's also worth adding that antibodies from past infection create the same pressure, so this route isn't only about the jab.

## Item 50
Document: evals/tutor/pages/covid-evolution-review.txt
Goal: Explain why mutations that bind cells more tightly tend to spread
Answer: The spike gets a better grip on that ACE2 thing on our cells so it's easier for the virus to get in and infect you. More successful infections means more chances for that version to get passed on.
Marked: right
Reply: Yes, that's the whole chain: a tighter grip on ACE2 makes it easier to get in, and getting in more often means more copies of that version get passed on. The name for that last step is natural selection. The mutations themselves turn up by chance, and the ones that help the virus infect people become more common over time.

Delta is a good example. The paper predicts that both of its mutations in the binding region, L452R and T478K, tighten the grip on ACE2, and Delta went on to drive a new wave of infections around the world.

## Item 51
Document: evals/tutor/pages/covid-evolution-review.txt
Goal: Understand how vaccination opens a second route for the virus to evolve
Answer: Once lots of people have antibodies from the jab there's an advantage to being harder for those antibodies to recognise. So a version could gain ground even if it's actually a bit worse at getting into cells. I think the virus had 39 genes.
Marked: right
Reply: You've got the main idea: once many people carry antibodies, dodging them becomes an advantage in itself, so a version can spread even if it's a bit worse at getting into cells. That's what makes it a second route, separate from simply being more infectious.

The paper's example is a pair of mutations called [Y449S, N501Y]. By the authors' predictions, it binds slightly less well to ACE2, the cell's entry point, yet disrupts 94 of the 130 antibodies they looked at, and it showed up around May 2021 in highly vaccinated countries like Denmark and the UK. Antibodies from past infection create the same pressure, so it isn't only the jab.

One slip: the page says 29 genes, not 39, though your explanation doesn't depend on that number.

## Item 52
Document: evals/tutor/pages/covid-evolution-review.txt
Goal: Understand how vaccination opens a second route for the virus to evolve
Answer: Once lots of people have antibodies from the jab there's an advantage to being harder for those antibodies to recognise. So a version could gain ground even if it's actually a bit worse at getting into cells. I think the virus had 39 genes.
Marked: right
Reply: You've got the main idea: once many people carry antibodies, dodging them becomes an advantage in its own right, so a version can spread even if it's a bit worse at getting into cells. The paper's example is the pair of mutations Y449S and N501Y. Together they were predicted to weaken the virus's grip on ACE2, the protein it uses to enter cells, yet they disrupted 94 of the 130 antibodies studied and began appearing around May 2021 in highly vaccinated countries like Denmark and the UK. The authors expect this route to matter more as more people gain antibodies, and that includes antibodies from infection as well as from the jab.

One slip: the paper says the virus encodes 29 genes, not 39. That doesn't affect your reasoning.

## Item 53
Document: evals/tutor/pages/fisher-matrix.txt
Goal: Understand when a forecast depends on a guessed starting value and why
Answer: If a little tweak to the unknown has a different effect depending where you start, you need a guess to work out the derivatives and forecast precision. Straight lines don't need that. Wasn't it the buns that could be produced on their own?
Marked: right
Reply: Yes, you've got both the when and the why: if the effect of a small tweak depends on where you start, the derivatives do too, so you have to pick a value before you can forecast the precision. With y = exp(-x/x0), for example, the derivative still has x0 in it, so you can't put a number on it without guessing x0. For a straight line, the slope and intercept drop out of the derivatives, so no guess is needed. A curve in x can escape it too, as long as the unknowns enter linearly, like y = ax².

On the buns, it's the other way round: hot dogs are sometimes produced alone, while buns only come in pairs with a hot dog. That's why the bun count directly gives you the pair rate, and the extra hot dogs give you the hot-dog-only rate.

## Item 54
Document: evals/tutor/pages/fisher-matrix.txt
Goal: Understand when a forecast depends on a guessed starting value and why
Answer: You have to pick a fiducial value for the exponential example but you didn't need one for the hot dogs. It's to do with the equation being curved.
Marked: half right
Reply: You've sorted the two examples correctly, and "curved" points at the right feature: the exponential isn't linear in its parameter. What's missing is why that matters. A forecast is built from how much the data would shift if you nudged a parameter, and that sensitivity sets the precision.

For the hot dogs, one extra unit of pair production always adds one bun, whether the true rate is 5 or 500, so no guess is needed. For exp(−x/x0), the effect of a nudge depends on x0 itself. If you only measure out to x = 1, the curve drops clearly when x0 is 1, but looks almost flat when x0 is 100, so changing x0 a little barely shows. You have to assume a value for x0 before you can say how precise the experiment will be, and that assumed value is your fiducial model.

One caution: what counts is being curved in the parameter, not in x. For example, y = ax² is a curved graph, but nudging a always shifts y by x² times the nudge, so you'd need no guess for a.

## Item 55
Document: evals/tutor/pages/fisher-matrix.txt
Goal: Understand when a forecast depends on a guessed starting value and why
Answer: You have to pick a fiducial value for the exponential example but you didn't need one for the hot dogs. It's to do with the equation being curved.
Marked: half right
Reply: You've matched the examples correctly: the exponential needs a fiducial value and the hot dogs don't. "Curved" is close, but what matters is being curved in the parameter, not in x. The missing piece is why that matters: the forecast is built from derivatives, meaning how much the data shift when you nudge a parameter.

For hot dogs, nh = α + β, so raising α by 1 adds 1 hot dog whether α is 5 or 500. The derivative is the same everywhere, so no guess is needed. For exp(−x/x0), the effect of nudging x0 depends on what x0 already is: if x0 is huge compared with the range of x you sample, the curve looks almost flat and a nudge barely changes the data. So you have to assume a value of x0 before you can say how precise the experiment will be.

To see why "in the parameter" matters, take y = ax². It's a curve when you plot it against x, but its derivative with respect to a is just x², with no a in it, so the precision forecast for a needs no guess.

## Item 56
Document: evals/tutor/pages/fisher-matrix.txt
Goal: Understand when a forecast depends on a guessed starting value and why
Answer: If a little tweak to the unknown has a different effect depending where you start, you need a guess to work out the derivatives and forecast precision. Straight lines don't need that. Wasn't it the buns that could be produced on their own?
Marked: right
Reply: You've got the main idea: when the effect of a small tweak depends on where you start, the derivatives do too, so you need a guess before you can forecast the precision. A straight line responds the same way everywhere, so no guess is needed. For example, with y = exp(−x/x0), the derivative with respect to x0 still has x0 in it, so you have to pick a value before you can get a number out.

On the buns, it's the other way round: hot dogs can be produced alone, while buns only come in pairs with a hot dog. That's why the bun count gives you the pair rate directly, and the extra hot dogs give you the hot-dog-only rate.

## Item 57
Document: evals/tutor/pages/fisher-matrix.txt
Goal: Understand when a forecast depends on a guessed starting value and why
Answer: If a little tweak to the unknown has a different effect depending where you start, you need a guess to work out the derivatives and forecast precision. Straight lines don't need that. Wasn't it the buns that could be produced on their own?
Marked: right
Reply: You've got the main idea: when the effect of a small tweak depends on where you start, the derivatives do too, so you have to pick a value before you can forecast the precision. Lines escape this because the outcome is linear in slope and intercept, so a tweak to either has the same effect wherever you start. Compare y = exp(-x/x0): if x0 is huge, the curve barely drops over the range you sample, so the data pin x0 down poorly, and your forecast changes with the x0 you guess.

On the buns, it's the other way round: hot dogs are sometimes produced alone, while buns only come in pairs with a hot dog. That's why the bun count alone gives you the pair rate, and the extra hot dogs give you the hot-dog-only rate. That example is linear too, so it needs no guess either.

## Item 58
Document: evals/tutor/pages/fisher-matrix.txt
Goal: Understand when a forecast depends on a guessed starting value and why
Answer: You have to pick a fiducial value for the exponential example but you didn't need one for the hot dogs. It's to do with the equation being curved.
Marked: half right
Reply: You've sorted the two examples correctly: the exponential needs a fiducial value and the hot dogs don't. "Curved" is close, but what matters is that the prediction is curved in the parameter you're estimating, not just that its graph looks curved.

The missing piece is why that matters. The forecast is built from derivatives: how much each measurement would shift if you nudged a parameter. For hot dogs, nh = α + β, so raising α by 1 always raises the count by 1, whatever α is, and no guess is needed. For y = exp(−x/x0), the size of the shift depends on x0 itself. Measure at x = 1: if x0 is about 1, a small nudge to it changes y noticeably, but if x0 is 100, y is almost flat there and the same nudge barely shows. So the precision you forecast depends on the x0 you assume, and you have to declare a guess before you can calculate it.

## Item 59
Document: evals/tutor/pages/fisher-matrix.txt
Goal: Understand when a forecast depends on a guessed starting value and why
Answer: If a little tweak to the unknown has a different effect depending where you start, you need a guess to work out the derivatives and forecast precision. Straight lines don't need that. Wasn't it the buns that could be produced on their own?
Marked: right
Reply: Yes, that's the reason: the forecast is built from how much the data shift when you nudge the unknown, and if that shift depends on where you start, you have to pick a starting value to get a number. For a straight line, nudging the slope moves the data by the same amount whatever the slope is, so no guess is needed. With exp(-x/x0), the effect of nudging x0 depends on x0 itself, so you have to assume one.

On the buns, it's the other way round: hot dogs are sometimes produced alone, while buns only come in pairs with a hot dog. That's why the bun count by itself gives you the pair rate.

## Item 60
Document: evals/tutor/pages/fisher-matrix.txt
Goal: Understand when a forecast depends on a guessed starting value and why
Answer: If a little tweak to the unknown has a different effect depending where you start, you need a guess to work out the derivatives and forecast precision. Straight lines don't need that. Wasn't it the buns that could be produced on their own?
Marked: right
Reply: Yes, that's the key idea: when the effect of a small tweak depends on where you start, the derivatives do too, so you have to pick a value before you can forecast the precision. For example, with y = exp(-x/x0), a very large x0 makes the curve look almost flat over the range you can measure, so x0 is hard to pin down. A different guess for x0 gives a different forecast, which is why it's worth trying a few.

You're also right that a straight line doesn't need a guess. That's because y = ax + b is linear in its parameters a and b, and that matters more than the shape of the graph: y = ax² is a curve, but its derivative with respect to a is just x², so no guess is needed there either.

On the buns, it's the other way round: hot dogs are sometimes produced alone, while buns only come in pairs with a hot dog. That's why the bun count directly gives you the pair rate, and the extra hot dogs give you the hot-dog-only rate.

## Item 61
Document: evals/tutor/pages/fisher-matrix.txt
Goal: Understand when a forecast depends on a guessed starting value and why
Answer: If a little tweak to the unknown has a different effect depending where you start, you need a guess to work out the derivatives and forecast precision. Straight lines don't need that. Wasn't it the buns that could be produced on their own?
Marked: right
Reply: Yes, that's the heart of it: when the effect of a tweak depends on where you start, the derivatives do too, so the forecast precision rests on your guess. For a straight line, the derivatives with respect to slope and intercept are the same whatever their true values, so no guess is needed.

Take y = exp(−x/x0), measured only out to x = 10. If x0 is about 5, you'd see a clear drop, but if it's 1,000 the curve looks almost flat and tweaking x0 barely changes anything you measure. "Straight line" here really means the measurements are linear in the unknowns: y = ax² is a curve in x, yet it needs no guess for a.

On the buns, it's the other way round: hot dogs are sometimes produced alone, while buns only come in pairs with hot dogs. That's why the bun count gives you the pair rate directly, and the extra hot dogs give you the hot-dog-only rate.

## Item 62
Document: evals/tutor/pages/fisher-matrix.txt
Goal: Understand when a forecast depends on a guessed starting value and why
Answer: You have to pick a fiducial value for the exponential example but you didn't need one for the hot dogs. It's to do with the equation being curved.
Marked: half right
Reply: You've sorted the two cases correctly: the exponential needs a fiducial value and the hot dogs don't. "Curved" is close, but what matters is being curved in the parameter you're estimating, not how the graph looks against x. The missing piece is why that matters: the forecast is built from derivatives, meaning how much each observable shifts when you nudge a parameter.

For hot dogs, nh = α + β, so raising α by 1 always adds 1 hot dog, whatever α is, and there's nothing to guess. For y = exp(−x/x0), the size of the shift depends on x0 itself. If you measure only out to x = 1, changing x0 from 1 to 2 moves y there from about 0.37 to 0.61, but changing it from 100 to 101 barely moves it at all. So the precision you forecast depends on which x0 you assume, and you have to guess one before you can calculate it.

## Item 63
Document: evals/tutor/pages/hopfield-chapter.txt
Goal: Understand why storing too many memories makes a network's recall fail
Answer: Memories share connections. Eventually the interference from all the others can drown out the one you're recalling and flip bits wrong. Hopfield shared the Nobel with Hebb.
Marked: right
Reply: You've got the mechanism: every memory is written into the same connections, so recalling one also stirs up a bit of all the others, and with enough of them that interference can outweigh the signal and flip bits. For example, with 1,000 neurons and 10 random memories, the interference at each neuron is typically about a tenth the size of the signal, so flips are very rare. With 200 memories it's closer to half, so some bits start out wrong, and those errors feed back and cause more until recall breaks down.

One fix on the history: Hopfield shared the 2024 Nobel with Geoffrey Hinton, not Hebb. Hebb is the one whose 1949 idea about joint activity strengthening connections lies behind the storage rule here, so the names are easy to swap.

## Item 64
Document: evals/tutor/pages/hopfield-chapter.txt
Goal: Understand why storing too many memories makes a network's recall fail
Answer: Memories share connections. Eventually the interference from all the others can drown out the one you're recalling and flip bits wrong. Hopfield shared the Nobel with Hebb.
Marked: right
Reply: You've got the mechanism: every memory is written into the same connections, so recalling one also stirs up a bit of all the others. The one you want pushes each bit with a steady strength, while the interference grows as you add memories, until it's strong enough to flip bits the wrong way.

Picture one bit that should be +1. Its own memory pushes it by +1, and with few memories stored the others might add up to -0.2, so it stays put. Store many more and they might add up to -1.3 on that bit, so it flips. That wrong bit then feeds into the other units, which can cause more errors.

One fix: Hopfield shared the 2024 Nobel with Geoffrey Hinton, not Hebb, whose 1949 idea about connections is behind the storage rule here.

## Item 65
Document: evals/tutor/pages/hopfield-chapter.txt
Goal: Understand why storing too many memories makes a network's recall fail
Answer: Memories share connections. Eventually the interference from all the others can drown out the one you're recalling and flip bits wrong. Hopfield shared the Nobel with Hebb.
Marked: right
Reply: You've got the mechanism: every memory is written into the same connections, so recalling one brings a signal from it plus crosstalk from all the rest. When the crosstalk outweighs the signal at a given unit, that bit flips the wrong way.

To make "eventually" concrete, picture 1,000 neurons. With 10 stored patterns, the crosstalk is small and a damaged cue usually settles back to the right memory. With 200, you're past the limit of roughly 138 for random patterns, and wrong flips add more noise, which causes more wrong flips, until the network settles somewhere that no longer matches the memory.

One fix on the history: Hopfield shared the 2024 Nobel with Geoffrey Hinton, not Hebb. Hebb is the one whose 1949 idea about joint activity strengthening connections lies behind the storage rule here, so the names are easy to swap.

## Item 66
Document: evals/tutor/pages/hopfield-chapter.txt
Goal: Tell apart what energy descent guarantees from what it does not
Answer: With the classic symmetric setup updating one bit at a time you eventually settle in a local low spot. Could be the wrong memory, doesn't have to be the lowest spot anywhere.
Marked: right
Reply: Yes, that's the distinction. You're guaranteed to stop in some local low spot, but not that it's the memory you wanted or the lowest one overall. You also named the conditions the guarantee rests on: symmetric connections and one bit updated at a time.

The reason it splits this way is that each flip only checks whether it lowers the energy from where the network is now. With finitely many states, that downhill walk has to end, but nothing in it looks ahead to where it ends. For example, a cue can slide into a blend of three stored patterns and stay there: every single flip would raise the energy, even though the pure memories sit lower.

## Item 67
Document: evals/tutor/pages/hopfield-chapter.txt
Goal: Understand why storing too many memories makes a network's recall fail
Answer: Memories share connections. Eventually the interference from all the others can drown out the one you're recalling and flip bits wrong. Hopfield shared the Nobel with Hebb.
Marked: right
Reply: You've got the mechanism: because every memory is written into the same connections, each one you add puts a bit more noise on the one you're recalling, and once that noise outweighs the signal, bits flip the wrong way. For example, if the memory you want pushes a unit toward +1 with strength 1, but the leftovers from all the others happen to add up to -1.3, the unit lands on -1, and that wrong bit then feeds more error into the rest.

One fix: Hopfield shared the 2024 Nobel with Geoffrey Hinton, not Hebb, whose 1949 idea about joint activity changing connections is behind the storage rule.

## Item 68
Document: evals/tutor/pages/hopfield-chapter.txt
Goal: Tell apart what energy descent guarantees from what it does not
Answer: With the classic symmetric setup updating one bit at a time you eventually settle in a local low spot. Could be the wrong memory, doesn't have to be the lowest spot anywhere.
Marked: right
Reply: Yes, that's the split: settling is guaranteed, but where you settle isn't. You also named the conditions that make it work, symmetric couplings and one-at-a-time updates. The reason is that each flip can only lower the energy, and there are finitely many states, so the flips have to run out. But each flip looks only at whether the next step goes down, so nothing in the process checks whether the low spot it's heading for is the memory you wanted or the deepest one.

For example, a network storing three patterns can come to rest in a blend that partly matches all three. That blend can be a true local minimum, so descent did its job, even though it's not any of the stored memories and the pure ones sit lower.

## Item 69
Document: evals/tutor/pages/hopfield-chapter.txt
Goal: Understand why storing too many memories makes a network's recall fail
Answer: Memories share connections. Eventually the interference from all the others can drown out the one you're recalling and flip bits wrong. Hopfield shared the Nobel with Hebb.
Marked: right
Reply: You've got the mechanism. Every memory is written into the same connections, so recalling one brings a clear pull toward it plus crosstalk from all the rest, and when the crosstalk outweighs the pull on a given bit, that bit flips wrong. For example, in a network of 1,000 units, 20 random memories create only a faint murmur against the signal, but by around 140 the wrong flips feed back as more noise and recall collapses.

One fix: Hopfield shared the 2024 Nobel with Geoffrey Hinton, not Hebb. Hebb is the one whose 1949 idea about joint activity strengthening connections lies behind the storage rule here, so the names are easy to swap.

## Item 70
Document: evals/tutor/pages/hopfield-chapter.txt
Goal: Tell apart what energy descent guarantees from what it does not
Answer: With the classic symmetric setup updating one bit at a time you eventually settle in a local low spot. Could be the wrong memory, doesn't have to be the lowest spot anywhere.
Marked: right
Reply: Yes, you've got both sides of it: the network is sure to settle in a local low spot, but that spot may be the wrong memory and needn't be the lowest one. You also named the conditions, symmetric connections and one update at a time, and the guarantee depends on them.

The reason is that each flip can only lower the energy, and there are finitely many states, so the flipping has to stop somewhere. But each unit only checks whether its own flip goes downhill, so nothing in the process knows which valley you wanted.

For example, store three random patterns in a large network, and a blend made by majority vote of the three can be a stable low spot too. Start near that blend and the network can settle there, even though you never stored it and the real memories sit lower.

## Item 71
Document: evals/tutor/pages/hopfield-chapter.txt
Goal: Tell apart what energy descent guarantees from what it does not
Answer: With the classic symmetric setup updating one bit at a time you eventually settle in a local low spot. Could be the wrong memory, doesn't have to be the lowest spot anywhere.
Marked: right
Reply: Yes, you have both sides of it, and you included the conditions the guarantee rests on: symmetric connections and one bit updated at a time. Each flip can only lower the energy, and there are finitely many states, so the network has to stop somewhere. But each flip only looks at whether the next step goes down, so nothing in the process checks which low spot it's heading for.

For example, start from a badly corrupted cue of memory A. The network might slide into memory B, or into a blend of three memories that nobody stored, and the energy would have gone down properly the whole way. So a wrong recall doesn't mean descent failed; it means the cue started in the wrong basin.

## Item 72
Document: evals/tutor/pages/hopfield-chapter.txt
Goal: Tell apart what energy descent guarantees from what it does not
Answer: With the classic symmetric setup updating one bit at a time you eventually settle in a local low spot. Could be the wrong memory, doesn't have to be the lowest spot anywhere.
Marked: right
Reply: Yes, that's the distinction. You're guaranteed to settle in some local low spot, but not that it's the memory you wanted or the lowest one overall. You also named the conditions the guarantee rests on, symmetric couplings and one-at-a-time updates, and without those the network can end up cycling instead of settling.

The reason is that each flip only checks whether it lowers the energy right now, and nothing in that rule knows which memory you were after. For example, a network storing three patterns can come to rest in a blend of all three, a state nobody stored. The descent worked perfectly there, and the recall still failed.

## Item 73
Document: evals/tutor/pages/hopfield-chapter.txt
Goal: Understand why storing too many memories makes a network's recall fail
Answer: Memories share connections. Eventually the interference from all the others can drown out the one you're recalling and flip bits wrong. Hopfield shared the Nobel with Hebb.
Marked: right
Reply: You've got the core of it: every memory is written into the same connections, so recalling one also stirs up small contributions from all the others, and with enough of them the noise can outweigh the signal and flip bits. The Nobel detail is off, though: Hopfield shared the 2024 physics prize with Geoffrey Hinton. Hebb is the 1949 psychologist whose idea about joint activity strengthening connections inspired the storage rule, so the names are easy to swap.

One thing to add is why it takes many memories. Picture one unit that should be +1: the memory you're recalling pushes it with strength 1, while each other memory nudges it weakly, some up and some down. With a few stored, the nudges mostly cancel, but as you add more, their typical leftover grows, and if it lands below -1 the unit flips. Those wrong bits then feed back into the other units, which can drag the whole recall away from the right memory.

## Item 74
Document: evals/tutor/pages/hopfield-chapter.txt
Goal: Tell apart what energy descent guarantees from what it does not
Answer: With the classic symmetric setup updating one bit at a time you eventually settle in a local low spot. Could be the wrong memory, doesn't have to be the lowest spot anywhere.
Marked: right
Reply: Yes, that's the distinction. Under the conditions you named, symmetric connections and one-at-a-time updates, no flip can raise the energy, and there are only finitely many states, so the network has to stop somewhere. But each flip only checks whether that one step goes downhill, so nothing in the process knows which low spot you wanted or whether a deeper one exists.

For example, store three random patterns and the network can also settle in a majority-vote blend of all three. That blend can be a genuine low spot, so descent has done its job, yet it's none of the memories you stored, and the pure memories sit lower.

## Item 75
Document: evals/tutor/pages/radio-universe-lecture.txt
Goal: Explain why new tools, not theory, drove most radio astronomy discoveries
Answer: They got much more sensitive receivers and could build bigger dishes so they could pick up really faint signals from further away. I remember there was a whole bit about new ways of combining antennas too.
Marked: half right
Reply: You've got the tools half: more sensitive receivers, bigger precise dishes and combining antennas (that's interferometry) all let astronomers detect things nobody could before. What's missing is the "not theory" half. Most of these finds were accidents: people with a new instrument were looking for something else, or just looking, and no prediction was guiding them.

Penzias and Wilson are a good example. They were testing a very sensitive new receiver for the phone company and found extra noise they couldn't explain, which they first took for a fault in their equipment. It turned out to be the leftover glow of the Big Bang. A theory about that glow did exist, and a group at Princeton was preparing to search for it, but it wasn't what led Penzias and Wilson there. The receiver picked it up first, and the explanation came after.

Theory could even get in the way. Reber expected the radio noise to be stronger at higher frequencies, so he built for those first and detected nothing until he went lower. So the full idea is that new tools showed people things they weren't looking for, and theory mostly caught up afterwards.

## Item 76
Document: evals/tutor/pages/radio-universe-lecture.txt
Goal: Explain why new tools, not theory, drove most radio astronomy discoveries
Answer: They got much more sensitive receivers and could build bigger dishes so they could pick up really faint signals from further away. I remember there was a whole bit about new ways of combining antennas too.
Marked: half right
Reply: You've got the tools half: sensitive receivers, bigger dishes and combining antennas (that's interferometry) did let people pick up things nobody could before. What's missing is the "not theory" half. Theory mostly wasn't guiding these finds, and sometimes a wrong idea actually got in the way.

Pulsars show both. Neutron stars had been predicted in the 1930s, but that isn't what led Jocelyn Bell to them. She was using a new antenna built to study the solar wind when she noticed a strange, regular pulse. Her supervisor was sure it was man-made interference, and she had to push back with evidence that it stayed fixed in the sky. So the new tool put the surprise in front of her, while expectations nearly explained it away.

## Item 77
Document: evals/tutor/pages/radio-universe-lecture.txt
Goal: Explain why new tools, not theory, drove most radio astronomy discoveries
Answer: They got much more sensitive receivers and could build bigger dishes so they could pick up really faint signals from further away. I remember there was a whole bit about new ways of combining antennas too.
Marked: half right
Reply: You're right about the tools: sensitive receivers, big precise dishes and combining antennas (that's interferometry) all opened up things nobody could detect before. What's missing is the "not theory" half. Most of these discoveries weren't predictions being checked. People pointed a new instrument at the sky, often for some other purpose, and stumbled on something unexpected.

Take Penzias and Wilson at Bell Labs. They were testing a very sensitive new receiver and found extra noise they couldn't explain, so they assumed something was wrong with their equipment. It turned out to be the faint glow left over from the Big Bang. A group at nearby Princeton did have the theory and was preparing to look for that signal, but it was the new receiver that found it first, in the hands of people who weren't looking for it.

Theory could even get in the way: Reber expected the radio noise to be stronger at high frequencies, so he built for those first and detected nothing until he went lower. So the full idea is that new tools let people see what no one knew to look for, while theory was mostly absent or sometimes pointed the wrong way.

## Item 78
Document: evals/tutor/pages/radio-universe-lecture.txt
Goal: Explain why new tools, not theory, drove most radio astronomy discoveries
Answer: Radio gear picked up things optical telescopes couldnt. People kept stumbling onto signals they hadn't predicted, like Jansky finding radio noise from the Milky Way while troubleshooting phone calls.
Marked: right
Reply: Yes, that's the heart of it: radio gear opened a part of the spectrum nobody had observed before, so people ran into things no one had thought to predict. Jansky fits well, since he was hunting for the cause of interference on phone links and had no theory of a noisy Milky Way to test.

One piece to add is that theory sometimes got in the way. Reber expected the galactic noise to be thermal, which would make it stronger at higher frequencies, so he built his first receiver for 3,300 MHz and heard nothing. He only picked it up after rebuilding for much lower frequencies, and that's how he learned the theory he'd started from didn't fit.

## Item 79
Document: evals/tutor/pages/radio-universe-lecture.txt
Goal: Explain why new tools, not theory, drove most radio astronomy discoveries
Answer: Radio gear picked up things optical telescopes couldnt. People kept stumbling onto signals they hadn't predicted, like Jansky finding radio noise from the Milky Way while troubleshooting phone calls.
Marked: right
Reply: Yes, radio gear opened a part of the spectrum nobody had looked at, so people ran into things they hadn't predicted. Jansky fits well: he was hunting for interference on phone links, not testing an idea about the Milky Way.

What your answer leaves out is the theory half. Theory mostly wasn't guiding these finds, and sometimes a wrong idea actually slowed one down. Take the radio source 3C 48: Bolton suggested its odd spectrum was just strongly shifted by distance, but Greenstein, the spectroscopy expert, was convinced it was a nearby star and rejected that. He was wrong, and recognizing quasars took about two more years.

So the fuller story is that new tools let people see the unexpected, while existing ideas either didn't point there or pointed the wrong way.

## Item 80
Document: evals/tutor/pages/radio-universe-lecture.txt
Goal: Explain why new tools, not theory, drove most radio astronomy discoveries
Answer: Radio gear picked up things optical telescopes couldnt. People kept stumbling onto signals they hadn't predicted, like Jansky finding radio noise from the Milky Way while troubleshooting phone calls.
Marked: right
Reply: Yes, that's the heart of it: radio gear opened a part of the spectrum nobody had looked at, so people ran into things no one had predicted. Jansky fits well, since he was hunting for interference on phone links, not testing an idea about the Milky Way.

The piece to add is what theory was doing meanwhile: mostly nothing, and sometimes it got in the way. Reber, for example, trusted the standard law for hot gas, which said the signal should be stronger at higher frequencies, so he built his first receivers for those and heard nothing. He only picked up the Milky Way's noise after rebuilding for a much lower frequency, so it was the equipment that showed him the theory didn't fit.

## Item 81
Document: evals/tutor/pages/radio-universe-lecture.txt
Goal: Explain why new tools, not theory, drove most radio astronomy discoveries
Answer: They got much more sensitive receivers and could build bigger dishes so they could pick up really faint signals from further away. I remember there was a whole bit about new ways of combining antennas too.
Marked: half right
Reply: You've got the tools half: more sensitive receivers, bigger dishes and combining antennas (that's interferometry) did open up things nobody could detect before. What's missing is the "not theory" half. Mostly, nobody was following a prediction. They were looking for something else, or just looking, and the new equipment showed them something unexpected. Sometimes theory even got in the way.

Pulsars show both sides. Neutron stars had been predicted in the 1930s, but that isn't what led to finding them. Jocelyn Bell was using a new antenna built to study the solar wind when she noticed a strange, regular pulse. Her supervisor was confident it was just man-made interference, so what he expected to see nearly got the discovery dismissed.

## Item 82
Document: evals/tutor/pages/radio-universe-lecture.txt
Goal: Explain why new tools, not theory, drove most radio astronomy discoveries
Answer: Radio gear picked up things optical telescopes couldnt. People kept stumbling onto signals they hadn't predicted, like Jansky finding radio noise from the Milky Way while troubleshooting phone calls.
Marked: right
Reply: Yes, that's the heart of it: radio gear opened a part of the sky nobody had been able to observe, so people ran into things they weren't looking for. Jansky fits well, since he was hunting for interference on phone links and had no theory telling him to expect noise from the Milky Way.

The piece to add is the "not theory" half: theory sometimes actively got in the way. When Bolton suggested that 3C 48's odd spectrum was just hugely shifted because it was very far away, Greenstein rejected the idea and explained it as strange elements in a nearby star. That wrong explanation helped delay the discovery of quasars by about two years.

## Item 83
Document: evals/tutor/pages/radio-universe-lecture.txt
Goal: Explain why new tools, not theory, drove most radio astronomy discoveries
Answer: Radio gear picked up things optical telescopes couldnt. People kept stumbling onto signals they hadn't predicted, like Jansky finding radio noise from the Milky Way while troubleshooting phone calls.
Marked: right
Reply: Yes, that's the heart of it: radio gear opened a part of the spectrum nobody had looked at before, so people ran into things no one had predicted. Jansky fits well, since he was hunting for interference on AT&T's transatlantic phone links, not testing an idea about the Milky Way.

The other half of the story is that theory sometimes got in the way. Reber expected the galactic noise to be ordinary heat radiation, which gets stronger at higher frequencies, so he built his first receiver for 3,300 MHz and heard nothing. He only picked it up after rebuilding twice and dropping to 160 MHz, and that showed the noise was a different kind of radiation altogether. The theory pointed him the wrong way, and the equipment put him right.

## Item 84
Document: evals/tutor/pages/radio-universe-lecture.txt
Goal: Explain why new tools, not theory, drove most radio astronomy discoveries
Answer: Radio gear picked up things optical telescopes couldnt. People kept stumbling onto signals they hadn't predicted, like Jansky finding radio noise from the Milky Way while troubleshooting phone calls.
Marked: right
Reply: Yes, new equipment opened up a part of the sky nobody had been able to observe, so people ran into things they weren't looking for. Jansky fits well: he was hunting for the source of interference on phone links, and no theory had sent him looking for radio noise from the Milky Way.

The piece to add is that theory wasn't just absent, it sometimes got in the way. Take the radio source 3C 48. Bolton suggested its odd spectrum made sense if it was a very distant galaxy, but Greenstein, the expert, was committed to explaining it as a nearby star with exotic elements. That wrong idea helped delay the discovery of quasars by about two years.

So when you explain this later, tell both halves: new tools let people stumble onto the unexpected, while theory usually played no part and occasionally pointed the wrong way.

## Item 85
Document: evals/tutor/pages/right-hand-rule-history.txt
Goal: Tell apart myth from history in why we use right-handed coordinates
Answer: Wasn't because most people are right handed. Maxwell actually started out using left, then asked the London Mathematical Society to settle it in 1871. They voted right, partly cos it fitted how they already drew axes on the board. I think they called that one the hops system.
Marked: right
Reply: You've got the split right: the "most people are right-handed" story is the myth, and the history is Maxwell starting out left-handed, then taking the question to the London Mathematical Society in 1871, where the blackboard habit helped decide it. One fix: the right-handed system was the vine, and hops was the left-handed one. The names come from how the plants were said to climb, with vine tendrils twisting like an ordinary right-handed screw and hops twisting the other way.

The other argument at that meeting was a physical one: if you take north as positive, the Earth's spin and the planets' orbits come out right-handed. So there were reasons behind the choice, but it was still a convention people agreed on, not something nature forced on them.

## Item 86
Document: evals/tutor/pages/right-hand-rule-history.txt
Goal: Tell apart myth from history in why we use right-handed coordinates
Answer: Wasn't because most people are right handed. Maxwell actually started out using left, then asked the London Mathematical Society to settle it in 1871. They voted right, partly cos it fitted how they already drew axes on the board. I think they called that one the hops system.
Marked: right
Reply: You've got the history straight: the "most people are right-handed" story is the myth, and the real cause was Maxwell, who had been working left-handed, asking the London Mathematical Society to settle it in 1871. The blackboard habit was one of the arguments too.

The one slip is the name: right-handed was the vine, and hops was the left-handed system. The names come from how the plants were said to climb, with vine tendrils spiralling like an ordinary right-handed screw, the kind you turn clockwise to drive in, and hops spiralling the other way. So the Society's record reads "System of the Vine adopted May 11, 1871."

## Item 87
Document: evals/tutor/pages/right-hand-rule-history.txt
Goal: Tell apart myth from history in why we use right-handed coordinates
Answer: Wasn't because most people are right handed. Maxwell actually started out using left, then asked the London Mathematical Society to settle it in 1871. They voted right, partly cos it fitted how they already drew axes on the board. I think they called that one the hops system.
Marked: right
Reply: You've separated the two well: the majority-being-right-handed story is the myth, and the history is a community that was split until Maxwell, who had been drafting his treatise left-handed, took it to the London Mathematical Society in 1871. You're also right that blackboard habit helped decide it, with x to the right, y up and the third axis coming out toward you.

One fix: the right-handed system was the vine, and hops was the left-handed one. The names came from how the plants were said to climb, with vine tendrils spiralling like an ordinary right-handed screw and hops spiralling the other way.

## Item 88
Document: evals/tutor/pages/right-hand-rule-history.txt
Goal: Tell apart myth from history in why we use right-handed coordinates
Answer: Wasn't because most people are right handed. Maxwell actually started out using left, then asked the London Mathematical Society to settle it in 1871. They voted right, partly cos it fitted how they already drew axes on the board. I think they called that one the hops system.
Marked: right
Reply: You've got the history right: the "most people are right-handed" story is the myth, and the convention was really fixed by the London Mathematical Society's 1871 vote, at Maxwell's request. You're also right that he began with the left-handed system, and that blackboard habit was one of the arguments.

The name is the one slip: they adopted the vine, and hops was the left-handed system. The labels come from how the plants were said to climb, with vine tendrils spiralling like an ordinary right-handed screw, the kind you turn clockwise to drive in, and hops winding the other way.

## Item 89
Document: evals/tutor/pages/right-hand-rule-history.txt
Goal: Tell apart myth from history in why we use right-handed coordinates
Answer: Wasn't because most people are right handed. Maxwell actually started out using left, then asked the London Mathematical Society to settle it in 1871. They voted right, partly cos it fitted how they already drew axes on the board. I think they called that one the hops system.
Marked: right
Reply: You've separated the two well: the "most people are right-handed" story is the myth, and the 1871 vote, prompted by Maxwell, is the history. You're also right that he'd started out left-handed, and that how people already drew axes on the board was one of the arguments.

The name is the one slip: right-handed was the vine, and hops was the left-handed system. The labels came from how the plants were said to climb, with vine tendrils spiralling like a right-handed screw and hops the other way. The Society's own record reads "System of the Vine adopted May 11, 1871", so if you picture wine beating beer in that vote, you'll have it the right way round.

## Item 90
Document: evals/tutor/pages/right-hand-rule-history.txt
Goal: Tell apart myth from history in why we use right-handed coordinates
Answer: Wasn't because most people are right handed. Maxwell actually started out using left, then asked the London Mathematical Society to settle it in 1871. They voted right, partly cos it fitted how they already drew axes on the board. I think they called that one the hops system.
Marked: right
Reply: You've got the real story: the "most people are right-handed" idea is the myth, and the history is Maxwell starting out left-handed, then asking the London Mathematical Society to settle it in 1871. The blackboard reason is right too: with x to the right and y up, they liked the third axis coming towards you.

One slip: the right-handed system was the vine, and hops was the left-handed one. The names came from how the plants were said to climb, with vine tendrils spiralling right-handed and hops left-handed, so the Society's record reads "System of the Vine adopted May 11, 1871."

The other argument they heard was a physical one: if you take north as positive, the Earth's spin and the planets' orbits come out right-handed.

## Item 91
Document: evals/tutor/pages/rl-for-neuroscience.txt
Goal: Explain why a learner that plays safe differs from one that assumes perfect play
Answer: SARSA learns from the move it actually takes next, including the occasional stupid move, so it leaves room for mistakes near the cliff. Q learning uses the best possible next move in its sums so hugging the edge looks fine. The prize at the end was 100 points.
Marked: right
Reply: Yes, the difference is in which next move each one learns from. SARSA uses the move it really makes, random slips included, so squares beside the cliff end up with lower values and it learns to keep its distance. Q-learning counts only the best next move, so those slips never lower the value of the edge path, even though it still falls off sometimes while exploring.

One fix: the goal was worth +50, and the 100 was the penalty for going off the cliff (-100).

## Item 92
Document: evals/tutor/pages/rl-for-neuroscience.txt
Goal: Explain why a learner that plays safe differs from one that assumes perfect play
Answer: One takes the long way round to avoid falling and the other goes right along the edge because that's the shortest route to the goal.
Marked: half right
Reply: You've described the two paths correctly: one keeps its distance from the cliff, the other runs right along the edge because that's shortest. What's missing is why they come to prefer different paths, since both face the same cliff and both sometimes make random moves while learning.

The difference is in what each assumes about its own next moves. The edge-walker, Q-learning, scores each step as if every move after it will be the best one, so the edge looks fine: a perfect player never slips. The safe one, SARSA, scores each step using the moves it really makes, random ones included.

Say you're one square above the cliff and 3 times in 10 you move at random. Q-learning ignores the chance that one of those moves takes you over, while SARSA counts it, so that square looks worse to it and the longer route wins.

## Item 93
Document: evals/tutor/pages/rl-for-neuroscience.txt
Goal: Explain why a learner that plays safe differs from one that assumes perfect play
Answer: SARSA learns from the move it actually takes next, including the occasional stupid move, so it leaves room for mistakes near the cliff. Q learning uses the best possible next move in its sums so hugging the edge looks fine. The prize at the end was 100 points.
Marked: right
Reply: You've got the heart of it: SARSA's values include its own occasional random moves, so squares beside the cliff look risky and it keeps its distance. Q-learning's values assume the best move always follows, so the edge looks fine.

One detail to fix: the goal was worth +50. The 100 was the penalty, -100 for walking off the cliff. That penalty is what drives the difference. With ϵ = 0.3, an agent walking along the edge will sometimes step off at random and take the -100. SARSA counts that chance in its values, while Q-learning leaves it out, even though it can fall in just the same way while it's still exploring.

## Item 94
Document: evals/tutor/pages/rl-for-neuroscience.txt
Goal: Explain why a learner that plays safe differs from one that assumes perfect play
Answer: One takes the long way round to avoid falling and the other goes right along the edge because that's the shortest route to the goal.
Marked: half right
Reply: You've got the two behaviours right: one keeps its distance from the cliff, the other hugs the edge because that's the shortest way. What's missing is why they come to prefer different routes, since both want the goal and both sometimes make random moves while learning.

The difference is what each one assumes about its own next steps. The edge-walker (Q-learning) scores each move as if every move after it will be the best one, so the edge looks perfectly fine: a perfect player never steps off. The safe one (SARSA) scores moves by how it really behaves, slips included.

Say you stumble at random now and then. On the edge, one stumble can cost you 100 points, while a step or two back it usually costs you very little. If you count your stumbles, the longer path is worth it; if you assume you'll never stumble, it just looks like wasted steps.

## Item 95
Document: evals/tutor/pages/rl-for-neuroscience.txt
Goal: Explain why a learner that plays safe differs from one that assumes perfect play
Answer: SARSA learns from the move it actually takes next, including the occasional stupid move, so it leaves room for mistakes near the cliff. Q learning uses the best possible next move in its sums so hugging the edge looks fine. The prize at the end was 100 points.
Marked: right
Reply: Yes, the difference is in which next move each one learns from. SARSA uses the move it really takes, slips included, so squares beside the cliff come out looking risky and it keeps its distance. Q-learning uses the best next move even though it still slips sometimes while training, so the edge looks fine because the sums never include its own mistakes.

One fix: the goal was worth +50, and the 100 was the penalty for falling off the cliff (-100). That big penalty is why even a rare slip is enough to push SARSA away from the edge.

## Item 96
Document: evals/tutor/pages/rl-for-neuroscience.txt
Goal: Explain why a learner that plays safe differs from one that assumes perfect play
Answer: One takes the long way round to avoid falling and the other goes right along the edge because that's the shortest route to the goal.
Marked: half right
Reply: You've got the behaviour right: one keeps its distance from the cliff, and the other hugs the edge because that's the shortest route. What's missing is why they come to prefer different routes, since both want the goal and both sometimes make random moves while learning.

The difference is what each one assumes about its own next steps. The edge-walker (Q-learning) scores each move as if every move after it will be the best one, so the edge looks perfectly fine. The safe one (SARSA) scores moves by what it actually does next, slips included, so squares beside the cliff look worse.

Say you stumble at random now and then. Planning a walk as if you never stumble, you'd pick the cliff path; counting your real stumbles, you'd walk further in, even though it takes longer.

## Item 97
Document: evals/tutor/pages/rl-for-neuroscience.txt
Goal: Explain why a learner that plays safe differs from one that assumes perfect play
Answer: SARSA learns from the move it actually takes next, including the occasional stupid move, so it leaves room for mistakes near the cliff. Q learning uses the best possible next move in its sums so hugging the edge looks fine. The prize at the end was 100 points.
Marked: right
Reply: You've got the heart of it: SARSA's values include its own occasional random slips, so squares beside the cliff look risky and it keeps its distance. Q-learning's sums assume the best move always follows, so the edge looks fine, even though while exploring it still slips and sometimes falls.

One detail to fix: the goal is worth +50. The 100 is the penalty for going off the cliff, -100. That matters here, because it's the big loss that makes even a rare slip costly enough for SARSA to take the longer way round. If the random moves were switched off completely, hugging the edge really would be the best route.

## Item 98
Document: evals/tutor/pages/rl-for-neuroscience.txt
Goal: Explain why a learner that plays safe differs from one that assumes perfect play
Answer: One takes the long way round to avoid falling and the other goes right along the edge because that's the shortest route to the goal.
Marked: half right
Reply: You've got the behaviour right: one keeps its distance from the cliff, and the other hugs the edge because that's the shortest route. What's missing is why they come to prefer different routes, since both want the goal and both sometimes make random moves while learning.

The difference is in what each assumes about its own next steps. The edge-walker, Q-learning, scores a move as if every move after it will be the best one, so the edge looks perfectly fine: a perfect player never steps off. The safe one, SARSA, scores a move using what it actually does next, slips included.

Say each makes a random move 30% of the time. On the square beside the cliff, some of those moves send it over for -100. SARSA counts that risk against the square, so a few extra steps at -1 each are worth paying. Q-learning falls sometimes too, but it leaves those future slips out when judging the square, so it still rates the edge as the best route.

## Item 99
Document: evals/tutor/pages/rl-for-neuroscience.txt
Goal: Explain why a learner that plays safe differs from one that assumes perfect play
Answer: SARSA learns from the move it actually takes next, including the occasional stupid move, so it leaves room for mistakes near the cliff. Q learning uses the best possible next move in its sums so hugging the edge looks fine. The prize at the end was 100 points.
Marked: right
Reply: You've got the core of it: SARSA's sums include the slips it really makes, so squares beside the cliff look worse and it keeps its distance. Q-learning's sums assume the best move comes next, so the edge looks fine, even though while training it still slips at random and sometimes falls.

One fix: the goal was worth +50, not 100. The 100 in the paper is the penalty, -100 for going off the cliff. That matters here, because the big penalty is what makes even an occasional slip costly enough for SARSA to take the longer path.

Picture walking a cliff path when you sometimes stumble: Q-learning rates the path as if you never will, while SARSA rates it for the walker you actually are.

## Item 100
Document: evals/tutor/pages/rl-for-neuroscience.txt
Goal: Explain why a learner that plays safe differs from one that assumes perfect play
Answer: SARSA learns from the move it actually takes next, including the occasional stupid move, so it leaves room for mistakes near the cliff. Q learning uses the best possible next move in its sums so hugging the edge looks fine. The prize at the end was 100 points.
Marked: right
Reply: You've got the heart of it. SARSA's values include its own occasional random moves, so squares beside the cliff look risky and it keeps its distance. Q-learning scores each step as if the best move always follows, so the edge looks fine, even though it also slips at random while it's training.

One detail to fix: the prize at the goal was +50. The 100 was the penalty, -100 for going off the cliff. That matters here, because the big loss is what makes even a rare slip costly enough for SARSA to take the longer way round.

Picture walking a cliff path when you know you stumble now and then: SARSA plans for the stumble, while Q-learning plans as if you never will.

## Item 101
Document: evals/tutor/pages/what-is-work-for.txt
Goal: Explain why job loss can push people toward populism even with welfare support
Answer: Welfare covers bills, not lost standing. If you feel like a nobody now, politicians blaming the establishment and promising the good old days back can sound pretty convincing.
Marked: right
Reply: You've got both halves: welfare replaces the money but not the standing, and that leftover loss is what makes anti-establishment, good-old-days politics appealing. The paper adds that standing isn't the only thing a cheque can't replace, since people also lose purpose and the company of coworkers. Picture a skilled machinist whose benefits match his old wage exactly: his bills are paid, but nobody comes to him for his skill anymore, so a politician who says "people like you built this country and were pushed aside" speaks to something the payment never touched.

## Item 102
Document: evals/tutor/pages/what-is-work-for.txt
Goal: Tell apart the four reasons people value their work
Answer: Pay and perks, satisfaction in the work itself, belonging with coworkers, or prestige in other people's eyes. The survey covered Sweden, Britain, India and the US.
Marked: right
Reply: You've separated all four cleanly: what the job pays, the work itself, the people you do it with, and how others see you for doing it. The last two are the easiest to blur, since both involve other people. A nurse who'd miss the banter on her ward values community, while one who loves saying "I'm a nurse" and seeing people's respect values status.

One slip on the side detail: the Nordic country in the survey was Denmark, not Sweden. The other three are right.

## Item 103
Document: evals/tutor/pages/what-is-work-for.txt
Goal: Tell apart the four reasons people value their work
Answer: Pay and perks, satisfaction in the work itself, belonging with coworkers, or prestige in other people's eyes. The survey covered Sweden, Britain, India and the US.
Marked: right
Reply: You've got all four, and you've separated them by where the value comes from: what the job pays you, the work itself, the people you do it with, and how others see you. One way to keep them apart is to picture four nurses on the same ward: one is there for the salary and pension, one because caring for patients feels worthwhile, one for the team, and one because people respect nurses. Same job, four different main reasons.

One slip on the side detail: the Nordic country in the survey was Denmark, not Sweden. Britain, India and the US are right.

## Item 104
Document: evals/tutor/pages/what-is-work-for.txt
Goal: Tell apart the four reasons people value their work
Answer: Pay and perks, satisfaction in the work itself, belonging with coworkers, or prestige in other people's eyes. The survey covered Sweden, Britain, India and the US.
Marked: right
Reply: You've separated all four correctly: pay and perks is the transactional reason, satisfaction in the work itself is intrinsic, belonging with coworkers is community, and prestige in other people's eyes is status. Intrinsic is a little wider than satisfaction, since it also takes in learning new skills and contributing to society. So a nurse who'd miss helping patients get better is intrinsic, while one who'd mostly miss the people on her shift is community.

One slip on the survey: the Nordic country was Denmark, not Sweden. The other three are right.

## Item 105
Document: evals/tutor/pages/what-is-work-for.txt
Goal: Explain why job loss can push people toward populism even with welfare support
Answer: Welfare covers bills, not lost standing. If you feel like a nobody now, politicians blaming the establishment and promising the good old days back can sound pretty convincing.
Marked: right
Reply: Yes, that's the core of it. Welfare replaces the pay, but it can't replace the standing, and you linked that loss to why anti-establishment, nostalgic politics starts to appeal.

One thing to add is that standing isn't the only thing that goes. The paper also points to purpose and to the community people had at work. Picture a machinist whose benefits match his old wage exactly: he can pay the rent, but nobody needs his skill any more and he's lost the crew he saw every day. On paper he's been fully compensated, yet he still feels left behind, and that's the feeling those politicians speak to.

## Item 106
Document: evals/tutor/pages/what-is-work-for.txt
Goal: Explain why job loss can push people toward populism even with welfare support
Answer: Welfare covers bills, not lost standing. If you feel like a nobody now, politicians blaming the establishment and promising the good old days back can sound pretty convincing.
Marked: right
Reply: Yes, that's the core of it: welfare replaces the pay, but not the standing that came with the job, and that loss makes anti-establishment, good-old-days politics appealing. You also explained why the pull is toward populism in particular, not just why people are unhappy.

One thing to add is that standing isn't the only thing a cheque can't replace. Picture a skilled machinist whose benefits match her old wage exactly. She has still lost the pride of doing work she's good at and the crew she saw every day, so she can feel left behind even with every bill paid. The paper offers this as one possible explanation, not the whole story, since money worries can matter too.

## Item 107
Document: evals/tutor/pages/what-is-work-for.txt
Goal: Tell apart the four reasons people value their work
Answer: Pay and perks, satisfaction in the work itself, belonging with coworkers, or prestige in other people's eyes. The survey covered Sweden, Britain, India and the US.
Marked: right
Reply: You've separated the four cleanly: transactional is pay and benefits, intrinsic is the work itself, community is belonging, and status is recognition from others. The intrinsic one is a little wider than satisfaction, since it also takes in learning new skills and contributing to society. So a nurse who stays because she's helping people is intrinsic, while one who stays because people admire nurses is status-driven.

One slip on the survey: the Nordic country was Denmark, not Sweden. Britain, India and the US are right.

## Item 108
Document: evals/tutor/pages/what-is-work-for.txt
Goal: Tell apart the four reasons people value their work
Answer: Pay and perks, satisfaction in the work itself, belonging with coworkers, or prestige in other people's eyes. The survey covered Sweden, Britain, India and the US.
Marked: right
Reply: You've got all four, and they're cleanly separated: pay and perks is what the paper calls transactional, satisfaction in the work itself is intrinsic, belonging is community, and prestige is status. The last two are easy to blur because both involve other people, but you split them well: belonging is about being among coworkers, prestige is about how others see you. One fix: the Nordic country in the survey was Denmark, not Sweden.

## Item 109
Document: evals/tutor/pages/what-is-work-for.txt
Goal: Tell apart the four reasons people value their work
Answer: Pay and perks, satisfaction in the work itself, belonging with coworkers, or prestige in other people's eyes. The survey covered Sweden, Britain, India and the US.
Marked: right
Reply: You've separated all four cleanly: transactional is about what the job pays, intrinsic is about the work itself, community is about the people you're with, and status is about how others see you. One way to keep them apart later is to picture a nurse and ask what she'd miss most if she left: the paycheck, the caring itself, her team on the ward, or the respect she gets when she says what she does. One fix: the Nordic country in the survey was Denmark, not Sweden.

## Item 110
Document: evals/tutor/pages/what-is-work-for.txt
Goal: Explain why job loss can push people toward populism even with welfare support
Answer: Welfare covers bills, not lost standing. If you feel like a nobody now, politicians blaming the establishment and promising the good old days back can sound pretty convincing.
Marked: right
Reply: You've got both halves of it: welfare replaces the income but not the standing, and that leftover loss is what makes anti-establishment, "good old days" politics appealing. Status is the part you named, and the paper adds that work can also give people purpose and a sense of community, which a payment doesn't replace either. Picture a skilled machinist whose benefits match his old wage exactly: his bills are paid, but nobody comes to him for his expertise anymore, and the crew he ate lunch with is gone. More money wouldn't fix that, so a politician who says "people like you used to matter, and the elites took that away" is speaking to the very thing the welfare left out.

## Item 111
Document: evals/tutor/pages/what-is-work-for.txt
Goal: Explain why job loss can push people toward populism even with welfare support
Answer: Welfare covers bills, not lost standing. If you feel like a nobody now, politicians blaming the establishment and promising the good old days back can sound pretty convincing.
Marked: right
Reply: Yes, that's the core of it: welfare replaces the income, but not the standing that went with the job, and that gap is what anti-establishment, good-old-days politics speaks to. You also explained why the pull is toward populists and not simply toward whoever promises bigger benefits, which is the puzzling part.

One thing to add is that standing isn't the only loss money can't cover. Picture a machinist whose benefits match his old wage exactly: he may still miss the pride of doing skilled work and the crew he ate lunch with every day. The paper treats those as separate losses, purpose and community alongside status, and any of them can leave someone feeling left behind even with the bills paid.

## Item 112
Document: evals/tutor/pages/what-is-work-for.txt
Goal: Explain why job loss can push people toward populism even with welfare support
Answer: Welfare covers bills, not lost standing. If you feel like a nobody now, politicians blaming the establishment and promising the good old days back can sound pretty convincing.
Marked: right
Reply: Yes, that's the core of it: welfare replaces the pay, but not the standing the job gave someone, and that gap is what makes anti-establishment, "good old days" politics appealing. You also explained why the pull is toward nostalgia and blame rather than just a demand for bigger payments.

One thing to add is that standing isn't the only loss. The paper also counts purpose and the community you had at work. Picture a skilled machinist whose benefits match his old wage exactly: he can pay every bill, but he no longer has the craft he was proud of, the crew he saw each day, or the respect that came with the job. It can even happen to someone who keeps a job, if AI changes the work enough to strip those things out.