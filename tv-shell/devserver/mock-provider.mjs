#!/usr/bin/env node
/**
 * Tiny stand-in for an IPTV provider, used only to exercise the shell locally:
 *   GET /player_api.php?username&password[&action]   (Xtream Codes API subset;
 *       user/pass: the small catalog the suites use, many/pass: 14 categories per
 *       type with long lists, for tests/tv-zones.mjs; slow/pass: the same with
 *       movie and series details that answer 2.5 s late; hls/pass: the large catalog
 *       whose live channels really play, see mock-live-hls.mjs)
 *   GET /sample.m3u                                  (M3U playlist)
 *   GET /live|movie|series/...                        (a short WebM clip, if available)
 *   GET /__open-streams                               (live connections open now, opened so far)
 *   GET /__cut-live?then=403&times=1                  (drop the live connections; the next
 *       `times` live requests answer `then`)
 *
 * Usage: node mock-provider.mjs [--port 43331] [--video path/to/clip.webm]
 */
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLiveHls } from './mock-live-hls.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, def) => {
    const i = args.indexOf(name);
    return i === -1 ? def : args[i + 1];
};
const PORT = Number(opt('--port', '43331'));
const VIDEO = opt('--video', join(__dirname, 'clip.webm'));
const BASE = `http://127.0.0.1:${PORT}`;
/** Large-catalog movie whose stream never answers (tests/tv-fullscreen.mjs). */
const NEVER_STARTS_ID = 129999;
/** Live responses still open (tests/tv-fullscreen.mjs: Back must close the provider connection). */
const openLiveStreams = new Set();
/** Large-catalog live connections opened since the start (tests/tv-live-reconnect.mjs). */
let openedLiveStreams = 0;
/** The large catalog's live channels opened (the last 5000), as stream ids (tests/tv-live-zapping.mjs). */
const openedChannels = [];
/** After GET /__cut-live?then=403&times=1: the next live requests answer that status. */
const cutLive = { statuses: [0], times: 0, answered: [] };

const liveCategories = [
    { category_id: '101', category_name: 'News', parent_id: 0 },
    { category_id: '102', category_name: 'Sports', parent_id: 0 },
    { category_id: '103', category_name: 'Kids', parent_id: 0 },
];
const vodCategories = [
    { category_id: '201', category_name: 'Action', parent_id: 0 },
    { category_id: '202', category_name: 'Comedy', parent_id: 0 },
];
const seriesCategories = [{ category_id: '301', category_name: 'Drama Series', parent_id: 0 }];

const liveStreams = [];
let num = 1;
for (const cat of liveCategories) {
    for (let i = 1; i <= 6; i++) {
        const id = 10000 + liveStreams.length;
        liveStreams.push({
            num: num++,
            name: `${cat.category_name} Channel ${i}`,
            stream_type: 'live',
            stream_id: id,
            stream_icon: '',
            epg_channel_id: `ch${id}`,
            added: '1700000000',
            category_id: cat.category_id,
            custom_sid: '',
            direct_source: '',
            tv_archive: 0,
            tv_archive_duration: 0,
            rating_imdb: '',
        });
    }
}
const vodStreams = [];
for (const cat of vodCategories) {
    for (let i = 1; i <= 8; i++) {
        const id = 20000 + vodStreams.length;
        vodStreams.push({
            num: id,
            name: `${cat.category_name} Movie ${i}`,
            stream_type: 'movie',
            stream_id: id,
            stream_icon: '',
            rating: '7.5',
            rating_5based: 3.8,
            added: '1700000000',
            category_id: cat.category_id,
            container_extension: 'mp4',
            custom_sid: '',
            direct_source: '',
        });
    }
}
const series = [];
for (let i = 1; i <= 5; i++) {
    series.push({
        num: 30000 + i,
        name: `Drama Show ${i}`,
        series_id: 30000 + i,
        cover: '',
        plot: 'A drama.',
        cast: '',
        director: '',
        genre: 'Drama',
        releaseDate: '2020-01-01',
        last_modified: '1700000000',
        rating: '8',
        rating_5based: 4,
        backdrop_path: [],
        youtube_trailer: '',
        episode_run_time: '45',
        category_id: '301',
    });
}

