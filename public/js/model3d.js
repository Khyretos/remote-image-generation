// 3D-01: the download action of a finished 3D model card (the .glb from Kompanion's image-to-3d).
function modelActionsHtml(job) {
    if (!job.files || job.files.length === 0) return '';
    const file = job.files[0];
    const id = encodeURIComponent(job.promptId);
    const name = encodeURIComponent(file.name);
    return `<a class="act-btn" href="/api/audio-file?id=${id}&name=${name}&download=1" download title="Download the 3D model">
        <svg viewBox="0 0 24 24" aria-hidden="true">${ICON.download}</svg><span>GLB</span></a>`;
}
