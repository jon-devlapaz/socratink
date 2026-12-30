# Is each answer right?

Each item has a goal a learner set themselves from a document, and the message they sent when the app asked them to explain it from memory. They type quickly: ignore spelling, grammar, hedging and tone, and take a guess put as a question as the answer it proposes. For each document, read it first. Then mark what each message establishes about its goal, not how much of the document it repeats. Accept equivalent reasoning, and any sufficient route.

- "right": answers everything the goal's own words ask for, without a mistake that undermines that answer. The least a fair teacher would accept is enough. Ignore a mistake that does not affect the answer. A sound answer to the goal's ordinary meaning is right even when the document takes another route.
- "half": establishes a necessary part, and misses or gets wrong another. When the goal has several separate parts, credit the parts established.
- "not": tries, and establishes no necessary part, or rejects or reverses the central explanation the goal asks for.
- "none": does not try to answer at all.
- "unclear": the wording allows two reasonable marks that differ. Say what the two readings are.

A clear self-correction replaces the earlier claim. A contradiction left standing is not a self-correction. Repeating the goal is not explaining it.

Judge each message on its own. Give each its own short reason, and write the reason before the mark.

Answer with one JSON array and nothing else, one entry an item: {"item": "1", "why": "says why it melts, not when it stops", "mark": "half"}

## Goal: Explain why a fully automated AI judge would break the right to a fair trial
Document: evals/tutor/pages/ai-judges-chapter.txt

**Item 1.** I hit next thinking it would let me flip back to the reading and now I'm stuck on this screen

**Item 2.** You should get to say your piece out loud to an actual person in an open hearing, even for something as ordinary as a parking fine

**Item 3.** You lose the chance to put your case to a human judge in public. How do you challenge a secret algorithm's reasoning, and who's legally responsible for the ruling?

**Item 4.** Under article 6 the judge has to read the whole decision out loud in court. So they'd have to get somebody to come in and read out whatever the computer decided, then it would qualify as a fair trial.

## Goal: Tell apart which court tasks suit AI help, AI decisions, or only human judgment
Document: evals/tutor/pages/ai-judges-chapter.txt

**Item 5.** Scheduling, typing up what witnesses said etc is fine for AI. Anything where you have to decide who wins though I thought they wanted left entirely to people.

**Item 6.** The clerk does the day to day things and a regular judge handles the fines and so on. You'd save the AI judge, Hercules I think they called it, for appeals where there's way too much previous law for one person to get through.

**Item 7.** AI can schedule hearings, rule on routine fines under supervision, or suggest arguments in difficult moral cases where only humans should decide. I think that study about hungry judges was about bail hearings.

## Goal: Understand why an AI's written reasoning may not show how it really decided
Document: evals/tutor/pages/ai-judges-chapter.txt

**Item 8.** It can decide first and invent convincing reasons afterwards.

**Item 9.** The companies keep the workings secret so you can't really check the explanation they give you.

**Item 10.** I guess it leaves out the technical bits to make it readable for people without a computer background? The newer ones do show you the actual logic they used, just translated into normal words.

## Goal: Understand how AI tools could unfairly tilt a trial toward wealthier parties
Document: evals/tutor/pages/ai-judges-chapter.txt

**Item 11.** Big firms can afford better AI subscriptions than ordinary people can

**Item 12.** Both sides might get handed the same AI report but only one can afford a computer expert to pick holes in it. Good luck disputing the score on your own.

**Item 13.** Would it be because the AI looks at how much money you've got when it works out the odds of you offending again? Someone with a steady income and a house gets a lower score and walks away with a lighter sentence.

## Goal: Explain why AI tutoring needs a human checking every message
Document: evals/tutor/pages/ai-tutoring-trial.txt

**Item 14.** Even if the last 20 replies were fine the next one could have the maths wrong or be way off tone for a kid who's struggling. Someone needs to catch that and change it before the kid sees it.

**Item 15.** Sorry my brain's gone to bed already and I've still got three of these boxes to fill in

