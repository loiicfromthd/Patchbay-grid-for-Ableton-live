// grille.js : grille de patch des entrées et sorties, pour un objet jsui (Max for Live)
// Lignes = pistes, colonnes = sources (Entrées) ou destinations (Sorties). Un clic patche la source sur la piste.

autowatch = 1;
inlets = 1;
outlets = 0;

mgraphics.init();
mgraphics.relative_coords = 0;
mgraphics.autofill = 0;

// Nom de l'entrée matérielle tel qu'il apparaît dans le menu "Audio From" de Live.
// À adapter si votre Live l'affiche autrement.
var NOM_ENTREE_EXT = "Ext. In";
// Idem pour la sortie matérielle, menu "Audio To".
var NOM_SORTIE_EXT = "Ext. Out";

// Choix appliqué quand on dépatche (clic sur une case orange).
var NOM_AUCUNE_ENTREE = "No Input";
var NOM_AUCUNE_SORTIE = "Sends Only";

var mode = "input";   // "input" = onglet Entrées, "output" = onglet Sorties

var LEFT = 160;   // largeur des noms de pistes
var TOP = 130;    // hauteur des noms de sources
var BAR = 24;     // barre "Actualiser"

var pistes = [];
var colonnes = [];
var memoCanaux = { input: [], output: [] };   // canaux matériels, mémorisés dès qu'on les a vus
var cw = 28, ch = 24;
var message = "Cliquez sur Actualiser";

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

function bang() {
    actualiser();
}

function chemins(song) {
    var liste = [];
    var i;
    for (i = 0; i < song.getcount("tracks"); i++) liste.push("live_set tracks " + i);
    // les pistes de retour n'ont qu'une sortie
    if (mode === "output") {
        for (i = 0; i < song.getcount("return_tracks"); i++) liste.push("live_set return_tracks " + i);
    }
    return liste;
}

function concernee(api) {
    if (mode === "output") return entier(api, "has_audio_output") === 1;
    // entrées : pistes audio uniquement (ni MIDI, ni groupes)
    return entier(api, "has_audio_input") === 1 &&
        entier(api, "has_midi_input") !== 1 &&
        entier(api, "is_foldable") !== 1;
}

function nomExt() {
    return mode === "input" ? NOM_ENTREE_EXT : NOM_SORTIE_EXT;
}

function lireGrille() {
    var liens = chemins(new LiveAPI(null, "live_set"));
    var types = [];
    var vus = {};

    pistes = [];

    for (var i = 0; i < liens.length; i++) {
        var api = new LiveAPI(null, liens[i]);
        if (!concernee(api)) continue;

        var dispo = lire(api, "available_" + mode + "_routing_types");
        var type = lire(api, mode + "_routing_type");
        var canal = lire(api, mode + "_routing_channel");
        var ids = {};

        for (var t = 0; t < dispo.length; t++) {
            var id = String(dispo[t].identifier);
            ids[id] = true;
            if (!vus[id]) {
                vus[id] = true;
                types.push(dispo[t]);
            }
        }

        if (type.display_name === nomExt()) {
            var liste = lire(api, "available_" + mode + "_routing_channels");
            memoCanaux[mode] = [];
            for (var c = 0; c < liste.length; c++) memoCanaux[mode].push(liste[c].display_name);
        }

        pistes.push({
            chemin: liens[i],
            nom: String(api.get("name")),
            ids: ids,
            typeId: String(type.identifier),
            canal: canal.display_name
        });
    }

    // colonnes : d'abord l'entrée matérielle (canal par canal), puis les autres sources
    var canauxExt = memoCanaux[mode];
    var ext = [];
    var autres = [];
    for (var k = 0; k < types.length; k++) {
        var s = types[k];
        var sid = String(s.identifier);
        if (s.display_name === nomExt() && canauxExt.length > 0) {
            for (var j = 0; j < canauxExt.length; j++) {
                ext.push({ id: sid, canal: canauxExt[j], titre: "Ext " + canauxExt[j] });
            }
        } else if (s.display_name === nomExt()) {
            ext.push({ id: sid, canal: null, titre: s.display_name });
        } else {
            autres.push({ id: sid, canal: null, titre: s.display_name });
        }
    }
    colonnes = ext.concat(autres);

    message = pistes.length + " pistes, " + colonnes.length + (mode === "input" ? " sources" : " destinations");
    redessiner();
}

function actif(piste, col) {
    if (piste.typeId !== col.id) return false;
    return col.canal === null || piste.canal === col.canal;
}

function trouver(liste, cle, valeur) {
    for (var i = 0; i < liste.length; i++) {
        if (String(liste[i][cle]) === valeur) return liste[i];
    }
    return null;
}

function patcher_source(piste, col) {
    var api = new LiveAPI(null, piste.chemin);

    // la liste des pistes a pu changer depuis la dernière lecture
    if (String(api.get("name")) !== piste.nom) {
        actualiser();
        message = "Les pistes ont changé : grille actualisée, recliquez";
        redessiner();
        return;
    }

    // case déjà orange : on dépatche au lieu de patcher
    var retirer = actif(piste, col);
    var dispo = lire(api, "available_" + mode + "_routing_types");
    var type = retirer
        ? trouver(dispo, "display_name", mode === "input" ? NOM_AUCUNE_ENTREE : NOM_AUCUNE_SORTIE)
        : trouver(dispo, "identifier", col.id);
    if (!type) {
        actualiser();
        message = "Choix indisponible : grille actualisée";
        redessiner();
        return;
    }
    ecrire(api, mode + "_routing_type", type);

    var erreur = "";
    if (!retirer && col.canal !== null) {
        // les canaux disponibles dépendent du type : on les relit après le changement
        var canal = trouver(lire(api, "available_" + mode + "_routing_channels"), "display_name", col.canal);
        if (canal) ecrire(api, mode + "_routing_channel", canal);
        else erreur = "Canal " + col.canal + " indisponible sur " + piste.nom;
    }

    actualiser();
    if (erreur) {
        message = erreur;
        redessiner();
    }
}

function nbLignes() { return pistes.length; }
function nbColonnes() { return colonnes.length; }
function nomLigne(l) { return pistes[l].nom; }
// "Ext 1" etc. ne sont pas des pistes : pastille grise
function nomColonne(c) { return colonnes[c].titre; }
function casePossible(l, c) { return pistes[l].ids[colonnes[c].id] === true; }
function caseActive(l, c) { return actif(pistes[l], colonnes[c]); }
function clicCase(l, c) { if (casePossible(l, c)) patcher_source(pistes[l], colonnes[c]); }
function dessinerCoin(g) {}

function clicBarre(x) {
    if (x < 80) mode = "input";
    else if (x < 160) mode = "output";
    else if (x >= 260) return;
    zoom = 1; defX = 0; defY = 0;
    actualiser();   // un changement d'onglet relit aussi Live
}

function dessinerBarre() {
    bouton(4, 72, "Entrées", mode === "input");
    bouton(84, 72, "Sorties", mode === "output");
    bouton(164, 92, "Actualiser", false);
    return 270;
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
