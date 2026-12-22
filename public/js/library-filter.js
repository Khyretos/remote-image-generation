// public/js/library-filter.js: the library's one filter: kind and state chips with counts, and the search box.
// Cards it hides get .search-miss; every "all shown" action (Clear failed, the selection) skips those.
(() => {
    'use strict';
    const bar = document.querySelector('.filter-chips');
    const search = document.getElementById('library-search');
    const list = document.getElementById('jobs-list');
    const none = document.getElementById('library-none');
    const KINDS = { image: ['image', 'model'], video: ['video'], audio: ['music', 'sfx'] };
    const STATES = { making: ['queued', 'running'], failed: ['error'] };
    let kind = 'all', state = '';

    const inKind = (card, k) => k === 'all' || KINDS[k].includes(card.dataset.kind);
    const inState = (card, s) => !s || STATES[s].includes(card.dataset.status);
    const text = (card) => `${card.querySelector('.job-prompt')?.getAttribute('title') || ''} ${card.querySelector('.kind-badge')?.textContent || ''}`.toLowerCase();

    function apply() {
        const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
        const all = [...list.querySelectorAll('.job-card')].filter(c => !c.hidden);
        const found = new Set(all.filter(c => { const t = text(c); return words.every(w => t.includes(w)); }));
        const count = (k, s) => all.filter(c => found.has(c) && inKind(c, k) && inState(c, s)).length;
        if (state && !all.some(c => inState(c, state))) state = '';   // the last failed one was cleared: show the rest again
        bar.querySelectorAll('[data-filter]').forEach(b => {
            const on = b.dataset.filter === kind;
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', String(on));
            b.querySelector('b').textContent = count(b.dataset.filter, state);
        });
        bar.querySelectorAll('[data-state]').forEach(b => {
            const on = b.dataset.state === state;
            b.hidden = !all.some(c => inState(c, b.dataset.state));
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', String(on));
            b.querySelector('b').textContent = count(kind, b.dataset.state);
        });
        let shown = 0;
        list.querySelectorAll('.job-card').forEach(c => {
            const miss = !(found.has(c) && inKind(c, kind) && inState(c, state));
            c.classList.toggle('search-miss', miss);
            if (!miss) shown++;
        });
        none.hidden = shown > 0 || !all.length;
        if (typeof renderLibraryTools === 'function') renderLibraryTools();
    }

    bar.addEventListener('click', (e) => {
        const b = e.target.closest('.chip');
        if (!b) return;
        if (b.dataset.filter) kind = b.dataset.filter;
        else state = state === b.dataset.state ? '' : b.dataset.state;
        apply();
    });
    none.querySelector('button').addEventListener('click', () => { kind = 'all'; state = ''; search.value = ''; apply(); });
    search.addEventListener('input', apply);
    search.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        search.value = '';
        apply();
    });
    // New cards, and cards whose state changed or that wait for Undo
    new MutationObserver(apply).observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-status', 'hidden'] });
    apply();
})();
