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

function actualiser() {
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
    mgraphics.redraw();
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
        mgraphics.redraw();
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
        mgraphics.redraw();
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
        mgraphics.redraw();
    }
}

function onclick(x, y) {
    if (y < BAR) {
        if (x < 80) mode = "input";
        else if (x < 160) mode = "output";
        else if (x >= 260) return;
        actualiser();   // un changement d'onglet relit aussi Live
        return;
    }
    if (x < LEFT || y < BAR + TOP) return;

    var c = Math.floor((x - LEFT) / cw);
    var l = Math.floor((y - BAR - TOP) / ch);
    if (c >= colonnes.length || l >= pistes.length) return;
    if (!pistes[l].ids[colonnes[c].id]) return;   // case grisée

    patcher_source(pistes[l], colonnes[c]);
}

function onresize() {
    mgraphics.redraw();
}

function couleur(r, v, b) {
    mgraphics.set_source_rgba(r, v, b, 1);
}

function rect(x, y, w, h) {
    mgraphics.rectangle(x, y, w, h);
    mgraphics.fill();
}

function texte(x, y, t, max) {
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
    texte(x + 14, 16, libelle, 20);
}

function paint() {
    var w = box.rect[2] - box.rect[0];
    var h = box.rect[3] - box.rect[1];

    // les cases rétrécissent pour tenir dans la fenêtre
    cw = Math.max(16, Math.min(32, (w - LEFT) / Math.max(1, colonnes.length)));
    ch = Math.max(16, Math.min(28, (h - BAR - TOP) / Math.max(1, pistes.length)));

    couleur(0.16, 0.16, 0.16);
    rect(0, 0, w, h);

    mgraphics.select_font_face("Arial");
    mgraphics.set_font_size(11);

    bouton(4, 72, "Entrées", mode === "input");
    bouton(84, 72, "Sorties", mode === "output");
    bouton(164, 92, "Actualiser", false);
    couleur(0.95, 0.95, 0.95);
    texte(270, 16, message, 80);

    for (var c = 0; c < colonnes.length; c++) {
        mgraphics.save();
        mgraphics.translate(LEFT + c * cw + cw / 2 + 4, BAR + TOP - 6);
        mgraphics.rotate(-Math.PI / 2);
        couleur(0.85, 0.85, 0.85);
        texte(0, 0, colonnes[c].titre, 20);
        mgraphics.restore();
    }

    for (var l = 0; l < pistes.length; l++) {
        var y = BAR + TOP + l * ch;
        couleur(0.85, 0.85, 0.85);
        texte(8, y + ch / 2 + 4, pistes[l].nom, 24);

        for (var k = 0; k < colonnes.length; k++) {
            var x = LEFT + k * cw;
            if (!pistes[l].ids[colonnes[k].id]) couleur(0.12, 0.12, 0.12);
            else couleur(0.26, 0.26, 0.26);
            rect(x + 1, y + 1, cw - 2, ch - 2);

            if (actif(pistes[l], colonnes[k])) {
                couleur(1.0, 0.68, 0.2);
                rect(x + 4, y + 4, cw - 8, ch - 8);
            }
        }
    }
}
