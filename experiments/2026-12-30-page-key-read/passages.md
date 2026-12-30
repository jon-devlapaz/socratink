# Does the passage hold it?

The same items, now each with a passage of its document and what was said a full answer needs. For each item:

- "covered": true only if the passage supports every one of those things. If one is missing, it is false.
- "fair": false if the goal's own words already give the passage's answer away, or if the document rejects or corrects what the passage says. Otherwise true.

Not covered: the goal is "Explain why salt melts ice on roads, and when it stops working", and the passage says only "Below about minus fifteen degrees, road salt has little effect." It has the second thing and not the first.
Covered: the goal is "Explain why thunder comes after lightning", and the passage says "Light reaches us almost at once, while sound takes about three seconds a kilometre, so we hear the strike after we see it."

Answer with one JSON array and nothing else, one entry an item: {"item": "1", "covered": false, "fair": true}

## Item 1
Document: evals/tutor/pages/ai-judges-chapter.txt

Goal: Explain why a fully automated AI judge would break the right to a fair trial

A full answer needs: Article 6 public oral hearing and public ruling; opaque grounds impede equal challenge and appeal; no accountable human judge exercising independent discretion

Passage: An entirely autonomous AI judge would violate core safeguards of Article 6(1) of the ECHR. Lacking a public courtroom and a human authority to pronounce rulings, it cannot deliver the public and oral hearing or the public pronouncement of judgments

## Item 2
Document: evals/tutor/pages/ai-judges-chapter.txt

Goal: Work out how AI tools could widen the gap between rich and poor litigants

A full answer needs: unequal access to AI tools, skills and paid experts; richer parties better able to scrutinize weights and contest errors; loss of equality of arms

Passage: AI-based tools may enhance efficiency and accessibility for certain parties-such as the state, well-resourced companies, or individuals with high levels of technological literacy. Yet, they can simultaneously create barriers for others, particularly those less familiar with technology or without access to adequate resources.

## Item 3
Document: evals/tutor/pages/ai-judges-chapter.txt

Goal: Work out how AI tools could unfairly tilt a trial toward richer parties

A full answer needs: unequal access to AI tools, skills and paid experts; richer parties better able to scrutinize weights and contest errors; loss of equality of arms

Passage: AI-based tools may enhance efficiency and accessibility for certain parties-such as the state, well-resourced companies, or individuals with high levels of technological literacy. Yet, they can simultaneously create barriers for others, particularly those less familiar with technology or without access to adequate resources.

## Item 4
Document: evals/tutor/pages/ai-judges-chapter.txt

Goal: Understand why an AI's written reasoning may not show how it really decided

A full answer needs: plausible step-by-step justification can be written after the decision; opaque internal process makes fidelity hard to verify

Passage: Significant challenges remain regarding AI-generated reasoning, particularly the uncertainty over whether the provided "chain-of-thought" truly reflects the algorithm's decision-making process or is merely a plausible post-hoc explanation.

## Item 5
Document: evals/tutor/pages/ai-judges-chapter.txt

Goal: Decide which court cases AI could handle and which need a human judge

A full answer needs: uncontested rule-bound cases such as payment orders under human oversight; exceptions, disputed facts or moral and legal ambiguity require human discretion

Passage: One obvious problem that such an argument raises concerns the question of the scope of such machinic authority-namely, which "easy" cases can safely be decided by AI, and at what point-or threshold-might human decision-making become mandatory?

## Item 6
Document: evals/tutor/pages/ai-judges-chapter.txt

Goal: Tell apart which court tasks suit AI and which need a human judge

A full answer needs: AI clerk for records and research; supervised AI rulings on routine uncontested claims; AI suggests arguments but humans interpret law and weigh values in hard cases

Passage: Here, by way of a preliminary typology of the diverse use cases, we distinguish the following three types of judicial functions and decision-makers (see Table 1 below). First, there are judicial clerks who perform mostly administrative and assistive functions in a court.

## Item 7
Document: evals/tutor/pages/ai-judges-chapter.txt

Goal: Understand how AI tools could unfairly tilt a trial toward wealthier parties

A full answer needs: unequal access to AI tools, skills and paid experts; richer parties better able to scrutinize weights and contest errors; loss of equality of arms

Passage: AI-based tools may enhance efficiency and accessibility for certain parties-such as the state, well-resourced companies, or individuals with high levels of technological literacy. Yet, they can simultaneously create barriers for others

## Item 8
Document: evals/tutor/pages/ai-judges-chapter.txt

Goal: Explain why a fully automated AI judge would break the right to a fair trial

A full answer needs: Article 6 public oral hearing and public ruling; opaque grounds impede equal challenge and appeal; no accountable human judge exercising independent discretion

Passage: An entirely autonomous AI judge would violate core safeguards of Article 6(1) of the ECHR. Lacking a public courtroom and a human authority to pronounce rulings, it cannot deliver the public and oral hearing or the public pronouncement of judgments

## Item 9
Document: evals/tutor/pages/ai-judges-chapter.txt

Goal: Understand why an AI's written reasoning may not show how it really decided

A full answer needs: plausible step-by-step justification can be written after the decision; opaque internal process makes fidelity hard to verify

Passage: Significant challenges remain regarding AI-generated reasoning, particularly the uncertainty over whether the provided "chain-of-thought" truly reflects the algorithm's decision-making process or is merely a plausible post-hoc explanation.

