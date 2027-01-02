import {
    matchesLocalSearchFields,
    prepareLocalSearchQuery,
    type LocalSearchCandidateFields,
} from '@iptvnator/shared/interfaces/genre-search';

export type SelectionGenreFilter = (
    searchTerm: string,
    getFields: () => LocalSearchCandidateFields
) => boolean;

export function createSelectionGenreMatcher(
    searchTerm: string
): (fields: LocalSearchCandidateFields) => boolean {
    const query = prepareLocalSearchQuery(searchTerm);
    return (fields) => matchesLocalSearchFields(query, fields);
}
