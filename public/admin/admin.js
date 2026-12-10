/* IVE — website editor: concerts, page texts, page photos, fees, contact details and legal texts.
   Each part is loaded from its own API, edited in the browser and saved
   with the one "Save & publish" button (only the parts that changed). */

(function () {

    var ONLINE = /^https?:$/.test(location.protocol);
    var IMAGES = [
        'piano-open.jpg', 'playing.jpg', 'reflection.jpg', 'portrait-piano.jpg', 'profile-piano.jpg',
        'lid-lean.jpg', 'mirror.jpg', 'backstage.jpg', 'portrait-wall.jpg',
        'teacher-piano.jpg', 'playing-stage.jpg', 'lean-strings.jpg', 'headshot.jpg',
        'studio-piano.jpg', 'studio-room.jpg'
    ];
    var TEXT_FIELDS = ['date', 'city', 'title', 'venue', 'time', 'doors', 'description', 'price', 'access', 'status',
        'title_en', 'venue_en', 'description_en', 'price_en', 'access_en', 'status_en'];
    var CONTACT_FIELDS = ['email', 'phone', 'address', 'kvk', 'btw'];
    var CONTACT_REQUIRED = ['email', 'address', 'kvk'];   // required by Dutch law on a business site
    // in this order they fill two lines per fee: names, length, price / notes, English price
    var FEE_FIELDS = [
        ['name', 'Name (Dutch)', 80, 'Wekelijkse les', true], ['name_en', 'Name (English)', 80, 'Weekly lesson'],
        ['length', 'Length', 40, '45 min'], ['price', 'Price', 40, '€ 48'],
        ['note', 'Note (Dutch)', 200, 'Beginners, kinderen, herintreders.'], ['note_en', 'Note (English)', 200, 'Beginners, children, returning players.'],
        ['price_en', 'Price in English', 40, 'only if different']
    ];

    var events = [];
    var site = null;        // { contact: {…}, fees: [ … ] }
    var current = null;     // the event being edited
    var dirty = { events: false, site: false, legal: false, texts: false, photos: false };
    var loaded = { events: false, site: false, legal: false, texts: false, photos: false };
    var saving = false;

    var $ = function (id) { return document.getElementById(id); };
    var form = $('editor');
    var contactForm = $('contact-form');
    var state = $('state');
    var saveBtn = $('save');

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function today() {
        return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date());
    }

    function setState(msg, cls) {
        state.textContent = msg;
        state.className = cls || '';
    }

    function markDirty(part) {
        dirty[part] = true;
        saveBtn.disabled = false;
        setState('Unsaved changes', 'dirty');
        updateDots();
    }

    function updateDots() {
        $('tab-events').querySelector('.dot').hidden = !dirty.events;
        $('tab-fees').querySelector('.dot').hidden = !dirty.site;
        $('tab-contact').querySelector('.dot').hidden = !dirty.site;
        $('tab-legal').querySelector('.dot').hidden = !dirty.legal;
        $('tab-texts').querySelector('.dot').hidden = !dirty.texts;
        $('tab-photos').querySelector('.dot').hidden = !dirty.photos;
    }

    function banner(msg) {
        var b = $('banner');
        b.textContent = msg;
        b.hidden = !msg;
    }

    /* --- tabs ----------------------------------------------------------- */

    var TABS = ['events', 'texts', 'photos', 'fees', 'contact', 'legal'];

    function showTab(name) {
        TABS.forEach(function (t) {
            $('tab-' + t).setAttribute('aria-selected', t === name ? 'true' : 'false');
            $('panel-' + t).hidden = t !== name;
        });
        try { sessionStorage.setItem('adm-tab', name); } catch (e) { /* private mode */ }
        // text boxes can only measure their height once their tab is visible
        if (name === 'legal' && legal) document.querySelectorAll('#panel-legal textarea').forEach(grow);
        if (name === 'texts') document.querySelectorAll('#panel-texts textarea').forEach(grow);
    }

    TABS.forEach(function (t) {
        $('tab-' + t).addEventListener('click', function () { showTab(t); });
    });

    var savedTab = null;
    try { savedTab = sessionStorage.getItem('adm-tab'); } catch (e) { /* private mode */ }
    if (location.hash && TABS.indexOf(location.hash.slice(1)) !== -1) savedTab = location.hash.slice(1);
    showTab(TABS.indexOf(savedTab) !== -1 ? savedTab : 'events');

    /* --- concerts: list -------------------------------------------------- */

    function sorted() {
        return events.slice().sort(function (a, b) {
            return ((a.date || '') + (a.time || '')).localeCompare((b.date || '') + (b.time || ''));
        });
    }

    function item(e, past) {
        var d = e.date ? e.date.split('-').reverse().join('.') : 'no date';
        return '<li><button type="button" class="adm-item' + (past ? ' past' : '') + '" data-i="' + events.indexOf(e) + '"' +
            (e === current ? ' aria-current="true"' : '') + '>' +
            '<span class="d">' + esc(d) + '</span>' +
            '<span class="t">' + esc((e.title || 'Untitled').replace(/\*/g, '')) + '<small>' + esc([e.venue, e.city].filter(Boolean).join(', ')) + '</small></span>' +
            '</button></li>';
    }

    function renderList() {
        var t = today();
        var all = sorted();
        var up = all.filter(function (e) { return !e.date || e.date >= t; });
        var past = all.filter(function (e) { return e.date && e.date < t; }).reverse();
        $('lists').innerHTML =
            '<div class="adm-group"><p class="label">Upcoming (' + up.length + ')</p>' +
                (up.length ? '<ul>' + up.map(function (e) { return item(e, false); }).join('') + '</ul>' : '<p class="adm-none">No upcoming concerts.</p>') +
            '</div>' +
            '<div class="adm-group"><p class="label">Past (' + past.length + ')</p>' +
                (past.length ? '<ul>' + past.map(function (e) { return item(e, true); }).join('') + '</ul>' : '<p class="adm-none">None yet.</p>') +
            '</div>';
    }

    $('lists').addEventListener('click', function (ev) {
        var b = ev.target.closest('.adm-item');
        if (b) select(events[+b.dataset.i]);
    });

    /* --- concerts: editor ------------------------------------------------ */

    function select(e) {
        current = e;
        $('empty').hidden = !!e;
        form.hidden = !e;
        renderList();
        if (!e) return;

        TEXT_FIELDS.forEach(function (k) { form.elements[k].value = e[k] || ''; });
        form.elements.durationMin.value = e.durationMin || '';
        form.elements.linkLabel.value = e.link ? e.link.label || '' : '';
        form.elements.linkLabel_en.value = e.link ? e.link.label_en || '' : '';
        form.elements.linkUrl.value = e.link ? e.link.url || '' : '';
        form.querySelector('.adm-en').open = TEXT_FIELDS.some(function (k) { return /_en$/.test(k) && e[k]; });
        form.querySelectorAll('.invalid').forEach(function (el) { el.classList.remove('invalid'); });
        $('ed-kind').textContent = e.date && e.date < today() ? 'Past concert' : 'Upcoming concert';
        renderProgramme();
        renderPhotos();
        $('upload-state').textContent = '';
        if (window.matchMedia('(min-width: 861px)').matches) form.elements.date.focus({ preventScroll: true });
        else form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    form.addEventListener('input', function (ev) {
        if (!current) return;
        var el = ev.target, k = el.name;
        if (TEXT_FIELDS.indexOf(k) !== -1) {
            if (el.value) current[k] = el.value; else delete current[k];
        } else if (k === 'durationMin') {
            if (el.value) current.durationMin = Number(el.value); else delete current.durationMin;
        } else if (k === 'linkLabel' || k === 'linkLabel_en' || k === 'linkUrl') {
            var label = form.elements.linkLabel.value.trim(), labelEn = form.elements.linkLabel_en.value.trim(), url = form.elements.linkUrl.value.trim();
            if (label || url) {
                current.link = { label: label, url: url };
                if (labelEn) current.link.label_en = labelEn;
            } else delete current.link;
        } else if (k === 'image') {
            if (el.value) current.image = el.value; else delete current.image;
        } else if (el.dataset.p) {
            var row = current.programme[+el.dataset.row];
            row[el.dataset.p] = el.value;
        }
        el.classList.remove('invalid');
        markDirty('events');
        if (k === 'date' || k === 'title' || k === 'venue' || k === 'city') renderList();
    });

    /* programme rows */
    function renderProgramme() {
        var rows = current.programme || [];
        $('prog').innerHTML = rows.map(function (p, i) {
            return '<div class="row">' +
                '<label><span>Composer</span><input type="text" maxlength="120" data-p="composer" data-row="' + i + '" value="' + esc(p.composer) + '"></label>' +
                '<label><span>Work</span><input type="text" maxlength="200" data-p="work" data-row="' + i + '" value="' + esc(p.work) + '"></label>' +
                '<label><span>Length</span><input type="text" maxlength="20" data-p="duration" data-row="' + i + '" value="' + esc(p.duration) + '" placeholder="20′"></label>' +
                '<button type="button" class="adm-x" data-del="' + i + '" aria-label="Remove this piece">&times;</button>' +
            '</div>';
        }).join('');
    }

    $('prog-add').addEventListener('click', function () {
        current.programme = current.programme || [];
        current.programme.push({ composer: '', work: '', duration: '' });
        renderProgramme();
        markDirty('events');
        var inputs = $('prog').querySelectorAll('input[data-p="composer"]');
        inputs[inputs.length - 1].focus();
    });

    $('prog').addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-del]');
        if (!b) return;
        current.programme.splice(+b.dataset.del, 1);
        if (!current.programme.length) delete current.programme;
        renderProgramme();
        markDirty('events');
    });

    /* photo picker: the site's own photos, plus the ones Ive uploaded */
    var uploaded = [];      // ['media/abc123.jpg', …], newest first

    function photoSrc(f) { return /^media\//.test(f) ? '/' + f : '/images/' + f; }

    function renderPhotos() {
        var mine = uploaded.slice();
        if (current.image && /^media\//.test(current.image) && mine.indexOf(current.image) === -1) mine.unshift(current.image);
        var tile = function (f, removable) {
            return '<label><input type="radio" name="image" value="' + esc(f) + '"' + ((current.image || '') === f ? ' checked' : '') + '>' +
                '<span>' + (f ? '<img src="' + esc(photoSrc(f)) + '" alt="" loading="lazy">' : 'Automatic') + '</span>' +
                (removable ? '<button type="button" class="adm-photo-x" data-remove-photo="' + esc(f) + '" aria-label="Delete this uploaded photo">&times;</button>' : '') +
                '</label>';
        };
        $('photos').innerHTML =
            '<button type="button" class="adm-upload" id="upload-btn"' + (ONLINE ? '' : ' disabled') + '><b>+</b>Upload a photo</button>' +
            mine.map(function (f) { return tile(f, true); }).join('') +
            tile('', false) +
            IMAGES.map(function (f) { return tile(f, false); }).join('');
    }

    $('photos').addEventListener('click', function (ev) {
        if (ev.target.closest('#upload-btn')) { $('upload').click(); return; }
        var x = ev.target.closest('[data-remove-photo]');
        if (!x) return;
        ev.preventDefault();
        var name = x.dataset.removePhoto;
        var users = events.filter(function (e) { return e.image === name && e !== current; });
        if (users.length) {
            alert('This photo is still used by "' + (users[0].title || 'another concert').replace(/\*/g, '') + '". Pick another photo there first.');
            return;
        }
        var spot = photos && Object.keys(photos).filter(function (k) { return photos[k] === name; })[0];
        if (spot) {
            alert('This photo is still used on the website (' + photoLabel(spot) + '). Pick another photo there first, in the Photos tab.');
            return;
        }
        if (!confirm('Delete this photo for good?')) return;
        fetch('/api/admin/media?name=' + encodeURIComponent(name), { method: 'DELETE' })
            .then(answer('/api/admin/media'))
            .then(function (res) { if (!res.ok) throw new Error(res.j.error || 'Deleting failed.'); })
            .then(function () {
                uploaded = uploaded.filter(function (f) { return f !== name; });
                if (current.image === name) { delete current.image; markDirty('events'); }
                renderPhotos();
            })
            .catch(function (err) { $('upload-state').textContent = err.message; });
    });

    // shrink in the browser (max 2000 px, JPEG) so uploads are quick and pages stay light
    function shrink(file) {
        return createImageBitmap(file).then(function (bmp) {
            var scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
            var c = document.createElement('canvas');
            c.width = Math.round(bmp.width * scale);
            c.height = Math.round(bmp.height * scale);
            c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
            return new Promise(function (resolve, reject) {
                c.toBlob(function (b) { b ? resolve(b) : reject(new Error()); }, 'image/jpeg', 0.85);
            });
        });
    }

    $('upload').addEventListener('change', function () {
        var file = this.files[0];
        this.value = '';
        if (!file || !current) return;
        var target = current;
        var note = $('upload-state');
        note.textContent = 'Uploading ' + file.name + '…';
        shrink(file)
            .catch(function () { throw new Error('This photo can\'t be read here. Save it as a JPG and try again.'); })
            .then(function (blob) {
                return fetch('/api/admin/media', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
            })
            .then(answer('/api/admin/media'))
            .then(function (res) { if (!res.ok) throw new Error(res.j.error || 'Uploading failed.'); return res.j; })
            .then(function (j) {
                uploaded.unshift(j.name);
                target.image = j.name;
                markDirty('events');
                note.textContent = 'Photo uploaded. Press Save & publish to use it on the website.';
                if (current === target) renderPhotos();
            })
            .catch(function (err) { note.textContent = err.message || 'Uploading failed. Check your connection and try again.'; });
    });

    /* new / delete */
    $('new').addEventListener('click', function () {
        var e = { date: '', title: '', city: 'Maastricht' };
        events.push(e);
        select(e);
        markDirty('events');
    });

    $('delete').addEventListener('click', function () {
        if (!current) return;
        var name = (current.title || 'this concert').replace(/\*/g, '');
        if (!confirm('Delete "' + name + '"? It disappears from the website after you save.')) return;
        events.splice(events.indexOf(current), 1);
        select(null);
        markDirty('events');
    });

    /* --- fees ------------------------------------------------------------ */

    function renderFees() {
        var n = site.fees.length;
        $('fee-list').innerHTML = n ? site.fees.map(function (f, i) {
            return '<div class="adm-fee" data-fee="' + i + '">' +
                '<div class="adm-head full">' +
                    '<p class="label"><span class="n">' + String(i + 1).padStart(2, '0') + '</span>' + esc(f.name || 'New row') + '</p>' +
                    '<span class="adm-tools">' +
                        '<button type="button" class="adm-mini" data-move="-1"' + (i === 0 ? ' disabled' : '') + ' aria-label="Move up">&uarr;</button>' +
                        '<button type="button" class="adm-mini" data-move="1"' + (i === n - 1 ? ' disabled' : '') + ' aria-label="Move down">&darr;</button>' +
                        '<button type="button" class="adm-delete" data-remove>Remove</button>' +
                    '</span>' +
                '</div>' +
                FEE_FIELDS.map(function (d) {
                    return '<label><span>' + d[1] + (d[4] ? ' <span class="req">*</span>' : '') + '</span>' +
                        '<input type="text" data-f="' + d[0] + '" maxlength="' + d[2] + '" placeholder="' + esc(d[3]) + '" value="' + esc(f[d[0]]) + '"' + (d[4] ? ' required' : '') + '></label>';
                }).join('') +
            '</div>';
        }).join('') : '<p class="adm-none">No rows — the fees table on the site will be empty.</p>';
    }

    $('fee-list').addEventListener('input', function (ev) {
        var el = ev.target, card = el.closest('[data-fee]');
        if (!card || !el.dataset.f) return;
        var f = site.fees[+card.dataset.fee];
        if (el.value) f[el.dataset.f] = el.value; else delete f[el.dataset.f];
        if (el.dataset.f === 'name') card.querySelector('.adm-head .label').lastChild.textContent = el.value || 'New row';
        el.classList.remove('invalid');
        markDirty('site');
    });

    $('fee-list').addEventListener('click', function (ev) {
        var card = ev.target.closest('[data-fee]');
        if (!card) return;
        var i = +card.dataset.fee;
        var move = ev.target.closest('[data-move]');
        if (move) {
            var j = i + +move.dataset.move;
            var row = site.fees.splice(i, 1)[0];
            site.fees.splice(j, 0, row);
            renderFees();
            $('fee-list').querySelector('[data-fee="' + j + '"] [data-move="' + move.dataset.move + '"]:not([disabled])')?.focus();
            markDirty('site');
        } else if (ev.target.closest('[data-remove]')) {
            if (!confirm('Remove "' + (site.fees[i].name || 'this row') + '" from the fees table?')) return;
            site.fees.splice(i, 1);
            renderFees();
            markDirty('site');
        }
    });

    $('fee-add').addEventListener('click', function () {
        if (!site) return;
        site.fees.push({ name: '', price: '' });
        renderFees();
        markDirty('site');
        var inputs = $('fee-list').querySelectorAll('input[data-f="name"]');
        inputs[inputs.length - 1].focus();
    });

    /* --- contact details ------------------------------------------------- */

    function renderContact() {
        CONTACT_FIELDS.forEach(function (k) { contactForm.elements[k].value = site.contact[k] || ''; });
    }

    contactForm.addEventListener('input', function (ev) {
        var el = ev.target;
        if (CONTACT_FIELDS.indexOf(el.name) === -1) return;
        site.contact[el.name] = el.value;
        el.classList.remove('invalid');
        markDirty('site');
    });

    contactForm.addEventListener('submit', function (ev) { ev.preventDefault(); });

    /* --- legal texts ----------------------------------------------------- */

    var legal = null;       // { terms: { nl: {…}, en: {…} }, privacy: …, cookies: … }
    var lpage = 'terms', llang = 'nl';
    var legalForm = $('legal-form');
    var datesTouched = {};  // pages where Ive typed the date himself: don't overwrite it

    function ldoc() { return legal[lpage][llang]; }

    function thisMonth(lang) {
        return new Date().toLocaleDateString(lang === 'en' ? 'en-GB' : 'nl-NL', { month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' });
    }

    function grow(t) { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; }

    function renderLegal() {
        if (!legal) return;
        var d = ldoc();
        ['intro', 'updated', 'validFrom'].forEach(function (k) { legalForm.elements[k].value = d[k] || ''; });
        $('legal-view').href = (llang === 'en' ? '/en/' : '/') + lpage;
        document.querySelectorAll('#legal-tip [data-tip]').forEach(function (t) { t.hidden = t.dataset.tip !== lpage; });
        document.querySelectorAll('#legal-pages button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.page === lpage); });
        document.querySelectorAll('#legal-langs button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.lang === llang); });
        var n = d.sections.length;
        $('legal-sections').innerHTML = d.sections.map(function (sec, i) {
            return '<div class="adm-sec" data-sec="' + i + '">' +
                '<div class="adm-head">' +
                    '<p class="label"><span class="n">' + String(i + 1).padStart(2, '0') + '</span>' + esc(sec.title || 'New section') + '</p>' +
                    '<span class="adm-tools">' +
                        '<button type="button" class="adm-mini" data-move="-1"' + (i === 0 ? ' disabled' : '') + ' aria-label="Move up">&uarr;</button>' +
                        '<button type="button" class="adm-mini" data-move="1"' + (i === n - 1 ? ' disabled' : '') + ' aria-label="Move down">&darr;</button>' +
                        '<button type="button" class="adm-delete" data-remove>Remove</button>' +
                    '</span>' +
                '</div>' +
                '<label><span>Heading <span class="req">*</span></span><input type="text" data-l="title" maxlength="150" required value="' + esc(sec.title) + '"></label>' +
                '<label><span>Short name in the contents list</span><input type="text" data-l="short" maxlength="60" placeholder="same as the heading" value="' + esc(sec.short) + '"></label>' +
                '<label class="full"><span>Text</span><textarea data-l="body" maxlength="20000">' + esc(sec.body) + '</textarea></label>' +
            '</div>';
        }).join('');
        $('legal-sections').querySelectorAll('textarea').forEach(grow);
        legalForm.querySelectorAll('textarea').forEach(grow);
    }

    function legalChanged(datesToo) {
        var key = lpage + '|' + llang;
        if (!datesToo && !datesTouched[key]) {
            ldoc().updated = thisMonth(llang);
            legalForm.elements.updated.value = ldoc().updated;
        }
        markDirty('legal');
    }

    document.getElementById('legal-pages').addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-page]');
        if (b) { lpage = b.dataset.page; renderLegal(); }
    });
    document.getElementById('legal-langs').addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-lang]');
        if (b) { llang = b.dataset.lang; renderLegal(); }
    });

    legalForm.addEventListener('input', function (ev) {
        if (!legal) return;
        var el = ev.target;
        ldoc()[el.name] = el.value;
        if (el.tagName === 'TEXTAREA') grow(el);
        if (el.name === 'updated' || el.name === 'validFrom') datesTouched[lpage + '|' + llang] = true;
        legalChanged(el.name === 'updated' || el.name === 'validFrom');
    });
    legalForm.addEventListener('submit', function (ev) { ev.preventDefault(); });

    $('legal-sections').addEventListener('input', function (ev) {
        var el = ev.target, card = el.closest('[data-sec]');
        if (!card || !el.dataset.l) return;
        var sec = ldoc().sections[+card.dataset.sec];
        if (el.value) sec[el.dataset.l] = el.value; else delete sec[el.dataset.l];
        if (el.dataset.l === 'title') card.querySelector('.adm-head .label').lastChild.textContent = el.value || 'New section';
        if (el.tagName === 'TEXTAREA') grow(el);
        el.classList.remove('invalid');
        legalChanged(false);
    });

    $('legal-sections').addEventListener('click', function (ev) {
        var card = ev.target.closest('[data-sec]');
        if (!card) return;
        var list = ldoc().sections, i = +card.dataset.sec;
        var move = ev.target.closest('[data-move]');
        if (move) {
            var j = i + +move.dataset.move;
            list.splice(j, 0, list.splice(i, 1)[0]);
            renderLegal();
            legalChanged(false);
            var target = $('legal-sections').querySelector('[data-sec="' + j + '"]');
            if (target) target.scrollIntoView({ block: 'nearest' });
        } else if (ev.target.closest('[data-remove]')) {
            if (!confirm('Remove the section "' + (list[i].title || 'new section') + '"?')) return;
            list.splice(i, 1);
            renderLegal();
            legalChanged(false);
        }
    });

    $('legal-add').addEventListener('click', function () {
        if (!legal) return;
        ldoc().sections.push({ title: '', body: '' });
        renderLegal();
        legalChanged(false);
        var inputs = $('legal-sections').querySelectorAll('input[data-l="title"]');
        inputs[inputs.length - 1].focus();
    });

    function legalProblem() {
        var pages = ['terms', 'privacy', 'cookies'], langs = ['nl', 'en'];
        for (var p = 0; p < pages.length; p++) {
            for (var l = 0; l < langs.length; l++) {
                var secs = legal[pages[p]][langs[l]].sections;
                for (var i = 0; i < secs.length; i++) {
                    if (!(secs[i].title || '').trim()) {
                        lpage = pages[p]; llang = langs[l];
                        showTab('legal');
                        renderLegal();
                        var input = $('legal-sections').querySelector('[data-sec="' + i + '"] input[data-l="title"]');
                        input.classList.add('invalid');
                        input.focus();
                        return 'Every section needs a heading.';
                    }
                }
            }
        }
        return null;
    }

    /* --- page texts -------------------------------------------------------
       The editable texts carry data-t="key" in the website's pages. Their
       originals are read from the pages themselves (?original skips what
       Ive saved); only the texts he changed are stored (lib/texts.js).
    ------------------------------------------------------------------------ */

    var texts = null;        // { nl: { key: text }, en: { … } } — only the changed ones
    var originals = null;    // { nl: { key: text }, en: { … } }
    var textKeys = [];       // every key, in page order
    var tpage = 'home', tlang = 'nl';

    var TEXT_PAGES = { home: '', teach: 'teaching', events: 'events', contact: 'contact' };

    var TEXT_SECTIONS = {
        'home.hero': 'Top of the page', 'home.facts': 'Facts row under the photos', 'home.about': 'The teacher — your bio',
        'home.trial': 'Trial lesson & prices box', 'home.concerts': 'Concerts box',
        'home.contact': '“The first lesson is free” block',
        'teach.head': 'Top of the page', 'teach.teacher': '01 · About the teacher', 'teach.studio': '02 · The lesson location',
        'teach.lesson': '03 · How a lesson goes', 'teach.develop': '04 · How you develop', 'teach.fees': '05 · Lessons & fees',
        'events.head': 'Top of the page', 'events.empty': 'When no concerts are planned', 'events.booking': 'Bookings block',
        'contact.head': 'Top of the page', 'contact.helps': 'What helps me answer', 'contact.faq': 'Questions & answers',
        'footer.about': 'Footer, on every page'
    };

    var TEXT_LABELS = {
        eyebrow: 'Small line above the title', title: 'Title', text: 'Text', button: 'Button', link: 'Link',
        label: 'Small heading', caption: 'Small heading', quote: 'Quote', value: 'Value', when: 'When',
        list: 'List — one item per line', note: 'Note under it', q: 'Question', a: 'Answer', about: 'Text', empty: 'Text',
        more: 'Link to the Lessons page'
    };

    function sectionOf(key) {
        var p = key.split('.');
        return TEXT_SECTIONS[p[0] + '.' + p[1]] ? p[0] + '.' + p[1] : key;
    }

    function labelOf(key) {
        var p = key.split('.');
        var last = TEXT_LABELS[p[p.length - 1]] || p[p.length - 1];
        var num = p.length > 3 && /^\d+$/.test(p[2]) ? p[2] + ' — ' : '';
        if (key === 'teach.teacher.text' || key === 'home.about.text' || key === 'teach.studio.text') last = 'Text — an empty line starts a new paragraph';
        return num + last;
    }

    // page HTML → the small text format (the reverse of lib/texts.js)
    function toPlain(node) {
        var out = '';
        node.childNodes.forEach(function (n) {
            if (n.nodeType === 3) out += n.nodeValue.replace(/\s+/g, ' ');
            else if (n.nodeType === 1) {
                if (n.tagName === 'BR') out += '\n';
                else if (n.tagName === 'EM' || n.tagName === 'I' || n.classList.contains('accent-word')) out += '*' + toPlain(n) + '*';
                else if (n.tagName === 'A') out += '[' + toPlain(n) + '](' + n.getAttribute('href') + ')';
                else out += toPlain(n);
            }
        });
        return out;
    }

    function tidy(s) { return s.split('\n').map(function (l) { return l.trim(); }).join('\n').trim(); }

    function readOriginal(el) {
        var kind = el.getAttribute('data-k');
        if (kind === 'paras' || kind === 'list') {
            return [].map.call(el.querySelectorAll(kind === 'paras' ? 'p' : 'li'), function (c) { return tidy(toPlain(c)); })
                .join(kind === 'paras' ? '\n\n' : '\n');
        }
        return tidy(toPlain(el));
    }

    function loadOriginals() {
        var jobs = [];
        originals = { nl: {}, en: {} };
        textKeys = [];
        photoOriginals = {};
        photoKeys = [];
        ['nl', 'en'].forEach(function (lang) {
            Object.keys(TEXT_PAGES).forEach(function (page) {
                var url = (lang === 'en' ? '/en/' : '/') + TEXT_PAGES[page] + '?original=1';
                jobs.push(fetch(url, { cache: 'no-store' })
                    .then(function (r) { if (!r.ok) throw new Error(); return r.text(); })
                    .then(function (html) { return { lang: lang, page: page, doc: new DOMParser().parseFromString(html, 'text/html') }; }));
            });
        });
        return Promise.all(jobs).then(function (pages) {
            pages.forEach(function (pg) {
                pg.doc.querySelectorAll('[data-t]').forEach(function (el) {
                    var k = el.getAttribute('data-t');
                    if (k in originals[pg.lang]) return;          // the footer is on every page
                    originals[pg.lang][k] = readOriginal(el);
                    if (pg.lang === 'nl' && textKeys.indexOf(k) === -1) textKeys.push(k);
                });
                if (pg.lang !== 'nl') return;
                pg.doc.querySelectorAll('img[data-img]').forEach(function (el) {
                    var k = el.getAttribute('data-img');
                    if (k in photoOriginals) return;
                    photoOriginals[k] = {
                        file: (el.getAttribute('src') || '').replace(/^(\.\.\/|\/)*images\//, ''),
                        alt: el.getAttribute('alt') || '',
                        bw: el.classList.contains('bw')
                    };
                    photoKeys.push(k);
                });
            });
        });
    }

    function renderTexts() {
        document.querySelectorAll('#text-pages button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.page === tpage); });
        document.querySelectorAll('#text-langs button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.lang === tlang); });
        $('text-view').href = (tlang === 'en' ? '/en/' : '/') + (TEXT_PAGES[tpage] || '');
        if (!texts || !originals) return;

        var keys = textKeys.filter(function (k) { return k.split('.')[0] === tpage; });
        var groups = [];
        keys.forEach(function (k) {
            var sec = sectionOf(k);
            if (!groups.length || groups[groups.length - 1].sec !== sec) groups.push({ sec: sec, keys: [] });
            groups[groups.length - 1].keys.push(k);
        });

        var mine = texts[tlang];
        $('text-fields').innerHTML = groups.map(function (g) {
            return '<div class="adm-sec">' +
                '<div class="adm-head"><p class="label">' + esc(TEXT_SECTIONS[g.sec] || g.sec) + '</p></div>' +
                g.keys.map(function (k) {
                    var changed = k in mine;
                    var value = changed ? mine[k] : (originals[tlang][k] || '');
                    var long = value.length > 70 || value.indexOf('\n') !== -1;
                    return '<label class="' + (long ? 'full' : '') + (changed ? ' changed' : '') + '">' +
                        '<span>' + esc(labelOf(k)) + (changed ? '<button type="button" class="adm-undo" data-undo="' + esc(k) + '">Undo</button>' : '') + '</span>' +
                        '<textarea data-tk="' + esc(k) + '" maxlength="6000" rows="1">' + esc(value) + '</textarea></label>';
                }).join('') +
            '</div>';
        }).join('') || '<p class="adm-none">No editable texts on this page.</p>';
        $('text-fields').querySelectorAll('textarea').forEach(grow);
    }

    $('text-pages').addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-page]');
        if (b) { tpage = b.dataset.page; renderTexts(); }
    });
    $('text-langs').addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-lang]');
        if (b) { tlang = b.dataset.lang; renderTexts(); }
    });

    $('text-fields').addEventListener('input', function (ev) {
        var el = ev.target, k = el.dataset.tk;
        if (!k || !texts) return;
        grow(el);
        var orig = originals[tlang][k] || '';
        var wasChanged = k in texts[tlang];
        // same as the original, or empty: nothing to store
        if (!el.value.trim() || tidy(el.value) === orig) delete texts[tlang][k];
        else texts[tlang][k] = el.value;
        var label = el.closest('label');
        var isChanged = k in texts[tlang];
        label.classList.toggle('changed', isChanged);
        if (isChanged !== wasChanged) {
            var span = label.firstChild;
            var undo = span.querySelector('.adm-undo');
            if (isChanged && !undo) span.insertAdjacentHTML('beforeend', '<button type="button" class="adm-undo" data-undo="' + esc(k) + '">Undo</button>');
            if (!isChanged && undo) undo.remove();
        }
        markDirty('texts');
    });

    $('text-fields').addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-undo]');
        if (!b) return;
        ev.preventDefault();
        delete texts[tlang][b.dataset.undo];
        renderTexts();
        markDirty('texts');
    });

    /* --- page photos ------------------------------------------------------
       The photos that can be changed carry data-img="key" in the website's
       pages. Their originals are read from the pages (?original); only the
       photos Ive changed are stored (lib/photos.js).
    ------------------------------------------------------------------------ */

    var photos = null;           // { key: 'file.jpg' | 'media/…' } — only the changed ones
    var photoOriginals = null;   // { key: { file, alt, bw } }
    var photoKeys = [];          // every key, in page order
    var ppage = 'home';
    var openSlot = null;         // the card whose picker is open
    var uploadSlot = null;       // the card an upload is for

    var PHOTO_PAGES = { home: '', teach: 'teaching', events: 'events', contact: 'contact' };

    var PHOTO_LABELS = {
        'home.hero.1': 'Top of the page — large photo', 'home.hero.2': 'Top of the page — small tilted photo',
        'home.about': 'The teacher — portrait', 'home.trial': 'Trial lesson & prices box',
        'home.concerts.1': 'Concerts — large photo', 'home.concerts.2': 'Concerts — small photo',
        'teach.strip.1': 'Row of photos under the title — left (wide)', 'teach.strip.2': 'Row of photos under the title — middle',
        'teach.strip.3': 'Row of photos under the title — right', 'teach.teacher': '01 · About the teacher',
        'teach.studio.1': '02 · The lesson location — the piano', 'teach.studio.2': '02 · The lesson location — the studio',
        'teach.fees': '05 · Lessons & fees',
        'events.booking': 'Bookings block', 'contact.photo': 'Portrait next to the form'
    };

    function photoLabel(k) { return PHOTO_LABELS[k] || k; }

    function slotValue(k) { return photos && k in photos ? photos[k] : photoOriginals[k].file; }

    function slotCard(k) {
        var o = photoOriginals[k];
        var v = slotValue(k);
        var changed = k in photos;
        var placeholder = /^placeholder\./.test(v);
        var open = openSlot === k;
        var mine = uploaded.slice();
        if (/^media\//.test(v) && mine.indexOf(v) === -1) mine.unshift(v);
        var tile = function (f) {
            return '<label><input type="radio" name="slot-' + esc(k) + '" value="' + esc(f) + '"' + (v === f ? ' checked' : '') + '>' +
                '<span><img src="' + esc(photoSrc(f)) + '" alt="" loading="lazy"></span></label>';
        };
        return '<div class="adm-slot" data-slot="' + esc(k) + '">' +
            '<div class="adm-head"><p class="label">' + esc(photoLabel(k)) + '</p>' +
                (changed ? '<button type="button" class="adm-undo" data-slot-undo>Undo</button>' : '') + '</div>' +
            '<div class="adm-slot-now' + (o.bw ? ' bw' : '') + '"><img src="' + esc(photoSrc(v)) + '" alt=""></div>' +
            '<div class="adm-slot-info">' +
                (changed ? '<span class="adm-tag-changed">Changed</span>' : '') +
                (placeholder ? '<span>No photo yet — this black frame is a placeholder.</span>' : '') +
                (o.bw ? '<span>Shown in black &amp; white on the website.</span>' : '') +
                '<button type="button" class="adm-add" data-slot-pick aria-expanded="' + open + '">' + (open ? 'Close' : 'Change photo') + '</button>' +
            '</div>' +
            (open ? '<div class="adm-photos">' +
                '<button type="button" class="adm-upload" data-slot-upload><b>+</b>Upload a photo</button>' +
                mine.map(tile).join('') +
                IMAGES.map(tile).join('') +
            '</div>' +
            '<p class="adm-hint adm-upload-state" aria-live="polite"></p>' : '') +
        '</div>';
    }

    function renderPhotoSlots() {
        document.querySelectorAll('#photo-pages button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.page === ppage); });
        $('photo-view').href = '/' + (PHOTO_PAGES[ppage] || '');
        if (!photos || !photoOriginals) return;
        var keys = photoKeys.filter(function (k) { return k.split('.')[0] === ppage; });
        $('photo-slots').innerHTML = keys.map(slotCard).join('') || '<p class="adm-none">No photos to change on this page.</p>';
    }

    function rerenderSlot(k) {
        var card = $('photo-slots').querySelector('[data-slot="' + k + '"]');
        if (card) card.outerHTML = slotCard(k);
    }

    function setSlot(k, value) {
        if (value === photoOriginals[k].file) delete photos[k]; else photos[k] = value;
        markDirty('photos');
    }

    $('photo-pages').addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-page]');
        if (b) { ppage = b.dataset.page; openSlot = null; renderPhotoSlots(); }
    });

    $('photo-slots').addEventListener('click', function (ev) {
        var card = ev.target.closest('[data-slot]');
        if (!card) return;
        var k = card.dataset.slot;
        if (ev.target.closest('[data-slot-pick]')) {
            var was = openSlot;
            openSlot = openSlot === k ? null : k;
            if (was && was !== k) rerenderSlot(was);
            rerenderSlot(k);
        } else if (ev.target.closest('[data-slot-undo]')) {
            delete photos[k];
            markDirty('photos');
            rerenderSlot(k);
        } else if (ev.target.closest('[data-slot-upload]')) {
            if (!ONLINE) return;
            uploadSlot = k;
            $('slot-upload').click();
        }
    });

    $('photo-slots').addEventListener('change', function (ev) {
        var card = ev.target.closest('[data-slot]');
        if (!card || ev.target.type !== 'radio') return;
        setSlot(card.dataset.slot, ev.target.value);
        rerenderSlot(card.dataset.slot);
    });

    $('slot-upload').addEventListener('change', function () {
        var file = this.files[0];
        this.value = '';
        var k = uploadSlot;
        if (!file || !k) return;
        var note = function (msg) {
            var el = $('photo-slots').querySelector('[data-slot="' + k + '"] .adm-upload-state');
            if (el) el.textContent = msg;
        };
        note('Uploading ' + file.name + '…');
        shrink(file)
            .catch(function () { throw new Error('This photo can\'t be read here. Save it as a JPG and try again.'); })
            .then(function (blob) {
                return fetch('/api/admin/media', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
            })
            .then(answer('/api/admin/media'))
            .then(function (res) { if (!res.ok) throw new Error(res.j.error || 'Uploading failed.'); return res.j; })
            .then(function (j) {
                uploaded.unshift(j.name);
                setSlot(k, j.name);
                rerenderSlot(k);
                note('Photo uploaded. Press Save & publish to use it on the website.');
            })
            .catch(function (err) { note(err.message || 'Uploading failed. Check your connection and try again.'); });
    });

    /* --- save ------------------------------------------------------------ */

    function eventProblem() {
        for (var i = 0; i < events.length; i++) {
            var e = events[i];
            var missing = ['date', 'title'].filter(function (k) { return !(e[k] || '').trim(); });
            if (missing.length) return { e: e, fields: missing };
        }
        return null;
    }

    function siteProblem() {
        var bad = CONTACT_FIELDS.filter(function (k) {
            return !contactForm.elements[k].checkValidity() || (CONTACT_REQUIRED.indexOf(k) !== -1 && !(site.contact[k] || '').trim());
        });
        if (bad.length) {
            showTab('contact');
            bad.forEach(function (k) { contactForm.elements[k].classList.add('invalid'); });
            contactForm.elements[bad[0]].focus();
            return 'Email, address and KvK number can\'t be empty, and the email must be valid.';
        }
        var empty = $('fee-list').querySelectorAll('input[required]');
        for (var i = 0; i < empty.length; i++) {
            if (!empty[i].value.trim()) {
                showTab('fees');
                empty[i].classList.add('invalid');
                empty[i].focus();
                return 'Every fee needs at least a Dutch name.';
            }
        }
        return null;
    }

    // reads an API answer; a web page instead of data means the server doesn't know this address
    // (usually: the website files were updated but the Worker code in worker/ and functions/ was not)
    function answer(url) {
        return function (r) {
            return r.text().then(function (t) {
                var j = null;
                try { j = JSON.parse(t); } catch (e) { /* not JSON */ }
                if (!j) throw new Error(r.status === 404 || /^\s*</.test(t)
                    ? 'The server does not answer ' + url + ' yet — the Worker code (worker/, functions/, lib/) needs to be deployed too.'
                    : 'Unexpected answer from ' + url + ' (status ' + r.status + ').');
                return { ok: r.ok, j: j };
            });
        };
    }

    function send(url, body) {
        return fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
            .then(answer(url))
            .then(function (res) {
                if (!res.ok) throw new Error(res.j.error || 'Saving failed.');
                return res.j;
            });
    }

    function stamp(iso) {
        return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    }

    saveBtn.addEventListener('click', function () {
        if (saving) return;

        if (dirty.events) {
            var problem = eventProblem();
            if (problem) {
                showTab('events');
                select(problem.e);
                problem.fields.forEach(function (k) { form.elements[k].classList.add('invalid'); });
                form.elements[problem.fields[0]].focus();
                setState('Every concert needs at least a date and a title.', 'err');
                return;
            }
        }
        if (dirty.site) {
            var msg = siteProblem();
            if (msg) { setState(msg, 'err'); return; }
        }
        if (dirty.legal) {
            var lmsg = legalProblem();
            if (lmsg) { setState(lmsg, 'err'); return; }
        }
        if (!ONLINE) {
            setState('This is a local preview — saving only works on the live website.', 'err');
            return;
        }

        saving = true;
        saveBtn.disabled = true;
        setState('Saving…');
        var keep = current ? (current.date || '') + '|' + (current.title || '') : null;
        var jobs = [];

        if (dirty.events) {
            jobs.push(send('/api/admin/events', { events: events }).then(function (j) {
                events = j.events;
                dirty.events = false;
                var again = keep && events.filter(function (e) { return (e.date || '') + '|' + (e.title || '') === keep; })[0];
                select(again || null);
                return j.updatedAt;
            }));
        }
        if (dirty.site) {
            jobs.push(send('/api/admin/site', { contact: site.contact, fees: site.fees }).then(function (j) {
                site = { contact: j.contact, fees: j.fees };
                dirty.site = false;
                renderFees();
                renderContact();
                return j.updatedAt;
            }));
        }

        if (dirty.texts) {
            jobs.push(send('/api/admin/texts', texts).then(function (j) {
                texts = { nl: j.nl, en: j.en };
                dirty.texts = false;
                renderTexts();
                return j.updatedAt;
            }));
        }

        if (dirty.photos) {
            jobs.push(send('/api/admin/photos', { photos: photos }).then(function (j) {
                photos = j.photos;
                dirty.photos = false;
                renderPhotoSlots();
                return j.updatedAt;
            }));
        }

        if (dirty.legal) {
            jobs.push(send('/api/admin/legal', { docs: legal }).then(function (j) {
                legal = j.docs;
                dirty.legal = false;
                datesTouched = {};
                renderLegal();
                return j.updatedAt;
            }));
        }

        Promise.all(jobs)
            .then(function (times) {
                setState('Saved and published · ' + stamp(times[times.length - 1]) + ' — the website shows it within a minute.');
            })
            .catch(function (err) {
                saveBtn.disabled = false;
                setState(err.message || 'Saving failed. Check your connection and try again.', 'err');
            })
            .then(function () { saving = false; updateDots(); });
    });

    window.addEventListener('beforeunload', function (ev) {
        if (dirty.events || dirty.site || dirty.legal || dirty.texts || dirty.photos) { ev.preventDefault(); ev.returnValue = ''; }
    });

    /* --- load ------------------------------------------------------------ */

    function get(url) {
        return fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' })
            .then(answer(url))
            .then(function (res) {
                if (!res.ok) throw new Error(res.j.error || 'Could not load ' + url);
                return res.j;
            });
    }

    function seedEvents() {
        events = JSON.parse(JSON.stringify(window.IVE_EVENTS || []));
    }

    function ready() {
        if (!loaded.events || !loaded.site || !loaded.legal || !loaded.texts || !loaded.photos) return;
        setState(state.dataset.note || 'Ready');
    }

    if (!ONLINE) {
        banner('Local preview: you can look around here, but loading the fees and saving only work on the live website.');
        seedEvents();
        renderList();
        site = { contact: {}, fees: [] };
        renderFees();
        $('text-fields').innerHTML = '<p class="adm-none">The page texts can only be edited on the live website.</p>';
        $('photo-slots').innerHTML = '<p class="adm-none">The page photos can only be changed on the live website.</p>';
        setState('Preview mode');
        return;
    }

    get('/api/admin/events')
        .then(function (j) {
            if (j.events) {
                events = j.events;
                if (j.updatedAt) state.dataset.note = 'Last saved ' + new Date(j.updatedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
            } else {
                seedEvents();
                state.dataset.note = 'Showing the starter concerts — nothing has been saved yet.';
            }
            renderList();
            loaded.events = true;
            ready();
        })
        .catch(function (err) {
            banner(err.message);
            setState('Could not load the concerts', 'err');
        });

    get('/api/admin/media')
        .then(function (j) {
            uploaded = j.photos.map(function (p) { return p.name; });
            if (current) renderPhotos();
            if (openSlot) rerenderSlot(openSlot);
        })
        .catch(function () { /* the picker still offers the site's own photos */ });

    get('/api/admin/legal')
        .then(function (j) {
            legal = j.docs;
            renderLegal();
            loaded.legal = true;
            ready();
        })
        .catch(function (err) {
            banner(err.message);
            setState('Could not load the legal texts', 'err');
        });

    var pagesRead = loadOriginals();

    Promise.all([get('/api/admin/photos'), pagesRead])
        .then(function (r) {
            photos = r[0].photos || {};
            // a spot that no longer exists on the pages is dropped on the next save
            Object.keys(photos).forEach(function (k) { if (!(k in photoOriginals)) delete photos[k]; });
            renderPhotoSlots();
            loaded.photos = true;
            ready();
        })
        .catch(function (err) {
            $('photo-slots').innerHTML = '<p class="adm-none">The photos could not be loaded: ' +
                esc(err && err.message ? err.message : 'reload the page to try again.') + '</p>';
            loaded.photos = true;    // the other tabs keep working
            ready();
        });

    Promise.all([get('/api/admin/texts'), pagesRead])
        .then(function (r) {
            texts = { nl: r[0].nl || {}, en: r[0].en || {} };
            renderTexts();
            loaded.texts = true;
            ready();
        })
        .catch(function (err) {
            $('text-fields').innerHTML = '<p class="adm-none">The page texts could not be loaded: ' +
                esc(err && err.message ? err.message : 'reload the page to try again.') + '</p>';
            loaded.texts = true;     // the other tabs keep working
            ready();
        });

    get('/api/admin/site')
        .then(function (j) {
            site = { contact: j.contact, fees: j.fees };
            renderFees();
            renderContact();
            loaded.site = true;
            ready();
        })
        .catch(function (err) {
            banner(err.message);
            setState('Could not load the fees and contact details', 'err');
        });

})();