/**
 * A large catalog for the remote-control zone tests (username `many`): many categories and
 * long lists, so every screen scrolls and virtual lists only render part of their rows.
 */
function largeCatalog() {
    const pad = (n) => String(n).padStart(2, '0');
    const groups = (base, label) => Array.from({ length: 14 }, (_, i) => ({ category_id: String(base + i + 1), category_name: `${label} ${pad(i + 1)}`, parent_id: 0 }));
    const live = groups(1100, 'Live Group');
    const vod = groups(1200, 'Film Group');
    const shows = groups(1300, 'Show Group');
    const liveStreamsLarge = [];
    const vodStreamsLarge = [];
    const seriesLarge = [];
    live.forEach((cat, c) => {
        for (let i = 1; i <= 25; i++) {
            const id = 110000 + c * 100 + i;
            liveStreamsLarge.push({ ...liveStreams[0], num: liveStreamsLarge.length + 1, name: `${cat.category_name} Channel ${pad(i)}`, stream_id: id, epg_channel_id: `big${id}`, category_id: cat.category_id });
        }
    });
    vod.forEach((cat, c) => {
        for (let i = 1; i <= 25; i++) {
            const id = 120000 + c * 100 + i;
            vodStreamsLarge.push({ ...vodStreams[0], num: id, name: `${cat.category_name} Movie ${pad(i)}`, stream_id: id, category_id: cat.category_id, added: String(1700000000 + id) });
        }
    });
    // A movie whose stream never answers (NEVER_STARTS_ID): the TV's 15-second playback error.
    vodStreamsLarge.push({ ...vodStreams[0], num: NEVER_STARTS_ID, name: 'Film Group 01 Never Starts', stream_id: NEVER_STARTS_ID, category_id: vod[0].category_id, added: '1700000000' });
    shows.forEach((cat, c) => {
        for (let i = 1; i <= 12; i++) {
            const id = 130000 + c * 100 + i;
            seriesLarge.push({ ...series[0], num: id, name: `${cat.category_name} Show ${pad(i)}`, series_id: id, category_id: cat.category_id, last_modified: String(1700000000 + id) });
        }
    });
    return { liveCategories: live, vodCategories: vod, seriesCategories: shows, liveStreams: liveStreamsLarge, vodStreams: vodStreamsLarge, series: seriesLarge, seasons: 3, episodesPerSeason: 12 };
}
const catalogs = {
    user: { liveCategories, vodCategories, seriesCategories, liveStreams, vodStreams, series, seasons: 2, episodesPerSeason: 4 },
    many: largeCatalog(),
};
// `slow`: the large catalog with details that answer late, like a provider seen from a TV box.
catalogs.slow = { ...catalogs.many, detailDelayMs: 2500 };
// `hls`: the large catalog whose live channels really play (mock-live-hls.mjs).
catalogs.hls = catalogs.many;
const liveHls = createLiveHls(join(__dirname, '../../apps/web-e2e/src/fixtures/dash/clear-video.mp4'));

function seriesInfo(seriesId, catalog = catalogs.user) {
    const show = catalog.series.find((s) => String(s.series_id) === String(seriesId)) ?? catalog.series[0];
    const seasonNumbers = Array.from({ length: catalog.seasons }, (_, i) => i + 1);
    const episodes = {};
    for (const season of seasonNumbers) {
        episodes[String(season)] = Array.from({ length: catalog.episodesPerSeason }, (_, i) => ({
            id: String(show.series_id * 100 + season * 10 + i + 1),
            episode_num: i + 1,
            title: `S${season}E${i + 1}`,
            container_extension: 'mp4',
            info: { duration: '00:45:00', plot: 'An episode.' },
            season,
            added: '1700000000',
            direct_source: '',
        }));
    }
    return {
        seasons: seasonNumbers.map((n) => ({ season_number: n, name: `Season ${n}`, cover: '', air_date: '2020-01-01', episode_count: catalog.episodesPerSeason, overview: '' })),
        info: { ...show },
        episodes,
    };
}

