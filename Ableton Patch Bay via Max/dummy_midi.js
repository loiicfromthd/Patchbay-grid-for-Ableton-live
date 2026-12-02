// dummy_midi.js : routage entre pistes midi, pour un objet jsui (Max for Live)
var TYPE = "midi";
autowatch = 1;
inlets = 1;
outlets = 0;

mgraphics.init();
mgraphics.relative_coords = 0;
mgraphics.autofill = 0;

// Noms tels qu'ils apparaissent dans les menus de Live
var nbMidi = 0;   // lignes = pistes MIDI ; colonnes = pistes MIDI puis audio
var SORTIES_PAR_DEFAUT = ["Main", "Master"];   // audio : sortie rétablie au dépatch
var ENTREES_PAR_DEFAUT = ["All Ins"];          // MIDI : entrée rétablie au dépatch

var MON_IN = 0, MON_AUTO = 1;
var LEFT = 160, TOP = 130, BAR = 24;

var pistes = [];
var cw = 28, ch = 24;
var message = "Cliquez sur Actualiser";

// audio : on règle la SORTIE de la source (plusieurs sources par destination)
// midi  : on règle l'ENTRÉE de la destination (plusieurs destinations par source)
var SENS = (TYPE === "audio") ? "output" : "input";

function lire(api, prop) {
    var brut = api.get(prop);
    var texte = (brut instanceof Array) ? brut.join("") : String(brut);
    return JSON.parse(texte)[prop];
}

function ecrire(api, prop, valeur) {
    var enveloppe = {};
    enveloppe[prop] = valeur;
    api.set(prop, [JSON.stringify(enveloppe)]);
}

function entier(api, prop) {
    return parseInt(api.get(prop), 10);
}

function trouver(liste, nom) {
    for (var i = 0; i < liste.length; i++) {
        if (liste[i].display_name === nom) return liste[i];
    }
    return null;
}

function bang() {
    actualiser();
}

function lireGrille() {
    var n = new LiveAPI(null, "live_set").getcount("tracks");
    pistes = [];
    var audios = [];

    for (var i = 0; i < n; i++) {
        var api = new LiveAPI(null, "live_set tracks " + i);
        if (entier(api, "is_foldable") === 1) continue;
        var midi = entier(api, "has_midi_input") === 1;
        if (!midi) {
            if (entier(api, "has_audio_input") === 1) {
                audios.push({ chemin: "live_set tracks " + i, nom: String(api.get("name")), audio: true, noms: {} });
            }
            continue;
        }

        // sortie audio : seulement pour les pistes MIDI qui ont un instrument
        var sorties = {};
        var sortie = null;
        if (entier(api, "has_audio_output") === 1) {
            var liste = lire(api, "available_output_routing_types");
            for (var o = 0; o < liste.length; o++) sorties["$" + liste[o].display_name] = true;
            sortie = lire(api, "output_routing_type").display_name;
        }

        var dispo = lire(api, "available_" + SENS + "_routing_types");
        var noms = {};
        for (var t = 0; t < dispo.length; t++) noms["$" + dispo[t].display_name] = true;

        pistes.push({
            chemin: "live_set tracks " + i,
            nom: String(api.get("name")),
            noms: noms,
            sorties: sorties,
            sortie: sortie,
            choix: lire(api, SENS + "_routing_type").display_name
        });
    }

    nbMidi = pistes.length;
    pistes = pistes.concat(audios);
    message = nbMidi + " pistes MIDI, " + audios.length + " pistes audio";
    redessiner();
}

function actif(s, d) {
    if (s === d || s >= nbMidi) return false;
    if (pistes[d].audio) return pistes[s].sortie === pistes[d].nom;
    if (TYPE === "audio") return pistes[s].choix === pistes[d].nom;
    return pistes[d].choix === pistes[s].nom;
}

function possible(s, d) {
    if (s === d || s >= nbMidi) return false;
    if (pistes[d].audio) return pistes[s].sorties["$" + pistes[d].nom] === true;
    if (TYPE === "audio") return pistes[s].noms["$" + pistes[d].nom] === true;
    return pistes[d].noms["$" + pistes[s].nom] === true;
}