## Item 10
Document: evals/tutor/pages/ai-judges-chapter.txt

Goal: Tell apart which court tasks suit AI help, AI decisions, or only human judgment

A full answer needs: AI clerk for records and research; supervised AI rulings on routine uncontested claims; AI suggests arguments but humans interpret law and weigh values in hard cases

Passage: First, there are judicial clerks who perform mostly administrative and assistive functions in a court. Second, judges could be seen as administrative bureaucrats handling simple cases such as default judgments, routine traffic violations or payment orders.

## Item 11
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Tell apart fixing a mistake now from learning that lasts

A full answer needs: correcting the same question after help; resolving the misconception within the unit; unaided first try on a new topic tests transfer, not long-term retention

Passage: Of course, the critical question is whether these guided successes (the opportunity to remediate mistakes and resolve misconceptions) reflect durable learning (the ability to solve a new problem without any assistance).

## Item 12
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Explain why AI tutoring can look equal short-term yet differ on new topics

A full answer needs: similar retry and same-topic success; supervised AI ahead on unaided next-topic problems (66.2% vs 60.7%); Socratic reflection may deepen understanding; long-term gains untested

Passage: Of course, the critical question is whether these guided successes (the opportunity to remediate mistakes and resolve misconceptions) reflect durable learning (the ability to solve a new problem without any assistance).

## Item 13
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Decide whether a maths tutoring result would carry over to history or literature

A full answer needs: maths supplied precise answers and validated explanations for each wrong choice; history and literature require interpretation and argument; transfer unproven without subject-specific trials

Passage: Mathematics curricula often focus on verifiably solvable problems, so they readily offer this clear

## Item 14
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Explain why human experts should check every message an AI tutor sends

A full answer needs: even reliable drafts can mislead or discourage thinking; experts check accuracy and safety, adjust pacing and tone, and approve or rewrite each message before sending; trial tested supervised use

Passage: we assigned a group of expert (human) tutors to directly supervise LearnLM, assuming ultimate responsibility for each of its interactions with students.

## Item 15
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Explain why AI tutoring needs a human checking every message

A full answer needs: even reliable drafts can mislead or discourage thinking; experts check accuracy and safety, adjust pacing and tone, and approve or rewrite each message before sending; trial tested supervised use

Passage: we assigned a group of expert (human) tutors to directly supervise LearnLM, assuming ultimate responsibility for each of its interactions with students.

## Item 16
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Explain why a math-only AI tutoring result may not fit history

A full answer needs: maths errors mapped to known misconceptions with clear correct answers; history allows competing interpretations and arguments; evidence insufficient without testing history

Passage: In part, LearnLM's strong performance reflects the nature of the inputs that we provided to it: questions with precise answers, discrete incorrect responses, and validated explanations of why students might have veered off the right path.

## Item 17
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Explain why a Socratic AI tutor can frustrate students and how to fix it

A full answer needs: rigid follow-up questions persist past understanding or patience; frustration leads to disengagement; tutor reads cues and shortens, redirects or ends questioning

Passage: Tutors often found it necessary to step in when LearnLM's Socratic questions, while pedagogically sound, persisted longer than a student's patience.

## Item 18
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Explain why AI tutoring can look equal in the short term yet differ later

A full answer needs: similar retry and same-topic success; supervised AI ahead on unaided next-topic problems (66.2% vs 60.7%); Socratic reflection may deepen understanding; long-term gains untested

Passage: Of course, the critical question is whether these guided successes (the opportunity to remediate mistakes and resolve misconceptions) reflect durable learning (the ability to solve a new problem without any assistance).

## Item 19
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Decide whether an AI tutoring result in maths would carry over to history

A full answer needs: maths errors mapped to known misconceptions with clear correct answers; history allows competing interpretations and arguments; evidence insufficient without testing history

Passage: Mathematics curricula often focus on verifiably solvable problems, so they readily offer this clear

## Item 20
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Explain why a Socratic AI tutor can frustrate students and how to fix it

A full answer needs: rigid follow-up questions persist past understanding or patience; frustration leads to disengagement; tutor reads cues and shortens, redirects or ends questioning

Passage: Tutors often found it necessary to step in when LearnLM's Socratic questions, while pedagogically sound, persisted longer than a student's patience.

## Item 21
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Tell apart tutoring that fixes a mistake now from learning that lasts

A full answer needs: correcting the same question after help; resolving the misconception within the unit; unaided first try on a new topic tests transfer, not long-term retention

Passage: Of course, the critical question is whether these guided successes (the opportunity to remediate mistakes and resolve misconceptions) reflect durable learning (the ability to solve a new problem without any assistance).

## Item 22
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Explain why an AI tutor needs a human checking every message

A full answer needs: even reliable drafts can mislead or discourage thinking; experts check accuracy and safety, adjust pacing and tone, and approve or rewrite each message before sending; trial tested supervised use

Passage: we assigned a group of expert (human) tutors to directly supervise LearnLM, assuming ultimate responsibility for each of its interactions with students.

## Item 23
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Explain why human experts must supervise an AI tutor's messages

A full answer needs: even reliable drafts can mislead or discourage thinking; experts check accuracy and safety, adjust pacing and tone, and approve or rewrite each message before sending; trial tested supervised use

Passage: Given the heightened ethical weight of these risks in educational settings, we assigned a group of expert (human) tutors to directly supervise LearnLM, assuming ultimate responsibility for each of its interactions with students.

