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
	{ id: 'bonds', name: 'Chemical bonds', state: 'explained', leansOn: [], words: 'Atoms share or trade electrons.' },
	{ id: 'water', name: 'Water', state: 'explained', leansOn: ['bonds'], words: 'One end is a bit negative, so it clings.' },
	{ id: 'molecules', name: 'Big molecules', state: 'explained', leansOn: ['bonds'], words: 'Small pieces link up into big ones.' },
	{ id: 'membranes', name: 'Membranes', state: 'explained', leansOn: ['water', 'molecules'], words: 'A wall of fats that hide from water.' },
	{ id: 'osmosis', name: 'Osmosis', state: 'explained', leansOn: ['water', 'membranes'], words: 'Water crosses to the saltier side.' },
	{ id: 'cells', name: 'Cells', state: 'explained', leansOn: ['membranes'], words: 'The smallest thing alive on its own.' },
	{ id: 'enzymes', name: 'Enzymes', state: 'started', leansOn: ['molecules'], words: 'They speed things up. Not sure how.' },
	{ id: 'photosynthesis', name: 'Photosynthesis', state: 'started', leansOn: ['enzymes', 'cells'], words: 'Plants turn light into food somehow.' },
	{ id: 'respiration', name: 'Respiration', state: 'untouched', leansOn: ['enzymes', 'cells'] },
	{ id: 'dna', name: 'DNA', state: 'started', leansOn: ['molecules'], words: 'It’s a code, but I mix up what pairs.' },
	{ id: 'proteins', name: 'Genes to proteins', state: 'untouched', leansOn: ['dna'] },
	{ id: 'division', name: 'Cell division', state: 'started', leansOn: ['cells', 'dna'], words: 'One cell copies itself into two.' },
	{ id: 'meiosis', name: 'Meiosis', state: 'untouched', leansOn: ['division'] },
	{ id: 'inheritance', name: 'Inheritance', state: 'untouched', leansOn: ['proteins', 'meiosis'] },
	{ id: 'selection', name: 'Natural selection', state: 'untouched', leansOn: ['inheritance'] },
];
