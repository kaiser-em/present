/* Present — pont vers la coque Android (WebView). Sans effet dans un navigateur. */
(function () {
  const N = window.PresentNative;

  // Bouton retour matériel (MainActivity) : ferme d'abord la feuille ouverte.
  window.PresentBack = function () {
    try {
      if (window.UI && UI.isOpen && UI.isOpen()) { UI.closeAll(); return true; }
    } catch (e) { /* ignoré */ }
    return false;
  };

  if (!N || !N.saveFile) return;

  // Les exports de l'app sont des <a download> sur des URL blob: — la WebView ne les télécharge pas.
  // On récupère le contenu ici et on le passe à Android, qui ouvre le sélecteur de fichier.
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
    if (!a || !a.href) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    fetch(a.href)
      .then((r) => r.blob())
      .then((b) => {
        const fr = new FileReader();
        fr.onload = () => {
          const s = String(fr.result || '');
          N.saveFile(a.download || 'present.txt', b.type || 'application/octet-stream', s.slice(s.indexOf(',') + 1));
        };
        fr.readAsDataURL(b);
      })
      .catch(() => {
        if (window.UI) UI.toast('⚠ ' + (a.download || 'fichier'));
      });
  }, true);

  // Pas de service worker dans la coque : les fichiers sont déjà embarqués.
  window.PresentShell = true;
})();
