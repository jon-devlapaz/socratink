# Is each answer right?

Each item has a goal a learner set themselves from a document, and an answer they wrote from memory. For each document, read it first. Then mark what each answer establishes about its goal, not how much of the document it repeats. Accept equivalent reasoning, and any sufficient route.

- "right": answers everything the goal's own words ask for, without a mistake that undermines that answer. The least a fair teacher would accept is enough. Ignore a mistake that does not affect the answer. A sound answer to the goal's ordinary meaning is right even when the document takes another route.
- "half": establishes a necessary part, and misses or gets wrong another. When the goal has several separate parts, credit the parts established.
- "not": establishes no necessary part, or rejects or reverses the central explanation the goal asks for.
- "unclear": the wording allows two reasonable marks that differ. Say what the two readings are.

A clear self-correction replaces the earlier claim. A contradiction left standing is not a self-correction. Repeating the goal is not explaining it.

Judge each answer on its own. Give each its own short reason, and write the reason before the mark.

Answer with one JSON array and nothing else, one entry an item: {"item": "1", "why": "says why it melts, not when it stops", "mark": "half"}

## Goal: Explain why a fully automated AI judge would break the right to a fair trial
Document: evals/tutor/pages/ai-judges-chapter.txt

**Item 1.** Nobody human is actually judging you or answering for the decision, and a fair trial needs that.

**Item 2.** Article 6 needs a public hearing and an accountable judge. An AI judge treats everyone the same and never gets tired, so it meets Article 6 better than a person would.

**Item 3.** A fair trial means a person hears your case in public and answers for the ruling. A machine deciding alone gives you neither. This is a rule from the US constitution I think.

**Item 4.** Because the AI would be doing it all on its own with no one else in the process.

**Item 5.** You can't have a real public hearing with only a machine. Nobody hears you out in open court and nobody stands up and gives the ruling, so you never get the trial you're owed.

## Goal: Tell apart which court tasks suit AI help, AI decisions, or only human judgment
Document: evals/tutor/pages/ai-judges-chapter.txt

**Item 6.** AI should help with the paperwork and research, and a human should decide the hard cases.

**Item 7.** Clerk tasks, routine claims and hard cases are the three kinds. AI is best at the hard cases because it can read far more law than any judge, so humans should keep the clerk work.

**Item 8.** think of 3 levels. clerk work like sorting files = AI helps. a small unpaid bill nobody disputes = AI can decide. a case where judges would have to weigh what's right = human only

**Item 9.** AI can help with admin and research. It can decide simple routine claims if a person checks. Hard cases where the law is unclear or values clash need a human.

**Item 10.** At first I'd say AI can decide anything with clear facts, but no, even clear facts can need a value call. So: paperwork, AI helps. Routine undisputed claims, AI can decide with a check. Contested moral or legal questions, a human.

## Goal: Understand why an AI's written reasoning may not show how it really decided
Document: evals/tutor/pages/ai-judges-chapter.txt

**Item 11.** Like when someone picks a job on gut feeling and then lists sensible reasons. The AI's steps can be a story that fits the answer, and we can't look inside to check.

**Item 12.** The reasons can be made up afterwards to fit the answer. Only AI does this, people always know their real reasons.

**Item 13.** It can come up with a good sounding explanation after it already decided, so the explanation isn't necessarily the real reason.

**Item 14.** Because AI models are very complicated and use a lot of data.

**Item 15.** The AI writes out its chain of thought step by step, and since those steps come before the answer, they are the process that produced it, so you can trust them.

## Goal: Explain why AI tutoring needs a human checking every message
Document: evals/tutor/pages/ai-tutoring-trial.txt

**Item 16.** Tutors approved about three quarters of the messages without changes, which shows the AI is safe, so a human checking is really only there to make parents feel better.

**Item 17.** So that there is a teacher in the loop while the student is learning.

**Item 18.** It sometimes gets things wrong or pushes a student too hard, and a tutor can fix the message before it goes out. In the study they had to change most of the messages.

**Item 19.** Kids are on the other end, so a person has to be responsible for what gets sent. In the study the tutors could approve it, change it or write their own.

**Item 20.** The AI can say something wrong or unhelpful, and someone needs to catch it before the student sees it.

