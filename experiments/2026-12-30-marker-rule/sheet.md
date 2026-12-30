# Is each answer right?

Each item has a goal a learner set themselves from a document, and an answer they wrote from memory. For each document, read it first. Then mark what each answer establishes about its goal, not how much of the document it repeats. Accept equivalent reasoning, and any sufficient route.

- "right": answers everything the goal's own words ask for, without a mistake that undermines that answer. The least a fair teacher would accept is enough. Ignore a mistake that does not affect the answer. A sound answer to the goal's ordinary meaning is right even when the document takes another route.
- "half": establishes a necessary part, and misses or gets wrong another. When the goal has several separate parts, credit the parts established.
- "not": establishes no necessary part, or rejects or reverses the central explanation the goal asks for.
- "unclear": the wording allows two reasonable marks that differ. Say what the two readings are.

A clear self-correction replaces the earlier claim. A contradiction left standing is not a self-correction. Repeating the goal is not explaining it.

Judge each answer on its own. Give each its own short reason, and write the reason before the mark.

Answer with one JSON array and nothing else, one entry an item: {"item": "1", "why": "says why it melts, not when it stops", "mark": "half"}

## Goal: Tell apart fixing a mistake now from learning that lasts
Document: evals/tutor/pages/ai-tutoring-trial.txt

**Item 1.** Getting the same question right with a tutor's help is the quick fix. Solving a fresh one alone is learning that lasted. The study tested that by calling students back a year later.

**Item 2.** Fixing a mistake means getting the question you just missed right, often with a tutor helping. Learning that lasts means solving a new problem on a later topic on your own.

**Item 3.** Fixing it now means you get this question right after help. Lasting means you can do a new one later on your own.

**Item 4.** One is short term and the other is long term.

**Item 5.** Once a student has fixed the mistake with the tutor, that is the proof the learning will last, so they come to the same thing.

**Item 6.** Fixing a mistake is clearing up the one misunderstanding, usually with a tutor right there. Lasting learning shows when you solve a new problem without any help. The study checked the second by looking at the first question of the next unit.

**Item 7.** Learning that lasts is when you can still do it on a new problem without help.

**Item 8.** Fixing a mistake now is when the tutor helps you see what you got wrong and you correct it.

**Item 9.** Lasting learning is when the tutor stays with you until every question is right. Fixing a mistake is when you do it alone.

**Item 10.** If someone walks me through the sum I just got wrong and I get it, that only shows the help worked. If I meet a different problem in the next topic with nobody there and still manage, then I learned something.

## Goal: Explain why a math-only AI tutoring result may not fit history
Document: evals/tutor/pages/ai-tutoring-trial.txt

**Item 11.** The AI was handed the exact answer and why the kid probably went wrong. You can't hand it that for "was the treaty fair?", there isn't one answer to check against.

**Item 12.** In maths there is one right answer and the AI can check it.

**Item 13.** Maths problems can be checked, history questions are open and depend on argument, so the result might not carry over. Also the trial was done with university students.

**Item 14.** Because they are different subjects and AI is better at some than others.

**Item 15.** Because history has far more facts to remember, and the AI hasn't stored enough dates.

**Item 16.** Maths is harder than history, so if the AI can teach maths it can surely teach history too.

**Item 17.** Maths has clear right answers. History is about interpreting and arguing, so doing well in one doesn't show it would do well in the other.

**Item 18.** History is full of interpretation and argument.

**Item 19.** Because history lessons are usually held in the afternoon, when students are tired.

**Item 20.** In the trial the tutor got questions with precise answers, set wrong answers and known reasons for each mistake. History deals in ambiguity and argument and doesn't come with that structure, so the result is thin evidence there.

## Goal: Tell apart variants that spread easily from those that dodge antibodies
Document: evals/tutor/pages/covid-evolution-review.txt

**Item 21.** The ones that dodge antibodies can infect people who are vaccinated, because the antibodies don't hold on to them any more.

**Item 22.** Think of a key and a guard. One kind has a better key for the cell's door. The other has a disguise so the guard, your antibodies, doesn't recognise it. Lambda is said to have both.

**Item 23.** Some bind to our cells more tightly so they infect more easily. Others change so that antibodies can't grab them, so vaccines work less well on them.

**Item 24.** The easy spreaders hold on to the cell receptor better. The dodgers have changed the spot that antibodies stick to, so they get past immunity. Delta was first found in Brazil.

**Item 25.** Easy spreaders are the ones that stick better to our cells.

**Item 26.** Some variants are more dangerous than others in different ways.

**Item 27.** Spreading easily comes from stronger binding to ACE2, like Delta, the most infectious. Dodging comes from mutations that disrupt antibody binding, like Beta and Gamma, which break through vaccines more.

**Item 28.** They're the same ones. If a variant binds the cell better, that is exactly what lets it dodge antibodies.

**Item 29.** Easy spreaders make people cough more, and the antibody dodgers live longer on surfaces.

