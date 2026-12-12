# Socratink: coarse ownership only. The trial models three PEDAGOGY.md rules (pedagogy.k);
# these components exist so every app file has an owner and the learning core stays pure.
import ael
import ael.impl
import ael.ref

ael.Component("learning") {
    title = "Learning core"
    statement = "Pure learning logic: skill map levels, room clearing, check schedule and the tutor policy text."
    description = "PEDAGOGY.md, Who owns what: code owns structure across turns (step.ts, skill-map.ts)."
    forbids = [
        ael.Forbid(ref.component("server")) { reason = "Learning rules stay pure so they can be tested without a store, a request or a model." }
        ael.Forbid(ref.component("ui")) { reason = "Learning rules never depend on how a screen draws them." }
    ]
    preserves = [ref.invariant("shown_not_claimed"), ref.invariant("later_day_clear")]
}

ael.Component("server") {
    title = "Server"
    statement = "HTTP routes, stores, the durable chat runtime, and the judge that grades answers and records checks."
    uses = [ael.Use(ref.component("learning")) { purpose = "Derives map state and records checks with the learning rules." }]
    preserves = [ref.invariant("help_is_marked")]
}

ael.Component("ui") {
    title = "UI"
    statement = "React screens and client code for chat, maps, journal and settings."
}

ael.Component("config") {
    title = "Config"
    statement = "Shared product configuration, model routes and limits."
}

ael.Component("inference") {
    title = "Inference"
    statement = "Model provider adapters."
}

ael.Component("protocol") {
    title = "Message protocol"
    statement = "Shared reveal and questionnaire message shapes used by tutor, server and UI."
}

impl.Bind(ref.component("learning")) { owns = [impl.glob("src/learning/**")] }
impl.Bind(ref.component("server")) {
    owns = [impl.glob("src/server/**"), impl.glob("src/server.ts"), impl.glob("src/app.ts"), impl.glob("src/app-factory.ts"), impl.glob("api/**")]
}
impl.Bind(ref.component("ui")) { owns = [impl.glob("src/ui/**")] }
impl.Bind(ref.component("config")) { owns = [impl.glob("src/config/**")] }
impl.Bind(ref.component("inference")) { owns = [impl.glob("src/inference/**")] }
impl.Bind(ref.component("protocol")) { owns = [impl.glob("src/reveal.ts"), impl.glob("src/questionnaire.ts")] }