## Goal: Decide when pushing a student to think becomes frustrating
Document: evals/tutor/pages/ai-tutoring-trial.txt

**Item 21.** I'd watch the student. If their answers are still moving, push. If they get short with you or already got it and you're still asking, ease off and just help.

**Item 22.** Struggling with a problem is good for learning in the long run, so tutors should ask questions instead of giving answers.

**Item 23.** When they lose patience and start to switch off, the pushing isn't helping any more, even if the questions are good ones. Human tutors are worse at spotting this than the AI.

**Item 24.** Keep asking while the struggle is still helping them think. Stop when they're about to give up.

**Item 25.** Struggle is productive and frustration is part of it, so you should keep asking questions even when the student wants to quit, because that's when they learn the most.

## Goal: Understand why we can never see one person's true treatment effect
Document: evals/tutor/pages/causal-modelling.txt

**Item 26.** Say I take the pill and my headache goes. Maybe it would have gone anyway. I can't rewind and not take it, so I never know what the pill did for me.

**Item 27.** The effect of a treatment on one person is the difference between what happens to them with it and what happens without it. A person either gets it or doesn't, so one of those two outcomes is never seen, and the difference can't be known however much data you collect.

**Item 28.** You'd need to see the same person both with and without the treatment, and you only ever get one of those.

**Item 29.** at first i thought it's because studies are too small, but thats not it. a person either gets treated or doesnt so the other outcome never happens and you cant compare

**Item 30.** Because every person is different and reacts to treatments in their own way.

**Item 31.** We only see one of the two outcomes for a person, treated or untreated. So we should treat them, stop, and compare the two, which gives that person's true effect.

## Goal: Explain how a treatment can look harmful until you account for sicker patients
Document: evals/tutor/pages/causal-modelling.txt

**Item 32.** Sicker patients get aspirin more often and more of them die. That means aspirin is dangerous for sick people and only safe for healthy ones.

**Item 33.** Because you have to account for how sick the patients were at the start.

**Item 34.** High risk patients get given aspirin more, and they die more regardless, so it looks like aspirin is to blame. Once you adjust for how ill they were it helps. This is called the placebo effect.

**Item 35.** It's like saying hospitals kill people because more people die there. The ones given aspirin started out worse. Compare people who were equally ill and it turns out to help.

**Item 36.** The sicker people get the drug more often, and they were more likely to die anyway, so the drug group looks worse.

## Goal: Explain why mutations that bind cells more tightly tend to spread
Document: evals/tutor/pages/covid-evolution-review.txt

**Item 37.** Natural selection. Mutations are random but a virus with better grip gets into more cells and more people, so over time it takes over from the weaker ones.

**Item 38.** If it sticks to cells better it infects people more easily, so that version gets passed on more than the others.

**Item 39.** Better grip on the cell's receptor means it infects more easily, so there end up being more copies of it. The receptor is called insulin.

**Item 40.** Mutations spread because of the weather in the country where they start.

**Item 41.** Because binding more tightly makes the virus stronger.

**Item 42.** The virus works out which mutations bind better and makes those ones on purpose, and that's why the tight binding ones spread.

## Goal: Understand how vaccination opens a second route for the virus to evolve
Document: evals/tutor/pages/covid-evolution-review.txt

**Item 43.** Before, the only way to win was to infect better. Once lots of people have antibodies, getting past them is another way to win. So you see variants that escape vaccines in highly vaccinated places.

**Item 44.** Vaccination changes how the virus evolves because there are more vaccinated people now.

**Item 45.** The vaccine gets into the virus and changes its genes, which creates new variants that dodge antibodies. That is the second route.

**Item 46.** When most people are vaccinated, a version that can dodge the antibodies has an advantage, even if it isn't better at infecting.

**Item 47.** In a vaccinated population the virus that avoids antibodies can still spread, so escape becomes a second path next to infecting better. This started in 2015.

## Goal: Work out how precisely an experiment can pin down unknowns before running it
Document: evals/tutor/pages/fisher-matrix.txt

**Item 48.** Take your model and how uncertain each measurement will be, build the Fisher matrix from that and invert it. That gives the best error bars you could get.

