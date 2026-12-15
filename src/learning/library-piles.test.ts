import assert from 'node:assert/strict';
import test from 'node:test';
import { curatedLibrary } from './curated-maps.ts';
import { libraryPiles, pileCount } from './library-piles.ts';

// Failure cases: a subject shows twice on Home; a map is lost from its pile; the order of subjects or of the
// maps in one changes between visits; a pile of one says "1 maps".
test('Home holds one pile for each subject, in library order, and every map is in exactly one pile', () => {
	const library = curatedLibrary();
	const piles = libraryPiles(library);
	assert.deepEqual(piles.map((pile) => [pile.field, pile.maps.map((map) => map.id)]), [
		['Computer science', ['recursion']], ['Psychology', ['base-rates']], ['Humanities', ['utilitarianism']],
		['Artificial intelligence', ['ai-agents', 'language-models']]]);
	assert.deepEqual(piles.flatMap((pile) => pile.maps.map((map) => map.id)).sort(), library.map((map) => map.id).sort());
});

test('a pile says how many maps it holds, in words a person would use', () => {
	assert.equal(pileCount(1), '1 map');
	assert.equal(pileCount(2), '2 maps');
});