function accountInfo(username, password) {
    const now = Math.floor(Date.now() / 1000);
    return {
        user_info: {
            username,
            password,
            message: '',
            auth: 1,
            status: 'Active',
            exp_date: String(now + 86400 * 365),
            is_trial: '0',
            active_cons: '1',
            created_at: String(now - 86400 * 365),
            max_connections: '2',
            allowed_output_formats: ['m3u8', 'ts'],
        },
        server_info: {
            url: `127.0.0.1`,
            port: String(PORT),
            https_port: '',
            server_protocol: 'http',
            rtmp_port: '',
            timezone: 'UTC',
            timestamp_now: now,
            time_now: new Date().toISOString().replace('T', ' ').slice(0, 19),
        },
    };
}

function sampleM3u() {
    const lines = ['#EXTM3U x-tvg-url="http://127.0.0.1/guide.xml"'];
    // A source the browser can really play (clip.webm): the fullscreen test needs one.
    lines.push('#EXTINF:-1 group-title="Special",Playable clip');
    lines.push(`${BASE}/movie/user/pass/clip.webm`);
    for (const cat of liveCategories) {
        for (let i = 1; i <= 60; i++) {
            lines.push(`#EXTINF:-1 tvg-id="m3u-${cat.category_id}-${i}" tvg-name="${cat.category_name} ${i}" tvg-logo="" group-title="${cat.category_name}",${cat.category_name} ${i}`);
            lines.push(`${BASE}/live/user/pass/${cat.category_id}${i}.ts`);
        }
    }
    lines.push('#EXTINF:-1 group-title="Special" radio="true",Radio One');
    lines.push(`${BASE}/radio/one`);
    lines.push('#EXTINF:-1 group-title="Special",Piped with headers');
    lines.push(`${BASE}/live/user/pass/piped.ts|User-Agent=CustomUA&Referer=http://ref.example`);
    lines.push('#KODIPROP:inputstream.adaptive.license_type=clearkey');
    lines.push('#KODIPROP:inputstream.adaptive.license_key=00112233445566778899aabbccddeeff:ffeeddccbbaa99887766554433221100');
    lines.push('#EXTINF:-1 group-title="Special",ClearKey DASH');
    lines.push(`${BASE}/dash/enc.mpd`);
    return lines.join('\n') + '\n';
}

