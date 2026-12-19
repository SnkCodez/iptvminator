/**
 * A live HLS channel the test browser really plays (mock-provider.mjs, Xtream user `hls`): the
 * 4 s VP9 fragment of the web E2E's DASH fixture, served again and again as the segments of a
 * sliding live playlist, each one with its decode time moved on so the picture keeps going.
 * Royalty-free VP9 because Playwright's Chromium ships no H.264.
 *
 *   /live/hls/pass/<id>.m3u8        the live media playlist (the last three segments)
 *   /live/hls/pass/<id>/init.mp4    the initialization segment (ftyp + moov)
 *   /live/hls/pass/<id>/<n>.m4s     segment n
 */
import { readFileSync } from 'node:fs';

function topBoxes(data) {
    const boxes = [];
    let offset = 0;
    while (offset + 8 <= data.length) {
        const size = data.readUInt32BE(offset);
        if (size < 8) break;
        boxes.push({ type: data.toString('latin1', offset + 4, offset + 8), start: offset, end: offset + size });
        offset += size;
    }
    return boxes;
}

/** Offset of a box type's 4 letters inside `data` (the box starts 4 bytes before). */
function find(data, type) {
    const index = data.indexOf(Buffer.from(type, 'latin1'));
    if (index < 4) throw new Error(`mock-live-hls: no ${type} box`);
    return index;
}

export function createLiveHls(fixturePath) {
    const data = readFileSync(fixturePath);
    const boxes = topBoxes(data);
    const box = (type) => boxes.find((b) => b.type === type);
    const init = Buffer.concat([data.subarray(box('ftyp').start, box('ftyp').end), data.subarray(box('moov').start, box('moov').end)]);
    const fragment = data.subarray(box('moof').start, box('mdat').end);
    // The fragment's length: sidx's first subsegment duration, in sidx's timescale.
    const sidx = data.subarray(box('sidx').start, box('sidx').end);
    const sidxV1 = sidx[8] === 1;
    const sidxTimescale = sidx.readUInt32BE(16);
    const refs = 16 + 4 + (sidxV1 ? 16 : 8) + 4;
    const seconds = sidx.readUInt32BE(refs + 4) / sidxTimescale;
    // The track's timescale (mdhd) gives the decode time each segment starts at.
    const mdhd = find(init, 'mdhd');
    const timescale = init.readUInt32BE(mdhd + (init[mdhd + 4] === 1 ? 24 : 16));
    const tfdt = find(fragment, 'tfdt');
    const tfdtV1 = fragment[tfdt + 4] === 1;
    const startedAt = Date.now();

    function segment(n) {
        const copy = Buffer.from(fragment);
        const base = Math.round(n * seconds * timescale);
        if (tfdtV1) copy.writeBigUInt64BE(BigInt(base), tfdt + 8);
        else copy.writeUInt32BE(base >>> 0, tfdt + 8);
        return copy;
    }

    function playlist(id) {
        const newest = Math.max(2, Math.floor((Date.now() - startedAt) / 1000 / seconds));
        const lines = [
            '#EXTM3U', '#EXT-X-VERSION:7', `#EXT-X-TARGETDURATION:${Math.ceil(seconds)}`,
            `#EXT-X-MEDIA-SEQUENCE:${newest - 2}`, `#EXT-X-MAP:URI="${id}/init.mp4"`,
        ];
        for (let n = newest - 2; n <= newest; n++) lines.push(`#EXTINF:${seconds.toFixed(3)},`, `${id}/${n}.m4s`);
        return lines.join('\n') + '\n';
    }

    /** Serves `path` (after /live/hls/pass/) or returns false. */
    return function serve(path, res) {
        const headers = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
        let match = /^(\d+)\.m3u8$/.exec(path);
        if (match) {
            res.writeHead(200, { ...headers, 'Content-Type': 'application/vnd.apple.mpegurl' });
            return res.end(playlist(match[1])), true;
        }
        if (/^\d+\/init\.mp4$/.test(path)) {
            res.writeHead(200, { ...headers, 'Content-Type': 'video/mp4' });
            return res.end(init), true;
        }
        match = /^\d+\/(\d+)\.m4s$/.exec(path);
        if (match) {
            res.writeHead(200, { ...headers, 'Content-Type': 'video/iso.segment' });
            return res.end(segment(Number(match[1]))), true;
        }
        return false;
    };
}
