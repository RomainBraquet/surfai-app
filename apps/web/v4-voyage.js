// SurfAI v4, mode Travel : un séjour, ses étapes, les vagues prévues jour par jour et les spots autour.
// Le séjour reste sur l'appareil. Les prévisions passent par /predictions/trip, sans toucher au quota de l'accueil.
(function () {
  'use strict';
  var A = window.SurfV4, $ = A.$, esc = A.esc, fr = A.fr, ic = A.ic;
  var CLE = 'surfai_trip', MODE = 'surfai_mode', HORIZON = 9, RAYON = 30;   // la houle est prévue sur 9 jours, aujourd'hui compris
  var PAYS = { Morocco: 'Maroc', Spain: 'Espagne', Portugal: 'Portugal', France: 'France' };
  var trip = lireLocal(CLE), mode = 'local', choisie = 0, edition = null, donnees = {}, tour = 0;
  if (trip && !(trip.etapes && trip.etapes.length)) trip = null;

  // ───────── dates et stockage ─────────
  function lireLocal(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function garder() { try { if (trip) localStorage.setItem(CLE, JSON.stringify(trip)); else localStorage.removeItem(CLE); } catch (e) { /* stockage indisponible */ } }
  function plus(iso, n) { var d = A.dateOf(iso); d.setDate(d.getDate() + n); return A.localISO(d); }
  function ecart(a, b) { return Math.round((A.dateOf(b) - A.dateOf(a)) / 86400000); }
  function auj() { return A.localISO(new Date()); }
  function jourMois(iso) { return A.dateOf(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }).replace(/^1 /, '1er '); }
  function periode(a, b) { return a === b ? 'Le ' + jourMois(a) : 'Du ' + jourMois(a) + ' au ' + jourMois(b); }
  function ville(v) { return String(v || '').replace(/ (Municipality|Province|County)$/, ''); }
  function nomJour(iso) { return A.cap(A.dateOf(iso).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' })); }
  function debut() { return trip.etapes[0].du; }
  function fin() { return trip.etapes.reduce(function (m, e) { return e.au > m ? e.au : m; }, trip.etapes[0].au); }
  function trier() { trip.etapes.sort(function (a, b) { return a.du < b.du ? -1 : a.du > b.du ? 1 : 0; }); }
  // le jour d'un changement de lieu appartient à l'étape où l'on arrive
  function etapeDu(iso) { var k = -1; trip.etapes.forEach(function (e, i) { if (e.du <= iso && iso <= e.au) k = i; }); return k; }
  function cle(e) { return e.lat.toFixed(2) + '_' + e.lng.toFixed(2); }
  function km(a, b) {
    var r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2), y = Math.sin((b.lng - a.lng) * r / 2);
    return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a.lat * r) * Math.cos(b.lat * r) * y * y));
  }
  function dist(d) { return fr(d, d < 10 ? 1 : 0) + ' km'; }

  // ───────── formulaire : une étape ─────────
  function sansAccent(s) { return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function chercher(texte) {
    var t = sansAccent(texte.replace(/[%,()*\\"]/g, ' ').trim()); if (t.length < 2) return Promise.resolve([]);
    var brut = texte.replace(/[%,()*\\"]/g, ' ').trim(), motifs = brut === t ? [t] : [brut, t];
    return A.client().from('spots').select('name,city,country,lat,lng').or(motifs.map(function (m) { return 'name.ilike.%' + m + '%,city.ilike.%' + m + '%'; }).join(',')).limit(200).then(function (r) {
      if (r.error) throw r.error;
      var villes = {}, out = [], bas = t.toLowerCase();
      var rows = (r.data || []).filter(function (s) { return s.lat != null; }).map(function (s) { s.lat = Number(s.lat); s.lng = Number(s.lng); return s; });
      rows.forEach(function (s) { if (s.city && sansAccent(s.city).toLowerCase().indexOf(bas) >= 0) { var k = s.city + '|' + s.country; (villes[k] = villes[k] || []).push(s); } });
      Object.keys(villes).forEach(function (k) {
        var l = villes[k], c = { lat: 0, lng: 0 }; l.forEach(function (s) { c.lat += s.lat / l.length; c.lng += s.lng / l.length; });
        if (l.some(function (s) { return km(c, s) > 15; })) return;   // une province entière n'est pas une destination
        out.push({ nom: ville(l[0].city), pays: l[0].country, lat: c.lat, lng: c.lng, detail: l.length + (l.length > 1 ? ' spots' : ' spot') });
      });
      out.sort(function (a, b) { return a.nom.length - b.nom.length; });
      rows.filter(function (s) { return sansAccent(s.name).toLowerCase().indexOf(bas) >= 0; }).sort(function (a, b) { return a.name.length - b.name.length; })
        .forEach(function (s) { if (!out.some(function (o) { return o.nom === s.name && km(o, s) < 5; })) out.push({ nom: s.name, pays: s.country, lat: s.lat, lng: s.lng, detail: ville(s.city) }); });
      return out.slice(0, 6);
    });
  }
  function formulaire(k) {
    edition = k;
    var e = trip && k < trip.etapes.length ? trip.etapes[k] : null, suite = trip && !e, lieu = e ? { nom: e.nom, pays: e.pays, lat: e.lat, lng: e.lng } : null;
    var du = e ? e.du : suite ? fin() : '', au = e ? e.au : '';
    $('vTravel').innerHTML = '<div class="head"><h1>' + (suite ? 'Étape suivante' : 'Ton trip') + '</h1></div><div class="form">' +
      '<div class="q">Où ?</div><input class="word" id="tOu" placeholder="Une ville ou un spot" autocomplete="off" value="' + esc(lieu ? lieu.nom : '') + '"><div id="tTrouve"></div>' +
      '<div class="q">Quand ?</div><div class="two"><label class="box"><span>Arrivée</span><input type="date" id="tDu" min="' + (e && e.du < auj() ? e.du : auj()) + '" value="' + du + '"></label>' +
      '<label class="box"><span>Départ</span><input type="date" id="tAu" min="' + auj() + '" value="' + au + '"></label></div>' +
      '<div class="err" id="tErr" role="alert"></div><button class="save" id="tOk">' + (suite ? 'Ajouter cette étape' : e ? 'Enregistrer' : 'Préparer mon trip') + '</button>' +
      (trip ? '<button class="lien" id="tNon">Annuler</button>' : '') + '</div>';
    var t = null, n = 0;
    $('tOu').addEventListener('input', function () {
      lieu = null; clearTimeout(t); var v = this.value, moi = ++n;
      t = setTimeout(function () {
        chercher(v).then(function (l) {
          if (moi !== n || !$('tTrouve')) return;
          $('tTrouve').innerHTML = l.map(function (o, i) { return '<div class="li" data-l="' + i + '"><div><b>' + esc(o.nom) + '</b><span>' + esc([o.detail, PAYS[o.pays] || o.pays].filter(Boolean).join(', ')) + '</span></div></div>'; }).join('') ||
            (v.trim().length > 1 ? '<p class="why" style="color:rgba(255,255,255,.62);padding:12px 2px 0">Rien à ce nom. Essaie une ville voisine ou le nom d\'un spot.</p>' : '');
          $('tTrouve').onclick = function (ev) {
            var li = ev.target.closest('[data-l]'); if (!li) return;
            lieu = l[+li.getAttribute('data-l')]; $('tOu').value = lieu.nom; $('tTrouve').innerHTML = ''; $('tErr').textContent = '';
          };
        }).catch(function () { if (moi === n && $('tTrouve')) $('tErr').textContent = 'La recherche ne répond pas. Réessaie dans un instant.'; });
      }, 250);
    });
    $('tDu').addEventListener('change', function () { $('tAu').min = this.value || auj(); });
    if ($('tNon')) $('tNon').addEventListener('click', function () { edition = null; rendre(); });
    $('tOk').addEventListener('click', function () {
      var d = $('tDu').value, a = $('tAu').value, err = '';
      if (!lieu) err = 'Choisis un lieu dans la liste.';
      else if (!d || !a) err = 'Indique ton arrivée et ton départ.';
      else if (a < d) err = 'Le départ est avant l\'arrivée.';
      else if (a < auj()) err = 'Ces dates sont déjà passées.';
      else if (ecart(d, a) > 60) err = 'Une étape dure 60 jours au plus.';
      else if (trip && trip.etapes.some(function (x, i) { return i !== k && d < x.au && x.du < a; })) err = 'Ces dates se chevauchent avec une autre étape.';
      if (err) { $('tErr').textContent = err; return; }
      var neuve = { nom: lieu.nom, pays: lieu.pays, lat: lieu.lat, lng: lieu.lng, du: d, au: a };
      if (!trip) trip = { etapes: [] };
      trip.etapes[k] = neuve; trier(); garder(); choisie = trip.etapes.indexOf(neuve); edition = null; rendre(); charger();
      document.querySelector('.scroll').scrollTop = 0;
    });
  }

  // ───────── lecture des prévisions et des spots ─────────
  function charger() {
    if (!trip) return;
    var moi = ++tour, limite = plus(auj(), HORIZON - 1);
    trip.etapes.forEach(function (e) {
      var c = cle(e), d = donnees[c] = donnees[c] || {};
      if (!d.spots) lireSpots(e).then(function (l) { d.spots = l; if (moi === tour) rendre(); }).catch(function () { d.spotsErr = true; if (moi === tour) rendre(); });
      if (e.du > limite || e.au < auj() || (d.at && Date.now() - d.at < 3600000)) return;
      d.err = false; d.attend = true;
      fetch(A.BACKEND + '/api/v1/predictions/trip?userId=' + encodeURIComponent(A.state.userId) + '&lat=' + e.lat.toFixed(3) + '&lng=' + e.lng.toFixed(3) + '&days=' + HORIZON)
        .then(function (r) { return r.json(); }).then(function (j) {
          if (!j.success) throw new Error(j.error);
          var ok = j.results.filter(function (r) { return !r.error; });
          if (j.results.length && !ok.length) throw new Error('vide');
          d.res = ok; d.at = Date.now();
        }).catch(function () { d.err = true; }).then(function () { d.attend = false; if (moi === tour) rendre(); });
    });
  }
  function lireSpots(e) {
    var la = RAYON / 111, lo = la / Math.cos(e.lat * Math.PI / 180);
    return A.client().from('spots').select('id,name,city,lat,lng').gte('lat', e.lat - la).lte('lat', e.lat + la).gte('lng', e.lng - lo).lte('lng', e.lng + lo).limit(500).then(function (r) {
      if (r.error) throw r.error;
      return (r.data || []).map(function (s) { s.d = km(e, { lat: Number(s.lat), lng: Number(s.lng) }); return s; }).filter(function (s) { return s.d <= RAYON; }).sort(function (a, b) { return a.d - b.d; });
    });
  }

  // ───────── un jour du séjour ─────────
  function pourquoi(res, iso) {
    var n = 0, c = { p: 0, g: 0, t: 0, v: 0 };
    res.forEach(function (r) { A.hoursOf(r, iso).forEach(function (h) { n++; if (h.sizeIssue === 'too_small') c.p++; if (h.sizeIssue === 'too_big') c.g++; if (h.storm) c.t++; if (((h.conditions || {}).windGust || 0) >= 40) c.v++; }); });
    return c.t / n > 0.25 ? 'tempête' : c.v / n > 0.5 ? 'trop de vent' : c.p / n > 0.5 ? 'trop petit' : c.g / n > 0.5 ? 'trop gros' : 'pas de bon créneau';
  }
  function jours() {
    var out = [], f = fin();
    for (var iso = debut() > auj() ? debut() : auj(); iso <= f; iso = plus(iso, 1)) {
      var k = etapeDu(iso); if (k < 0) continue;
      var d = donnees[cle(trip.etapes[k])] || {}, j = { iso: iso, k: k, etat: 'tot' };
      if (ecart(auj(), iso) < HORIZON) {
        if (!d.res) j.etat = d.err ? 'err' : 'attend';
        else if (!d.res.some(function (r) { return A.hoursOf(r, iso).length; })) j.etat = d.res.length ? (iso === auj() ? 'fini' : 'tot') : 'sans';
        else {
          j.etat = 'prevu'; j.res = d.res;
          d.res.forEach(function (r) { var w = A.bestWindowOn(r, iso); if (w && (!j.w || w.score > j.w.score)) { j.w = w; j.r = r; } });
          if (!j.w) j.pq = pourquoi(d.res, iso);
        }
      }
      out.push(j);
    }
    return out;
  }
  function bilan(l) {
    var p = l.filter(function (j) { return j.etat === 'prevu'; }), b = p.filter(function (j) { return j.w && j.w.score >= 6.5; });
    if (!p.length) return '';
    var reste = l.some(function (j) { return j.etat === 'tot'; }), sur = p.length > 1 ? ' sur les ' + p.length + (reste ? ' déjà prévus' : '') : '';
    if (!b.length) return p.length > 1 ? 'Aucun bon jour' + sur + '.' : '';
    if (b.length === 1) return (p.length > 1 ? 'Un seul bon jour' + sur + ' : ' : 'Bon jour : ') + nomJour(b[0].iso).toLowerCase() + ', à ' + b[0].r.spot.name + '.';
    return b.length + ' bons jours' + sur + '.';
  }
  function ligne(j, i) {
    var plusieurs = trip.etapes.length > 1, lieu = plusieurs ? trip.etapes[j.k].nom : '';
    var nom = j.iso === auj() ? 'Aujourd\'hui' : nomJour(j.iso);
    if (j.etat === 'prevu' && j.w) {
      var v = A.verdict(j.w.score);
      return '<div class="jour ' + v.cls + '" data-j="' + i + '" role="button" tabindex="0"><div><b>' + esc(nom) + '</b><span>' + esc([v.label, j.r.spot.name, A.slotText(j.w)].join(' · ')) + '</span></div><div class="n">' + fr(j.w.score) + '</div></div>';
    }
    var t = { prevu: 'Rien à surfer, ' + j.pq, fini: 'La journée est finie', attend: 'Prévisions en cours', err: 'Prévisions indisponibles', sans: 'Aucun spot connu à moins de ' + RAYON + ' km' }[j.etat];
    return '<div class="jour none"><div><b>' + esc(nom) + '</b><span>' + esc(t + (lieu ? ' · ' + lieu : '')) + '</span></div></div>';
  }
  // les jours encore hors de portée tiennent sur une seule ligne
  function tropTot(l) {
    if (!l.length) return '';
    var a = l[0].iso, b = l[l.length - 1].iso, des = plus(a, 1 - HORIZON);
    return '<div class="jour tot"><div><b>' + periode(a, b) + '</b><span>' +
      (des > auj() ? 'Trop tôt. Premières prévisions le ' + jourMois(des) : 'Prévisions à partir de demain') + '</span></div></div>';
  }

  // ───────── écran du séjour ─────────
  function carte(q, e) { return 'https://www.google.com/maps/search/' + encodeURIComponent(q) + '/@' + e.lat.toFixed(4) + ',' + e.lng.toFixed(4) + ',13z'; }
  function rendre() {
    if (mode !== 'travel' || edition != null) return;
    if (!trip) { formulaire(0); return; }
    if (choisie >= trip.etapes.length) choisie = 0;
    var d0 = debut(), f = fin(), a = auj(), e = trip.etapes[choisie], d = donnees[cle(e)] || {}, multi = trip.etapes.length > 1, fini = f < a;
    var noms = trip.etapes.map(function (x) { return x.nom; }), pays = trip.etapes.map(function (x) { return PAYS[x.pays] || x.pays; }).filter(function (p, i, t) { return p && t.indexOf(p) === i; });
    var badge = fini ? 'Terminé' : d0 > a ? 'J-' + ecart(a, d0) : 'Jour ' + (ecart(d0, a) + 1) + ' sur ' + (ecart(d0, f) + 1);
    var l = fini ? [] : jours(), proches = l.filter(function (j) { return j.etat !== 'tot'; }), tot = l.filter(function (j) { return j.etat === 'tot'; }), bil = bilan(l);
    var html = '<div class="head"><div class="where">' + A.ICON.pin.replace('<svg', '<svg fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"') + esc(pays.join(', ')) + '</div><h1>' + esc(noms.join(', ')) + '</h1>' +
      '<div class="meta">' + periode(d0, f) + '<b>' + badge + '</b></div>' + (bil ? '<div class="bilan">' + esc(bil) + '</div>' : '') + '</div>';
    if (fini) html += '<div class="liste"><p>Ce trip est terminé.</p></div><button class="lien" data-a="suppr">Préparer un nouveau trip</button>';
    else {
      html += '<div class="jours">' + proches.map(function (j) { return ligne(j, l.indexOf(j)); }).join('') + tropTot(tot) + '</div>';
      if (proches.some(function (j) { return j.etat === 'err'; })) html += '<button class="lien" data-a="relire">Réessayer</button>';
      html += '<h3>Sur place</h3>' + (multi ? '<div class="chips wrap">' + trip.etapes.map(function (x, i) { return '<button class="chip' + (i === choisie ? ' on' : '') + '" data-e="' + i + '">' + esc(x.nom) + '</button>'; }).join('') + '</div>' : '');
      html += '<div class="liste">' + (d.spots ? (d.spots.slice(0, 12).map(function (s) { return '<div class="li" data-s="' + esc(s.id) + '" role="button" tabindex="0"><div><b>' + esc(s.name) + '</b><span>' + esc(ville(s.city)) + '</span></div><span class="r">' + dist(s.d) + '</span></div>'; }).join('') || '<p>Aucun spot connu à moins de ' + RAYON + ' km.</p>') : '<p>' + (d.spotsErr ? 'Les spots ne se chargent pas. Vérifie ta connexion.' : 'Chargement des spots') + '</p>') + '</div>';
      html += '<h3>Louer, apprendre, réparer</h3><div class="liste">' + [['board', 'Louer une board', 'location surf'], ['school', 'Écoles de surf', 'école de surf'], ['shop', 'Shops et réparation', 'surf shop']].map(function (s) {
        return '<a class="li" target="_blank" rel="noopener" href="' + esc(carte(s[2], e)) + '">' + ic(s[0]) + '<b>' + s[1] + '</b><span class="r">Google Maps</span></a>'; }).join('') + '</div>';
      html += '<button class="lien" data-a="etape" style="margin-top:18px;color:var(--ink);font-weight:500">Ajouter une étape</button><button class="lien" data-a="modif">Modifier ' + (multi ? esc(e.nom) : 'le trip') + '</button><button class="lien" data-a="suppr">Supprimer ' + (multi ? esc(e.nom) : 'le trip') + '</button>';
    }
    $('vTravel').innerHTML = html;
    $('vTravel')._jours = l;
  }
  function agir(ev) {
    if (edition != null) return;
    var t = ev.target, x;
    if ((x = t.closest('[data-j]'))) { var j = $('vTravel')._jours[+x.getAttribute('data-j')]; A.openDetail({ iso: j.iso, index: ecart(auj(), j.iso) }, j.r, j.res); }
    else if ((x = t.closest('[data-s]'))) A.openSpot(x.getAttribute('data-s'), true);
    else if ((x = t.closest('[data-e]'))) { choisie = +x.getAttribute('data-e'); rendre(); }
    else if ((x = t.closest('[data-a]'))) {
      var a = x.getAttribute('data-a'), fini = fin() < auj();
      if (a === 'relire') { charger(); rendre(); }
      else if (a === 'etape') { formulaire(trip.etapes.length); document.querySelector('.scroll').scrollTop = 0; }
      else if (a === 'modif') { formulaire(choisie); document.querySelector('.scroll').scrollTop = 0; }
      else if (a === 'suppr') {
        if (!fini && x.getAttribute('data-sur') !== '1') { x.setAttribute('data-sur', '1'); x.textContent = 'Touche encore pour supprimer'; return; }
        if (fini) trip = null; else { trip.etapes.splice(choisie, 1); choisie = 0; if (!trip.etapes.length) trip = null; }
        garder(); rendre(); document.querySelector('.scroll').scrollTop = 0;
      }
    }
  }

  // ───────── bascule Local / Travel ─────────
  function basculer(m) {
    mode = m; try { localStorage.setItem(MODE, m); } catch (e) { /* stockage indisponible */ }
    var tr = m === 'travel', s = $('modeSeg').children;
    s[0].classList.toggle('on', !tr); s[1].classList.toggle('on', tr);
    $('vLocal').hidden = tr; $('vTravel').hidden = !tr; $('navSemaineTxt').textContent = tr ? 'Trip' : 'Semaine';
    document.querySelector('.scroll').scrollTop = 0;
    if (tr) { edition = null; rendre(); charger(); }
  }
  A.voyage = { show: function () { if (mode === 'travel' && edition == null) { rendre(); charger(); } } };
  [].forEach.call($('modeSeg').children, function (s, i) { s.addEventListener('click', function () { basculer(i ? 'travel' : 'local'); }); });
  $('vTravel').addEventListener('click', agir);
  $('vTravel').addEventListener('keydown', function (ev) { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.getAttribute('role') === 'button') { ev.preventDefault(); agir(ev); } });
  var pret = A.onReady;   // on attend de connaître le surfeur avant de rouvrir son trip
  A.onReady = function () { if (pret) pret(); var m = null; try { m = localStorage.getItem(MODE); } catch (e) { m = null; } if (m === 'travel') basculer('travel'); };
})();