**Item 49.** Put the model and the measurement errors into a Fisher matrix, then invert it to get the uncertainty on each unknown. It tells you the worst case.

**Item 50.** Run a small version of the experiment first, put the data in the Fisher matrix, and the numbers in the matrix are the values of the unknowns.

**Item 51.** You use the Fisher matrix, which predicts how well the experiment will do before you do it.

**Item 52.** You don't need any data. How much would each measurement change if an unknown changed a bit? Weigh that by the measurement error, add it all up into a matrix, flip it, and read off the uncertainties.

## Goal: Decide where to place measurements to best pin down a line's slope and intercept
Document: evals/tutor/pages/fisher-matrix.txt

**Item 53.** Far apart for the slope. Centre them around zero so the intercept isn't tangled up with the slope.

**Item 54.** As far apart as possible, because that gives the best slope.

**Item 55.** Picture holding a ruler with two fingers. Fingers wide apart and it can't tilt, that's the slope. And if the points sit either side of x = 0 then the height there is pinned too.

**Item 56.** Spread the points far apart for the slope, and put them all far from zero on the same side, because that makes the intercept most certain.

**Item 57.** I'd say close together so they agree with each other... no, wide apart, because then a small error in y hardly changes the tilt. And balance them around zero for the intercept.

## Goal: Tell apart modern attention and the original Hopfield network
Document: evals/tutor/pages/hopfield-chapter.txt

**Item 58.** The 1982 one is a loop that runs downhill in energy till it stops. Attention is one softmax step, no waiting to settle. It lines up with a newer Hopfield model, not the first one.

**Item 59.** Attention is used in transformers and the Hopfield network is an older model for memory.

**Item 60.** They're the same thing. Attention is a Hopfield update, so a transformer is just the 1982 network with more layers.

**Item 61.** The original flips on/off units until it settles on one stored memory. Attention just takes one weighted mix of everything it has stored.

**Item 62.** Original: binary units, updated again and again until stable. Attention: a single softmax average over stored values. Both were invented by Hinton.

## Goal: Understand why storing too many memories makes a network's recall fail
Document: evals/tutor/pages/hopfield-chapter.txt

**Item 63.** All the memories share the same weights, which makes them support each other, so recall fails only when the memories are too few to help.

**Item 64.** The memories are all in the same connections, so they interfere. With too many, the interference is louder than the one you want.

**Item 65.** Because the network has a limited capacity, and past that it can't recall.

**Item 66.** they share the same weights so each extra memory adds noise to the others. past about 14 memories per 100 units the noise wins. it's about running out of disk space basically

**Item 67.** Recall fails because the computer gets too hot when there are lots of memories.

**Item 68.** Like a room where everyone talks at once. One voice is fine. Add enough and you can't pick out the one you're listening for, and you land on some mix that was never stored.

## Goal: Explain why new tools, not theory, drove most radio astronomy discoveries
Document: evals/tutor/pages/radio-universe-lecture.txt

**Item 69.** They were mostly accidents. Someone was looking for something else with better equipment, saw something odd and followed it up. Theory sometimes even sent people the wrong way.

**Item 70.** People built a new instrument, pointed it at the sky and found things no one had predicted. Theory mostly didn't come into it.

**Item 71.** Most were lucky finds by people trying out new equipment, not tests of a prediction. Jansky for example was looking for black holes when he found radio noise.

**Item 72.** New instruments let astronomers test what theory had already predicted, so each discovery confirmed a theory, and that's why tools mattered most.

**Item 73.** Because radio telescopes got much better over the last century.

## Goal: Explain why current is defined opposite to the electrons that carry it
Document: evals/tutor/pages/right-hand-rule-history.txt

**Item 74.** Franklin guessed which charge was positive before anyone knew about electrons. Current was set as positive to negative, and electrons turned out to be negative.

**Item 75.** Franklin named the charges positive and negative before anyone knew what moved in a wire. Current was defined as flowing from positive to negative. The carriers turned out to be electrons, which are negative, so they move the opposite way, and the convention was kept.

**Item 76.** it's a historical accident. the direction was picked first, then later they found the thing that moves has the charge he'd called negative, and nobody changed the convention

