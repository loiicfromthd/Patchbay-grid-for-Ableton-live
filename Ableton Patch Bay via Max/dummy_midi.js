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

function actualiser() {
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
    mgraphics.redraw();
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
    mgraphics.redraw();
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

function onclick(x, y) {
    if (y < BAR) {
        if (x < 100) actualiser();
        return;
    }
    if (x < LEFT || y < BAR + TOP) return;
    var d = Math.floor((x - LEFT) / cw);
    var s = Math.floor((y - BAR - TOP) / ch);
    if (d >= pistes.length || s >= nbMidi) return;
    if (actif(s, d) || possible(s, d)) basculer(s, d);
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

function paint() {
    var w = box.rect[2] - box.rect[0];
    var h = box.rect[3] - box.rect[1];
    var n = Math.max(1, pistes.length);
    cw = Math.max(16, Math.min(32, (w - LEFT) / n));
    ch = Math.max(16, Math.min(28, (h - BAR - TOP) / n));

    couleur(0.16, 0.16, 0.16);
    rect(0, 0, w, h);
    mgraphics.select_font_face("Arial");
    mgraphics.set_font_size(11);

    couleur(0.3, 0.3, 0.3);
    rect(4, 3, 92, BAR - 6);
    couleur(0.95, 0.95, 0.95);
    texte(22, 16, "Actualiser", 20);
    texte(110, 16, message, 80);
    texte(8, BAR + TOP - 24, (TYPE === "audio" ? "AUDIO" : "MIDI"), 20);
    texte(8, BAR + TOP - 8, "De (ligne) vers (colonne)", 28);

    for (var c = 0; c < pistes.length; c++) {
        mgraphics.save();
        mgraphics.translate(LEFT + c * cw + cw / 2 + 4, BAR + TOP - 6);
        mgraphics.rotate(-Math.PI / 2);
        if (pistes[c].audio) couleur(0.45, 0.75, 1.0);   // pistes audio en bleu
        else couleur(0.85, 0.85, 0.85);
        texte(0, 0, pistes[c].nom, 20);
        mgraphics.restore();
    }

    for (var s = 0; s < nbMidi; s++) {
        var y = BAR + TOP + s * ch;
        couleur(0.85, 0.85, 0.85);
        texte(8, y + ch / 2 + 4, pistes[s].nom, 24);
        for (var d = 0; d < pistes.length; d++) {
            var x = LEFT + d * cw;
            if (possible(s, d)) couleur(0.26, 0.26, 0.26);
            else couleur(0.12, 0.12, 0.12);
            rect(x + 1, y + 1, cw - 2, ch - 2);
            if (actif(s, d)) {
                couleur(1.0, 0.68, 0.2);
                rect(x + 4, y + 4, cw - 8, ch - 8);
            }
        }
    }
}
