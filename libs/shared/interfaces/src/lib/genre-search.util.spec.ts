import {
    CANONICAL_GENRE_SYNONYMS,
    expandGenreSearchTerms,
    hasWholeWordPhrase,
    matchesGenreTerms,
    matchesLocalSearchFields,
    normalizeGenreSearchText,
    prepareLocalSearchQuery,
    resolveGenreIdsForQuery,
} from './genre-search.util';

describe('genre-search.util', () => {
    it('normalizes accents, punctuation, and Turkish dotted capital I consistently', () => {
        expect(normalizeGenreSearchText('Acción & Ciencia-Ficción!')).toBe(
            'accion ciencia ficcion'
        );
        expect(normalizeGenreSearchText('İnşaat')).toBe('insaat');
        expect(normalizeGenreSearchText('inşaat')).toBe('insaat');
    });

    it('enforces whole-word boundaries to avoid substring false positives', () => {
        expect(hasWholeWordPhrase('star wars', 'war')).toBe(false);
        expect(hasWholeWordPhrase('world war z', 'war')).toBe(true);
        expect(hasWholeWordPhrase('doctor strange', 'doc')).toBe(false);
        expect(hasWholeWordPhrase('doctor strange', 'docu')).toBe(false);
        expect(hasWholeWordPhrase('bbc docu series', 'docu')).toBe(true);
    });

    it.each([
        ['documentales', 99, ['documentary', 'documentaries', 'documental']],
        ['documentaries', 99, ['documental', 'documentales', 'docu']],
        ['terror', 27, ['horror', 'terror', 'miedo']],
        ['horror', 27, ['terror', 'horror']],
        ['comedia', 35, ['comedy', 'comedies', 'comedia', 'comedias']],
        ['comedies', 35, ['comedia', 'comedias', 'comedy']],
        ['suspenso', 53, ['thriller', 'thrillers', 'suspense', 'suspenso']],
        ['thriller', 53, ['suspenso', 'suspense', 'thriller']],
        ['acción', 28, ['action', 'accion']],
        ['ciencia ficción', 878, ['sci fi', 'scifi', 'science fiction']],
    ])(
        'maps "%s" to canonical genre %d with ES/EN synonyms',
        (query, expectedId, expectedTerms) => {
            expect(resolveGenreIdsForQuery(query)).toContain(expectedId);
            const expanded = expandGenreSearchTerms(query);
            for (const term of expectedTerms) {
                expect(expanded).toContain(term);
            }
            expect(CANONICAL_GENRE_SYNONYMS[expectedId]).toBeDefined();
        }
    );

    it('returns empty genre matches for non-genre queries and partial words', () => {
        expect(resolveGenreIdsForQuery('Star Wars')).toEqual([]);
        expect(expandGenreSearchTerms('Star Wars')).toEqual([]);
        expect(resolveGenreIdsForQuery('Doctor')).toEqual([]);
        expect(expandGenreSearchTerms('doc')).toEqual([]);
        expect(resolveGenreIdsForQuery('Batman')).toEqual([]);
    });

    it('does not falsely match "Star Wars" for guerra/war or "Doctor" for documentales/doc', () => {
        const guerraQuery = prepareLocalSearchQuery('guerra');
        expect(
            matchesLocalSearchFields(guerraQuery, {
                title: 'Star Wars: A New Hope',
                categoryName: 'Sci-Fi Movies',
                genre: 'Adventure',
            })
        ).toBe(false);

        const docQuery = prepareLocalSearchQuery('documentales');
        expect(
            matchesLocalSearchFields(docQuery, {
                title: 'Doctor Strange',
                categoryName: 'Doctor Who Specials',
                genre: 'Action, Fantasy',
            })
        ).toBe(false);

        const shortDocQuery = prepareLocalSearchQuery('doc');
        expect(
            matchesLocalSearchFields(shortDocQuery, {
                title: 'Planet Earth',
                categoryName: 'Doctor Who Specials',
                genre: 'Medical Drama',
            })
        ).toBe(false);

        expect(
            matchesGenreTerms('Star Wars', expandGenreSearchTerms('war'))
        ).toBe(false);
    });

    it('matches across title, category/group name, and local genre using ES/EN synonyms', () => {
        const terrorQuery = prepareLocalSearchQuery('terror');
        expect(
            matchesLocalSearchFields(terrorQuery, {
                title: 'The Shining',
                categoryName: 'Movies | Horror 4K',
            })
        ).toBe(true);
        expect(
            matchesLocalSearchFields(terrorQuery, {
                title: 'Hereditary',
                genre: 'Drama, Horror, Mystery',
            })
        ).toBe(true);
        expect(
            matchesLocalSearchFields(terrorQuery, {
                title: 'American Horror Story',
            })
        ).toBe(true);

        const suspenseQuery = prepareLocalSearchQuery('suspenso');
        expect(
            matchesLocalSearchFields(suspenseQuery, {
                title: 'Se7en',
                genre: 'Crime, Thriller',
            })
        ).toBe(true);

        const docuQuery = prepareLocalSearchQuery('documentales');
        expect(
            matchesLocalSearchFields(docuQuery, {
                title: 'Planet Earth',
                categoryName: 'UK: Documentaries HD',
            })
        ).toBe(true);

        const comedyQuery = prepareLocalSearchQuery('comedia');
        expect(
            matchesLocalSearchFields(comedyQuery, {
                title: 'Superbad',
                categoryName: 'US Comedies',
            })
        ).toBe(true);
    });

    it('matches non-genre category names directly and preserves Turkish title folding', () => {
        const hboQuery = prepareLocalSearchQuery('HBO');
        expect(
            matchesLocalSearchFields(hboQuery, {
                title: 'Succession',
                categoryName: 'ES | HBO Originals',
            })
        ).toBe(true);

        const turkishQuery = prepareLocalSearchQuery('İNŞ');
        expect(
            matchesLocalSearchFields(turkishQuery, {
                title: 'İnşaat Kanalı',
                categoryName: 'General',
            })
        ).toBe(true);
    });
});