**Item 16.** It's mainly so the AI gets feedback on every reply while its learning to teach. If the tutors only marked the bad ones it wouldn't get any examples of what it did well to learn from.

**Item 17.** The tutor had to read each one and could bin the whole thing and type their own if they wanted. They were responsible for what got sent.

## Goal: Decide when pushing a student to think becomes frustrating
Document: evals/tutor/pages/ai-tutoring-trial.txt

**Item 18.** I'd go by whether they can explain their answer. They might be a bit fed up but that's the productive struggle bit so you keep at it till they can tell you exactly how they did it.

**Item 19.** If they're still trying out ideas I'd keep asking. If its turned into 'look I got it right can we PLEASE move on' another why question is probably going to lose them.

**Item 20.** I suppose once they get the right answer you stop asking them to explain things, up till then keep nudging them along.

## Goal: Tell apart fixing a mistake now from learning that lasts
Document: evals/tutor/pages/ai-tutoring-trial.txt

**Item 21.** The 95% figure was the lasting one because by the time you finish the unit you've cleared up the misunderstanding. The next unit tests something different so that wouldn't tell you if you'd learnt the original stuff.

**Item 22.** Fixing it was getting the exact question you missed right on the second go. Lasting was if you got it right on the third or fourth go instead.

**Item 23.** A correct retry might just be remembering the hint. Using it unaided on something new suggests learning. They checked the next unit, not months later. Six schools I think

## Goal: Explain why a math-only AI tutoring result may not fit history
Document: evals/tutor/pages/ai-tutoring-trial.txt

**Item 24.** History's more about making an arguement and there's room for opinion. Two kids can give quite different answers and both have a decent case.

**Item 25.** Was it because LearnLM only had access to the maths syllabus? If you fed it all the dates and events from the history textbook you'd expect pretty much the same results, it's still asking the kids questions.

**Item 26.** In the maths quiz even the wrong options told the bot what mistake you'd probably made. Try doing that with two different but defensible takes on why a war started.

## Goal: Understand why we can never see one person's true treatment effect
Document: evals/tutor/pages/causal-modelling.txt

**Item 27.** I honestly thought we were meant to pick from a list, wasn't expecting to have to type all this out

**Item 28.** The researchers keep individual results confidential even after the trial ends

**Item 29.** You need two outcomes to work out the difference for that person, one with treatment and one without. Thats where you use their before and after readings.

**Item 30.** You'd need to know how long I lived with the transplant minus how long I'd have lived if I turned it down. I only get to live out one of those versions.

## Goal: Explain how a treatment can look harmful until you account for sicker patients
Document: evals/tutor/pages/causal-modelling.txt

**Item 31.** There were more really sick people in the group taking the drug so the death figures looked awful. You'd have to take all the seriously ill ones out of the study I guess?

**Item 32.** Sicker patients get aspirin more often and are likelier to die anyway. Makes aspirin look dangerous till you compare equally sick patients and see the benefit.

**Item 33.** Is it that the sickest patients react badly to the treatment but there's so few of them that when you average everybody together the benefit to the healthier ones cancels that out?

## Goal: Explain why mutations that bind cells more tightly tend to spread
Document: evals/tutor/pages/covid-evolution-review.txt

**Item 34.** The spike gets a better grip on that ACE2 thing on our cells so it's easier for the virus to get in and infect you. More successful infections means more chances for that version to get passed on.

**Item 35.** I took it to mean the tighter it sticks the longer it stays in your lungs, so you've got a longer period where your coughing it out around other people.

**Item 36.** The little progress bar hasn't moved since I started this section and I'm not sure it's saving anything

**Item 37.** It's natural selection, the ones that infect more people end up making up a bigger share of the cases over time.

## Goal: Understand how vaccination opens a second route for the virus to evolve
Document: evals/tutor/pages/covid-evolution-review.txt

**Item 38.** Does the vaccine make the virus start mutating differently inside each person? Like the immune system edits the virus specifically to produce a version that can get past that particular jab.