## Item 24
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Decide when pushing a student to think becomes frustrating

A full answer needs: weigh productive struggle against disengagement; keep probing while reflection helps; ease off when understanding is clear or patience runs out

Passage: This is a constant judgment call for tutors: weighing the long-term benefits of productive struggle against the immediate risks of frustrating a student and causing them to disengage completely.

## Item 25
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Explain why an AI tutor's Socratic questioning can frustrate students

A full answer needs: inflexible probing even after a correct answer; misses signs of impatience; students lose interest

Passage: Tutors often found it necessary to step in when LearnLM's Socratic questions, while pedagogically sound, persisted longer than a student's patience.

## Item 26
Document: evals/tutor/pages/ai-tutoring-trial.txt

Goal: Defend whether AI tutoring results in maths would hold for history

A full answer needs: maths errors mapped to known misconceptions with clear correct answers; history allows competing interpretations and arguments; evidence insufficient without testing history

Passage: In part, LearnLM's strong performance reflects the nature of the inputs that we provided to it: questions with precise answers, discrete incorrect responses, and validated explanations of why students might have veered off the right path.

## Item 27
Document: evals/tutor/pages/causal-modelling.txt

Goal: Tell apart the effect we want from what we actually observe for one person

A full answer needs: same person’s treated minus untreated outcome; only the assigned condition occurs; missing counterfactual prevents observing the difference

Passage: Because, for each individual, we can ever observe at most one of the two potential outcomes,

## Item 28
Document: evals/tutor/pages/causal-modelling.txt

Goal: Explain why we can never observe one person's effect from a treatment

A full answer needs: same person’s treated minus untreated outcome; only the assigned condition occurs; missing counterfactual prevents observing the difference

Passage: Because, for each individual, we can ever observe at most one of the two potential outcomes, the pair (Y 0 i , Y 1 i ) is never jointly observed, making ∆i intrinsically unidentifiable.

## Item 29
Document: evals/tutor/pages/causal-modelling.txt

Goal: Understand why we can never see one person's true treatment effect

A full answer needs: same person’s treated minus untreated outcome; only the assigned condition occurs; missing counterfactual prevents observing the difference

Passage: Because, for each individual, we can ever observe at most one of the two potential outcomes, the pair (Y 0 i , Y 1 i ) is never jointly observed, making ∆i intrinsically unidentifiable.

## Item 30
Document: evals/tutor/pages/causal-modelling.txt

Goal: Explain how sicker patients getting a drug can make it look harmful

A full answer needs: baseline illness raises both treatment likelihood and death risk; excess high-risk patients inflate treated mortality; crude association can mask protection at equal severity

Passage: Patients who are already at high risk are more likely to be given aspirin. Because these patients are already more likely to die, we might see a higher death rate among those who got aspirin

## Item 31
Document: evals/tutor/pages/causal-modelling.txt

Goal: Explain how a treatment can look harmful until you account for sicker patients

A full answer needs: sicker patients more often treated and more likely to die; pooled mortality misleadingly higher; compare within baseline risk groups to uncover benefit or no harm

Passage: Patients who are already at high risk are more likely to be given aspirin. Because these patients are already more likely to die, we might see a higher death rate among those who got aspirin

## Item 32
Document: evals/tutor/pages/causal-modelling.txt

Goal: Explain why we can never observe one person's own causal effect

A full answer needs: same person’s treated minus untreated outcome; only the assigned condition occurs; missing counterfactual prevents observing the difference

Passage: Because, for each individual, we can ever observe at most one of the two potential outcomes, the pair (Y 0 i , Y 1 i ) is never jointly observed, making ∆i intrinsically unidentifiable.

## Item 33
Document: evals/tutor/pages/causal-modelling.txt

Goal: Explain how a hidden common cause can make a helpful drug look harmful

A full answer needs: baseline illness raises both treatment likelihood and death risk; excess high-risk patients inflate treated mortality; crude association can mask protection at equal severity

Passage: Patients who are already at high risk are more likely to be given aspirin. Because these patients are already more likely to die, we might see a higher death rate among those who got aspirin

## Item 34
Document: evals/tutor/pages/covid-evolution-review.txt

Goal: Explain how vaccination opens a second path for the virus to evolve

A full answer needs: selection for intrinsic infectivity; widespread vaccine-induced antibodies change which variants spread; immune escape can confer a separate transmission advantage

Passage: Therefore, we conclude that vaccine-breakthrough is a new transmission pathway for SARS-CoV-2 evolution and it will become a dominating pathway for emerging SARS-CoV-2 variants when populations fully carry SARS-CoV-2 antibodies either through vaccination or via infection.

## Item 35
Document: evals/tutor/pages/covid-evolution-review.txt

Goal: Explain why vaccination opens a second route for a virus to evolve

A full answer needs: selection for intrinsic infectivity; widespread vaccine-induced antibodies change which variants spread; immune escape can confer a separate transmission advantage

Passage: Therefore, we conclude that vaccine-breakthrough is a new transmission pathway for SARS-CoV-2 evolution and it will become a dominating pathway for emerging SARS-CoV-2 variants when populations fully carry SARS-CoV-2 antibodies either through vaccination or via infection.

## Item 36
Document: evals/tutor/pages/covid-evolution-review.txt

Goal: Explain why viruses that bind human cells more tightly spread more widely

