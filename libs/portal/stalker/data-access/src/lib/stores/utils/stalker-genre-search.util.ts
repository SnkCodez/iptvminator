import { getStalkerLiveRowGenre } from '@iptvnator/shared/interfaces';
import {
    matchesLocalSearchFields,
    prepareLocalSearchQuery,
    type PreparedLocalSearchQuery,
} from '@iptvnator/shared/interfaces/genre-search';
import type { StalkerCategoryItem, StalkerVodSource } from '../../models';

export function buildStalkerCategoryNameMap(
    categories: readonly StalkerCategoryItem[] | undefined
): Map<string, string> {
    const names = new Map<string, string>();
    if (!categories) {
        return names;
    }

    for (const category of categories) {
        const id = String(category.category_id ?? '').trim();
        const name = (category.category_name ?? '').trim();
        if (id && id !== '*' && name) {
            names.set(id, name);
        }
    }

    return names;
}

export function findMatchingStalkerCategories(
    categories: readonly StalkerCategoryItem[] | undefined,
    searchTerm: string
): StalkerCategoryItem[] {
    if (!categories?.length) {
        return [];
    }

    const query = prepareLocalSearchQuery(searchTerm);
    if (!query.folded) {
        return [];
    }

    return categories.filter((category) => {
        const id = String(category.category_id ?? '').trim();
        if (!id || id === '*') {
            return false;
        }
        return matchesLocalSearchFields(query, {
            categoryName: category.category_name,
        });
    });
}

function readStalkerCategoryName(
    item: StalkerVodSource,
    categoryNames?: ReadonlyMap<string, string>
): string | undefined {
    if (!categoryNames?.size) {
        return undefined;
    }

    const categoryId =
        item.category_id !== undefined && item.category_id !== null
            ? String(item.category_id).trim()
            : '';
    if (categoryId && categoryNames.has(categoryId)) {
        return categoryNames.get(categoryId);
    }

    const liveGenreId = getStalkerLiveRowGenre(item);
    return liveGenreId !== null ? categoryNames.get(liveGenreId) : undefined;
}

export function matchesStalkerLocalItem(
    item: StalkerVodSource,
    query: PreparedLocalSearchQuery,
    categoryNames?: ReadonlyMap<string, string>
): boolean {
    if (!query.folded) {
        return true;
    }

    const title = [item.o_name, item.name, item.title]
        .filter((part): part is string => typeof part === 'string' && !!part)
        .join(' ');
    const genre = [item.genre, item.genres_str, item.info?.genre]
        .filter((part): part is string => typeof part === 'string' && !!part)
        .join(' ');

    return matchesLocalSearchFields(query, {
        title,
        categoryName: readStalkerCategoryName(item, categoryNames),
        genre,
    });
}

export function filterStalkerLocalItems<T extends StalkerVodSource>(
    items: readonly T[],
    searchTerm: string,
    categoryNames?: ReadonlyMap<string, string>
): T[] {
    const query = prepareLocalSearchQuery(searchTerm);
    if (!query.folded) {
        return [...items];
    }

    return items.filter((item) =>
        matchesStalkerLocalItem(item, query, categoryNames)
    );
}