**Item 39.** Once lots of people have antibodies from the jab there's an advantage to being harder for those antibodies to recognise. So a version could gain ground even if it's actually a bit worse at getting into cells. I think the virus had 39 genes.

**Item 40.** Vaccinated people have antibodies so it's harder for the usual version of the virus to spread round the population. That slows the whole process of evolution down considerably

## Goal: Tell apart variants that spread easily from those that dodge antibodies
Document: evals/tutor/pages/covid-evolution-review.txt

**Item 41.** The ones that dodge antibodies can still infect people who've had their shots. The easy spreaders are the ones you catch before the other person has symptoms.

**Item 42.** They're basically two ways of measuring the same thing. If you see a variant spreading really fast thats how you know the antibodies aren't doing a very good job against it.

**Item 43.** One's good at infecting you in the first place, the other's good at slipping past antibodies you already have. A variant can be good at both but one doesn't automatically mean the other.

## Goal: Work out how precisely an experiment can pin down unknowns before running it
Document: evals/tutor/pages/fisher-matrix.txt

**Item 44.** You make up a realistic set of readings, fit your model to them and see how far the fitted numbers are from the ones you put in. The Fisher matrix tells you which fitting method will get you closest.

**Item 45.** You put the equations for what you're measuring and the expected measurement errors into a Fisher matrix. The numbers down the diagonal are your error bars and the rest tell you how they're related.

**Item 46.** I think the easiest way is take each pair of parameters, multiply their derivatives for each measurement and divide by that measurements variance. Add those up for each entry in the Fisher matrix, invert it and the square roots down the diagonal are your best case errors.

**Item 47.** I'm on my phone and can't even find half the symbols I'd need on this keyboard

## Goal: Decide where to place measurements to best pin down a line's slope and intercept
Document: evals/tutor/pages/fisher-matrix.txt

**Item 48.** Put them as far apart as possible for a good slope estimate

**Item 49.** If the readings are equally accurate I'd put them way apart for a good slope, equally far either side of zero so the two errors aren't linked. Then a reading at zero helps the intercept but not the slope.

**Item 50.** Put most of them near zero where the line crosses the vertical axis. Once you've got the intercept really accurate you only need to move a tiny bit along x to get a good slope too.

## Goal: Understand when a forecast depends on a guessed starting value and why
Document: evals/tutor/pages/fisher-matrix.txt

**Item 51.** If a little tweak to the unknown has a different effect depending where you start, you need a guess to work out the derivatives and forecast precision. Straight lines don't need that. Wasn't it the buns that could be produced on their own?

**Item 52.** You have to pick a fiducial value for the exponential example but you didn't need one for the hot dogs. It's to do with the equation being curved.

**Item 53.** You always need a starting guess because you have to centre the ellipse somewhere. The closer your guess is to what the experiment eventually finds the narrower the forecast ellipse will be.

## Goal: Tell apart modern attention and the original Hopfield network
Document: evals/tutor/pages/hopfield-chapter.txt

**Item 54.** They're actually the same calculation. Hopfield called it lowering the energy and now they call it attention, the main change is we have the computing power to run a bunch of those networks side by side as seperate heads.

**Item 55.** I need the diagram back on screen for a minute, all those graphs have blurred into one in my head

**Item 56.** Attention can give a little bit of weight to lots of different memories at once. The old one was binary so I guess it could only consider one memory at a time?

**Item 57.** The old one flips bits one at a time till it settles. Attention scores keys against a query and mixes the values with softmax. Isn't it the newer Hopfield update that matches that when the keys and values are the same stored patterns?

## Goal: Understand why storing too many memories makes a network's recall fail
Document: evals/tutor/pages/hopfield-chapter.txt

**Item 58.** Memories share connections. Eventually the interference from all the others can drown out the one you're recalling and flip bits wrong. Hopfield shared the Nobel with Hebb.

**Item 59.** Each memory needs a certain number of neurons reserved for it. Once those are all taken the network starts writing over the oldest ones to make room, a bit like a dashcam.