A full answer needs: spike binding to ACE2 enables cell entry; tighter binding can increase infectivity; more onward transmission raises frequency by natural selection

Passage: Stated differently, mutations that can increase virus infectivity will prevail.

## Item 37
Document: evals/tutor/pages/covid-evolution-review.txt

Goal: Understand how vaccination opens a second route for the virus to evolve

A full answer needs: selection for intrinsic infectivity; widespread vaccine-induced antibodies change which variants spread; immune escape can confer a separate transmission advantage

Passage: Therefore, we conclude that vaccine-breakthrough is a new transmission pathway for SARS-CoV-2 evolution and it will become a dominating pathway for emerging SARS-CoV-2 variants

## Item 38
Document: evals/tutor/pages/covid-evolution-review.txt

Goal: Defend the claim that the most common mutations are not random chance

A full answer needs: random origins versus selective spread; all 100 most frequent receptor-binding mutations had above-average predicted binding changes; extremely unlikely under the review’s chance model

Passage: we demonstrated in April 2021 that the 100 most observed RBD mutations out of 651 known RBD mutations all have their predicted mutation-induced binding free energy (BFE) changes above the average BFE change of -0.28kcal/mol [34].

## Item 39
Document: evals/tutor/pages/covid-evolution-review.txt

Goal: Explain why mutations that bind cells more tightly tend to spread

A full answer needs: spike binding to ACE2 enables cell entry; tighter binding can increase infectivity; more onward transmission raises frequency by natural selection

Passage: Stated differently, mutations that can increase virus infectivity will prevail.

## Item 40
Document: evals/tutor/pages/covid-evolution-review.txt

Goal: Predict which combined mutations are likely to become dangerous variants

A full answer needs: which co-mutation sets the review flagged; evidence for its forecasts of spread or breakthrough infection; predictions versus observed prevalence

Passage: It becomes clear that emerging SARS-CoV-2 variants will tend to combine high infectivity with strong vaccine-breakthrough capability.

## Item 41
Document: evals/tutor/pages/covid-evolution-review.txt

Goal: Tell apart variants that spread easily from those that dodge antibodies

A full answer needs: intrinsic infectivity from host receptor binding versus escape from antibody recognition; Delta versus Beta and Gamma in the review; traits can coexist

Passage: Note that the variant Lambda is not only as infectious as the Delta, but also capable of disrupting many antibodies, and thus, is potentially more dangerous than all other WHO-named variants.

## Item 42
Document: evals/tutor/pages/covid-evolution-review.txt

Goal: Explain why mutations that boost infectivity spread and come to dominate

A full answer needs: higher infectivity creates more transmission opportunities; descendants inherit the mutation; repeated selective advantage increases its population share

Passage: Stated differently, mutations that can increase virus infectivity will prevail.

## Item 43
Document: evals/tutor/pages/covid-evolution-review.txt

Goal: Work out why a mutation that weakens infectivity can still spread

A full answer needs: lower intrinsic infectivity need not mean less transmission; antibody escape can outweigh that disadvantage where immunity is widespread

Passage: Worth noting that the co-mutation set [Y449S, N501Y] has a negative BFE change of −0.26 kcal/mol, highlighting its infectivity weakening characteristic. We postulated that an alternative transmission pathway had led to the occurrence of co-mutation set [Y449S, N501Y] [35].

## Item 44
Document: evals/tutor/pages/fisher-matrix.txt

Goal: Explain how to forecast an experiment's precision before collecting any data

A full answer needs: model observables and expected errors; evaluate derivatives at a fiducial model if needed; sum inverse-variance-weighted derivative products into Fisher matrix; square roots of diagonal entries of the inverse give best-case marginalized errors

Passage: The whole point of the Fisher matrix formalism is to predict how well the experiment will be able to constrain the model parameters, before doing the experiment and in fact without even simulating the experiment in any detail.

## Item 45
Document: evals/tutor/pages/fisher-matrix.txt

Goal: Work out how adding prior knowledge or a second experiment tightens constraints

A full answer needs: convert Gaussian prior to information (1/σ²) or use independent experiment’s Fisher matrix; add information before inversion; compare smaller errors and broken degeneracies

Passage: The Fisher matrix makes it easy to forecast the precision of a joint analysis: just add the Fisher matrices of the experiments, and invert the summed matrix.

## Item 46
Document: evals/tutor/pages/fisher-matrix.txt

Goal: Decide when a forecast depends on guessing the true parameter values

A full answer needs: forecast uses local model derivatives; linear sensitivities independent of true values; parameter-dependent sensitivities require a fiducial guess for precision, not outcome

Passage: Therefore, you must assume a value of the model parameter in order to obtain a forecast.

## Item 47
Document: evals/tutor/pages/fisher-matrix.txt

Goal: Decide where to place measurements to best pin down a line's slope and intercept

A full answer needs: wide x separation reduces slope variance; center by inverse variance around zero to remove covariance; extra central point helps intercept only, endpoint improves both but couples them

Passage: Intuitively, we would say as far apart as possible, to obtain the best constraint on the slope. With the Fisher matrix, we can make this more quantitative.

## Item 48
Document: evals/tutor/pages/fisher-matrix.txt

Goal: Understand why a forecast sometimes needs a guessed starting model

A full answer needs: forecast uses local model derivatives; linear sensitivities independent of true values; parameter-dependent sensitivities require a fiducial guess for precision, not outcome

