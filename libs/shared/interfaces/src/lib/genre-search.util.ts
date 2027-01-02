import { foldSearchText } from './search-text-fold.util';

/**
 * Canonical genre ID -> normalized ES/EN synonym phrases (accent-free, lowercase).
 * Numeric IDs follow TMDB standard genre IDs (plus 9901 for IPTV Sports) so
 * local synonym search and any future TMDB genre cache share one identifier space.
 */
export const CANONICAL_GENRE_SYNONYMS: Readonly<
    Record<number, readonly string[]>
> = {
    28: ['accion', 'acciones', 'action'],
    12: ['aventura', 'aventuras', 'adventure', 'adventures'],
    16: [
        'animacion',
        'animation',
        'animated',
        'anime',
        'dibujos',
        'caricaturas',
        'cartoons',
    ],
    35: ['comedia', 'comedias', 'comedy', 'comedies', 'humor'],
    80: ['crimen', 'crime', 'policial', 'policiaca', 'policiaco', 'detective'],
    99: [
        'documental',
        'documentales',
        'documentary',
        'documentaries',
        'docu',
        'docus',
    ],
    18: ['drama', 'dramas', 'dramatico', 'dramatica'],
    10751: [
        'familia',
        'familiar',
        'family',
        'infantil',
        'infantiles',
        'kids',
        'ninos',
    ],
    14: ['fantasia', 'fantasy', 'fantastico', 'fantastica'],
    36: ['historia', 'historica', 'historico', 'history', 'historical'],
    27: ['terror', 'horror', 'miedo', 'espanto'],
    10402: ['musica', 'musical', 'musicales', 'music'],
    9648: ['misterio', 'mystery', 'enigmas'],
    10749: ['romance', 'romantica', 'romantico', 'romanticas', 'romantic'],
    878: ['ciencia ficcion', 'sci fi', 'scifi', 'science fiction'],
    53: ['suspenso', 'suspense', 'thriller', 'thrillers', 'intriga'],
    10752: ['guerra', 'belica', 'belico', 'belicas', 'war'],
    37: ['western', 'oeste', 'vaqueros'],
    10763: ['noticias', 'noticia', 'news', 'informativos'],
    10764: ['reality', 'realities'],
    9901: ['deportes', 'deporte', 'sports', 'sport', 'futbol', 'football'],
};

const COMBINING_DIACRITICS_REGEXP = /[\u0300-\u036f]/g;
const NON_WORD_SEQUENCE_REGEXP = /[^\p{L}\p{N}]+/gu;

interface GenreAliasEntry {
    readonly id: number;
    readonly alias: string;
}

// Lazily built so re-exporting from @iptvnator/shared/interfaces stays
// side-effect free and tree-shakeable out of initial app bundles.
let cachedAliasEntries: readonly GenreAliasEntry[] | null = null;

function getGenreAliasEntries(): readonly GenreAliasEntry[] {
    if (cachedAliasEntries !== null) {
        return cachedAliasEntries;
    }

    const entries: GenreAliasEntry[] = [];
    for (const [idKey, aliases] of Object.entries(CANONICAL_GENRE_SYNONYMS)) {
        const id = Number(idKey);
        for (const alias of aliases) {
            entries.push({ id, alias });
        }
    }
    cachedAliasEntries = entries;
    return entries;
}

/**
 * Normalizes text for genre/metadata matching: locale-invariant fold via
 * `foldSearchText`, diacritic stripping, and collapsing separators into single
 * spaces so whole-word checks work uniformly across punctuation and accents.
 */
export function normalizeGenreSearchText(value: string): string {
    if (!value) {
        return '';
    }

    return foldSearchText(value)
        .normalize('NFKD')
        .replace(COMBINING_DIACRITICS_REGEXP, '')
        .replace(NON_WORD_SEQUENCE_REGEXP, ' ')
        .trim();
}

/**
 * Checks whether `normalizedPhrase` occurs on whole-word boundaries inside
 * `normalizedHaystack` (e.g. `"war"` does NOT match `"star wars"` and `"doc"`
 * does NOT match `"doctor"`).
 */
export function hasWholeWordPhrase(
    normalizedHaystack: string,
    normalizedPhrase: string
): boolean {
    if (!normalizedHaystack || !normalizedPhrase) {
        return false;
    }

    return ` ${normalizedHaystack} `.includes(` ${normalizedPhrase} `);
}

