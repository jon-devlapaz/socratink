/** Sample data for the skill graph page: one subject, 15 ideas, and the ideas each one leans on. No learner's record
 * is read here. An idea is `explained` only when the student put it in their own words without help (NORTH-STAR.md). */
export type Idea = {
	id: string;
	name: string;
	state: 'explained' | 'started' | 'untouched';
	leansOn: readonly string[];
	/** The student's own best explanation, word for word. Untouched ideas have none. */
	words?: string;
};

export const subject = 'Introductory biology';

export const ideas: readonly Idea[] = [
	{ id: 'bonds', name: 'Chemical bonds', state: 'explained', leansOn: [], words: 'Atoms sharing electrons.' },
	{ id: 'water', name: 'Water', state: 'explained', leansOn: ['bonds'], words: 'One end is a bit negative.' },
	{ id: 'molecules', name: 'Big molecules', state: 'explained', leansOn: ['bonds'], words: 'Small pieces, linked up.' },
	{ id: 'membranes', name: 'Membranes', state: 'explained', leansOn: ['water', 'molecules'], words: 'Fats that hide from water.' },
	{ id: 'osmosis', name: 'Osmosis', state: 'explained', leansOn: ['water', 'membranes'], words: 'Water moves toward salt.' },
	{ id: 'cells', name: 'Cells', state: 'explained', leansOn: ['membranes'], words: 'The smallest living thing.' },
	{ id: 'enzymes', name: 'Enzymes', state: 'started', leansOn: ['molecules'], words: 'It speeds things up.' },
	{ id: 'photosynthesis', name: 'Photosynthesis', state: 'started', leansOn: ['enzymes', 'cells'], words: 'Light into food, somehow.' },
	{ id: 'respiration', name: 'Respiration', state: 'untouched', leansOn: ['enzymes', 'cells'] },
	{ id: 'dna', name: 'DNA', state: 'started', leansOn: ['molecules'], words: 'A code, but I mix it up.' },
	{ id: 'proteins', name: 'Genes to proteins', state: 'untouched', leansOn: ['dna'] },
	{ id: 'division', name: 'Cell division', state: 'started', leansOn: ['cells', 'dna'], words: 'One cell becomes two.' },
	{ id: 'meiosis', name: 'Meiosis', state: 'untouched', leansOn: ['division'] },
	{ id: 'inheritance', name: 'Inheritance', state: 'untouched', leansOn: ['proteins', 'meiosis'] },
	{ id: 'selection', name: 'Natural selection', state: 'untouched', leansOn: ['inheritance'] },
];
