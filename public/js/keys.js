(function () {
  'use strict';

  const searchInput = document.getElementById('library-search');
  const keymapDialog = document.getElementById('keymap');
  const keymapCloseBtn = keymapDialog.querySelector('.keymap-close');

  // --- Global Keybindings ---

  document.addEventListener('keydown', (e) => {
    // Ctrl+K or Cmd+K to focus search
    if ((e.key.toLowerCase() === 'k') && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
      return;
    }

    // '?' to open keymap
    const isInputFocused = document.activeElement.tagName === 'INPUT' || 
                           document.activeElement.tagName === 'TEXTAREA' || 
                           document.activeElement.tagName === 'SELECT';
    const isContentEditable = document.activeElement.isContentEditable;
    const hasOpenDialog = !!document.querySelector('dialog[open]');

    if (e.key === '?' && !isInputFocused && !isContentEditable && !hasOpenDialog) {
      e.preventDefault();
      keymapDialog.showModal();
    }
  });

  // --- Keymap Dialog Logic ---

  keymapCloseBtn.addEventListener('click', () => {
    keymapDialog.close();
  });

  keymapDialog.addEventListener('click', (e) => {
    if (e.target === keymapDialog) {
      keymapDialog.close();
    }
  });

})();