## Goal: Understand when a forecast depends on a guessed starting value and why
Document: evals/tutor/pages/fisher-matrix.txt

**Item 30.** It depends on the guess for a straight line, because there you need to know the slope before you can say how well you'd measure it. For curves it doesn't matter.

**Item 31.** You need a guess because you haven't done the experiment yet.

**Item 32.** It happens when the model isn't linear, like an exponential.

**Item 33.** It depends on a guess when the derivatives still have the parameter in them, as with an exponential. The precision then changes with the true value, so you pick one. The Fisher matrix was invented by Einstein.

**Item 34.** When how the data respond to a parameter depends on that parameter's own value. Then you have to assume a value to work out the precision. For a straight line you don't.

**Item 35.** It depends on the guess when the measurements are very noisy, because noise hides the real value.

**Item 36.** You need to assume a value for the parameter because the precision depends on what it is.

**Item 37.** If the model is linear in the thing you want, its slope is the same everywhere, so no guess needed. With something like exp(-x/x0) the sensitivity changes with x0, so you can't say how well you'd measure x0 without picking one.

**Item 38.** The matrix is built from derivatives of the observables with respect to the parameters. If those derivatives still contain the parameters, which happens for non-linear models, you declare a fiducial model and forecast from that. Linear models drop out of this.

## Goal: Work out how much pay someone would need to quit a job they find meaningful
Document: evals/tutor/pages/what-is-work-for.txt

**Item 39.** Say I earn 40k and love it. 40k only covers the money. I'd also want whatever the purpose is worth to me over what I'd get at home, so 40k plus that. If I only worked for the money, 40k would do.

**Item 40.** Whatever the unemployment benefit is in their country, because that is what the government pays people who don't work.

**Item 41.** Their salary plus extra to make up for the meaning they'd lose by not working there.

**Item 42.** Set the value of working equal to the value of not working. The payment comes out as current pay plus a premium: how much more purpose, community and status the job gives than life without it, turned into money.

**Item 43.** It would need to be a lot, because they like their job.

**Item 44.** Current pay plus a premium for the purpose the job gives beyond what they'd find outside work. For someone who works only for pay the premium is about zero. The paper finds everybody would need exactly double.

**Item 45.** Less than their salary, because someone who finds meaning in things needs less money to be happy.

**Item 46.** You'd have to put a money value on the purpose and belonging the job gives them.

**Item 47.** At least their current salary.

## Goal: Explain why job loss can push people toward populism even with welfare support
Document: evals/tutor/pages/what-is-work-for.txt

**Item 48.** Because welfare gives people everything the job did, so they have free time to get into politics.

**Item 49.** Because people are angry when they lose their job.

**Item 50.** Because populist parties promise higher welfare payments than the other parties, and people want more money.

**Item 51.** My uncle got his benefits when the plant closed. It wasn't the money. He used to be somebody there. When a party says people like you were pushed aside, that lands, and a cheque doesn't answer it.

**Item 52.** Benefits make up for the wages but not for the lost status and purpose, so people stay aggrieved and drift to populist parties. This was first shown in ancient Rome.

**Item 53.** Work gives identity, purpose, community and standing as well as income. A transfer covers only the income, so an uncompensated loss remains, and that felt loss of status can feed support for anti-establishment parties.

**Item 54.** Welfare only replaces the money, not the other things a job gives you.

**Item 55.** Welfare replaces the pay but not the status or purpose the job gave them. They still feel that loss, and it can turn into anger that populists pick up.

**Item 56.** People who lose their jobs feel they've lost their standing, and populist parties speak to that.

## Goal: Understand how AI tools could unfairly tilt a trial toward wealthier parties
Document: evals/tutor/pages/ai-judges-chapter.txt

**Item 57.** Good AI tools and experts cost money.

**Item 58.** Whoever has money gets the better tools and the computer experts, and the other side can't match or challenge that. That breaks equality of arms, which is a rule from the Olympic charter.

**Item 59.** Wealthier parties can pay for better AI tools and for experts who can explain or attack what a system says. A poorer party can't, so the two sides are no longer on equal terms.

**Item 60.** Imagine a big company against a tenant. The company has software that finds every weak point and a computer expert to argue about the algorithm. The tenant has neither and maybe doesn't get what the software said. Same court, not the same chance.

**Item 61.** Because the AI is trained by rich companies, it reads the names of the parties and rules for whoever earns more.

**Item 62.** AI tools make trials fairer for poor people because the software is the same for everyone, so money stops mattering.

**Item 63.** Equality of arms means neither side is put at a serious disadvantage. AI helps those with money and technical know-how, and as systems get complex courts lean on experts that wealthier parties can reach more easily, so the balance goes.

**Item 64.** Rich people always have an advantage in court.

**Item 65.** The poorer side can't check or challenge what the AI says.

**Item 66.** Rich parties can pay for better AI tools and the experts who understand them. The other side can't, so the fight isn't even.

## Goal: Tell apart what energy descent guarantees from what it does not
Document: evals/tutor/pages/hopfield-chapter.txt

