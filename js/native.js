/* Present — pont vers la coque Android (WebView). Sans effet dans un navigateur. */
(function () {
  const N = window.PresentNative;
  window.PresentShell = !!(N && (N.request || N.saveFileBegin));

  // Bouton retour matériel (MainActivity) : ferme d'abord la feuille ouverte.
  window.PresentBack = function () {
    try {
      if (window.UI && UI.isOpen && UI.isOpen()) { UI.closeAll(); return true; }
    } catch (e) { /* ignoré */ }
    return false;
  };

  if (!window.PresentShell) return;

  // Les exports de l'app sont des <a download> sur des URL blob: — la WebView ne les télécharge pas.
  // On récupère le contenu ici et on le passe à Android par morceaux (gros exports compris),
  // Android ouvre ensuite le sélecteur de fichier.
  const CHUNK = 48000;                       // octets par morceau (base64 ≈ 64 Ko par appel)
  const bytesToBase64 = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(s);
  };

  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
    if (!a || !a.href) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    fetch(a.href)
      .then((r) => r.blob())
      .then((b) => b.arrayBuffer())
      .then((buf) => {
        const bytes = new Uint8Array(buf);
        const name = a.download || 'present.txt';
        if (N.saveFileBegin) {
          N.saveFileBegin(name, b.type || 'application/octet-stream');
          for (let i = 0; i < bytes.length; i += CHUNK) N.saveFileChunk(bytesToBase64(bytes.subarray(i, i + CHUNK)));
          N.saveFileEnd();
          return;
        }
        const fr = new FileReader();                       // ancienne coque : un seul appel
        fr.onload = () => { const s = String(fr.result || ''); N.saveFile(name, b.type || 'application/octet-stream', s.slice(s.indexOf(',') + 1)); };
        fr.readAsDataURL(b);
      })
      .catch(() => {
        if (window.UI) UI.toast('⚠ ' + (a.download || 'fichier'));
      });
  }, true);
})();
