// public/js/library-ui.js: STU-UX1 library behaviour on top of main.js: skeletons while thumbnails load,
// the details drawer (click or Enter on a card) and the empty state's example.
(() => {
    'use strict';

    const drawer = document.getElementById('details-drawer');
    const main = document.querySelector('main.container');
    const list = document.getElementById('jobs-list');
    let openId = null;

    function openDrawer(id) {
        const job = jobsById.get(id);
        if (!job) return;
        openId = id;

        const head = document.createElement('div');
        head.className = 'drawer-head';
        head.innerHTML = `
            <h2>Details</h2>
            <button type="button" class="drawer-close round-btn" aria-label="Close details">
                <svg viewBox="0 0 24 24" aria-hidden="true">${ICON.cancel}</svg>
            </button>
        `;

        const img = job.kind === 'image' ? job.images?.[0] : null;
        const imgEl = document.createElement('img');
        imgEl.className = 'drawer-image';
        imgEl.alt = jobLabel(job);
        if (img) imgEl.src = imageUrl(job, img);

        const promptEl = document.createElement('p');
        promptEl.className = 'drawer-prompt';

        const metaEl = document.createElement('p');
        metaEl.className = 'drawer-meta';

        const actionsDiv = document.createElement('div');
        actionsDiv.className = 'drawer-actions';

        const redoBtn = document.createElement('button');
        redoBtn.type = 'button';
        redoBtn.className = 'act-btn accent';
        redoBtn.dataset.act = 'redo';
        redoBtn.dataset.id = id;
        redoBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 3-6.2M4 4v4h4"/></svg><span>Redo</span>';

        const downloadLink = document.createElement('a');
        downloadLink.className = 'act-btn drawer-download';
        if (job.images?.length) downloadLink.href = imageUrl(job, job.images[0], '&download=1');
        downloadLink.download = '';
        downloadLink.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON.download}</svg><span>Download</span>`;

        const kompanionLink = document.createElement('a');
        kompanionLink.className = 'act-btn drawer-kompanion';
        kompanionLink.href = window.kompanionLink || '#';
        kompanionLink.target = '_blank';
        kompanionLink.rel = 'noopener';
        kompanionLink.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/></svg>' + ((job.imported || job.kompanionId) ? '<span>In Kompanion</span>' : '<span>Send to Kompanion</span>');

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'act-btn danger';
        deleteBtn.dataset.act = 'delete';
        deleteBtn.dataset.id = id;
        deleteBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg><span>Delete</span>';

        actionsDiv.appendChild(redoBtn);
        if (job.images && job.images.length > 0) actionsDiv.appendChild(downloadLink);
        if (window.kompanionLink) actionsDiv.appendChild(kompanionLink);
        actionsDiv.appendChild(deleteBtn);

        drawer.innerHTML = '';
        drawer.appendChild(head);
        if (img) drawer.appendChild(imgEl);
        drawer.appendChild(promptEl);
        drawer.appendChild(metaEl);
        drawer.appendChild(actionsDiv);

        promptEl.textContent = job.prompt || '';

        const parts = [jobLabel(job), job.model, job.seed ? 'seed ' + job.seed : '', getRelativeTime(job.created)].filter(Boolean);
        metaEl.textContent = parts.join(' · ');

        drawer.hidden = false;
        main.classList.add('has-drawer');
    }

    function closeDrawer() {
        if (openId === null) return;
        const card = list.querySelector(`.job-card[data-prompt-id="${CSS.escape(openId)}"]`);
        openId = null;
        drawer.innerHTML = '';
        drawer.hidden = true;
        main.classList.remove('has-drawer');
        if (card) card.focus();
    }

    function handleListClick(e) {
        if (e.target.closest('a') || e.target.closest('button') || e.target.closest('input') || e.target.closest('select') || e.target.closest('textarea') || e.target.closest('audio') || e.target.closest('video') || e.target.closest('label') || e.target.closest('summary') || e.target.closest('.job-image-link') || e.target.closest('.wave-player')) {
            return;
        }
        const card = e.target.closest('.job-card');
        if (card) openDrawer(card.dataset.promptId);
    }

    function handleListKeydown(e) {
        if (e.key === 'Enter' && e.target.classList.contains('job-card')) {
            e.preventDefault();
            openDrawer(e.target.dataset.promptId);
        }
    }

    function handleDrawerClick(e) {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (e.target.closest('.drawer-close')) {
            closeDrawer();
        } else if (act === 'redo') {
            const id = openId;
            closeDrawer();
            redo(id);
        } else if (act === 'delete') {
            setTimeout(closeDrawer, 0);
        }
    }

    function handleDocKeydown(e) {
        if (e.key === 'Escape' && openId !== null && !document.querySelector('.lightbox')) {
            closeDrawer();
        }
    }

    function redo(id) {
        const job = jobsById.get(id);
        if (!job) return;

        if (job.kind === 'music') {
            switchTab('music');
            document.getElementById('music-style').value = job.prompt || '';
            const inputEvent = new Event('input', { bubbles: true });
            document.getElementById('music-style').dispatchEvent(inputEvent);
            document.getElementById('generate-btn-music').focus();
        } else if (job.kind === 'sfx') {
            switchTab('sfx');
            document.getElementById('sfx-desc').value = job.prompt || '';
            const inputEvent = new Event('input', { bubbles: true });
            document.getElementById('sfx-desc').dispatchEvent(inputEvent);
            document.getElementById('generate-btn-sfx').focus();
        } else if (job.kind === 'video') {
            switchTab('video');
            document.getElementById('video-prompt').value = job.prompt || '';
            const inputEvent = new Event('input', { bubbles: true });
            document.getElementById('video-prompt').dispatchEvent(inputEvent);
            document.getElementById('generate-btn-video').focus();
        } else {
            switchTab('image');
            const presetBtn = document.querySelector(`.preset-btn[data-preset="${CSS.escape(job.preset || '')}"]`);
            if (presetBtn) presetBtn.click();
            document.getElementById('prompt-input').value = job.prompt || '';
            const inputEvent = new Event('input', { bubbles: true });
            document.getElementById('prompt-input').dispatchEvent(inputEvent);
            document.getElementById('generate-btn').focus();
        }
    }

    window.redoJob = redo;

    function handleTryExampleClick(e) {
        if (e.target.closest('.try-example')) {
            switchTab('image');
            const examplePrompt = "A friendly robot character with big eyes and a warm smile, wearing a blue vest and holding a flower";
            document.getElementById('prompt-input').value = examplePrompt;
            const inputEvent = new Event('input', { bubbles: true });
            document.getElementById('prompt-input').dispatchEvent(inputEvent);
            document.getElementById('prompt-input').focus();
        }
    }

    // Skeletons: loading state
    document.addEventListener('load', function loadHandler(e) {
        if (e.target.tagName === 'IMG') {
            const thumb = e.target.closest('.job-thumb');
            if (thumb) thumb.classList.remove('is-loading');
        }
    }, true);

    document.addEventListener('error', function errorHandler(e) {
        if (e.target.tagName === 'IMG') {
            const thumb = e.target.closest('.job-thumb');
            if (thumb) thumb.classList.remove('is-loading');
        }
    }, true);

    // Pictures already loaded (from the cache) when their card is drawn
    const observer = new MutationObserver(() => {
        for (const img of list.querySelectorAll('.job-thumb.is-loading img')) {
            if (img.complete && img.naturalWidth > 0) img.closest('.job-thumb').classList.remove('is-loading');
        }
    });
    observer.observe(list, { childList: true, subtree: true });

    // Drawer event listeners
    drawer.addEventListener('click', handleDrawerClick);

    // List event listeners
    list.addEventListener('click', handleListClick);
    list.addEventListener('keydown', handleListKeydown);

    // Document keydown listener
    document.addEventListener('keydown', handleDocKeydown);

    // Try example click handler
    document.addEventListener('click', handleTryExampleClick);
})();