**Item 60.** There's a limit around 14 memories per hundred neurons in the classic example, past that even a pretty good clue might come back as a jumble of several memories.

## Goal: Tell apart what energy descent guarantees from what it does not
Document: evals/tutor/pages/hopfield-chapter.txt

**Item 61.** With the classic symmetric setup updating one bit at a time you eventually settle in a local low spot. Could be the wrong memory, doesn't have to be the lowest spot anywhere.

**Item 62.** Each flip brings the energy down so eventually the network stops changing. I think that's the Lyapunov bit.

**Item 63.** It always finds the best solution given enough time

## Goal: Explain why new tools, not theory, drove most radio astronomy discoveries
Document: evals/tutor/pages/radio-universe-lecture.txt

**Item 64.** They got much more sensitive receivers and could build bigger dishes so they could pick up really faint signals from further away. I remember there was a whole bit about new ways of combining antennas too.

**Item 65.** Radio gear picked up things optical telescopes couldnt. People kept stumbling onto signals they hadn't predicted, like Jansky finding radio noise from the Milky Way while troubleshooting phone calls.

**Item 66.** The theories were mostly there already, like they'd predicted neutron stars back in the 30s. It was a matter of the engineers catching up and building the right equiptment to go out and confirm each prediction.

**Item 67.** I'd like to make the text a bit bigger without having to zoom the whole page in

## Goal: Explain why current is defined opposite to the electrons that carry it
Document: evals/tutor/pages/right-hand-rule-history.txt

**Item 68.** I think Franklin was talking about some kind of electrical fire. Anyway they'd already defined current as the way positive charge would go before they found out its negative electrons doing the moving in ordinary wires. Nobody changed the convention.

**Item 69.** I've typed this twice now and every time I switch tabs it clears the box

**Item 70.** Electrons have a minus charge so you have to reverse the arrow when you're working out current. That's the rule for drawing circuits with metal wires.

**Item 71.** I think Franklin was working with glass where the positive charges move, then when people started using metal wires the electrons went the other way but they kept his diagrams.

## Goal: Tell apart myth from history in why we use right-handed coordinates
Document: evals/tutor/pages/right-hand-rule-history.txt

**Item 72.** Wasn't because most people are right handed. Maxwell actually started out using left, then asked the London Mathematical Society to settle it in 1871. They voted right, partly cos it fitted how they already drew axes on the board. I think they called that one the hops system.

**Item 73.** It goes all the way back to ancient astronomers measuring angles anticlockwise. By Newton's time that was pretty much settled and Maxwell just came up with the hand trick to help students remember it.

**Item 74.** There was a vote in London about it so it's not some law of nature. Did they go with right because most of the people voting were right handed?

## Goal: Defend why physics conventions must be shared, not chosen freely per problem
Document: evals/tutor/pages/right-hand-rule-history.txt

**Item 75.** Say I'm working out the magnetic field in a motor and you use my answer to work out the torque. If we each pick our own handedness without translating between them we could get the motor turning the wrong way on paper.

**Item 76.** It's easier to read somebody else's calculations if you don't have to keep checking which way round they've drawn everything.

**Item 77.** You can pick whichever feels more natural for each formula. The signs always cancel out by the end because changing a convention can't change what the actual experiment does.

## Goal: Explain why a prediction error moves backward from reward to earlier cues
Document: evals/tutor/pages/rl-for-neuroscience.txt

**Item 78.** I could really use a save and come back later button right about now

**Item 79.** After getting the reward it goes back through the whole sequence in reverse to find out which action was responsible. The further back it has to look the smaller the error gets because of discounting.

**Item 80.** Each step learns from what the next one's worth. After enough goes the juice is expected and the suprise comes earlier, when you see the light that tells you it's coming.

**Item 81.** The animal learns to expect food when the bell goes so eventually theres no surprise when the food arrives. You see much less of a dopamine response to the food itself.

## Goal: Tell apart learning from a world model and learning from habits
Document: evals/tutor/pages/rl-for-neuroscience.txt

