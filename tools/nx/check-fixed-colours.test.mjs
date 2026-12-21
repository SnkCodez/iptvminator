import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import {
    EXCEPTIONS,
    THEME_FILES,
    changedFiles,
    checkFixedColours,
    findFixedColours,
    findUnusedExceptions,
    literalsInValue,
    normalise,
} from './check-fixed-colours.mjs';

const rootDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../..'
);

const colours = (property, value) =>
    literalsInValue(property, value).map((f) => f.colour);

test('normalises spacing and case, keeping the space between two parts', () => {
    assert.equal(normalise('RGBA(0, 0, 0, .5)'), 'rgba(0,0,0,.5)');
    assert.equal(normalise('#FFF'), '#fff');
    assert.equal(normalise('hsl(var(--a) var(--b))'), 'hsl(var(--a) var(--b))');
    assert.equal(
        normalise('hsl(var(--a, 220) 60% 45% / 0.45)'),
        'hsl(var(--a,220) 60% 45%/0.45)'
    );
});

test('counts literals, not var() fallbacks, shadows or masks', () => {
    assert.deepEqual(colours('color', '#fff'), ['#fff']);
    assert.deepEqual(
        colours(
            'background',
            'linear-gradient(90deg, #2a2a2a 0%, rgba(0, 0, 0, 0.5))'
        ),
        ['#2a2a2a', 'rgba(0,0,0,0.5)']
    );
    assert.deepEqual(colours('color', 'var(--app-heading-color, #1a1d23)'), []);
    // A fallback over several lines with a color-mix() inside is still a fallback.
    assert.deepEqual(
        colours(
            'background',
            'var(\n --app-expiry-warn-surface,\n color-mix(in srgb, #d97706 16%, transparent)\n)'
        ),
        []
    );
    assert.deepEqual(
        colours('background', 'color-mix(in srgb, #d97706 16%, transparent)'),
        ['#d97706']
    );
    assert.deepEqual(colours('box-shadow', '0 1px 2px rgba(0, 0, 0, 0.3)'), []);
    assert.deepEqual(colours('filter', 'drop-shadow(0 1px 2px #000)'), []);
    assert.deepEqual(
        colours('mask-image', 'linear-gradient(#000, transparent)'),
        []
    );
    // An id-like word or a hex inside a name is not a colour.
    assert.deepEqual(colours('content', '"#add-button"'), []);
});

test('counts named colours and the modern colour functions', () => {
    assert.deepEqual(colours('color', 'white'), ['white']);
    assert.deepEqual(colours('border', '1px solid Red'), ['red']);
    assert.deepEqual(
        colours('background', 'color-mix(in srgb, var(--a) 85%, white 7%)'),
        ['white']
    );
    for (const value of [
        'oklch(70% 0.1 200)',
        'oklab(0.7 0.1 0.1)',
        'hwb(200 10% 20%)',
        'lab(50% 40 60)',
        'lch(50% 40 60)',
        'color(display-p3 1 0 0)',
    ]) {
        assert.deepEqual(colours('color', value), [normalise(value)], value);
    }
    // Not colours of a theme, and not colours at all.
    assert.deepEqual(
        colours('color', 'transparent'),
        [],
        'transparent is not counted'
    );
    for (const value of [
        'currentColor',
        'inherit',
        'initial',
        'unset',
        'none',
    ]) {
        assert.deepEqual(colours('color', value), [], value);
    }
    // A name inside a longer word, a variable, a class or a string is not one.
    assert.deepEqual(colours('background', 'var(--white)'), []);
    assert.deepEqual(colours('color', '$white'), []);
    assert.deepEqual(colours('animation', 'red-pulse 1s'), []);
    assert.deepEqual(colours('font-family', "'Black Ops One', sans-serif"), []);
    assert.deepEqual(colours('content', '"red"'), []);
});

test('skips only the shadow, filter and mask properties', () => {
    for (const property of [
        'box-shadow',
        '-webkit-box-shadow',
        'text-shadow',
        'filter',
        'mask',
        'mask-image',
        '-webkit-mask-image',
    ]) {
        assert.deepEqual(colours(property, '0 0 2px #000'), [], property);
    }
    // A custom property whose name says shadow or mask is still counted.
    assert.deepEqual(colours('--app-mask-tint', '#ff0000'), ['#ff0000']);
    assert.deepEqual(colours('--app-shadowed-bg', '#00ff00'), ['#00ff00']);
    assert.deepEqual(colours('backdrop-filter', 'drop-shadow(0 0 2px #000)'), [
        '#000',
    ]);
});