Passage: Therefore, you must assume a value of the model parameter in order to obtain a forecast. Is this circular reasoning? No, you are merely forecasting the precision of the experiment, not its outcome.

## Item 49
Document: evals/tutor/pages/fisher-matrix.txt

Goal: Work out how precisely an experiment can measure something before running it

A full answer needs: model observables and expected errors; evaluate derivatives at a fiducial model if needed; sum inverse-variance-weighted derivative products into Fisher matrix; square roots of diagonal entries of the inverse give best-case marginalized errors

Passage: The whole point of the Fisher matrix formalism is to predict how well the experiment will be able to constrain the model parameters, before doing the experiment and in fact without even simulating the experiment in any detail.

## Item 50
Document: evals/tutor/pages/fisher-matrix.txt

Goal: Decide where to place measurements to best pin down a fitted line

A full answer needs: wide x separation reduces slope variance; center by inverse variance around zero to remove covariance; extra central point helps intercept only, endpoint improves both but couples them

Passage: Intuitively, we would say as far apart as possible, to obtain the best constraint on the slope. With the Fisher matrix, we can make this more quantitative.

## Item 51
Document: evals/tutor/pages/fisher-matrix.txt

Goal: Explain how to forecast an experiment's precision before collecting any data

A full answer needs: model observables and expected errors; evaluate derivatives at a fiducial model if needed; sum inverse-variance-weighted derivative products into Fisher matrix; square roots of diagonal entries of the inverse give best-case marginalized errors

Passage: The whole point of the Fisher matrix formalism is to predict how well the experiment will be able to constrain the model parameters, before doing the experiment and in fact without even simulating the experiment in any detail.

## Item 52
Document: evals/tutor/pages/fisher-matrix.txt

Goal: Understand when a forecast depends on a guessed starting value and why

A full answer needs: forecast uses local model derivatives; linear sensitivities independent of true values; parameter-dependent sensitivities require a fiducial guess for precision, not outcome

Passage: If the precision depends on the parameter values, you must make your guess for what they are-you must declare your fiducial model -and forecast based on that.

## Item 53
Document: evals/tutor/pages/fisher-matrix.txt

Goal: Work out how precisely an experiment can pin down unknowns before running it

A full answer needs: model observables and expected errors; evaluate derivatives at a fiducial model if needed; sum inverse-variance-weighted derivative products into Fisher matrix; square roots of diagonal entries of the inverse give best-case marginalized errors

Passage: The whole point of the Fisher matrix formalism is to predict how well the experiment will be able to constrain the model parameters, before doing the experiment and in fact without even simulating the experiment in any detail.

## Item 54
Document: evals/tutor/pages/hopfield-chapter.txt

Goal: Understand why storing too many memories makes a network's recall fail

A full answer needs: shared weights superpose patterns; crosstalk grows with load p/N and feeds back; noise flips target bits, erodes retrieval basins and leaves spurious attractors

Passage: The first term is the retrieval signal. The remaining memories produce crosstalk.

## Item 55
Document: evals/tutor/pages/hopfield-chapter.txt

Goal: Understand why sharper memory energies let a network store far more patterns

A full answer needs: sharper overlap weighting amplifies a strong match over many weak ones; less relative crosstalk; degree n allows order N^(n−1) at fixed bit error, exponential interactions more for separated patterns

Passage: Increasing n makes a strongly matching memory dominate over many weakly matching memories.

## Item 56
Document: evals/tutor/pages/hopfield-chapter.txt

Goal: Explain why storing more memories makes a Hopfield network start to fail

A full answer needs: shared weights superpose patterns; crosstalk grows with load p/N and feeds back; noise flips target bits, erodes retrieval basins and leaves spurious attractors

Passage: The first term is the retrieval signal. The remaining memories produce crosstalk.

## Item 57
Document: evals/tutor/pages/hopfield-chapter.txt

Goal: Tell apart the different meanings of a network's memory capacity

A full answer needs: individual fixed points versus all bits of all patterns stable; typical noisy-cue overlap; thermodynamic dominance; recoverable information; capacity depends on ensemble and success criterion

Passage: A scaling law without its success criterion is incomplete.

## Item 58
Document: evals/tutor/pages/hopfield-chapter.txt

Goal: Tell apart a true memory from a false one that energy descent can land in

A full answer needs: intended attractor strongly matches one stored pattern; spurious local minimum mixes patterns or matches none; descent can stabilize either

Passage: This is why "energy minima are memories" is too strong. The designed memories are intended minima; the non- linear superposition creates additional minima.

## Item 59
Document: evals/tutor/pages/hopfield-chapter.txt

Goal: Tell apart modern attention and the original Hopfield network

A full answer needs: original binary recurrent network descends quadratic energy by sequential flips; attention computes a softmax-weighted value sum; tied keys and values match a modern continuous update, not the original dynamics

Passage: Thus "attention is a modern Hopfield update" can be a precise statement; "a transformer is the 1982 Hopfield network" is not.

## Item 60
Document: evals/tutor/pages/hopfield-chapter.txt

Goal: Tell apart what energy descent guarantees from what it does not

A full answer needs: symmetric, zero-diagonal weights and sequential field updates; flips lower energy until a local fixed point; neither intended recall nor global optimality guaranteed; parallel updates can cycle

Passage: Convergence means arrival at a local minimum, not necessarily the desired memory or the global minimum.

## Item 61
Document: evals/tutor/pages/hopfield-chapter.txt