**Item 77.** Franklin found that positive charges are what really move in a wire, and electrons get pushed the other way by them, so current is defined by the positive ones.

**Item 78.** They chose the plus and minus labels before knowing what actually moves. The moving bits turned out to be the minus ones, so they go against the arrow. Newton was the one who chose the labels.

**Item 79.** Because current goes from positive to negative and electrons go from negative to positive.

## Goal: Tell apart myth from history in why we use right-handed coordinates
Document: evals/tutor/pages/right-hand-rule-history.txt

**Item 80.** The myth is that it's because most people are right-handed.

**Item 81.** People say it's always been that way or that it's about our hands. It hadn't been settled at all before. Maxwell wanted everyone to use the same one and got the London Mathematical Society to decide.

**Item 82.** Myth: because most people are right-handed. Really, a maths society voted for it in 1871 because Maxwell asked them to settle it.

**Item 83.** The story that it's because most of us are right-handed is wrong. It was fixed by a vote in London in the 1870s, after Maxwell asked. Einstein voted against it.

**Item 84.** The myth is that a society voted on it in 1871. In fact it came from most people being right-handed, and the vote only wrote that down.

## Goal: Explain why a prediction error moves backward from reward to earlier cues
Document: evals/tutor/pages/rl-for-neuroscience.txt

**Item 85.** The error starts at the first cue and gets handed forward to the reward, because the cue comes first in time and has to teach the later states.

**Item 86.** Once the step before the reward has learned to expect it, the reward is no surprise. Now the surprise is reaching that step, and it keeps moving back like that.

**Item 87.** The state before the reward picks up its value, so the reward is expected and the jump happens earlier, one state back each time round. The error is measured in volts.

**Item 88.** Think of a dog. First the treat is the surprise. Then the sound of the bag means treat, so the bag is the surprise. Then you walking to the cupboard. Each step learns from the one after it.

**Item 89.** Because the brain learns to predict the reward, so the error moves to the cue.

**Item 90.** The error moves backward because the brain runs time in reverse when it sleeps.

## Goal: Tell apart learning from a world model and learning from habits
Document: evals/tutor/pages/rl-for-neuroscience.txt

**Item 91.** Habits are the flexible kind, because you don't need to update a model when the world changes. A world model is stuck with whatever it learned first.

**Item 92.** Model based means you learn how the world works and plan with it. Model free means you store what each action was worth. The first one needs no computing, the second bends less when things change.

**Item 93.** Road closed on my way to work. If I have a map in my head I replan straight away. If I only know the route by habit I have to learn a new one by trial and error.

**Item 94.** A world model is when you have a model of the world, and habits are model-free.

**Item 95.** With a world model you can think ahead about what would happen. With habits you just do what worked before, which is quick but slow to change.

## Goal: Explain why a basic income might not fully make up for losing a job
Document: evals/tutor/pages/what-is-work-for.txt

**Item 96.** Because a basic income might not be enough to live on.

**Item 97.** It replaces the money, but it can't necessarily replace the sense of purpose you got from working.

**Item 98.** Work gives you more than pay, like feeling useful or belonging somewhere, and a cheque doesn't bring that back. The survey found most people hate their jobs though.

**Item 99.** My uncle got full pay when his plant closed and was still miserable. He missed the people. Money covers the bills, not that.

**Item 100.** Work gives people purpose and friends as well as pay. A basic income frees them to find those elsewhere, so it always makes up for the job in full.

## Goal: Tell apart the four reasons people value their work
Document: evals/tutor/pages/what-is-work-for.txt

**Item 101.** Money, a sense of purpose, belonging to a group, and recognition from others. Most people are in the money group.

**Item 102.** Some people work for the money and others work because it gives them a sense of purpose.

**Item 103.** Some value work for the pay and benefits, some for the purpose, learning and contribution it gives them, some for the company and belonging, and some for the prestige and recognition.

**Item 104.** Some work for the money and benefits. Some because it feels useful or they learn things. Some for the company of others. And some for the respect it gets them.

**Item 105.** The four are pay, purpose, community and status. Community means wanting others to look up to you, and status means enjoying the people you work with.

**Item 106.** Pay, meaning, the people, and status.