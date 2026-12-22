// SurfAI v4 : onglet « À l'eau », le monde à l'eau en direct sur la Côte basque.
// Les chiffres viennent de la table « affluence », remplie par le compteur (hors de l'app).
// Ils ne servent qu'à cet écran : ils n'entrent jamais dans la note des prévisions.
(function () {
  'use strict';
  var A = window.SurfV4, $ = A.$, esc = A.esc, fr = A.fr, ICON = A.ICON, ic = A.ic;

  var PERIME = 45 * 60;          // au-delà, une mesure n'est plus du direct
  var CACHE = 'surfai_eau_v1';
  var HEURES = []; for (var i = 7; i <= 20; i++) HEURES.push(i);
  var NOIR = 'Personne', TITRES = { top: 'Peu de monde', good: 'Du monde', mid: 'Chargé', full: 'Saturé' };

  var brut = null, recu = 0, etat = 'charge', tri = 'calme', ouvert = null, premier = true, fiche = null, choix = null, timer = null, visible = false;

  // ───────── lecture ─────────
  function lire() {
    var sb = A.client();
    if (!sb) return Promise.reject(new Error('client'));
    var attente = new Promise(function (_, non) { setTimeout(function () { non(new Error('délai')); }, 10000); });
    var appel = sb.from('affluence').select('donnees').then(function (r) {
      if (r.error) throw new Error(r.error.message || 'erreur');
      return (r.data || []).map(function (l) { return l.donnees; }).filter(function (d) { return d && d.spot && d.nom; });
    });
    return Promise.race([appel, attente]);
  }
  function deux(n) { return (n < 10 ? '0' : '') + n; }
  function jourDe(d) { return d.getFullYear() + '-' + deux(d.getMonth() + 1) + '-' + deux(d.getDate()); }
  function heureDe(t) { var d = new Date(t * 1000); return d.getHours() + 'h' + deux(d.getMinutes()); }
  function quand(t, now) {
    var d = new Date(t * 1000);
    return (jourDe(d) === jourDe(now) ? '' : 'le ' + deux(d.getDate()) + '/' + deux(d.getMonth() + 1) + ' ') + 'à ' + heureDe(t);
  }
  /** Écarte ce qui a vieilli : un vieux chiffre ne doit jamais passer pour du direct. */
  function rafraichir(liste, now) {
    var s = now.getTime() / 1000, auj = jourDe(now);
    return liste.map(function (x) {
      var mesure = x.t != null && s - x.t < PERIME, vivant = x.maj != null && s - x.maj < PERIME, total = mesure && vivant && typeof x.total === 'number' ? x.total : null;
      return {
        spot: String(x.spot), nom: String(x.nom), ville: String(x.ville || ''), credit: String(x.credit || ''), source: String(x.source || ''),
        gauche: String(x.gauche || ''), droite: String(x.droite || ''), ordre: +x.ordre || 0, t: x.t || null, maj: x.maj || null,
        actif: x.actif !== false, au_moins: !!x.au_moins, etalonne: !!x.etalonne, weekend: !!x.weekend, arrete: !vivant,
        total: total, secteurs: total != null && Array.isArray(x.secteurs) ? x.secteurs : null,
        seuils: Array.isArray(x.seuils) && x.seuils.length === 3 ? x.seuils : [10, 25, 50],
        jour: x.date === auj && x.jour ? x.jour : {}, habituel: x.habituel || {},
        nuit: vivant && !!x.nuit, statut: x.statut || null,
        houle: vivant ? num(x.houle) : null, periode: vivant ? num(x.periode) : null, niveau: vivant ? num(x.niveau) : null, tendance: vivant ? num(x.tendance) : null
      };
    }).sort(function (a, b) { return a.ordre - b.ordre; });
  }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function phrase(s) { return s.charAt(0).toUpperCase() + s.slice(1) + '.'; }

  function verdict(s, now) {
    if (!s.actif) return { c: 'none', l: 'En pause', p: 'Caméra coupée pour le moment.' };
    if (s.arrete) return { c: 'none', l: 'Pas de mesure', p: s.maj ? 'Le compteur est arrêté. Dernier envoi ' + quand(s.maj, now) + '.' : 'Le compteur est arrêté.' };
    if (s.nuit) return { c: 'none', l: 'Il fait nuit', p: 'Reprise au lever du jour.' };
    if (s.total == null) {
      var st = s.statut;
      return { c: 'none', l: 'Pas de mesure', p: st && st !== 'ok' ? (st.length < 70 ? phrase(st) : 'La caméra ne répond pas.') : (s.t ? 'La dernière mesure est trop ancienne pour être du direct.' : 'Première mesure en cours.') };
    }
    if (s.total === 0) return { c: 'vide', l: NOIR, p: "Aucun surfeur repéré à l'image." };
    var q = s.seuils, c = s.total < q[0] ? 'top' : s.total < q[1] ? 'good' : s.total < q[2] ? 'mid' : 'full';
    return { c: c, l: TITRES[c] };
  }
  function compar(s, heure) {
    var u = s.habituel[heure];
    if (s.total == null || u == null) return '';
    return s.total > u * 1.25 + 1 ? "Plus de monde que d'habitude" : s.total < u * 0.75 - 1 ? "Moins de monde que d'habitude" : "Comme d'habitude";
  }
  function maree(s) { return s.tendance == null ? '–' : Math.abs(s.tendance) < 0.12 ? 'Étale' : s.tendance > 0 ? 'Montante' : 'Descendante'; }
  function val(s, h, heure) {
    if (h === heure && s.total != null) return s.total;
    var v = s.jour[h]; if (v == null) v = s.habituel[h];
    return typeof v === 'number' ? v : null;
  }
  function haut(s, h, heure, H) {
    var m = 4; HEURES.forEach(function (x) { m = Math.max(m, val(s, x, heure) || 0); });
    var v = val(s, h, heure);
    return v == null ? 6 : Math.max(9, v / m * H);
  }
  function aDesBarres(s, heure) { return HEURES.some(function (h) { return (val(s, h, heure) || 0) > 0; }); }
  function combien(s) { return (s.au_moins ? 'au moins ' : '') + s.total; }

  // ───────── écran ─────────
  function carte(s, rang, now) {
    var heure = now.getHours(), v = verdict(s, now), o = ouvert === s.spot, ok = s.total != null && s.total > 0, cmp = compar(s, heure);
    var cls = v.c === 'vide' ? 'vide p' + (rang % 6 + 1) : v.c;
    return '<article class="day ' + cls + (o ? ' open' : '') + '" data-o="' + esc(s.spot) + '" role="button" tabindex="0" aria-expanded="' + o + '">' +
      '<div class="row"><div class="name">' + esc(s.nom) + '<small>' + esc(s.ville) + '</small></div><div class="verdict">' + v.l + '</div></div>' +
      (ok ? '<div class="sub"><span class="pill">' + (s.au_moins ? 'Au moins ' : '') + s.total + " à l'eau</span>" + (cmp ? '<span class="pill">' + cmp.replace(" que d'habitude", '') + '</span>' : '') + '</div>' : '') +
      '<div class="more"><div><div class="inner">' +
      '<div class="big"><p>' + esc(v.p || cmp || "Surfeurs à l'eau en ce moment") + '</p>' +
      (s.total != null ? '<div class="score">' + (s.au_moins && ok ? '<span>au moins</span>' : '') + s.total + '</div>' : '') + '</div>' +
      (aDesBarres(s, heure) ? '<div class="bars">' + HEURES.map(function (h) { return '<i class="' + (h === heure ? 'on' : '') + '" style="height:' + haut(s, h, heure, 56) + 'px"></i>'; }).join('') + '</div>' +
        '<div class="hours">' + HEURES.map(function (h) { return '<span>' + ([7, 12, 16, 20].indexOf(h) >= 0 ? h + 'h' : '') + '</span>'; }).join('') + '</div>' : '') +
      '<div class="facts"><div class="fact">' + ICON.wave + '<b>' + (s.houle != null ? fr(s.houle) + ' m' : '–') + '</b></div>' +
      '<div class="fact">' + ICON.period + '<b>' + (s.periode != null ? Math.round(s.periode) + ' s' : '–') + '</b></div>' +
      '<div class="fact">' + ICON.tide + '<b>' + maree(s) + '</b></div></div>' +
      '<div class="go" data-f="' + esc(s.spot) + '" role="button" tabindex="0">Voir le spot<span class="arrow">' + ICON.go + '</span></div>' +
      '</div></div></div></article>';
  }
  function pied(L) {
    var credits = {}, rodage = L.some(function (s) { return !s.etalonne; });
    L.forEach(function (s) { s.credit.split(',').forEach(function (c) { c = c.trim(); if (c) credits[c] = 1; }); });
    var noms = Object.keys(credits);
    return '<div class="eleg"><span><i class="vide"></i>Personne</span><span><i class="top"></i>Peu de monde</span><span><i class="good"></i>Du monde</span><span><i class="mid"></i>Chargé</span><span><i class="full"></i>Saturé</span><span><i class="none"></i>Pas de mesure</span></div>' +
      '<p class="enote">Ici, la couleur parle du monde à l\'eau, pas de la qualité de la session. Ces chiffres ne changent pas la note des prévisions.</p>' +
      (rodage ? '<p class="enote">Comptage automatique en rodage : les chiffres peuvent être nettement trop bas.</p>' : '') +
      (noms.length ? '<p class="enote">Webcams : ' + esc(noms.join(', ')) + '. Mer : Open-Meteo.</p>' : '');
  }
  function entete(sous) {
    return '<div class="head"><div class="where">' + ICON.pin + "<span>À l'eau, Côte basque</span></div><div class=\"last\">" + esc(sous || '') + '</div></div>';
  }
  function message(titre, texte) { return '<div class="state"><b>' + titre + '</b>' + texte + '</div>'; }

  function rendre() {
    var box = $('eau'); if (!box) return;
    var now = new Date(), haut0 = box.scrollTop;
    if (!brut) {
      box.innerHTML = entete('') + (etat === 'charge' ? '<div class="skel"></div><div class="skel"></div><div class="skel"></div>'
        : navigator.onLine === false ? message('Pas de réseau', 'Impossible de lire les chiffres. Nouvel essai dans une minute.')
        : message('Le service ne répond pas', 'Nouvel essai dans une minute.'));
      return;
    }
    var L = rafraichir(brut, now);
    if (!L.length) { box.innerHTML = entete('') + message('Pas encore de chiffres', "Le compteur n'a encore rien envoyé."); return; }
    var dernier = 0, envoi = 0;
    L.forEach(function (s) { if (!s.arrete && s.t) dernier = Math.max(dernier, s.t); envoi = Math.max(envoi, s.maj || 0); });
    var tous = L.every(function (s) { return s.arrete; });
    var sous = tous ? 'Compteur arrêté' + (envoi ? ', dernier envoi ' + quand(envoi, now) : '') : dernier ? 'Dernière mesure à ' + heureDe(dernier) : 'Première tournée en cours';
    if (etat === 'panne') sous = (navigator.onLine === false ? 'Pas de réseau' : 'Le service ne répond pas') + (recu ? '. Chiffres reçus à ' + heureDe(recu / 1000) : '');
    var T = L.slice();
    if (tri === 'calme') T.sort(function (a, b) { return (a.total == null) - (b.total == null) || (a.total == null ? 0 : a.total / a.seuils[2] - b.total / b.seuils[2]) || a.ordre - b.ordre; });
    if (premier) { premier = false; var p = T.filter(function (s) { return s.total > 0; })[0] || T[0]; ouvert = p.spot; }
    box.innerHTML = entete(sous) +
      '<div class="seg" id="eTri"><span data-t="calme" role="button" tabindex="0" class="' + (tri === 'calme' ? 'on' : '') + '">Du plus calme</span><span data-t="cote" role="button" tabindex="0" class="' + (tri === 'cote' ? 'on' : '') + '">Du nord au sud</span></div>' +
      '<div class="stack">' + T.map(function (s, i) { return carte(s, i, now); }).join('') + '</div>' + pied(L);
    box.scrollTop = haut0;
    if (fiche) ouvrirFiche(fiche, true);
  }

  // ───────── fiche d'un spot ─────────
  function ouvrirFiche(cle, garder) {
    var now = new Date(), heure = now.getHours(), S = $('eauSheet');
    var s = rafraichir(brut || [], now).filter(function (x) { return x.spot === cle; })[0];
    if (!s) { fermerFiche(); return; }
    var v = verdict(s, now), cmp = compar(s, heure), ok = s.total != null && s.total > 0, pic = 0, pos = garder ? S.scrollTop : 0;
    if (s.secteurs && s.total) s.secteurs.forEach(function (n) { pic = Math.max(pic, +n || 0); });
    fiche = cle; if (!garder) choix = HEURES.indexOf(heure) >= 0 ? heure : 12;
    var lien = /^https?:\/\//.test(s.source);
    S.className = 'sheet show v-' + v.c;
    S.innerHTML = '<button class="close" id="eClose" aria-label="Fermer">' + ICON.down + '</button>' +
      '<div class="kicker">' + esc(s.ville) + (s.t && !s.arrete && s.total != null ? ', mesuré à ' + heureDe(s.t) : '') + '</div><h2>' + esc(s.nom) + '</h2>' +
      '<div class="headline"><div class="v">' + v.l + '<small>' + esc(v.p || cmp || "Surfeurs à l'eau") + '</small></div>' +
      (s.total != null ? '<div class="score">' + (s.au_moins && ok ? '<span>au moins</span>' : '') + s.total + '</div>' : '') + '</div>' +
      '<div class="blabel">Surfeurs à l\'eau, heure par heure</div>' +
      '<div class="hbars"' + (aDesBarres(s, heure) ? '' : ' style="height:46px"') + '>' + HEURES.map(function (h) {
        var x = val(s, h, heure);
        return '<div class="hc" data-h="' + h + '"><span class="sc">' + (x == null ? '–' : Math.round(x)) + '</span><button class="hb' + (s.jour[h] != null ? ' best' : '') + '" style="height:' + haut(s, h, heure, 98) + 'px" aria-label="' + h + ' heures, ' + (x == null ? 'pas de donnée' : Math.round(x) + ' surfeurs') + '"></button></div>';
      }).join('') + '</div>' +
      '<div class="hlabels">' + HEURES.map(function (h) { return '<span data-l="' + h + '">' + (h % 2 ? h + 'h' : '') + '</span>'; }).join('') + '</div>' +
      '<div class="at"><b id="eAh"></b><span id="eAv"></span></div>' +
      (pic > 0 ? '<div class="blabel">Où ils sont</div><div class="baie">' + s.secteurs.map(function (n) { n = +n || 0; return '<i class="' + (n < 0.3 ? 'z' : '') + '" style="height:' + Math.max(8, n / pic * 58) + 'px"></i>'; }).join('') + '</div>' +
        '<div class="bouts"><span>' + esc(s.gauche) + '</span><span>' + esc(s.droite) + '</span></div>' : '') +
      '<div class="blabel">La mer</div><div class="nums">' +
      '<div class="num"><label>' + ic('wave') + 'Vagues</label><b>' + (s.houle != null ? fr(s.houle) + '<small>m</small>' : '–') + '</b></div>' +
      '<div class="num"><label>' + ic('period') + 'Période</label><b>' + (s.periode != null ? Math.round(s.periode) + '<small>s</small>' : '–') + '</b></div>' +
      '<div class="num w"><label>' + ic('tide') + 'Marée</label><b>' + maree(s) + '</b>' + (s.niveau != null ? '<em>' + (s.niveau > 0 ? '+' : '−') + fr(Math.abs(s.niveau)) + ' m par rapport au niveau moyen</em>' : '') + '</div></div>' +
      (s.au_moins ? '<div class="explain">Cette caméra change de cadrage et ne voit pas toute la plage. Le chiffre est celui de la vue la plus chargée : il y a au moins autant de surfeurs à l\'eau.</div>' : '') +
      (!s.etalonne ? '<div class="explain">Comptage automatique en rodage : le chiffre peut être nettement trop bas.</div>' : '') +
      (lien ? '<a class="cam" href="' + esc(s.source) + '" target="_blank" rel="noopener">Voir la webcam<span>' + esc(s.credit) + '</span></a>' : '');
    S.scrollTop = pos;
    choisir(choix, s, heure);
    $('eClose').addEventListener('click', fermerFiche);
    [].forEach.call(S.querySelectorAll('.hc'), function (e) { e.addEventListener('click', function () { choisir(+e.getAttribute('data-h'), s, heure); }); });
    if (!garder) $('eClose').focus({ preventScroll: true });
  }
  function choisir(h, s, heure) {
    choix = h;
    var S = $('eauSheet'), x = val(s, h, heure);
    [].forEach.call(S.querySelectorAll('.hc'), function (e) { e.classList.toggle('sel', +e.getAttribute('data-h') === h); });
    [].forEach.call(S.querySelectorAll('.hlabels span'), function (e) { var k = +e.getAttribute('data-l'), sel = k === h; e.classList.toggle('sel', sel); e.textContent = k % 2 || sel ? k + 'h' : ''; });
    $('eAh').textContent = h + 'h';
    $('eAv').textContent = x == null ? 'Pas encore de donnée' : h === heure && s.total != null ? 'En ce moment' : s.jour[h] != null ? "Mesuré aujourd'hui" : 'Moyenne ' + (s.weekend ? 'le week-end' : 'en semaine');
  }
  function fermerFiche() { fiche = null; var S = $('eauSheet'); if (S) S.classList.remove('show'); }

  // ───────── actualisation : chaque minute, seulement quand l'onglet est à l'écran ─────────
  function charger() {
    return lire().then(function (L) {
      brut = L; recu = Date.now(); etat = 'ok';
      try { localStorage.setItem(CACHE, JSON.stringify({ t: recu, l: L })); } catch (e) { /* stockage plein ou interdit */ }
    }).catch(function () { etat = 'panne'; }).then(function () { if (visible) rendre(); });
  }
  function demarrer() { arreter(); if (!visible || document.hidden) return; charger(); timer = setInterval(charger, 60000); }
  function arreter() { if (timer) { clearInterval(timer); timer = null; } }

  function agir(e) {
    var t = e.target, b;
    if ((b = t.closest('[data-t]'))) { tri = b.getAttribute('data-t'); rendre(); return; }
    if ((b = t.closest('[data-f]'))) { ouvrirFiche(b.getAttribute('data-f')); return; }
    if ((b = t.closest('[data-o]'))) {
      var k = b.getAttribute('data-o'); ouvert = ouvert === k ? null : k;
      [].forEach.call($('eau').querySelectorAll('.day'), function (a) { var o = a.getAttribute('data-o') === ouvert; a.classList.toggle('open', o); a.setAttribute('aria-expanded', o); });
    }
  }

  A.eau = {
    show: function () {
      var box = $('eau'); if (!box) return;
      if (!brut) { try { var c = JSON.parse(localStorage.getItem(CACHE) || 'null'); if (c && Array.isArray(c.l)) { brut = c.l; recu = c.t; } } catch (e) { brut = null; } }
      visible = true; box.classList.add('show'); box.scrollTop = 0; rendre(); demarrer();
    },
    hide: function () { visible = false; arreter(); fermerFiche(); var box = $('eau'); if (box) box.classList.remove('show'); }
  };

  var box = $('eau');
  if (box) {
    box.addEventListener('click', agir);
    box.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target.getAttribute('role') === 'button') { e.preventDefault(); agir(e); } });
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden) arreter(); else if (visible) demarrer(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && fiche) fermerFiche(); });
})();
