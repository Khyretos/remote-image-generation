// public/js/lightbox.js: STU-UX1 lightbox for library pictures (replaces main.js's STU-R2 one): arrows and
// Left/Right step through the visible pictures, the zoom button and +/- zoom, Esc or a click outside closes.
(function () {
  'use strict';

  let currentLink = null;
  let keydownListener = null;

  function links() {
    return Array.from(
      document.querySelectorAll('#jobs-list .job-card:not([hidden]) .job-images .job-image-link')
    ).filter((link) => link.offsetParent !== null);
  }

  function openLightbox(startLink) {
    if (!startLink) return;

    const box = document.createElement('div');
    box.className = 'lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Picture');

    const innerHTML = `
      <figure class="lightbox-fig">
        <div class="lightbox-stage"><img alt="Full-size picture"></div>
        <figcaption>
          <p class="lightbox-prompt"></p>
          <p class="muted lightbox-meta"></p>
          <div class="job-actions"></div>
        </figcaption>
      </figure>
    `;
    box.innerHTML = innerHTML;

    const stageImg = box.querySelector('.lightbox-stage img');
    if (!stageImg) return;
    const promptEl = box.querySelector('.lightbox-prompt');
    if (!promptEl) return;
    const metaEl = box.querySelector('.lightbox-meta');
    if (!metaEl) return;
    const actionsDiv = box.querySelector('.job-actions');
    if (!actionsDiv) return;

    const prevBtn = createButton('lightbox-prev lightbox-nav', 'Previous picture', '<path d="M15 5l-7 7 7 7"/>');
    const nextBtn = createButton('lightbox-next lightbox-nav', 'Next picture', '<path d="M9 5l7 7-7 7"/>');
    const zoomBtn = createButton('lightbox-zoom', 'Zoom', '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5M11 8v6M8 11h6"/>');
    zoomBtn.setAttribute('aria-pressed', 'false');
    const closeBtn = createButton('lightbox-close', 'Close', ICON.cancel);

    box.appendChild(prevBtn);
    box.appendChild(nextBtn);
    box.appendChild(zoomBtn);
    box.appendChild(closeBtn);

    function step(d) {
      if (!currentLink) return;
      const all = links();
      if (all.length < 2) return;
      const i = all.indexOf(currentLink);
      if (i >= 0) {
        show(all[(i + d + all.length) % all.length]);
      }
    }

    function zoom(z) {
      box.classList.toggle('zoomed', z);
      zoomBtn.setAttribute('aria-pressed', String(z));
    }

    function closeBox() {
      if (keydownListener) {
        document.removeEventListener('keydown', keydownListener, true);
        keydownListener = null;
      }
      box.remove();
      currentLink = null;
      startLink.focus();
    }

    function show(link) {
      currentLink = link;
      zoom(false);
      const card = link.closest('.job-card');
      if (!card) return;
      const href = link.getAttribute('href');
      
      stageImg.src = href;
      const promptText = card.querySelector('.job-prompt');
      promptEl.textContent = promptText ? promptText.title : '';
      const badge = card.querySelector('.kind-badge');
      const seed = card.dataset.seed || '';
      const badgeText = badge ? badge.textContent : '';
      metaEl.textContent = badgeText + ' · seed ' + seed;

      const id = link.dataset.id;
      const file = link.dataset.file;
      const sub = link.dataset.sub;
      const attrs = `data-id="${escapeHtml(id || '')}" data-file="${escapeHtml(file || '')}" data-sub="${escapeHtml(sub || '')}"`;

      const refineBtn = iconBtn('refine', 'Refine', attrs, 'accent');
      const animateBtn = iconBtn('animate', 'Animate', attrs);
      const downloadLink = document.createElement('a');
      downloadLink.href = href + '&download=1';
      downloadLink.className = 'act-btn';
      downloadLink.download = '';
      downloadLink.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON.download}</svg><span>Download</span>`;
      const openLink = document.createElement('a');
      openLink.href = href;
      openLink.className = 'act-btn';
      openLink.target = '_blank';
      openLink.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/></svg><span>Open</span>';

      actionsDiv.innerHTML = (id ? refineBtn + animateBtn : '') + downloadLink.outerHTML + openLink.outerHTML;
    }

    prevBtn.addEventListener('click', (e) => { e.preventDefault(); step(-1); });
    nextBtn.addEventListener('click', (e) => { e.preventDefault(); step(1); });
    zoomBtn.addEventListener('click', (e) => { e.preventDefault(); zoom(!box.classList.contains('zoomed')); });
    closeBtn.addEventListener('click', (e) => { e.preventDefault(); closeBox(); });
    
    box.addEventListener('click', (e) => {
      if (e.target === box) { closeBox(); return; }
      const act = e.target.closest('[data-act]');
      if (act) {
        e.preventDefault();
        closeBox();
      }
    });

    keydownListener = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeBox();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        step(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        step(-1);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        zoom(true);
      } else if (e.key === '-') {
        e.preventDefault();
        zoom(false);
      }
    };

    show(startLink);
    document.addEventListener('keydown', keydownListener, true);
    document.body.appendChild(box);
    closeBtn.focus();
  }

  function createButton(cls, label, paths) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = cls;
    btn.setAttribute('aria-label', label);
    btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
    return btn;
  }

  document.addEventListener('click', (e) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey) return;
    const link = e.target.closest('.job-image-link');
    if (link) {
      e.preventDefault();
      openLightbox(link);
    }
  });
})();