Goal: Defend when it is fair to say attention is a Hopfield update

A full answer needs: query as current state; keys and values identical stored vectors; scaling β=1/√dₖ gives the modern softmax fixed-point step; distinct projections and full transformer layers need not descend one energy

Passage: Thus "attention is a modern Hopfield update" can be a precise statement; "a transformer is the 1982 Hopfield network" is not.

## Item 62
Document: evals/tutor/pages/radio-universe-lecture.txt

Goal: Explain why new tools, not theory, drove most radio astronomy discoveries

A full answer needs: radio opened wavelengths beyond visible light; sensitive receivers and new timing techniques exposed surprises; observers pursued anomalies like Bell’s pulses; theory often followed or misdirected searches

Passage: Generally, theory played no role in these discoveries, and in some cases incorrect theory pointed in a wrong direction and actually delayed a discovery.

## Item 63
Document: evals/tutor/pages/right-hand-rule-history.txt

Goal: Explain why conventional current runs opposite to the electrons that carry it

A full answer needs: Franklin assigned charge signs before carriers were known; conventional current follows positive charge; electrons in ordinary conductors are negative so drift oppositely; convention retained

Passage: the direction of conventional current was set as traveling from a source with positive charge toward a negative charge, but it was later found that the carriers of charge in Leyden jars were sourced from the resinous fluid, which Franklin had called negative.

## Item 64
Document: evals/tutor/pages/right-hand-rule-history.txt

Goal: Explain why current is defined opposite to the electrons that carry it

A full answer needs: Franklin assigned charge signs before carriers were known; conventional current follows positive charge; electrons in ordinary conductors are negative so drift oppositely; convention retained

Passage: the direction of conventional current was set as traveling from a source with positive charge toward a negative charge, but it was later found that the carriers of charge in Leyden jars were sourced from the resinous fluid, which Franklin had called negative.

## Item 65
Document: evals/tutor/pages/right-hand-rule-history.txt

Goal: Explain why flipping a physics sign convention can change an equation's signs

A full answer needs: signs encode chosen directions; reversing charge, magnetic polarity or handedness alone flips Faraday’s minus; consistent changes across laws can cancel without changing physical predictions

Passage: In all three cases, the minus sign of Eq. 1 would become a plus sign.

## Item 66
Document: evals/tutor/pages/right-hand-rule-history.txt

Goal: Understand why current flows opposite to the electrons that carry it

A full answer needs: Franklin assigned charge signs before carriers were known; conventional current follows positive charge; electrons in ordinary conductors are negative so drift oppositely; convention retained

Passage: the direction of conventional current was set as traveling from a source with positive charge toward a negative charge, but it was later found that the carriers of charge in Leyden jars were sourced from the resinous fluid, which Franklin had called negative.

## Item 67
Document: evals/tutor/pages/right-hand-rule-history.txt

Goal: Defend the view that physics conventions are not arbitrary choices

A full answer needs: alternatives possible but guided by observations and historical practice; linked laws constrain choices; common definitions prevent conflicts and enable communication

Passage: Individual conventions in physics are therefore not arbitrary but instead have been carefully crafted to provide a coherent description of phenomena, as in the conventions of Faraday's law of induction discussed in Sec. I.

## Item 68
Document: evals/tutor/pages/right-hand-rule-history.txt

Goal: Explain why physics conventions are not arbitrary even though they are choices

A full answer needs: alternatives possible but guided by observations and historical practice; linked laws constrain choices; common definitions prevent conflicts and enable communication

Passage: Individual conventions in physics are therefore not arbitrary but instead have been carefully crafted to provide a coherent description of phenomena, as in the conventions of Faraday's law of induction discussed in Sec. I.

## Item 69
Document: evals/tutor/pages/right-hand-rule-history.txt

Goal: Explain why current flows opposite to the electrons that carry it

A full answer needs: Franklin assigned charge signs before carriers were known; conventional current follows positive charge; electrons in ordinary conductors are negative so drift oppositely; convention retained

Passage: the direction of conventional current was set as traveling from a source with positive charge toward a negative charge, but it was later found that the carriers of charge in Leyden jars were sourced from the resinous fluid, which Franklin had called negative.

## Item 70
Document: evals/tutor/pages/right-hand-rule-history.txt

Goal: Defend why physics conventions must be shared, not chosen freely per problem

A full answer needs: local choices versus shared definitions; overlapping laws must agree, as for torque and magnetic field in motors; changing conventions requires consistent translation across problems and users

Passage: though proofs in mathematics can employ and interchange whatever assumptions and definitions are most suitable for each problem at hand, conventions in physics are interconnected and guided by observation.

## Item 71
Document: evals/tutor/pages/right-hand-rule-history.txt

Goal: Tell apart myth from history in why we use right-handed coordinates

A full answer needs: neither majority handedness nor ancient uniform practice; earlier conventions varied; Maxwell sought consensus; 1871 London Mathematical Society vote favored familiar blackboard axes and astronomical rotations

Passage: Readers may be surprised to learn that the aforementioned conventions were only fixed because of a vote of the London Mathematical Society in 1871 at the behest of James Clerk Maxwell.

## Item 72
Document: evals/tutor/pages/right-hand-rule-history.txt

Goal: Explain why the right-handed system won out over the left-handed one

A full answer needs: competing systems and Maxwell’s request for uniformity; north-positive Earth and planetary motion; customary blackboard axes with third toward viewer; unanimous 1871 Society decision adopted in Maxwell’s treatise