/**
 * Resolves canonical genre IDs whose ES/EN aliases appear as complete words
 * or phrases inside `query`.
 */
export function resolveGenreIdsForQuery(query: string): number[] {
    const normalized = normalizeGenreSearchText(query);
    if (!normalized) {
        return [];
    }

    const matchedIds = new Set<number>();
    for (const entry of getGenreAliasEntries()) {
        if (hasWholeWordPhrase(normalized, entry.alias)) {
            matchedIds.add(entry.id);
        }
    }

    return [...matchedIds];
}

/**
 * Returns all normalized ES/EN synonym phrases for any canonical genre matched
 * in `query`, or an empty list when `query` is not a genre search.
 */
export function expandGenreSearchTerms(query: string): string[] {
    const ids = resolveGenreIdsForQuery(query);
    if (ids.length === 0) {
        return [];
    }

    const terms = new Set<string>();
    for (const id of ids) {
        const aliases = CANONICAL_GENRE_SYNONYMS[id];
        if (!aliases) {
            continue;
        }
        for (const alias of aliases) {
            terms.add(alias);
        }
    }

    return [...terms];
}

/**
 * Tests whether `candidateText` contains any expanded genre synonym on a
 * whole-word boundary.
 */
export function matchesGenreTerms(
    candidateText: string | null | undefined,
    expandedGenreTerms: readonly string[]
): boolean {
    if (!candidateText || expandedGenreTerms.length === 0) {
        return false;
    }

    const normalized = normalizeGenreSearchText(candidateText);
    if (!normalized) {
        return false;
    }

    return expandedGenreTerms.some((term) =>
        hasWholeWordPhrase(normalized, term)
    );
}

export interface PreparedLocalSearchQuery {
    readonly folded: string;
    readonly normalized: string;
    readonly genreIds: readonly number[];
    readonly expandedGenreTerms: readonly string[];
    readonly shortMetadataToken: boolean;
}

export interface LocalSearchCandidateFields {
    readonly title?: string | null;
    readonly categoryName?: string | null;
    readonly genre?: string | null;
}

/**
 * Precomputes query normalization and ES/EN genre expansion once per search
 * input so filtering large in-memory catalogs stays fast on TV devices.
 */
export function prepareLocalSearchQuery(
    rawQuery: string
): PreparedLocalSearchQuery {
    const trimmed = rawQuery.trim();
    const folded = foldSearchText(trimmed);
    const normalized = normalizeGenreSearchText(trimmed);
    const genreIds = resolveGenreIdsForQuery(trimmed);
    const expandedGenreTerms = expandGenreSearchTerms(trimmed);

    return {
        folded,
        normalized,
        genreIds,
        expandedGenreTerms,
        shortMetadataToken: normalized.length > 0 && normalized.length <= 3,
    };
}

function matchesDirectMetadataField(
    query: PreparedLocalSearchQuery,
    fieldValue: string | null | undefined
): boolean {
    if (!fieldValue) {
        return false;
    }

    if (query.shortMetadataToken) {
        return hasWholeWordPhrase(
            normalizeGenreSearchText(fieldValue),
            query.normalized
        );
    }

    if (foldSearchText(fieldValue).includes(query.folded)) {
        return true;
    }

    return (
        query.normalized.length > 0 &&
        normalizeGenreSearchText(fieldValue).includes(query.normalized)
    );
}

/**
 * Matches a local catalog item across title, category/group name, and local
 * `genre`, applying ES/EN synonym expansion with strict whole-word boundaries.
 */
export function matchesLocalSearchFields(
    query: PreparedLocalSearchQuery,
    fields: LocalSearchCandidateFields
): boolean {
    if (!query.folded) {
        return true;
    }

    if (fields.title) {
        if (foldSearchText(fields.title).includes(query.folded)) {
            return true;
        }
        if (
            !query.shortMetadataToken &&
            query.normalized.length > 0 &&
            normalizeGenreSearchText(fields.title).includes(query.normalized)
        ) {
            return true;
        }
    }

    if (query.expandedGenreTerms.length > 0) {
        if (
            matchesGenreTerms(fields.genre, query.expandedGenreTerms) ||
            matchesGenreTerms(fields.categoryName, query.expandedGenreTerms) ||
            matchesGenreTerms(fields.title, query.expandedGenreTerms)
        ) {
            return true;
        }
    }

    return (
        matchesDirectMetadataField(query, fields.genre) ||
        matchesDirectMetadataField(query, fields.categoryName)
    );
}
