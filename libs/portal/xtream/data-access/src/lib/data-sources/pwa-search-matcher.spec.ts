import {
    buildPwaCategoryNameMap,
    filterPwaCatalogContent,
} from './pwa-search-matcher';

describe('pwa-search-matcher', () => {
    const categories = [
        { category_id: '10', category_name: 'Movies | Horror 4K', parent_id: 0 },
        { category_id: '20', category_name: 'UK Documentaries', parent_id: 0 },
        { category_id: '30', category_name: 'Sci-Fi Classics', parent_id: 0 },
    ];
    const items = [
        {
            id: 1,
            name: 'The Shining',
            category_id: '10',
        },
        {
            id: 2,
            name: 'Planet Earth',
            category_id: '20',
            genre: 'Documentary, Nature',
        },
        {
            id: 3,
            name: 'Se7en',
            category_id: '30',
            genre: 'Crime, Thriller',
        },
        {
            id: 4,
            name: 'Star Wars',
            category_id: '30',
            genre: 'Adventure',
        },
        {
            id: 5,
            name: 'Doctor Strange',
            category_id: '30',
            genre: 'Fantasy',
        },
    ];

    it('matches by category_name and local genre using ES/EN synonyms', () => {
        const categoryNames = buildPwaCategoryNameMap(categories);

        expect(
            filterPwaCatalogContent(items, 'terror', categoryNames).map(
                (item) => item.id
            )
        ).toEqual([1]);
        expect(
            filterPwaCatalogContent(items, 'documentales', categoryNames).map(
                (item) => item.id
            )
        ).toEqual([2]);
        expect(
            filterPwaCatalogContent(items, 'suspenso', categoryNames).map(
                (item) => item.id
            )
        ).toEqual([3]);
    });

    it('does not falsely match Star Wars for guerra or Doctor Strange for documentales', () => {
        const categoryNames = buildPwaCategoryNameMap(categories);

        expect(
            filterPwaCatalogContent(items, 'guerra', categoryNames)
        ).toEqual([]);
        expect(
            filterPwaCatalogContent(items, 'documentales', categoryNames).map(
                (item) => item.id
            )
        ).not.toContain(5);
    });
});