Passage: Physically, assuming north is defined as positive, the rotation of Earth and the orbit of all the planets would yield right-handed motion. And second, it was noted that mathematicians usually drew right-handed coordinate axes on the black board

## Item 73
Document: evals/tutor/pages/right-hand-rule-history.txt

Goal: Explain why flipping a physics sign convention can change an equation's signs

A full answer needs: signs encode chosen directions; reversing charge, magnetic polarity or handedness alone flips Faraday’s minus; consistent changes across laws can cancel without changing physical predictions

Passage: In all three cases, the minus sign of Eq. 1 would become a plus sign.

## Item 74
Document: evals/tutor/pages/rl-for-neuroscience.txt

Goal: Explain why a reward surprise spreads backward to earlier cues

A full answer needs: unexpected reward raises preceding state value; repeated TD updates use discounted next-state value to teach earlier predictors; error fades at expected reward and shifts to cue

Passage: it leads to learning dynamics where the temporal difference error δt := −V (st ) + rt + γV (st +1 ) gradually propagates from the rewarding state to prior states that predict the upcoming reward (Figure 2C).

## Item 75
Document: evals/tutor/pages/rl-for-neuroscience.txt

Goal: Explain why a cautious learner keeps a safe distance from a cliff

A full answer needs: SARSA values actual exploratory actions; occasional missteps near the edge incur large penalties; extra steps cost less than expected falls

Passage: The Q-learning agent learns to move right above the cliff, because this is the optimal thing to do under the assumption that subsequent actions are also optimal.

## Item 76
Document: evals/tutor/pages/rl-for-neuroscience.txt

Goal: Tell apart Q-learning and SARSA, and why one hugs the cliff edge

A full answer needs: off-policy Q-learning backs up the best next action and favors the shortest edge route; on-policy SARSA uses actual next actions, including exploratory falls, and favors a detour

Passage: The Q-learning agent learns to move right above the cliff, because this is the optimal thing to do under the assumption that subsequent actions are also optimal.

## Item 77
Document: evals/tutor/pages/rl-for-neuroscience.txt

Goal: Explain why a prediction error moves backward from reward to earlier cues

A full answer needs: unexpected reward raises preceding state value; repeated TD updates use discounted next-state value to teach earlier predictors; error fades at expected reward and shifts to cue

Passage: it leads to learning dynamics where the temporal difference error δt := −V (st ) + rt + γV (st +1 ) gradually propagates from the rewarding state to prior states that predict the upcoming reward (Figure 2C).

## Item 78
Document: evals/tutor/pages/rl-for-neuroscience.txt

Goal: Tell apart planning with a world model from relying on stored habits

A full answer needs: model-based learning predicts transitions and rewards to simulate choices, flexible but costly; model-free learning caches values or responses from experience, fast but slower to adapt

Passage: On the other hand, 'model-based' reinforcement learning uses a model of the world to simulate the consequences of different actions at decision time. This can be much more data efficient, since learning a world model is often easier than learning a full policy (Figure 4A).

## Item 79
Document: evals/tutor/pages/rl-for-neuroscience.txt

Goal: Tell apart learning from a world model and learning from habits

A full answer needs: model-based learning predicts transitions and rewards to simulate choices, flexible but costly; model-free learning caches values or responses from experience, fast but slower to adapt

Passage: However, it can require a lot of experience with the environment to learn these model-free policies, and they can be inflexible in changing environments.

## Item 80
Document: evals/tutor/pages/rl-for-neuroscience.txt

Goal: Explain why a learner that plays safe differs from one that assumes perfect play

A full answer needs: off-policy Q-learning backs up the best next action and favors the shortest edge route; on-policy SARSA uses actual next actions, including exploratory falls, and favors a detour

Passage: The Q-learning agent learns to move right above the cliff, because this is the optimal thing to do under the assumption that subsequent actions are also optimal.

## Item 81
Document: evals/tutor/pages/rl-for-neuroscience.txt

Goal: Explain how a reward prediction error teaches an agent the value of states

A full answer needs: state value predicts discounted return; error = reward + discounted next value − current estimate; adjust current value by a fraction of signed error over repeated visits

Passage: it leads to learning dynamics where the temporal difference error δt := −V (st ) + rt + γV (st +1 ) gradually propagates from the rewarding state to prior states that predict the upcoming reward (Figure 2C).

## Item 82
Document: evals/tutor/pages/rl-for-neuroscience.txt

Goal: Understand how remembering where states lead lets you adapt when rewards change

A full answer needs: cache expected discounted future visits under current policy separately from rewards; multiply by new rewards to revalue immediately; changed policies may require relearning visits

Passage: The flexibility of the successor representation arises when the reward structure of the environment changes, r → r′.

## Item 83
Document: evals/tutor/pages/what-is-work-for.txt

Goal: Explain why a basic income may not fully make up for losing a job

A full answer needs: cash replaces earnings; lost purpose, workplace belonging and status may exceed what life outside work offers; even full wage replacement then leaves a gap

Passage: Guaranteeing a basic income may indeed be necessary for managing any future AI labor shock, yet it could ultimately fail to compensate workers for any loss of the non-monetary benefits they derive from work.

## Item 84
Document: evals/tutor/pages/what-is-work-for.txt

Goal: Tell apart the four reasons people value their jobs