// vrai si le signal de "depart" arrive déjà, directement ou non, sur "but"
function alimente(depart, but, vus) {
    if (depart === but) return true;
    vus[depart] = true;
    for (var i = 0; i < pistes.length; i++) {
        if (!vus[i] && actif(depart, i) && alimente(i, but, vus)) return true;
    }
    return false;
}

function dire(texte) {
    message = texte;
    redessiner();
}

// vrai si une piste du set envoie encore son audio vers "nom"
function recoitAudio(nom) {
    var n = new LiveAPI(null, "live_set").getcount("tracks");
    for (var i = 0; i < n; i++) {
        var api = new LiveAPI(null, "live_set tracks " + i);
        if (lire(api, "output_routing_type").display_name === nom) return true;
    }
    return false;
}

function basculer(s, d) {
    // la piste dont on modifie le routage
    // vers une piste audio, on règle la sortie de la source
    var versAudio = pistes[d].audio === true;
    var sens = versAudio ? "output" : SENS;
    var cible = pistes[versAudio ? s : d];
    var autre = pistes[versAudio ? d : s];
    var apiDest = new LiveAPI(null, pistes[d].chemin);
    var api = new LiveAPI(null, cible.chemin);

    if (String(api.get("name")) !== cible.nom ||
        String(new LiveAPI(null, autre.chemin).get("name")) !== autre.nom) {
        actualiser();
        dire("Les pistes ont changé : grille actualisée, recliquez");
        return;
    }

    var homonymes = 0;
    for (var h = 0; h < pistes.length; h++) if (pistes[h].nom === autre.nom) homonymes++;
    if (homonymes > 1) {
        dire("Deux pistes se nomment " + autre.nom + " : renommez-en une");
        return;
    }

    var retirer = actif(s, d);
    if (!retirer && alimente(d, s, {})) {
        dire("Refusé : cela créerait une boucle");
        return;
    }

    var dispo = lire(api, "available_" + sens + "_routing_types");
    var choix = null;
    if (retirer) {
        var defauts = versAudio ? SORTIES_PAR_DEFAUT : ENTREES_PAR_DEFAUT;
        for (var i = 0; i < defauts.length && !choix; i++) choix = trouver(dispo, defauts[i]);
    } else {
        choix = trouver(dispo, autre.nom);
    }
    if (!choix) {
        actualiser();
        dire("Choix indisponible : grille actualisée");
        return;
    }

    ecrire(api, sens + "_routing_type", choix);
    if (!retirer) apiDest.set("current_monitoring_state", MON_IN);
    actualiser();

    if (retirer) {
        // la destination repasse en Auto si plus rien ne l'alimente
        if (!versAudio || !recoitAudio(autre.nom)) apiDest.set("current_monitoring_state", MON_AUTO);
    }
}

function nbLignes() { return nbMidi; }
function nbColonnes() { return pistes.length; }
function nomLigne(l) { return pistes[l].nom; }
function nomColonne(c) { return pistes[c].nom; }
function casePossible(l, c) { return possible(l, c); }
function caseActive(l, c) { return actif(l, c); }
function clicCase(l, c) { if (actif(l, c) || possible(l, c)) basculer(l, c); }
function clicBarre(x) { if (x < 100) actualiser(); }

function dessinerCoin(g) {
    texte(8, g.y0 - 24, TYPE === "audio" ? "AUDIO" : "MIDI", g.left, 11);
    texte(8, g.y0 - 8, "De (ligne) vers (colonne)", g.left, 11);
}

function dessinerBarre() {
    bouton(4, 92, "Actualiser", false);
    return 110;
}

// ---------- Affichage : zoom, déplacement, survol, pastilles ----------

var SENS_ZOOM = 1;   // mettre -1 si le zoom va à l'envers

