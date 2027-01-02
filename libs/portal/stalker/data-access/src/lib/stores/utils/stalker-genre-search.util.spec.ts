import {
    buildStalkerCategoryNameMap,
    filterStalkerLocalItems,
    findMatchingStalkerCategories,
} from './stalker-genre-search.util';

describe('stalker-genre-search.util', () => {
    const categories = [
        { category_id: '*', category_name: 'All' },
        { category_id: '1', category_name: 'Horror Movies' },
        { category_id: '2', category_name: 'Documentaries HD' },
        { category_id: '3', category_name: 'Sci-Fi' },
    ];

    const items = [
        {
            id: '101',
            name: 'The Conjuring',
            category_id: '1',
        },
        {
            id: '102',
            name: 'Free Solo',
            category_id: '2',
            genres_str: 'Documentary',
        },
        {
            id: '103',
            name: 'Gone Girl',
            category_id: '3',
            genre: 'Mystery, Thriller',
        },
        {
            id: '104',
            name: 'Star Wars',
            category_id: '3',
            genre: 'Adventure',
        },
        {
            id: '105',
            name: 'Doctor Who',
            category_id: '3',
            genre: 'Sci-Fi',
        },
    ];

    it('finds matching local categories across ES/EN genre synonyms and ignores wildcard *', () => {
        expect(
            findMatchingStalkerCategories(categories, 'terror').map(
                (category) => category.category_id
            )
        ).toEqual(['1']);
        expect(
            findMatchingStalkerCategories(categories, 'documentales').map(
                (category) => category.category_id
            )
        ).toEqual(['2']);
    });

    it('filters local items by title, genre/genres_str, and category name with whole-word guard', () => {
        const categoryNames = buildStalkerCategoryNameMap(categories);

        expect(
            filterStalkerLocalItems(items, 'terror', categoryNames).map(
                (item) => item.id
            )
        ).toEqual(['101']);
        expect(
            filterStalkerLocalItems(items, 'documentales', categoryNames).map(
                (item) => item.id
            )
        ).toEqual(['102']);
        expect(
            filterStalkerLocalItems(items, 'suspenso', categoryNames).map(
                (item) => item.id
            )
        ).toEqual(['103']);
        expect(
            filterStalkerLocalItems(items, 'guerra', categoryNames)
        ).toEqual([]);
    });
});
