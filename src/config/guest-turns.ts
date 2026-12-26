export const guestTurnLimit = 20;
// Past the limit, answers to an open question card are still admitted for this
// many turns, so a guest can finish the question they are in (#185).
export const guestCardGrace = 4;
// The server sets this on each admitted guest turn, and when a guest's page reads
// its conversation, so the page can show how many turns are left (#185, #393).
export const guestTurnsHeader = 'X-Socratink-Guest-Turns';