var zoom = 1, defX = 0, defY = 0;   // zoom (1 = ajusté) et défilement
var survol = null;                  // {l, c} sous le curseur
var glisse = null;                  // déplacement en cours depuis un en-tête
var couleursPistes = {};

// Dessin limité à ~30 images/s, et allégé (sans surlignage) pendant un zoom ou un déplacement
var attente = false;
var enMouvement = false;
var enBloc = false;   // vrai pendant un patch en diagonale
var tacheDessin = new Task(function () { attente = false; mgraphics.redraw(); }, this);
var tacheRepos = new Task(function () { enMouvement = false; mgraphics.redraw(); }, this);

function redessiner() {
    if (attente) return;
    attente = true;
    tacheDessin.schedule(33);
}

function bougeons() {
    enMouvement = true;
    tacheRepos.cancel();
    tacheRepos.schedule(200);
}

function lireCouleurs() {
    var song = new LiveAPI(null, "live_set");
    var groupes = ["tracks", "return_tracks"];
    couleursPistes = {};
    for (var g = 0; g < groupes.length; g++) {
        for (var i = 0; i < song.getcount(groupes[g]); i++) {
            var api = new LiveAPI(null, "live_set " + groupes[g] + " " + i);
            couleursPistes["$" + String(api.get("name"))] = entier(api, "color");
        }
    }
}

function actualiser() {
    lireGrille();
    if (!enBloc) lireCouleurs();
    survol = null;
    redessiner();
}

function borne(v, mini, maxi) {
    return Math.max(mini, Math.min(maxi, v));
}

function disposition() {
    var w = box.rect[2] - box.rect[0];
    var h = box.rect[3] - box.rect[1];
    var fs = borne(zoom, 1, 1.4);   // le texte grossit moins vite que les cases
    var g = { w: w, h: h, fs: fs, left: 170 * fs, top: 130 * fs };
    g.x0 = g.left;
    g.y0 = BAR + g.top;
    g.cw = borne((w - g.left) / Math.max(1, nbColonnes()), 16, 32) * zoom;
    g.ch = borne((h - g.y0) / Math.max(1, nbLignes()), 16, 28) * zoom;
    defX = borne(defX, 0, Math.max(0, nbColonnes() * g.cw - (w - g.x0)));
    defY = borne(defY, 0, Math.max(0, nbLignes() * g.ch - (h - g.y0)));
    return g;
}

function caseSous(x, y) {
    var g = disposition();
    if (x < g.x0 || y < g.y0) return null;
    var c = Math.floor((x - g.x0 + defX) / g.cw);
    var l = Math.floor((y - g.y0 + defY) / g.ch);
    if (c >= nbColonnes() || l >= nbLignes()) return null;
    return { l: l, c: c };
}

// zoome en gardant fixe le point (x, y)
function zoomer(facteur, x, y) {
    var g = disposition();
    // case (fractionnaire) située sous le curseur avant le zoom
    var u = Math.max(0, x - g.x0 + defX) / g.cw, v = Math.max(0, y - g.y0 + defY) / g.ch;
    zoom = borne(zoom * facteur, 0.6, 4);
    g = disposition();
    // les en-têtes ont pu changer de taille : on repart de leur nouvelle position
    defX = u * g.cw - (x - g.x0);
    defY = v * g.ch - (y - g.y0);
    disposition();
    survol = caseSous(x, y);
    bougeons();
    redessiner();
}

function boutonsZoom(w) {
    return [
        { x: w - 140, l: 26, t: "−", f: 1 / 1.25 },
        { x: w - 110, l: 26, t: "+", f: 1.25 },
        { x: w - 80, l: 74, t: "Ajuster", f: 0 }
    ];
}