createServer((req, res) => {
    const url = new URL(req.url, BASE);
    const q = url.searchParams;
    if (url.pathname === '/player_api.php') {
        const username = q.get('username') || '';
        const password = q.get('password') || '';
        // `user` serves the small catalog the suites rely on; `many` the large one (tests/tv-zones.mjs).
        const catalog = password === 'pass' && Object.hasOwn(catalogs, username) ? catalogs[username] : undefined;
        if (!catalog) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ user_info: { auth: 0, status: 'Disabled' } }));
        }
        const action = q.get('action') || '';
        const inCategory = (list) => (q.get('category_id') ? list.filter((s) => s.category_id === q.get('category_id')) : list);
        let body;
        switch (action) {
            case '':
            case 'get_account_info':
                body = accountInfo(username, password);
                break;
            case 'get_live_categories':
                body = catalog.liveCategories;
                break;
            case 'get_vod_categories':
                body = catalog.vodCategories;
                break;
            case 'get_series_categories':
                body = catalog.seriesCategories;
                break;
            case 'get_live_streams':
                body = inCategory(catalog.liveStreams);
                break;
            case 'get_vod_streams':
                body = inCategory(catalog.vodStreams);
                break;
            case 'get_series':
                body = inCategory(catalog.series);
                break;
            case 'get_series_info':
                body = seriesInfo(q.get('series_id'), catalog);
                break;
            case 'get_vod_info': {
                const id = q.get('vod_id');
                const movie = catalog.vodStreams.find((v) => String(v.stream_id) === String(id)) ?? catalog.vodStreams[0];
                body = { info: { movie_image: '', plot: 'A movie.', duration: '01:30:00', rating: '7.5' }, movie_data: { ...movie, container_extension: 'mp4' } };
                break;
            }
            case 'get_short_epg':
            case 'get_simple_data_table':
                body = { epg_listings: [] };
                break;
            default:
                body = [];
        }
        const send = () => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(body));
        };
        if (catalog.detailDelayMs && /^get_(vod|series)_info$/.test(action)) return setTimeout(send, catalog.detailDelayMs);
        return send();
    }
    if (url.pathname === '/sample.m3u') {
        res.writeHead(200, { 'Content-Type': 'audio/x-mpegurl' });
        return res.end(sampleM3u());
    }
    if (url.pathname === '/__open-streams') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        return res.end(JSON.stringify({
            live: openLiveStreams.size, opened: openedLiveStreams, channels: openedChannels, cutLeft: cutLive.times, cutAnswered: cutLive.answered, requests: [...openLiveStreams].map((r) => r.__tvRequest),
        }));
    }
    // A provider that drops its live connections (they break, as a cut line does), then answers
    // the next `times` live requests with `then` (403: a single-connection provider still freeing
    // the old one; 404: the channel is gone). tests/tv-live-reconnect.mjs.
    if (url.pathname === '/__cut-live') {
        // `then=503,503,503,403`: those answers in order (`times` is then their number).
        cutLive.statuses = (url.searchParams.get('then') || '0').split(',').map(Number);
        cutLive.times = cutLive.statuses.length > 1 ? cutLive.statuses.length : Number(url.searchParams.get('times') || 0);
        cutLive.answered = [];
        for (const open of [...openLiveStreams]) open.destroy();
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        return res.end(JSON.stringify({ cut: true }));
    }
    if (/^\/(live|movie|series|radio|dash)\//.test(url.pathname)) {
        // Never answer: a stream that does not start (held open until the client gives up).
        if (url.pathname.includes(`/${NEVER_STARTS_ID}.`)) return;
        // Large-catalog live channels behave like a provider's: the connection stays open and
        // keeps sending until the client closes it (counted in /__open-streams).
        if (/^\/live\/(many|slow|hls)\//.test(url.pathname) && cutLive.times > 0) {
            cutLive.times -= 1;
            const status = cutLive.statuses.length > 1 ? cutLive.statuses.shift() : cutLive.statuses[0];
            // What the cut answered: the kind of request only (playlist, segment, init, TS).
            cutLive.answered.push(url.pathname.replace(/^.*\//, '').replace(/^\d+/, 'n') + ' ' + status);
            res.writeHead(status, { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
            return res.end();
        }
        if (url.pathname.startsWith('/live/hls/pass/')) {
            // Short requests (playlist, segments): each one counts while it is open.
            openedLiveStreams += 1;
            res.__tvRequest = { path: '/live/hls/…', since: new Date().toISOString().slice(11, 23) };
            openLiveStreams.add(res);
            res.on('close', () => openLiveStreams.delete(res));
            if (liveHls(url.pathname.slice('/live/hls/pass/'.length), res)) return;
            openLiveStreams.delete(res);
            res.writeHead(404);
            return res.end();
        }
        if (/^\/live\/(many|slow)\//.test(url.pathname) && existsSync(VIDEO)) {
            openedLiveStreams += 1;
            // The channels opened, in order (the stream id only): tests/tv-live-zapping.mjs.
            openedChannels.push(url.pathname.replace(/^.*\//, '').replace(/\.\w+$/, ''));
            if (openedChannels.length > 5000) openedChannels.shift();
            const data = readFileSync(VIDEO);
            // CORS like a provider the web players can read: without it the browser rejects the
            // response but may keep the socket, which would look like a connection left open.
            res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
            res.__tvRequest = {
                path: url.pathname.replace(/^\/live\/[^/]+\/[^/]+\//, '/live/…/'),
                dest: req.headers['sec-fetch-dest'] || '',
                mode: req.headers['sec-fetch-mode'] || '',
                range: req.headers.range || '',
                since: new Date().toISOString().slice(11, 23),
            };
            openLiveStreams.add(res);
            const timer = setInterval(() => res.write(data.subarray(0, 4096)), 500);
            res.write(data);
            res.on('close', () => {
                clearInterval(timer);
                openLiveStreams.delete(res);
            });
            return;
        }
        if (existsSync(VIDEO)) {
            const data = readFileSync(VIDEO);
            res.writeHead(200, { 'Content-Type': 'video/webm', 'Content-Length': data.length, 'Accept-Ranges': 'none' });
            return res.end(data);
        }
        res.writeHead(404);
        return res.end();
    }
    res.writeHead(404);
    res.end();
}).listen(PORT, '127.0.0.1', () => console.log(`mock provider: ${BASE}  (Xtream user/pass, M3U at /sample.m3u)`));