A full answer needs: transactional: pay and benefits; intrinsic: fulfillment, learning and contribution; community: belonging and social ties; status: prestige and recognition

Passage: I have developed a four-category Work Values Profile classification, which shows whether a worker is primarily motivated by transactional, intrinsic, community, or status-related considerations.

## Item 85
Document: evals/tutor/pages/what-is-work-for.txt

Goal: Work out how much pay someone would need to quit a job they find meaningful

A full answer needs: equate utility of staying and quitting; minimum guaranteed pay = salary + (nonmonetary value at work − outside work)/marginal utility of income; irreplaceable purpose raises the threshold

Passage: For instance, to voluntarily leave their occupation, an intrinsically motivated worker (βI ≫ 0) might demand a transfer T ∗ that exceeds their current salary M by an intrinsic premium,

## Item 86
Document: evals/tutor/pages/what-is-work-for.txt

Goal: Tell apart the four reasons people value their work

A full answer needs: transactional: pay and benefits; intrinsic: fulfillment, learning and contribution; community: belonging and social ties; status: prestige and recognition

Passage: Specifically, I have developed a four-category Work Values Profile classification, which shows whether a worker is primarily motivated by transactional, intrinsic, community, or status-related considerations.

## Item 87
Document: evals/tutor/pages/what-is-work-for.txt

Goal: Explain why a basic income may not fully make up for a lost job

A full answer needs: cash replaces earnings; lost purpose, workplace belonging and status may exceed what life outside work offers; even full wage replacement then leaves a gap

Passage: Guaranteeing a basic income may indeed be necessary for managing any future AI labor shock, yet it could ultimately fail to compensate workers for any loss of the non-monetary benefits they derive from work.

## Item 88
Document: evals/tutor/pages/what-is-work-for.txt

Goal: Tell apart the four reasons people value their work

A full answer needs: transactional: pay and benefits; intrinsic: fulfillment, learning and contribution; community: belonging and social ties; status: prestige and recognition

Passage: I have developed a four-category Work Values Profile classification, which shows whether a worker is primarily motivated by transactional, intrinsic, community, or status-related considerations.

## Item 89
Document: evals/tutor/pages/what-is-work-for.txt

Goal: Explain why a basic income might not fully make up for losing a job

A full answer needs: cash replaces earnings; lost purpose, workplace belonging and status may exceed what life outside work offers; even full wage replacement then leaves a gap

Passage: Indeed, if a person attaches significant weight to their work, outside of financial considerations, income transfers alone (e.g. through basic incomes) may ultimately fail to replace what a person loses if AI automates their job.

## Item 90
Document: evals/tutor/pages/what-is-work-for.txt

Goal: Explain why people attached to their job demand more money to quit

A full answer needs: leaving sacrifices purpose, relationships or standing not available elsewhere; the greater that net loss, the larger the compensation needed beyond wages

Passage: Intrinsically motivated workers demand a 10-percentage-point higher raw median guaranteed income (80% versus 70% on the discrete 10-percentage-point steps of the survey auction) to leave work when compared with Transactional workers.

## Item 91
Document: evals/tutor/pages/what-is-work-for.txt

Goal: Explain why job loss can push people toward populism even with welfare support

A full answer needs: welfare covers income but not lost purpose, belonging or standing; status anxiety and feeling left behind foster distrust; nostalgic anti-establishment appeals can outweigh demands for redistribution

Passage: A worker whose job is changed by AI might maintain their employment and receive compensatory government welfare transfers while simultaneously experiencing significant feelings of eroded status, and the loss of the non-pecuniary value of their work.

## Item 92
Document: evals/tutor/pages/what-is-work-for.txt

Goal: Explain why a basic income might not fully make up for losing a job

A full answer needs: cash replaces earnings; lost purpose, workplace belonging and status may exceed what life outside work offers; even full wage replacement then leaves a gap

Passage: Guaranteeing a basic income may indeed be necessary for managing any future AI labor shock, yet it could ultimately fail to compensate workers for any loss of the non-monetary benefits they derive from work.

## Item 93
Document: evals/tutor/pages/what-is-work-for.txt

Goal: Work out how much pay someone would demand to quit a job they find meaningful

A full answer needs: equate utility of staying and quitting; minimum guaranteed pay = salary + (nonmonetary value at work − outside work)/marginal utility of income; irreplaceable purpose raises the threshold

Passage: Solving for the reservation transfer T ∗ necessary to compensate a worker sufficiently to get them to voluntarily stop working yields:3

## Item 94
Document: evals/tutor/pages/what-is-work-for.txt

Goal: Work out how much pay someone would demand to quit a meaningful job

A full answer needs: equate utility of staying and quitting; minimum guaranteed pay = salary + (nonmonetary value at work − outside work)/marginal utility of income; irreplaceable purpose raises the threshold

Passage: For instance, to voluntarily leave their occupation, an intrinsically motivated worker (βI ≫ 0) might demand a transfer T ∗ that exceeds their current salary M by an intrinsic premium,

## Item 95
Document: evals/tutor/pages/what-is-work-for.txt

Goal: Tell apart the four reasons people value their work

A full answer needs: transactional: pay and benefits; intrinsic: fulfillment, learning and contribution; community: belonging and social ties; status: prestige and recognition

Passage: Specifically, I have developed a four-category Work Values Profile classification, which shows whether a worker is primarily motivated by transactional, intrinsic, community, or status-related considerations.