// patch en diagonale : de la case cliquée vers le bas et la droite.
// Si la case cliquée est déjà patchée, on dépatche toute la diagonale.
function diagonale(l, c) {
    var retirer = caseActive(l, c);
    var tentees = 0, reussies = 0;
    enBloc = true;
    try {
        for (var i = 0; l + i < nbLignes() && c + i < nbColonnes(); i++) {
            var ll = l + i, cc = c + i;
            if (caseActive(ll, cc) !== retirer) continue;       // déjà dans l'état voulu
            if (!retirer && !casePossible(ll, cc)) continue;    // case grisée
            tentees++;
            clicCase(ll, cc);
            if (caseActive(ll, cc) !== retirer) reussies++;
        }
    } finally {
        enBloc = false;
    }
    message = (retirer ? "Dépatché " : "Patché ") + reussies + "/" + tentees + " en diagonale" +
        (reussies < tentees ? " (certains refusés)" : "");
    redessiner();
}

function onclick(x, y, bouton_, cmd, maj, verr, alt, ctrl) {
    glisse = null;
    var g = disposition();
    if (y < BAR) {
        var b = boutonsZoom(g.w);
        for (var i = 0; i < b.length; i++) {
            if (x >= b[i].x && x < b[i].x + b[i].l) {
                if (b[i].f) zoomer(b[i].f, (g.x0 + g.w) / 2, (g.y0 + g.h) / 2);
                else { zoom = 1; defX = 0; defY = 0; redessiner(); }
                return;
            }
        }
        clicBarre(x);
        return;
    }
    if (x < g.x0 || y < g.y0) {   // en-têtes : on fait glisser la grille
        glisse = { x: x, y: y };
        return;
    }
    var k = caseSous(x, y);
    if (!k) return;
    if (ctrl || cmd || maj) diagonale(k.l, k.c);   // Ctrl, Cmd ou Maj + clic
    else clicCase(k.l, k.c);
}

function ondrag(x, y, bouton) {
    if (!glisse) return;
    defX -= x - glisse.x;
    defY -= y - glisse.y;
    glisse = bouton ? { x: x, y: y } : null;
    disposition();
    bougeons();
    redessiner();
}

// molette / trackpad : zoom ; avec Maj : déplacement
function onwheel(x, y, dx, dy, cmd, maj) {
    if (maj) {
        defX -= dx * 100;
        defY -= dy * 100;
        disposition();
        bougeons();
        redessiner();
    } else if (dy) {
        zoomer(borne(Math.exp(SENS_ZOOM * dy * 0.5), 0.9, 1.1), x, y);
    }
}

function onidle(x, y) {
    var k = caseSous(x, y);
    if ((k && survol && k.l === survol.l && k.c === survol.c) || (!k && !survol)) return;
    survol = k;
    redessiner();
}

function onidleout() {
    survol = null;
    redessiner();
}

function onresize() {
    redessiner();
}

function couleur(r, v, b, a) {
    mgraphics.set_source_rgba(r, v, b, a === undefined ? 1 : a);
}

function rect(x, y, w, h) {
    mgraphics.rectangle(x, y, w, h);
    mgraphics.fill();
}

// tronque pour tenir dans "largeur" pixels (estimation selon la taille de police)
function texte(x, y, t, largeur, taille) {
    var max = Math.max(3, Math.floor(largeur / (taille * 0.55)));
    if (t.length > max) t = t.substr(0, max - 1) + "…";
    mgraphics.move_to(x, y);
    mgraphics.show_text(t);
}

function bouton(x, largeur, libelle, choisi) {
    if (choisi) couleur(1.0, 0.68, 0.2);
    else couleur(0.3, 0.3, 0.3);
    rect(x, 3, largeur, BAR - 6);
    if (choisi) couleur(0.1, 0.1, 0.1);
    else couleur(0.95, 0.95, 0.95);
    texte(x + (largeur < 30 ? 9 : 10), 16, libelle, largeur, 11);
}

