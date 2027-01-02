import {
    buildContentTitleFtsMatchQuery,
    buildCompoundFtsMatchQuery,
    buildCompoundLikePatterns,
    buildGlobPrefixPatterns,
    buildLikePatterns,
    buildM3uPayloadCompoundPatterns,
    getCompoundResidualTokenGroups,
    getSearchWordPlans,
    getSqlSearchTokenGroups,
    getCompoundSearchWords,
    scoreCatalogCandidateMatch,
    scoreM3uChannelMatch,
    scoreSearchTextMatch,
    shouldUseContentTitlePrefixIndex,
} from './content-search.util';

describe('content-search.util', () => {
    describe('getCompoundSearchWords', () => {
        it('extracts punctuation-joined words from the raw search term', () => {
            expect(getCompoundSearchWords('A&E')).toEqual(['A&E']);
            expect(getCompoundSearchWords('US A&E HD')).toEqual(['A&E']);
            expect(getCompoundSearchWords('Spider-Man')).toEqual([
                'Spider-Man',
            ]);
            expect(getCompoundSearchWords("L'Équipe")).toEqual(["L'Équipe"]);
        });

        it('trims edge punctuation before deciding whether a word is compound', () => {
            expect(getCompoundSearchWords('(A&E)')).toEqual(['A&E']);
            expect(getCompoundSearchWords('"A&E:"')).toEqual(['A&E']);
        });

        it('ignores plain words, standalone punctuation and too-short fragments', () => {
            expect(getCompoundSearchWords('History')).toEqual([]);
            expect(getCompoundSearchWords('Tom & Jerry')).toEqual([]);
            expect(getCompoundSearchWords('a&')).toEqual([]);
            expect(getCompoundSearchWords('')).toEqual([]);
            expect(getCompoundSearchWords(undefined)).toEqual([]);
        });

    });

    describe('getSearchWordPlans', () => {
        it('keeps each word with its own token groups and compound flag', () => {
            expect(getSearchWordPlans('A&E HD')).toEqual([
                { compound: 'A&E', tokenGroups: [['a'], ['e']] },
                { compound: null, tokenGroups: [['hd']] },
            ]);
        });

        it('skips punctuation-only words', () => {
            expect(getSearchWordPlans('Tom & Jerry')).toEqual([
                { compound: null, tokenGroups: [['tom']] },
                { compound: null, tokenGroups: [['jerry']] },
            ]);
        });
    });

    describe('getCompoundResidualTokenGroups', () => {
        it('returns the token groups of the non-compound words only', () => {
            expect(getCompoundResidualTokenGroups('A&E HD')).toEqual([['hd']]);
            expect(getCompoundResidualTokenGroups('A&E')).toEqual([]);
            expect(getCompoundResidualTokenGroups('History')).toEqual([
                ['history'],
            ]);
        });
    });

    describe('buildCompoundFtsMatchQuery', () => {
        it('quotes each compound word as a trigram substring phrase', () => {
            expect(buildCompoundFtsMatchQuery('A&E')).toBe('"a&e"');
            expect(buildCompoundFtsMatchQuery('X-Men')).toBe('"x-men"');
        });

        it('keeps accented and diacritic-stripped variants', () => {
            expect(buildCompoundFtsMatchQuery("L'Équipe")).toBe(
                '("l\'équipe" OR "l\'equipe")'
            );
        });

        it('joins multiple compound words with AND', () => {
            expect(buildCompoundFtsMatchQuery('A&E X-Men')).toBe(
                '"a&e" AND "x-men"'
            );
        });

        it('returns an empty query for terms without compound words', () => {
            expect(buildCompoundFtsMatchQuery('History Channel')).toBe('');
            expect(buildCompoundFtsMatchQuery('tv')).toBe('');
        });
    });

    describe('buildCompoundLikePatterns', () => {
        it('builds case-variant contains patterns around the intact word', () => {
            const patterns = buildCompoundLikePatterns('A&E');

            expect(patterns).toContain('%a&e%');
            expect(patterns).toContain('%A&E%');
            expect(
                patterns.every(
                    (pattern) =>
                        pattern.startsWith('%') && pattern.endsWith('%')
                )
            ).toBe(true);
        });

        it('escapes LIKE wildcards inside the compound word', () => {
            expect(buildCompoundLikePatterns('a_b')).toContain('%a\\_b%');
        });
    });

    describe('buildM3uPayloadCompoundPatterns', () => {
        it('scopes compound contains patterns to payload name/title fields', () => {
            const patterns = buildM3uPayloadCompoundPatterns('A&E');

            expect(patterns).toContain('%"name":"%a&e%"%');
            expect(patterns).toContain('%"title":"%a&e%"%');
        });
    });

    describe('shouldUseContentTitlePrefixIndex', () => {
        it('still routes compound short-token terms through the prefix index', () => {
            // The compound FTS lookup supplements the prefix arm instead of
            // replacing it, so titles starting with "A & E" keep matching.
            expect(shouldUseContentTitlePrefixIndex('A&E')).toBe(true);
            expect(shouldUseContentTitlePrefixIndex('Spider-Man')).toBe(false);
        });
    });

    describe('Turkish case folding (issue #609)', () => {
        // Upper and lower case forms of the same query must build the same
        // search and match the same titles. The folding is locale-invariant,
        // so these hold under a Turkish OS locale too, where toLocaleLowerCase
        // would otherwise send "İ" and "I" to different letters.
        const pairs: ReadonlyArray<readonly [string, string]> = [
            ['İnş', 'inş'],
            ['Ünlü', 'ünlü'],
            ['Çan', 'çan'],
            ['Şan', 'şan'],
        ];

        it.each(pairs)(
            'builds the same search for %s and %s',
            (upper, lower) => {
                expect(getSqlSearchTokenGroups(upper)).toEqual(
                    getSqlSearchTokenGroups(lower)
                );
                expect(buildContentTitleFtsMatchQuery(upper)).toBe(
                    buildContentTitleFtsMatchQuery(lower)
                );
                expect(shouldUseContentTitlePrefixIndex(upper)).toBe(
                    shouldUseContentTitlePrefixIndex(lower)
                );
            }
        );

        it('keeps the dotted capital I as one word, not "i" + "nş"', () => {
            // The combining dot from lower-casing "İ" must not split the word,
            // which used to flip it onto the short-token prefix index.
            expect(getSqlSearchTokenGroups('İnş')).toEqual([['inş', 'ins']]);
            expect(shouldUseContentTitlePrefixIndex('İnş')).toBe(false);
        });

        it('scores the same title for the upper and lower case query', () => {
            const upper = scoreSearchTextMatch('İnşaat', 'İnş');
            const lower = scoreSearchTextMatch('İnşaat', 'inş');

            expect(lower).not.toBeNull();
            expect(lower).toBe(upper);
        });

        it('spells the dotted capital İ forms in LIKE and GLOB patterns', () => {
            // SQLite LIKE folds only ASCII and GLOB folds nothing, and the
            // locale-invariant toUpperCase() turns "inş" into "INŞ", which
            // never matches a stored "İnşaat". The Turkish forms are added
            // with an explicit 'tr' locale so they do not depend on the OS.
            expect(buildLikePatterns('inş')).toEqual(
                expect.arrayContaining(['%İNŞ%', '%İnş%', '%INŞ%', '%inş%'])
            );
            expect(buildLikePatterns('İnş', 'prefix')).toEqual(
                expect.arrayContaining(['İnş%', 'İNŞ%', 'inş%'])
            );
            expect(buildGlobPrefixPatterns('iş')).toEqual(
                expect.arrayContaining(['İş*', 'İŞ*', 'iş*', 'IŞ*'])
            );
            expect(buildCompoundLikePatterns('iş-tv')).toEqual(
                expect.arrayContaining(['%İş-tv%', '%İŞ-TV%'])
            );
        });

        it('adds no Turkish forms to values without an i', () => {
            expect(buildLikePatterns('çan')).toEqual([
                '%çan%',
                '%ÇAN%',
                '%Çan%',
                '%can%',
                '%CAN%',
                '%Can%',
            ]);
            expect(buildGlobPrefixPatterns('ма')).toEqual([
                'ма*',
                'МА*',
                'Ма*',
            ]);
        });
    });

    describe('scoreSearchTextMatch', () => {
        it('matches compound words anywhere in the title (issue #1161)', () => {
            expect(scoreSearchTextMatch('US: A&E', 'A&E')).toBe(40);
            expect(scoreSearchTextMatch('US | A&E HD', 'A&E HD')).toBe(40);
            expect(scoreSearchTextMatch('(US) A&E', 'A&E')).toBe(40);
        });

        it('keeps exact and prefix compound matches ranked above mid-title ones', () => {
            expect(scoreSearchTextMatch('A&E', 'A&E')).toBe(0);
            expect(scoreSearchTextMatch('A&E HD', 'A&E')).toBe(10);
        });

        it('does not match the phrase across word boundaries', () => {
            expect(scoreSearchTextMatch('Casa e Villa', 'A&E')).toBeNull();
            expect(scoreSearchTextMatch('Bravo Espana', 'A&E')).toBeNull();
        });

        it('requires every extra token, not just the compound word', () => {
            expect(scoreSearchTextMatch('US: A&E', 'A&E HD')).toBeNull();
        });

        it('keeps single short tokens anchored to the title start', () => {
            expect(scoreSearchTextMatch('TV Sport News', 'tv')).toBe(10);
            expect(scoreSearchTextMatch('Test TV', 'tv')).toBeNull();
        });
    });

    describe('scoreCatalogCandidateMatch and scoreM3uChannelMatch', () => {
        it('ranks direct title above genre and category matches across ES/EN synonyms', () => {
            const titleMatch = scoreCatalogCandidateMatch(
                { title: 'Terror en la Noche', category_name: 'Movies' },
                'terror'
            );
            const genreMatch = scoreCatalogCandidateMatch(
                { title: 'Hereditary', genre: 'Drama, Horror' },
                'terror'
            );
            const categoryMatch = scoreCatalogCandidateMatch(
                { title: 'The Shining', category_name: 'US | Horror 4K' },
                'terror'
            );

            expect(titleMatch).not.toBeNull();
            expect(genreMatch).toBe(60);
            expect(categoryMatch).toBe(70);
            expect(titleMatch!).toBeLessThan(genreMatch!);
            expect(genreMatch!).toBeLessThan(categoryMatch!);
        });

        it('rejects whole-word false positives such as Star Wars for guerra and Doctor for documentales', () => {
            expect(
                scoreCatalogCandidateMatch(
                    {
                        title: 'Star Wars',
                        category_name: 'Sci-Fi',
                        genre: 'Adventure',
                    },
                    'guerra'
                )
            ).toBeNull();

            expect(
                scoreCatalogCandidateMatch(
                    {
                        title: 'Doctor Strange',
                        category_name: 'Fantasy',
                        genre: 'Action',
                    },
                    'documentales'
                )
            ).toBeNull();
        });

        it('matches M3U group.title with ES/EN genre synonyms', () => {
            expect(
                scoreM3uChannelMatch(
                    {
                        name: 'Planet HD',
                        tvg: { name: 'Planet HD' },
                        group: { title: 'UK Documentaries' },
                    },
                    'documentales'
                )
            ).toBe(70);

            expect(
                scoreM3uChannelMatch(
                    {
                        name: 'Star Wars 24/7',
                        tvg: { name: 'Star Wars 24/7' },
                        group: { title: 'Movies' },
                    },
                    'guerra'
                )
            ).toBeNull();
        });
    });
});
