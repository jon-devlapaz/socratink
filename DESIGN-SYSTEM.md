# Socratink design system

Use these conventions when implementing the [design north star](DESIGN.md).
These are current implementation conventions. For the alpha experience, start
with [My Cards](ALPHA.md). Flag conflicts rather than silently changing a check.
When a check refers to the paper, ink, controls or layout rules in DESIGN.md,
those rules now live here.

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
[Theme colors and type](src/ui/styles.css)

Reserve verdigris teal for a room that is due and for keyboard focus.
Three map pins name places, never grades. Cobalt (`#395895`; `#afc4f1` in dark)
marks where the learner is: the room they are in wherever a map is drawn (its node,
name, title and key), the room they will start in after placement, and, as a light
wash with the words “Open now”, the current conversation in History. Moss
(`#385b3d`; `#afcba2`) fills the stone of a room they have cleared; its name stays
ink. Oxblood (`#853c46`; `#e4a5a8`) rings the goal and letters its name, with the
word “Goal” under it. None of the three marks an answer.
Never mark a row, box or quote with a bar down one side; `pnpm check:shape`
holds this. Use red for an
error, and red letters on the card that ends a conversation.
Round every corner from one scale: `--radius-sm` (6px) for small parts,
`--radius-card` (12px) for cards and sheets, and `--radius-pill` for keys and
chips. Circles stay round. `pnpm check:shape` holds both rules.

## Type and margins

Use Newsreader at regular weight for headings, structured tutor questions,
and quotations. Use Inter for explanations, the learner’s writing, and
controls. Set code and keyboard shortcuts in monospace.

Keep the conversation in one column, up to 580px wide. Boxes such as the
writing field and the starters sit on the column edge. Align text to the same
1.25rem inset: the opening heading and invitation, the current turn, the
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
In the journal, the tutor's short mark beside an answer (“On your own.”, “With help.”) is written
once by hand in Caveat strokes, in the mark's own colour. Everything else stays in Newsreader and Inter.
When a reply quotes the learner's own words, draw a pencil line in plain ink under
those words in their answer, once, as the reply lands. It shows what the tutor read,
not a grade, so it takes no pin or help colour.

Keep the current map visible. Use a left rail from 70rem and a strip below the header
on smaller screens. Both open the full map. Show due work for this map without
hiding fresh feedback. The count is a reminder of available checks, not a score.

Use the bookmark beside “Earlier steps” to reopen earlier work. In History,
give each conversation a row with a fine divider. On sign-in, place the
provider buttons side by side at equal widths when space allows.

## Controls

Give the writing field a paper fill and a hairline edge. One stamp per screen:
only the ink key, the one forward action, is filled: one flat face of solid ink
on a soft shadow, with no ring, gap or sheet, and a press puts it 1px down onto
the paper (Jon, 2026-12-15). A second way on is a plain outlined paper pill with
no shadow, and the same plain key made round for icons (the menu orbs,
close, the mic). Pencil (an underlined word, no box) is for skip, back and tools. Send is an ink key; empty, it is a dashed cut line. While a reply runs, an ink
Stop key takes Send's place. A disabled key is
a cut line, and a selected one stays pressed. An answer is a bubble on an
answer sheet: rows on the card's ruled lines, filled with ink when chosen. A
press that counts as help (Hint, “See it”) is lettered in ochre. For the
choice to reveal an answer, “Try once more” is ink and “See it” is a paper key.

### Liquid ink

For an async commit that opens or keeps something (Start
with a room), use the liquid ink key: one hand-laid pool of unlit ink, painted as the
landing page's drop (a wash lighter at the top, an edge that thins into the paper, fine tooth),
with its arrow inside, flat on a soft shadow as every ink key, 36px of ink in a 44px target, at its own width. Hover soaks more ink in;
a press blooms slowly from where it landed and the pool settles darker. One per screen, never for instant
navigation or a repeated Send.

### Settings and navigation

In Settings, the pick in a set of choices (appearance, text size) is an
ink thumb that slides to the new pick. No glass anywhere (Jon, 2026-12-14).
[Buttons](src/ui/buttons.css) · [Liquid ink key](src/ui/ink-key.tsx)

Give each thing one name everywhere: the menu, the map and the page title.
The wordmark goes Home. The menu opens from its own key beside Settings; on a touch phone that key hides, and the pull-down handle opens the menu.
The learner's answers are Your words, and the shelf of maps is Your maps.
Every sheet closes with Done in its header. A form's own Close, beside Send,
stays. Give every sheet the same header: a Newsreader title that wraps in its own
column, Done at 44px in the trailing slot, and on a full-page sheet a fine rule under it.

## The tray

Home is a desk, and the tray sits at its foot. It is where a learner's own material comes in: a file, a photo or
pasted words (Jon, 2026-12-21). Nothing else goes in it, and nowhere else takes a document.

Its name on screen is Your pages. Shut, it is only a little bevel with a grab bar along the foot of Home, with no words
(Jon, 2026-12-22); its name is there for a screen reader. A tap, a pull up or a dropped file opens it over the desk.
Where the library's cards show, the foot already holds the writing field's drawer, so a key beside that field opens the
same tray and Home never has two drawers at its foot. What arrives lies in it as a sheet of paper with its name and
first words, so the learner can see it is the right one or take it out.

It holds one thing at a time, and a second never replaces the first. Shut with something in it, the paper's edge stands
up behind the bevel. Today nothing reads it and nothing is uploaded. Words stay in the tab as an unsent
draft does; a file goes when a topic starts, and the tray says so ([tray](src/ui/tray.tsx)). The next two paragraphs are for when it can be read.

A page that can be read shuts the tray by itself and shows at the top of the writing field, with a way to take it out.
The field then suggests questions the page answers, one at a time, in faded ink, as soon as the first is ready (Jon,
2026-12-21). Tab or "Another question" moves to the next, and a swipe does on a phone. Tab leaves the field after the
last one, so nobody is caught in it. Send takes the question showing. Typing clears it, because the learner's own
question always comes first.

The tray leads to questions, never to a summary. The learner guesses before they see the line that answers the question.
A question whose line is not on the page, word for word, is not offered.

Escape, Done, a pull down or a tap on the desk shuts the tray and keeps what is in it. If a file won't open, say so in
the tray. If no question can be found, say so under the writing field and keep the page.

## Accessibility and motion

Give each control a touch target at least 44px high. Make the whole choice label
selectable. Keep keyboard and reading order together. Keyboard focus draws a
2px teal line around a key. Words and links that are not keys underline, and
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