// pastille à la couleur de la piste ; grise si le nom n'est pas celui d'une piste
function pastille(x, y, r, nom) {
    var c = couleursPistes["$" + nom];
    if (c === undefined) couleur(0.45, 0.45, 0.45);
    else couleur(((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);
    mgraphics.ellipse(x - r, y - r, 2 * r, 2 * r);
    mgraphics.fill();
    if (!enMouvement) {
        couleur(1, 1, 1, 0.35);   // contour, pour les couleurs sombres
        mgraphics.set_line_width(1);
        mgraphics.ellipse(x - r, y - r, 2 * r, 2 * r);
        mgraphics.stroke();
    }
}

function paint() {
    var g = disposition();
    var taille = 11 * g.fs;
    var l, c, x, y;

    couleur(0.16, 0.16, 0.16);
    rect(0, 0, g.w, g.h);
    mgraphics.select_font_face("Arial");

    var l1 = Math.floor(defY / g.ch), l2 = Math.min(nbLignes(), Math.ceil((defY + g.h - g.y0) / g.ch));
    var c1 = Math.floor(defX / g.cw), c2 = Math.min(nbColonnes(), Math.ceil((defX + g.w - g.x0) / g.cw));
    var marge = Math.min(g.cw, g.ch) / 6;

    // cases
    for (l = l1; l < l2; l++) {
        y = g.y0 + l * g.ch - defY;
        for (c = c1; c < c2; c++) {
            x = g.x0 + c * g.cw - defX;
            if (casePossible(l, c)) couleur(0.26, 0.26, 0.26);
            else couleur(0.12, 0.12, 0.12);
            rect(x + 1, y + 1, g.cw - 2, g.ch - 2);
            if (!enMouvement && survol && (survol.l === l || survol.c === c)) {
                couleur(1, 1, 1, 0.13);
                rect(x, y, g.cw, g.ch);
            }
            if (caseActive(l, c)) {
                couleur(1.0, 0.68, 0.2);
                rect(x + marge, y + marge, g.cw - 2 * marge, g.ch - 2 * marge);
            }
        }
    }

    // noms des colonnes (peints après les cases : ils restent en place)
    mgraphics.set_font_size(taille);
    couleur(0.16, 0.16, 0.16);
    rect(0, 0, g.w, g.y0);
    for (c = c1; c < c2; c++) {
        x = g.x0 + c * g.cw - defX;
        if (!enMouvement && survol && survol.c === c) {
            couleur(1, 1, 1, 0.13);
            rect(x, BAR, g.cw, g.top);
        }
        pastille(x + g.cw / 2, g.y0 - 9, 4.5 * g.fs, nomColonne(c));
        mgraphics.save();
        mgraphics.translate(x + g.cw / 2 + taille / 3, g.y0 - 20);
        mgraphics.rotate(-Math.PI / 2);
        couleur(0.9, 0.9, 0.9);
        texte(0, 0, nomColonne(c), g.top - 24, taille);
        mgraphics.restore();
    }

    // noms des lignes
    couleur(0.16, 0.16, 0.16);
    rect(0, BAR, g.x0, g.h - BAR);
    for (l = l1; l < l2; l++) {
        y = g.y0 + l * g.ch - defY;
        if (y + g.ch / 2 < g.y0) continue;
        if (!enMouvement && survol && survol.l === l) {
            couleur(1, 1, 1, 0.13);
            rect(0, y, g.x0, g.ch);
        }
        pastille(12, y + g.ch / 2, 4.5 * g.fs, nomLigne(l));
        couleur(0.9, 0.9, 0.9);
        texte(24, y + g.ch / 2 + taille / 3, nomLigne(l), g.left - 28, taille);
    }

    // coin supérieur gauche
    couleur(0.16, 0.16, 0.16);
    rect(0, BAR, g.x0, g.top);
    mgraphics.set_font_size(11);
    couleur(0.85, 0.85, 0.85);
    dessinerCoin(g);

    // barre du haut
    couleur(0.16, 0.16, 0.16);
    rect(0, 0, g.w, BAR);
    var debut = dessinerBarre();
    couleur(0.95, 0.95, 0.95);
    texte(debut, 16, message, g.w - 146 - debut, 11);
    var b = boutonsZoom(g.w);
    for (var i = 0; i < b.length; i++) bouton(b[i].x, b[i].l, b[i].t, false);
}