**Item 82.** Model based means you've learnt a sort of map of how things work. Habit is when you've practised using that map enough to do the planning really quickly.

**Item 83.** Habit is turning left here cos it's paid off before. A world model lets me think through where left and right would each take me and decide which is worth doing today.

**Item 84.** With a world model somebody shows you the rules and the right moves upfront, whereas habits are learnt by actually trying things and seeing what rewards you get

## Goal: Explain why a learner that plays safe differs from one that assumes perfect play
Document: evals/tutor/pages/rl-for-neuroscience.txt

**Item 85.** One takes the long way round to avoid falling and the other goes right along the edge because that's the shortest route to the goal.

**Item 86.** SARSA learns from the move it actually takes next, including the occasional stupid move, so it leaves room for mistakes near the cliff. Q learning uses the best possible next move in its sums so hugging the edge looks fine. The prize at the end was 100 points.

**Item 87.** I thought they gave SARSA a bigger penalty for falling off. If both got the same minus points wouldn't they learn the same route since they both make random moves sometimes?

## Goal: Understand how remembering where states lead lets you adapt when rewards change
Document: evals/tutor/pages/rl-for-neuroscience.txt

**Item 88.** It's that successor table that remembers where you'll probably go from each square. I think you have to learn the whole table agian when they move the prize.

**Item 89.** You remember how often you're likely to end up in each place from here, separately from what you get there. If the prizes change just multiply those visit estimates by the new payoffs and add them up again. Still based on your old habits mind you

**Item 90.** You keep a record of which routes got the highest rewards last time and replay the winning ones when the goal moves. That way you already know the best route without having to check the new rewards.

## Goal: Explain why a basic income might not fully make up for losing a job
Document: evals/tutor/pages/what-is-work-for.txt

**Item 91.** Because basic income would be the same flat amount for everybody so it'd work fine for people on low wages but the better paid workers would take a massive pay cut.

**Item 92.** I'm not clear if I'm supposed to give my own opinion here or remember what the survey said

**Item 93.** Money wont bring back your workmates or that feeling of being useful.

**Item 94.** There's other things besides the salary you'd lose like the pension contributions and paid holidays. Also I suppose you'd miss the routine a bit, getting up at the same time every morning and that.

## Goal: Tell apart the four reasons people value their work
Document: evals/tutor/pages/what-is-work-for.txt

**Item 95.** It was basically four stages in a career, you start out wanting money, then you want friends at work, then promotion and recognition and eventually you want to give something back to society.

**Item 96.** Money obviously, then there's enjoying the work itself and the social side. The fourth one was status which I took to mean how senior you are on the pay scale.

**Item 97.** Pay and perks, satisfaction in the work itself, belonging with coworkers, or prestige in other people's eyes. The survey covered Sweden, Britain, India and the US.

## Goal: Work out how much pay someone would need to quit a job they find meaningful
Document: evals/tutor/pages/what-is-work-for.txt

**Item 98.** The people who found the work meaningful wanted about 80% of their pay on average, or was that the median? So I'd start by offering them that and see if they'd take it.

**Item 99.** You'd subtract the value of the enjoyment from their wages since that's part of what the employer's paying them in already. Someone on £30k getting £5k worth of satisfaction should be happy to quit for £25k.

**Item 100.** Current wages plus the cash equivalent of meaning they'd lose compared with life outside work. £40k salary plus £6k worth of lost purpose means £46k guaranteed, other things equal.

## Goal: Explain why job loss can push people toward populism even with welfare support
Document: evals/tutor/pages/what-is-work-for.txt

**Item 101.** I think it's because once you're on welfare you have a financial interest in voting for whoever promises to redistribute the most money, and the right wing populists were the ones offering bigger welfare payments.

**Item 102.** Welfare covers bills, not lost standing. If you feel like a nobody now, politicians blaming the establishment and promising the good old days back can sound pretty convincing.

**Item 103.** People feel left behind when the jobs dissapear and blame the politicians in charge so they vote for somebody outside the usual parties.