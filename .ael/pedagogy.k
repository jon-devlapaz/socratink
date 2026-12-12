# Three PEDAGOGY.md rules as invariants, bound to the code that enforces them and the tests that
# would fail if they broke. A label hashes the code it covers into ael.lock, so a change to that
# code fails `ael check` until a person reviews it and runs `ael lock`.
import ael
import ael.impl
import ael.ref

ael.Invariant("shown_not_claimed") {
    category = "safety"
    title = "Understanding is shown, not claimed (PEDAGOGY.md rule 1)"
    statement = "A placement answer never counts as the learner's own work and sets a starting level of at most 3. A room reaches level 4 only on two counting right answers, at least one an unprompted free recall."
    scope = [ref.component("learning")]
}

ael.Invariant("help_is_marked") {
    category = "safety"
    title = "Help is marked (PEDAGOGY.md rule 5)"
    statement = "An answer given after help on its room never counts as unhelped work. An answer under a lesson or reading that code showed in a room opening is stored as aided, whatever the grader says (PR #471)."
    scope = [ref.component("learning"), ref.component("server")]
}

ael.Invariant("later_day_clear") {
    category = "safety"
    title = "Rooms clear only on a later day (PEDAGOGY.md rule 6)"
    statement = "A room reaches level 4, and clears, only on counting right answers at least 20 hours apart, so an evening and the next morning are not enough."
    scope = [ref.component("learning")]
}

ael.Decision("later_day_is_20_hours") {
    title = "A later day is 20 hours"
    statement = "laterDayMs is 20 hours. The north star and spacedClearMs keep 12 hours to count a later sitting."
    rationale = "Twenty hours needs a real later day, with slack for a learner who returns a few hours earlier than the day before (PR #456)."
    governs = [ref.invariant("later_day_clear"), ref.component("learning").operation("derive_map")]
    rejected_alternatives = {
        twelve_hours = "Let an evening answer and the next morning clear a room, which is one sitting's memory, not durable learning."
    }
}

ael.Operation(ref.component("learning"), "derive_map") {
    title = "Derive map"
    statement = "Turns the latest map and every stored check and reveal into each room's level and state."
    post = [
        "Placement and aided checks set levels but never count toward level 4."
        "Level 4 needs two counting right answers, one an unprompted free recall, at least laterDayMs apart."
    ]
    preserves = [ref.invariant("shown_not_claimed"), ref.invariant("help_is_marked"), ref.invariant("later_day_clear")]
}

ael.Operation(ref.component("server"), "judge_submission") {
    title = "Judge submission"
    statement = "Grades one learner answer against the question the learner saw and stores the check."
    post = ["An answer under a code-supplied lesson or reading is stored with aided true."]
    preserves = [ref.invariant("help_is_marked")]
}

impl.Bind(ref.component("learning").operation("derive_map")) {
    code = [
        impl.symbol("deriveMap", file = "src/learning/skill-map.ts")
        impl.label("unhelped-credit", purpose = "Only unaided, non-placement answers count.")
        impl.label("placement-levels", purpose = "Placement starts a room at 1, 2 or 3, never higher.")
        impl.label("placement-recognition", purpose = "An aided placement caps at 2.")
        impl.label("placement-caps-level", purpose = "Level steps; placement branch.")
        impl.label("level-four-evidence", purpose = "Level 4 needs two counting answers, one an unprompted free recall, spaced.")
        impl.label("later-day-gap", purpose = "20 hours between answers.")
        impl.label("later-day-spaced", purpose = "Spacing test over counted answers.")
    ]
}

impl.Bind(ref.component("server").operation("judge_submission")) {
    code = [
        impl.symbol("judgeSubmission", file = "src/server/skill-map-judge.ts")
        impl.label("code-help-is-aided", purpose = "Code-supplied lesson or reading forces aided true.")
    ]
}

# AEL 0.2.0 indexes test blocks only in .ts test files. Socratink's tests for these rules are
# scripts/*.test.mjs, so each verifier is the whole test file: any edit to it fails the check until
# `ael lock`. Test names are in the purpose so a reviewer can find them.
impl.Bind(ref.invariant("shown_not_claimed")) {
    verified_by = [
        impl.file("scripts/skill-map.test.mjs", purpose = "deriveMap level evidence: placement sets a starting level by result and never above 3; an aided placement shows recognition, not a start at 3; placement checks never count toward level 4; level 4 needs two counting checks, at least one an unprompted free recall.")
    ]
}

impl.Bind(ref.invariant("help_is_marked")) {
    verified_by = [
        impl.file("scripts/skill-map.test.mjs", purpose = "A correct answer with help reaches 3 but never 4; a check right after a reveal on that room does not count.")
        impl.file("scripts/room-start.test.mjs", purpose = "The first answer in a begun room is graded as help when the lesson showed; the answer under a reading is help (PR #471).")
        impl.file("scripts/skill-map-judge.test.mjs", purpose = "Code stamps its own view of help: a long unmarked explanation is help even when the grader says unaided.")
    ]
}

impl.Bind(ref.invariant("later_day_clear")) {
    verified_by = [
        impl.file("scripts/skill-map.test.mjs", purpose = "Right answers in one sitting stop at 3; a room reaches 4 and clears only on a later day, 20 hours apart. After a miss, level 4 comes back only on a later day.")
    ]
}
