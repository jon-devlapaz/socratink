# Socratink design system

Use these conventions when implementing the [design north star](DESIGN.md).
These are current implementation conventions. For the alpha experience, start
with [My Cards](ALPHA.md). Flag conflicts rather than silently changing a check.
When a check refers to the paper, ink, controls or layout rules in DESIGN.md,
those rules now live here. Sizes, colours, gaps, shadows and breakpoints are
[tokens](DESIGN.md#the-tokens) in [one file](src/ui/tokens.css).

## Conversation

Socratink should feel like an open book with room to write. The active
conversation rests directly on the same warm paper as the landing page. Give
the current question and the learner’s own words the clearest space on the
page. A change in type, a margin, or a fine rule is usually enough to show
where the next part begins.
[Landing page design](https://github.com/jon-devlapaz/socratink-landing-page/blob/main/DESIGN.md)

## Paper and ink

In light mode, set carbon ink (`#100f0f`) on warm cream (`#fffcf0`).
In dark mode, set pale ink (`#cecdc3`) on carbon. Use graphite for supporting
text and a slight change in paper tone for a control. The default dividing
line is one pixel of ink at 10% opacity. Keep the sign-in page’s grain faint.
[Theme colors and type](src/ui/tokens.css)

Reserve verdigris teal for a room that is due and for keyboard focus.
Three map pins name places, never grades. Cobalt (`#395895`; `#afc4f1` in dark)
marks where the learner is: the room they are in wherever a map is drawn (its node,
name, title and key), and, as a light
wash with the words “Open now”, the current conversation in History. Moss
(`#385b3d`; `#afcba2`) fills the stone of a room they have cleared; its name stays
ink. Oxblood (`#853c46`; `#e4a5a8`) rings the goal and letters its name, with the
word “Goal” under it. None of the three marks an answer.
Never mark a row, box or quote with a bar down one side; `pnpm check:shape`
holds this. Use red for an
error, and red letters on the card that ends a conversation or clears a guest's work.
Round every corner from one scale: `--radius-sm` (6px) for small parts,
`--radius-card` (12px) for cards and sheets, and `--radius-pill` for keys and
chips. Circles stay round. `pnpm check:shape` holds both rules.

## Type and margins

Use Newsreader at regular weight for headings, structured tutor questions,
and quotations. Use Inter for explanations, the learner’s writing, and
controls. Set code and keyboard shortcuts in monospace.

Keep the conversation in one column, up to 580px wide. Boxes such as the
writing field and the starters sit on the column edge. Align text to the same
1.25rem (`--space-5`) inset: the opening heading and invitation, the current turn, the
text in the composer, and the dictation status. Start the first text action
under a question on the question’s left edge. The header shares the landing page’s 72rem width and side margins of
1rem on phones and 2rem from 640px up.

## Reading and writing

Lead with a question, not a slogan. Let the learner choose a map or name a topic.
Keep the first action reachable on a phone. A draft is editable; only the learner sends it.

Give a question a fine rule above and below it. Set the choices in rows with
a divider between them. Mark help with an ochre label in Inter, such as “Hint from Socratink”, and
no rule in the margin. Set the explanation in ordinary text ink and align it
with the label and the question below. Name who speaks for screen readers
only: the question's type and the learner's right-hand column show it.
In the journal, the tutor's short mark beside an answer (“On your own.”, “With help.”) is set in the mark's own colour.
Nothing is written by hand (Jon, 2027-01-02: strip Socratink to its core): every field and note is in Newsreader or Inter.
When a reply quotes the learner's own words, draw a pencil line in plain ink under
those words in their answer, once, as the reply lands. It shows what the tutor read,
not a grade, so it takes no pin or help colour.

Keep the current map visible. Use a left rail from 70rem and a strip below the header
on smaller screens. Both open the full map. Show due work for this map without
hiding fresh feedback. The count is a reminder of available checks, not a score.

Use the bookmark beside “Earlier steps” to reopen earlier work. History is a
drawer like Settings, over the conversation (Jon, 2027-01-01): rows fall under
Today, Yesterday and Earlier, each conversation a row with a fine divider. On sign-in, place the
provider buttons side by side at equal widths when space allows.

## Controls

Give the writing field a paper fill and a hairline edge. A form field with a label takes `--edge-strong`.
[Keys](src/ui/buttons.css) come in three kinds, and a key's kind is its Button variant (Jon, 2027-01-01: "Ink, tint,
text", from a review with UI UX Pro Max and Emil Kowalski's skills). Ink is the one way forward in a place: one flat
face of solid ink on a soft shadow (Jon, 2026-12-15). Tint is a second way on: a soft paper tint with no border, the
same well as the Settings switches. Text is a word that is easy to pass (skip, back, undo), with no box until a pointer
rests on it. Icons use the same keys made round (the mic, Send). A press squeezes a key to 97%. Send is an ink key;
empty, it is the same key faded. While a reply runs, an ink Stop key takes Send's place. A disabled key is faded, and
a selected tint key holds the deeper tint. No key has a border or an underline. Surfaces follow the same rule: the
question card is its face and one lift, with no border or second sheet, the Settings switches have no edge, and the
header's line shows only once the conversation scrolls under it (Jon, 2027-01-01). The question card is a notecard
(question-card.tsx): drag it or press Hint to turn it over, and the hint is written on its back. You circle how sure you
are (guess, think so, know it) on its face, and the card inks in from pencil to match; the pick is saved with the answer
(Jon, 2027-01-02). An answer is a bubble on an
answer sheet: rows on the card's ruled lines, filled with ink when chosen. A
press that counts as help (Hint, “See it”) is lettered in ochre. For the
choice to reveal an answer, “Try once more” is ink and “See it” is a tint key.

### Settings and navigation

In Settings, the pick in a set of choices (appearance, text size) is an
ink thumb that slides to the new pick. No glass anywhere (Jon, 2026-12-14).
[Buttons](src/ui/buttons.css)

Give each thing one name everywhere: the key, the map and the page title.
The wordmark goes Home. History has its own key beside Settings, and Feedback is a row in Settings: there is no menu drawer (Jon, 2027-01-02).
The learner's answers are Your words, and the shelf of maps is Your maps.
Every sheet closes with Done in its header. A form's own Close, beside Send,
stays. Give every sheet the same header: a Newsreader title that wraps in its own
column, Done at 44px in the trailing slot, and on a full-page sheet a fine rule under it.

## The tray

Home is a desk, and the tray sits at its foot. It is where a learner's own material comes in: a PDF, a text file or
pasted words (Jon, 2026-12-21). Nothing else goes in it, and nowhere else takes a document.

Its name on screen is Your pages. Shut, it is out of sight: the + in the writing field or a dropped file opens it over the
desk. The bevel that also opened it from the foot of Home is gone, so there is one way in (Jon, 2027-01-02).

Home has one shape, the First Encounter: the writing field under "What would you like to understand?". A learner with maps has their next step as one quiet line under the writing box, in place of the line under the heading.

The tutor reads what is in it with the learner's first message (Jon, 2026-12-22), and the chat shows its name over their
words. A page's text goes to the tutor's model when it is laid in, for goals, and the tray says so before a file is picked. Socratink
stores none of it until Send: until then words are kept in the tab as an unsent draft is, and a file until the tab closes
([tray](src/ui/tray.tsx)). Words that come back after a reload bring their goals with them, and are not sent for goals again. A message never leaves without the page beside it.

It holds one thing at a time, and a second never replaces the first. A page that can be read shuts the tray by itself and
turns the writing field into a file folder (Jon, 2026-12-22): the field is its manila front, a deeper manila back stands up behind it (at night the card keeps its manila and the field is dark paper),
and the page's name is on the back's cut tab. Nothing else on Home names it: the + steps away while a page is
in. The tab opens the tray, where the page can be taken out. A pull down on its head carries the tray with the finger,
and the desk dims by as much as the tray is up. Empty, the tray is only as tall as what it asks: Add pages, two ruled
lines to press and where the words go. A tap on the words Add pages shuts it. It slides to its new height when more comes in. The folder takes the place of the line under the heading, so
the field never moves. No label or icon explains it. Until goals come, the field asks what doesn't make sense yet. One the tutor can't read whole keeps the tray open: it says which
pages the tutor gets and how many had little or no text, and a long PDF can start at another page. The rest of a long paste stays
in the tray. A photo, a scan or another kind of file is refused in plain
words, with a way on.

The field then offers goals the page can help the learner reach, one at a time (Jon, 2026-12-22): goals, not
questions, because the page asks what they would like to understand. The page is read for them as soon as it is laid in
([goals](src/ui/client/page-goals.ts)). The other goals are pages under the field, two edges at most, and
pressing them brings up the next goal; Tab or a swipe does the same. "2 of 4" with an arrow stands where the + did and
leads to the next one, because the edges alone told nobody (Jon, 2026-12-22); it names Tab while Tab would turn the goal.
They go round, so none is lost. No page curls
(Jon's paper guide, 2026-12-17). Each goal shows in the field as faded type. A goal is in pencil, and turns to ink when
it is taken up, so an offer never reads as something the learner wrote. The right arrow writes it in as the
learner's words, to change before sending. Tab leaves the field after the last one, so nobody is caught in it. Send takes the goal
showing. Typing clears it, because the learner's own words always come first; Return or a space alone leaves it standing.

A goal names something the learner will be able to do. It never sums up the page. Each comes with a line from the page, and
one whose line is not there, word for word, is not offered. That shows the line is real, not that the goal follows from it.

Escape, Done, a pull down or a tap on the desk shuts the tray and keeps what is in it. Done also adds words that were just pasted, as
Add text does; the other ways out leave them in their field. If a file won't open, say so in
the tray. If no goal can be found, or the page couldn't be read for them, the page stays and the field keeps its own question; a screen
reader is told which it was.

## Accessibility and motion

Give each control a touch target at least 44px high. Make the whole choice label
selectable. Keep keyboard and reading order together. Keyboard focus draws a
2px teal line around a key. Home's writing field, which a tap focuses too, draws an ink line, or deep manila as a folder. Words and links that are not keys underline, and
the wordmark gets a 2px ink rule under it. Preserve accessible names. Let headings and button labels wrap at larger text sizes.
On a short screen, keep the writing field and its actions reachable. Let wide code and
tables scroll within the reading column.

Rest a short current step on the writing field, with the free space above it,
so the question and the composer stay together. Keep the
question in place as controls appear or a reply ends, and never scroll the
start of the current step out of view on the learner’s behalf. During a
conversation, the wordmark fades to its ink dot. The name returns on hover
or keyboard focus. Thinking is one plain line, with no
shimmer and no toggle. Transcribing remains readable as plain text with
reduced motion. Support the learner’s text size
and their choice of light, dark, or system appearance.
