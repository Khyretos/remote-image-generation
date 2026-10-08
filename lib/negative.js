const { cleanNegative } = (function () {
  function cleanNegative(text) {
    if (typeof text !== 'string') return '';
    let cleaned = text.replace(/^[\s,]+|[\s,]+$/g, '');
    if (!cleaned) return '';
    if (cleaned.length > 500) throw new Error('Keep the negative prompt under 500 characters.');
    const words = cleaned.toLowerCase().split(/[^\p{L}\p{N}]+/u);
    for (const word of words) {
      if (word === 'adult' || word === 'adults' || word === 'mature') {
        throw new Error('Adult and mature stay in every picture; take them out of the negative prompt.');
      }
    }
    return cleaned;
  }
  return { cleanNegative };
})();

module.exports = { cleanNegative };