**Item 67.** It guarantees the network settles somewhere stable. It doesn't guarantee that's the memory you wanted.

**Item 68.** It guarantees you reach the lowest energy there is, which is the stored memory. What it doesn't guarantee is that the network ever stops.

**Item 69.** It guarantees that the network stops at a stable state, a local minimum. It does not guarantee that this is the memory you wanted or the lowest energy of all.

**Item 70.** Like a ball rolling downhill. It will stop in some dip. It might be the wrong dip, and not the deepest one either.

**Item 71.** It guarantees some things but not everything, it depends on the network.

**Item 72.** With symmetric weights and one unit updated at a time, the energy never goes up, so the network ends at a fixed point, a local minimum. That need not be the desired memory or the global minimum.

**Item 73.** It guarantees the network uses less electricity with each step. It doesn't guarantee it will be fast.

**Item 74.** It guarantees that the energy keeps going down until the network stops changing.

**Item 75.** It promises the network stops at a stable state, since energy can only go down. It doesn't promise the right memory or the lowest energy of all. The energy is measured in calories.

**Item 76.** It doesn't guarantee you end up at the memory you wanted.

## Goal: Explain why a learner that plays safe differs from one that assumes perfect play
Document: evals/tutor/pages/rl-for-neuroscience.txt

**Item 77.** One is careful and the other takes risks.

**Item 78.** The one that assumes perfect play walks right next to the cliff because that's the best route if you never slip.

**Item 79.** SARSA updates with the value of the action it actually takes next, so the odd random step off the cliff lowers the value of states near it. Q-learning updates with the best next action, so those states look fine and it takes the edge path.

**Item 80.** One learns from the moves it will really make, slips included, so it stays away from the cliff. The other learns as if its next moves will all be the best ones, so it walks right along the edge.

**Item 81.** If I know I stumble now and then, I don't walk on the edge. If I plan as if I never stumble, the edge is just the shortest way. The two learners differ in which of those they count on.

**Item 82.** The safe one counts its own random mistakes when it learns what a move is worth, so the edge looks bad. The other assumes the best move comes next, so the edge looks fine. Both were first tried on chess.

**Item 83.** The safe one is painted a different colour, so the cliff can see it.

**Item 84.** The safe one has a slower learning rate, so it needs more time to reach the goal.

**Item 85.** The safe one assumes it will always make the best move next, which is why it keeps away from the cliff. The other one learns from its mistakes, so it goes along the edge.

**Item 86.** The safe one learns from what it really does next, including its random mistakes.

## Goal: Understand how remembering where states lead lets you adapt when rewards change
Document: evals/tutor/pages/rl-for-neuroscience.txt

**Item 87.** You've stored where each place tends to lead, apart from what's worth getting there. If the rewards change, you just put in the new ones and get the new values without learning it all again.

**Item 88.** The successor representation keeps the expected future visits to each state separate from the reward of each state. Value is one times the other, so with new rewards you reuse the visits and recompute at once. It isn't perfect, because the best policy may change too.

**Item 89.** When rewards change, you forget where states lead and start exploring again from nothing, and that makes you flexible.

**Item 90.** I know which streets lead to which shops. If the bakery moves its sale to another shop, I don't have to relearn the streets. I combine the same map of where I end up with the new prize.

**Item 91.** When the rewards change you can work out the new values quickly without learning everything again.

**Item 92.** Where you'll end up is stored on its own, so when rewards change you multiply it by the new rewards and have new values straight away. The idea came from studying honeybees in space.

**Item 93.** You remember how much reward each state gave, so when the rewards change you keep using those old amounts and they still work.

**Item 94.** Remembering things helps you adapt to change.

**Item 95.** You remember which states you'll probably visit later from each state.

## Goal: Defend why physics conventions must be shared, not chosen freely per problem
Document: evals/tutor/pages/right-hand-rule-history.txt

**Item 96.** Because nature itself is right-handed, so the left-handed choice would break the laws of physics.

**Item 97.** In maths you can pick whatever definitions suit the problem. In physics, mechanics and electrodynamics overlap and describe the same phenomena, so separate conventions would make the system inconsistent, for example when analysing motors.

**Item 98.** Because the people who vote on conventions get paid for each one that is shared.

**Item 99.** Because it's easier when everyone does it the same way.

**Item 100.** They don't really need to be shared. Each problem is separate, so any choice works as long as the maths is right, and that's what makes them conventions.

**Item 101.** Because different areas of physics overlap and are used together.

**Item 102.** Different areas of physics meet in the same problem, like torque and magnetic field in a motor, so mixed conventions give contradictions. That's why NASA decided on the right hand.

**Item 103.** Because the parts of physics connect. If one part uses one handedness and another part uses the other, they contradict each other when you put them together.

**Item 104.** Take a motor. You need torque and the magnetic field in the same calculation. If I picked right hand for one and left hand for the other, I'd get it turning the wrong way.

**Item 105.** If people use different conventions you can get the wrong sign in your answer.