test('reads vendor-prefixed properties in a stylesheet', () => {
    const source = [
        '.a {',
        '    -webkit-text-fill-color: #fff;',
        '    -moz-outline-color: red;',
        '    -webkit-box-shadow: 0 0 2px #000;',
        '    -moz-box-shadow: 0 0 2px #000;',
        '    -webkit-mask-image: linear-gradient(#000, transparent);',
        '}',
    ].join('\n');
    assert.deepEqual(
        findFixedColours('a.scss', source).map(
            ({ line, colour }) => `${line} ${colour}`
        ),
        ['2 #fff', '3 red']
    );
});

test('reads private custom properties and Sass variables', () => {
    assert.deepEqual(
        findFixedColours(
            'a.scss',
            '$-tint: #00ff00;\n.a {\n    --_tint: #ff0000;\n}'
        ).map(({ line, colour }) => `${line} ${colour}`),
        ['1 #00ff00', '3 #ff0000']
    );
});

test('counts var() fallbacks in tv.js, not in stylesheets', () => {
    const css = '.x{background:var(--app-tv-typo,#ff0000)}';
    assert.deepEqual(findFixedColours('libs/a/a.scss', css), []);
    assert.deepEqual(
        findFixedColours(
            'tv-shell/android/app/src/main/assets/tvshell/tv.js',
            `var s = '${css}';`
        ).map((f) => f.colour),
        ['#ff0000']
    );
});

test('reports each literal with its line, skipping comments', () => {
    const source = [
        '.a {',
        '    // color: #123456;',
        '    /* background: #abcdef; */',
        '    color: #fff;',
        '    background: var(--x, #000);',
        '    border: 1px solid rgba(255, 255, 255, 0.2);',
        '}',
    ].join('\n');
    assert.deepEqual(
        findFixedColours('a.scss', source).map(
            ({ line, colour }) => `${line} ${colour}`
        ),
        ['4 #fff', '6 rgba(255,255,255,0.2)']
    );
});

test('reads the CSS strings of tv.js', () => {
    const source =
        "const css = '.x{background:var(--r,rgba(0,0,0,.8));' +\n    'color:#fff}';";
    assert.deepEqual(
        findFixedColours('tv.js', source).map((f) => `${f.line} ${f.colour}`),
        ['2 #fff']
    );
});

test('fails on a new literal in a touched file and passes one in the exceptions', () => {
    const exceptions = {
        'over-art.scss': { reason: 'test', colours: { '#fff': 1 } },
    };
    const touched = [
        ...findFixedColours('over-art.scss', '.a { color: #fff; }'),
        ...findFixedColours('plain.scss', '.b { color: #ff0000; }'),
    ];
    assert.deepEqual(
        checkFixedColours(touched, exceptions).map(
            (f) => `${f.file}:${f.line} ${f.colour}`
        ),
        ['plain.scss:1 #ff0000']
    );
    // An exception allows a count, not any number of uses.
    const twice = findFixedColours(
        'over-art.scss',
        '.a { color: #fff; background: #fff; }'
    );
    assert.equal(checkFixedColours(twice, exceptions).length, 1);
    // An exception the file no longer needs is reported, so it cannot hide a later one.
    assert.deepEqual(findUnusedExceptions([], ['over-art.scss'], exceptions), [
        { file: 'over-art.scss', colour: '#fff', count: 1, used: 0 },
    ]);
});

test('every exception matches its file exactly, with a reason', async () => {
    const files = Object.keys(EXCEPTIONS);
    const findings = [];
    for (const file of files) {
        assert.ok(
            EXCEPTIONS[file].reason.length > 10,
            `${file} needs a reason`
        );
        findings.push(
            ...findFixedColours(
                file,
                await readFile(path.join(rootDir, file), 'utf8')
            )
        );
    }
    assert.deepEqual(checkFixedColours(findings), []);
    assert.deepEqual(findUnusedExceptions(findings, files), []);
});

test('every theme file exists and has its reason', async () => {
    for (const [file, reason] of Object.entries(THEME_FILES)) {
        assert.ok(reason.length > 10, `${file} needs a reason`);
        await readFile(path.join(rootDir, file), 'utf8');
    }
});

/** A throwaway git repository; `done()` removes it. */
async function tempRepo() {
    const repo = await mkdtemp(path.join(os.tmpdir(), 'fixed-colours-'));
    const run = (...args) =>
        execFileSync(
            'git',
            [
                '-c',
                'user.name=Test',
                '-c',
                'user.email=test@example.com',
                '-c',
                'core.autocrlf=false',
                '-c',
                'commit.gpgsign=false',
                // A global hooks folder must not run on the test commits.
                '-c',
                'core.hooksPath=',
                ...args,
            ],
            { cwd: repo, encoding: 'utf8' }
        ).trim();
    const put = async (file, text) => {
        await mkdir(path.dirname(path.join(repo, file)), { recursive: true });
        await writeFile(path.join(repo, file), text);
    };
    const done = () => rm(repo, { recursive: true, force: true });
    run('init', '-q');
    return { repo, run, put, done };
}

