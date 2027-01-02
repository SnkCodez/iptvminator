import type { XtreamCategory } from '@iptvnator/shared/interfaces';
import {
    matchesLocalSearchFields,
    prepareLocalSearchQuery,
} from '@iptvnator/shared/interfaces/genre-search';
import type { XtreamCachedContentItem } from './pwa-cached-content';

function canonicalCategoryId(id: string | number | undefined): string {
    return id === undefined || id === null ? '' : String(id).trim();
}

export function buildPwaCategoryNameMap(
    categories: readonly XtreamCategory[] | undefined
): Map<string, string> {
    const names = new Map<string, string>();
    if (!categories) {
        return names;
    }

    for (const category of categories) {
        const id = canonicalCategoryId(category.category_id);
        if (id && category.category_name) {
            names.set(id, category.category_name);
        }
    }

    return names;
}

export function filterPwaCatalogContent(
    items: readonly XtreamCachedContentItem[],
    searchTerm: string,
    categoryNames?: ReadonlyMap<string, string>
): XtreamCachedContentItem[] {
    const query = prepareLocalSearchQuery(searchTerm);
    if (!query.folded) {
        return [...items];
    }

    return items.filter((item) => {
        const title = item.name || item.title || item.stream_display_name || '';
        const categoryName = categoryNames?.get(
            canonicalCategoryId(item.category_id)
        );
        return matchesLocalSearchFields(query, {
            title,
            categoryName,
            genre: item.genre,
        });
    });
}
