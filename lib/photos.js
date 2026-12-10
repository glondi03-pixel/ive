/* ------------------------------------------------------------------
   Page photos Ive changes in the admin page (tab "Photos").

   In public/, every photo that can be changed carries data-img="key",
   e.g. <img src="images/lid-lean.jpg" data-img="home.hero.1">. The
   photo in the HTML is the original; the Dutch and English page share
   the same key, so a change shows in both languages. Only the photos
   Ive changed are stored, in KV under the key "photos":

     { photos: { "home.hero.1": "media/k3x9a2b7c1d4.jpg", … }, updatedAt, updatedBy }

   A value is one of the site's own photos (a file in public/images)
   or one Ive uploaded (see functions/api/admin/media.js).

   The admin page reads the originals by loading a page with ?original,
   which skips the saved photos (as it does for the texts).
------------------------------------------------------------------ */

import { MEDIA_NAME } from './events.js';

export const PHOTOS_KEY = 'photos';

// the site's own photos (files in public/images) Ive can pick
export const SITE_IMAGES = [
    'piano-open.jpg', 'playing.jpg', 'reflection.jpg', 'portrait-piano.jpg', 'profile-piano.jpg',
    'lid-lean.jpg', 'mirror.jpg', 'backstage.jpg', 'portrait-wall.jpg',
    'teacher-piano.jpg', 'playing-stage.jpg', 'lean-strings.jpg', 'headshot.jpg',
    'studio-piano.jpg', 'studio-room.jpg'
];

const KEY = /^[a-z0-9][a-z0-9.-]{0,59}$/;
const MAX_KEYS = 100;

export async function readPhotos(env, fresh = false) {
    if (!env.EVENTS) return null;
    const stored = await env.EVENTS.get(PHOTOS_KEY, fresh ? { type: 'json' } : { type: 'json', cacheTtl: 60 });
    return stored && stored.photos && typeof stored.photos === 'object' ? stored : null;
}

/* Returns a clean copy, or throws an Error with a readable message. */
export function cleanPhotos(d) {
    if (!d || typeof d !== 'object' || !d.photos || typeof d.photos !== 'object' || Array.isArray(d.photos)) {
        throw new Error('Expected a list of photos');
    }
    const keys = Object.keys(d.photos);
    if (keys.length > MAX_KEYS) throw new Error('Too many photos');
    const out = {};
    for (const k of keys) {
        const v = d.photos[k];
        if (!KEY.test(k)) throw new Error(`Unknown photo spot "${k}"`);
        if (typeof v !== 'string' || !(SITE_IMAGES.includes(v) || MEDIA_NAME.test(v))) {
            throw new Error(`The photo for "${k}" is not one of the site photos or uploads`);
        }
        out[k] = v;
    }
    return out;
}

export function photoUrl(v) {
    return MEDIA_NAME.test(v) ? '/' + v : '/images/' + v;
}

/* Adds the rule that puts Ive's chosen photos into a page. */
export function photoHandlers(rewriter, map) {
    return rewriter.on('img[data-img]', {
        element(el) {
            const v = map[el.getAttribute('data-img')];
            if (v && (SITE_IMAGES.includes(v) || MEDIA_NAME.test(v))) el.setAttribute('src', photoUrl(v));
        }
    });
}
