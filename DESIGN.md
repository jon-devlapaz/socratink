# Socratink conversation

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
In History, a light teal wash and the words “Open now” identify the current
conversation. Never mark a row or box with a bar down one side. Use red for an
error, and red letters on the card that ends a conversation.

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

On the opening page, place a heading and a short invitation above the writing
field, in the upper part of a tall screen. Ask a question, not a slogan. The three
starters sit below it, one or two words each; the full phrase goes in the draft. Keep the
words close together and the writing field close to its starters, with a wider
gap between the two groups. Choosing one puts words in the draft
and returns focus to the field. The learner decides when to send.

Give a question a fine rule above and below it. Set the choices in rows with
a divider between them. Mark help with a label such as “Hint from Socratink”
and a 2px rule in the margin. Use ochre for both. Set the explanation in
ordinary text ink and align it with the label and the question below.

Once a conversation has a map, keep it in view. From 70rem wide, set it as a quiet rail in the left margin, aligned with the wordmark: the goal in Newsreader, then each room with the map page's marks. Marks carry state; only named rooms and the latest change ("Cleared", "Last answer: with help") are words, set under their own room. No count. Below that width, give it one strip under the header: the room, a pip per room and a chevron. Each is one button that opens the full map.

Use the bookmark beside “Earlier steps” to reopen earlier work. In History,
give each conversation a row with a fine divider. On sign-in, place the
provider buttons side by side at equal widths when space allows.

## Controls and motion

Give the writing field a paper fill and a hairline edge. A button is a pill
of liquid glass, tinted with its own fill: it swells under the pointer and
bends on a press. Use ink for the one forward action, a paper-tinted pill for
a second way on, and pencil (an underlined word, no glass) for skip, back and
tools. Send is an ink pill; empty, it is a dashed cut line. A disabled key is
a cut line, and a selected one stays pressed. An answer is a bubble on an
answer sheet: rows on the card's ruled lines, filled with ink when chosen. A
press that counts as help (Hint, “See it”) is lettered in ochre. For the
choice to reveal an answer, “Try once more” is ink and “See it” is a paper pill.
Without WebGL2 the same pill keeps its plain fill.
For an async commit that opens or keeps something (Begin with a room, Start
with a room, Add to my maps), use the liquid ink key: its arrow is a droplet
that melts in on press and stays. One per screen, never for instant
navigation or a repeated Send.
In Settings, the pick in a set of choices (appearance, text size, tutor) is an
ink lens that travels to the new pick. Glass is only for a thing you press: no
glass on badges, cards or help. Keys are always tinted, never clear.
[Buttons](src/ui/buttons.css) · [Liquid ink key](src/ui/ink-key.tsx)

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
or keyboard focus. Thinking and Transcribing remain
readable as plain text with reduced motion. Support the learner’s text size
and their choice of light, dark, or system appearance.