/** Runs the checker's command line in `repo`; returns its exit code and output. */
function runCli(repo, base) {
    const script = path.join(rootDir, 'tools/nx/check-fixed-colours.mjs');
    try {
        const stdout = execFileSync(
            process.execPath,
            [script, '--base', base],
            {
                cwd: repo,
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe'],
            }
        );
        return { code: 0, stdout, stderr: '' };
    } catch (error) {
        return {
            code: error.status,
            stdout: error.stdout ?? '',
            stderr: error.stderr ?? '',
        };
    }
}

test('the command line fails with the file and line, and passes when clean', async () => {
    const { repo, run, put, done } = await tempRepo();
    try {
        await put('libs/a/a.scss', '.a { color: var(--app-heading-color); }\n');
        run('add', '.');
        run('commit', '-qm', 'base');
        const base = run('rev-parse', 'HEAD');

        const clean = runCli(repo, base);
        assert.equal(clean.code, 0);
        assert.match(clean.stdout, /Checked 0 changed files/);

        await put('libs/a/a.scss', '.a {\n    color: #ff0000;\n}\n');
        const dirty = runCli(repo, base);
        assert.equal(dirty.code, 1);
        assert.match(dirty.stderr, /Fixed colours in changed stylesheets/);
        assert.match(dirty.stderr, /- libs\/a\/a\.scss:2 #ff0000/);

        // A touched file with an exception it no longer needs fails too.
        await put('libs/a/a.scss', '.a { color: var(--app-heading-color); }\n');
        await put('apps/web/src/m3-theme.scss', 'html { color: var(--x); }\n');
        const unused = runCli(repo, base);
        assert.equal(unused.code, 1);
        assert.match(unused.stderr, /Exceptions no longer needed/);
        assert.match(
            unused.stderr,
            /- apps\/web\/src\/m3-theme\.scss white \(allowed 1, found 0\)/
        );
    } finally {
        await done();
    }
});

test('a renamed stylesheet is read under its new name', async () => {
    const { repo, run, put, done } = await tempRepo();
    try {
        await put('libs/a/old.scss', '.a { color: #ff0000; }\n');
        run('add', '.');
        run('commit', '-qm', 'base');
        const base = run('rev-parse', 'HEAD');
        run('mv', 'libs/a/old.scss', 'libs/a/new.scss');
        run('commit', '-qm', 'rename');
        assert.deepEqual(changedFiles(repo, base), ['libs/a/new.scss']);
    } finally {
        await done();
    }
});

test('a push is checked from the commit before it, all its commits included', async () => {
    const { repo, run, put, done } = await tempRepo();
    try {
        await put('libs/a/a.scss', '.a { color: var(--app-heading-color); }\n');
        await put('libs/b/b.scss', '.b { color: var(--app-muted-color); }\n');
        await put('apps/web/src/_theme-palettes.scss', '');
        run('add', '.');
        run('commit', '-qm', 'before the push');
        const before = run('rev-parse', 'HEAD');

        // The push carries two commits: the first adds a literal, the second
        // only touches another file.
        await put('libs/a/a.scss', '.a { color: #ff0000; }\n');
        run('commit', '-qam', 'first commit of the push');
        const first = run('rev-parse', 'HEAD');
        await put('libs/b/b.scss', '.b { color: var(--app-heading-color); }\n');
        await put(
            'apps/web/src/_theme-palettes.scss',
            ':root { --x: #123456; }\n'
        );
        run('add', '.');
        run('commit', '-qm', 'second commit of the push');

        const fromBefore = changedFiles(repo, before);
        assert.deepEqual(fromBefore, ['libs/a/a.scss', 'libs/b/b.scss']);
        const findings = [];
        for (const file of fromBefore) {
            findings.push(
                ...findFixedColours(
                    file,
                    await readFile(path.join(repo, file), 'utf8')
                )
            );
        }
        assert.deepEqual(
            checkFixedColours(findings, {}).map(
                (f) => `${f.file}:${f.line} ${f.colour}`
            ),
            ['libs/a/a.scss:1 #ff0000']
        );

        // Comparing with the previous commit only would miss the first one.
        assert.deepEqual(changedFiles(repo, first), ['libs/b/b.scss']);

        // A new file nobody has committed yet is read too.
        await put('libs/c/c.scss', '.c { color: #00ff00; }\n');
        assert.ok(changedFiles(repo, before).includes('libs/c/c.scss'));
    } finally {
        await done();
    }
});
