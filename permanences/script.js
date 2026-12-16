const FUSEAU = 'Europe/Paris';

const COLONNES = [
    { name: "Nom", title: "Nom", type: "Text", optional: false, description: "Personne de permanence. Vide : créneau à pourvoir. Seule colonne lue pour savoir si le créneau est pourvu, et seule colonne modifiée par le widget." },
    { name: "Debut", title: "Début", type: "DateTime", optional: false, description: "Date et heure de début du créneau" },
    { name: "Fin", title: "Fin", type: "DateTime", optional: false, description: "Date et heure de fin du créneau" },
];

// Hors de Grist (fichier ouvert directement, ou ?demo), le widget tourne sur des données fictives
const MODE_DEMO = typeof grist === 'undefined' || window.self === window.top || new URLSearchParams(location.search).has('demo');

// Dernier nom saisi sur ce poste : pré-remplit la saisie et repère « mes » permanences
const CLE_NOM = 'permanences-nom';

const JOURS_SEMAINE = 7;

// Plage horaire toujours affichée (minutes depuis minuit) : permanences du lundi au vendredi,
// 8h30–12h30 et 14h–18h. Élargie automatiquement si un créneau en sort.
const PLAGE_DEFAUT = { debut: 8 * 60, fin: 18 * 60 };

let creneaux = [];                  // { id, nom, debut, fin }, triés par début
let lundi = cleLundi(cleJour(new Date()));
let idEdition = null;               // créneau dont la fenêtre de saisie est ouverte
let idSelectionne = null;
let enregistrementEnCours = false;
let minuterieToast = null;

const $ = id => document.getElementById(id);

const source = MODE_DEMO ? creerSourceDemo() : creerSourceGrist();

brancherInterface();

source.demarrer((records, colonnesOk) => {
    $('message').hidden = colonnesOk;
    $('message').textContent = colonnesOk ? '' : 'Associez les colonnes Nom, Début et Fin dans le panneau de configuration du widget.';
    creneaux = (records || [])
        .map(r => ({ id: r.id, nom: texte(r.Nom), debut: versDate(r.Debut), fin: versDate(r.Fin) }))
        .filter(c => c.debut)
        .sort((a, b) => a.debut - b.debut);
    // La ligne en cours de saisie a pu disparaître (filtre, suppression)
    if (idEdition !== null && !creneaux.some(c => c.id === idEdition)) {
        fermerEdition();
    }
    afficher();
});

// ---------- Sources de données ----------

function creerSourceGrist() {
    let mappings = null;
    const versColonnes = champs => Object.fromEntries(Object.entries(champs).map(([nom, valeur]) => [mappings[nom], valeur]));

    return {
        demarrer(surDonnees) {
            // Accès complet : le widget écrit dans la colonne Nom
            grist.ready({ requiredAccess: 'full', columns: COLONNES, allowSelectBy: true });
            grist.onRecords((records, nouvellesMappings) => {
                mappings = nouvellesMappings;
                const lignes = grist.mapColumnNames(records);
                surDonnees(lignes ? lignes.map((r, i) => ({ ...r, id: records[i].id })) : [], Boolean(lignes));
            });
        },

        // Relit le créneau juste avant d'écrire : évite d'écraser une inscription faite entre-temps
        async lire(rowId) {
            const record = await grist.fetchSelectedRecord(rowId);
            const colonnes = record ? grist.mapColumnNames(record) : null;
            return colonnes ? { nom: texte(colonnes.Nom) } : null;
        },

        async enregistrerNom(rowId, nom) {
            await grist.selectedTable.update({ id: rowId, fields: versColonnes({ Nom: nom }) });
        },

        selectionner(rowId) {
            grist.setCursorPos({ rowId }).catch(() => {});
        },
    };
}

function creerSourceDemo() {
    // Date à J+jours (depuis le lundi de la semaine en cours), à h:m heure de Paris
    const lundiCourant = new Date(cleLundi(cleJour(new Date())) + 'T12:00:00Z');
    const date = (jours, h, m = 0) => {
        const d = new Date(lundiCourant);
        d.setUTCDate(d.getUTCDate() + jours);
        d.setUTCHours(h, m, 0, 0);
        const decalage = new Date(d.toLocaleString('en-US', { timeZone: FUSEAU })) - new Date(d.toLocaleString('en-US', { timeZone: 'UTC' }));
        return new Date(d.getTime() - decalage);
    };
    const noms = ['MARTIN', 'NGUYEN', 'BERNARD', 'PETIT', 'ROUSSEAU'];
    const records = [];
    let id = 1;
    for (let semaine = -1; semaine <= 2; semaine++) {
        for (let jour = 0; jour < 5; jour++) {
            for (const [[h1, m1], [h2, m2]] of [[[8, 30], [12, 30]], [[14, 0], [18, 0]]]) {
                const n = semaine * 10 + jour * 2 + (h1 > 12 ? 1 : 0);
                const libre = semaine >= 0 && (n * 7) % 5 === 0;
                records.push({
                    id: id++,
                    Debut: date(semaine * 7 + jour, h1, m1),
                    Fin: date(semaine * 7 + jour, h2, m2),
                    Nom: libre || semaine === 2 ? '' : noms[((n % noms.length) + noms.length) % noms.length],
                });
            }
        }
    }

    let surDonnees = null;
    const publier = () => surDonnees(records.map(r => ({ ...r })), true);

    return {
        demarrer(rappel) {
            surDonnees = rappel;
            publier();
        },
        async lire(rowId) {
            const r = records.find(x => x.id === rowId);
            return r ? { nom: r.Nom } : null;
        },
        async enregistrerNom(rowId, nom) {
            await new Promise(resolve => setTimeout(resolve, 250));
            records.find(x => x.id === rowId).Nom = nom;
            publier();
        },
        selectionner() {},
    };
}

// ---------- Dates (toujours exprimées dans le fuseau de Paris) ----------

function versDate(valeur) {
    if (valeur instanceof Date) {
        return isNaN(valeur.getTime()) ? null : valeur;
    }
    if (typeof valeur === 'number') {
        return new Date(valeur * 1000);
    }
    return null;
}

// Clé "AAAA-MM-JJ" du jour de la date, à Paris
function cleJour(date) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function decalerJour(cle, nbJours) {
    const date = new Date(cle + 'T12:00:00Z');
    date.setUTCDate(date.getUTCDate() + nbJours);
    return date.toISOString().slice(0, 10);
}

function cleLundi(cle) {
    const jour = new Date(cle + 'T12:00:00Z').getUTCDay();   // 0 = dimanche
    return decalerJour(cle, -((jour + 6) % 7));
}

function heure(date) {
    return date.toLocaleTimeString('fr-FR', { timeZone: FUSEAU, hour: '2-digit', minute: '2-digit' }).replace(':', 'h');
}

// "lundi 14" / "14 déc." / "14 décembre 2026" selon les options
function formatJour(cle, options) {
    return new Date(cle + 'T12:00:00Z').toLocaleDateString('fr-FR', { timeZone: 'UTC', ...options });
}

// "Semaine du 14 au 20 décembre 2026", "Semaine du 28 décembre 2026 au 3 janvier 2027"
function libelleSemaine(debut) {
    const fin = decalerJour(debut, JOURS_SEMAINE - 1);
    const memeAnnee = debut.slice(0, 4) === fin.slice(0, 4);
    const memeMois = memeAnnee && debut.slice(5, 7) === fin.slice(5, 7);
    const optionsDebut = memeMois ? { day: 'numeric' } : memeAnnee ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' };
    return `Semaine du ${formatJour(debut, optionsDebut)} au ${formatJour(fin, { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

// "9h00 – 12h00" ; la date de fin n'est précisée que si le créneau se termine un autre jour
function libelleHoraire(creneau) {
    if (!creneau.fin) {
        return heure(creneau.debut);
    }
    const autreJour = cleJour(creneau.fin) !== cleJour(creneau.debut);
    const fin = autreJour ? `${formatJour(cleJour(creneau.fin), { weekday: 'short', day: 'numeric' })} ${heure(creneau.fin)}` : heure(creneau.fin);
    return `${heure(creneau.debut)} – ${fin}`;
}

// Minutes depuis minuit, à Paris
function minutesParis(date) {
    const parties = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
    const valeur = type => Number(parties.find(p => p.type === type).value);
    return valeur('hour') * 60 + valeur('minute');
}

// Position du créneau dans sa journée (minutes). Un créneau qui se termine un autre jour est coupé à minuit.
function bornes(creneau) {
    const debut = minutesParis(creneau.debut);
    let fin = debut + 30;
    if (creneau.fin && creneau.fin > creneau.debut) {
        fin = cleJour(creneau.fin) !== cleJour(creneau.debut) ? 24 * 60 : minutesParis(creneau.fin);
    }
    return { debut, fin: Math.max(fin, debut + 15) };
}

// Heures pleines couvrant la plage par défaut et tous les créneaux de la semaine affichée
function plageHoraire(liste) {
    const toutes = [PLAGE_DEFAUT, ...liste.map(bornes)];
    return {
        debut: Math.floor(Math.min(...toutes.map(b => b.debut)) / 60) * 60,
        fin: Math.ceil(Math.max(...toutes.map(b => b.fin)) / 60) * 60,
    };
}

// Créneaux d'un même jour qui se chevauchent : placés côte à côte. Retourne id -> { voie, nbVoies }.
function voies(liste) {
    const positions = new Map();
    let groupe = [];
    let finGroupe = -1;
    const clore = () => {
        const nbVoies = Math.max(...groupe.map(g => g.voie)) + 1;
        groupe.forEach(g => positions.set(g.id, { voie: g.voie, nbVoies }));
        groupe = [];
    };
    liste.forEach(creneau => {                                 // liste triée par début
        const { debut, fin } = bornes(creneau);
        if (groupe.length && debut >= finGroupe) {
            clore();
        }
        const occupees = groupe.filter(g => g.fin > debut).map(g => g.voie);
        let voie = 0;
        while (occupees.includes(voie)) {
            voie++;
        }
        groupe.push({ id: creneau.id, voie, fin });
        finGroupe = Math.max(finGroupe, fin);
    });
    if (groupe.length) {
        clore();
    }
    return positions;
}

// ---------- État d'un créneau ----------

function texte(valeur) {
    return valeur === null || valeur === undefined ? '' : String(valeur).trim();
}

function normaliser(nom) {
    return nom.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function lireNomMemorise() {
    try {
        return localStorage.getItem(CLE_NOM) || '';
    } catch (e) {
        return '';
    }
}

function memoriserNom(nom) {
    try {
        localStorage.setItem(CLE_NOM, nom);
    } catch (e) {
        // Stockage indisponible : le nom ne sera simplement pas pré-rempli la prochaine fois
    }
}

function estPasse(creneau) {
    return (creneau.fin || creneau.debut) < new Date();
}

function estAPourvoir(creneau) {
    return !creneau.nom;
}

function etat(creneau) {
    // Tous les créneaux sont ouverts : seul le nom dit s'il est pourvu
    if (!creneau.nom) {
        return 'libre';
    }
    const moi = lireNomMemorise();
    return moi && normaliser(moi) === normaliser(creneau.nom) ? 'moi' : 'pris';
}

// ---------- Affichage ----------

function echapper(valeur) {
    return String(valeur).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function afficher() {
    $('titre-semaine').textContent = libelleSemaine(lundi);

    const aujourdhui = cleJour(new Date());
    const jours = Array.from({ length: JOURS_SEMAINE }, (_, i) => decalerJour(lundi, i));
    const parJour = new Map(jours.map(cle => [cle, []]));
    creneaux.forEach(c => parJour.get(cleJour(c.debut))?.push(c));

    // Samedi et dimanche n'apparaissent que s'ils ont des créneaux
    const affiches = jours.filter((cle, i) => i < 5 || parJour.get(cle).length > 0);

    // Grille horaire : la plage de la semaine occupe toute la hauteur disponible
    const plage = plageHoraire(affiches.flatMap(cle => parJour.get(cle)));
    const duree = plage.fin - plage.debut;
    const pourcent = minutes => `${((minutes - plage.debut) / duree * 100).toFixed(3)}%`;
    const heures = Array.from({ length: duree / 60 + 1 }, (_, i) => plage.debut / 60 + i);

    const semaine = $('semaine');
    semaine.style.setProperty('--nb-jours', affiches.length);
    semaine.style.setProperty('--nb-heures', duree / 60);
    semaine.innerHTML = `
        <div class="graduations" aria-hidden="true">
            <div class="jour-titre"></div>
            <div class="jour-corps">
                ${heures.map(h => `<span class="graduation" style="top:${pourcent(h * 60)}">${h}h</span>`).join('')}
            </div>
        </div>` + affiches.map(cle => {
        const positions = voies(parJour.get(cle));
        // Pastille sur le jour s'il reste des créneaux à pourvoir à venir
        const nbLibres = parJour.get(cle).filter(c => estAPourvoir(c) && !estPasse(c)).length;
        const pastille = nbLibres
            ? `<span class="jour-pastille" title="${nbLibres} créneau${nbLibres > 1 ? 'x' : ''} à pourvoir">${nbLibres}</span>`
            : '';
        return `
        <section class="jour${cle === aujourdhui ? ' aujourdhui' : ''}${cle < aujourdhui ? ' jour-passe' : ''}">
            <h2 class="jour-titre">
                <span class="jour-nom">${pastille}${echapper(majuscule(formatJour(cle, { weekday: 'long' })))}</span>
                <span class="jour-date">${echapper(formatJour(cle, { day: 'numeric', month: 'short' }))}</span>
            </h2>
            <div class="jour-corps">
                ${parJour.get(cle).map(c => carteCreneau(c, { ...positions.get(c.id), ...bornesEnPourcent(c) })).join('')}
            </div>
        </section>`;
    }).join('');

    function bornesEnPourcent(creneau) {
        const { debut, fin } = bornes(creneau);
        return { haut: pourcent(debut), hauteur: `${((fin - debut) / duree * 100).toFixed(3)}%` };
    }

    majProchainLibre();
}

// position : { haut, hauteur, voie, nbVoies } dans la grille horaire
function carteCreneau(creneau, position) {
    const e = etat(creneau);
    const classes = ['creneau', `etat-${e}`, estPasse(creneau) ? 'passe' : '', creneau.id === idSelectionne ? 'selectionne' : ''].filter(Boolean).join(' ');
    const style = `--haut:${position.haut};--hauteur:${position.hauteur};--voie:${position.voie};--nb-voies:${position.nbVoies}`;
    const libelleNom = e === 'libre' ? 'À pourvoir' : creneau.nom;
    // Créneau à pourvoir : l'indication « Cliquez ici » apparaît au survol, sans infobulle
    const titre = {
        libre: '',
        moi: 'Votre permanence — cliquer pour modifier ou libérer',
        pris: 'Cliquer pour modifier ou libérer',
    }[e];

    return `
        <article class="${classes}" style="${style}" data-id="${creneau.id}"${titre ? ` title="${echapper(titre)}"` : ''} tabindex="0" role="button" aria-label="${echapper(`${libelleHoraire(creneau)} : ${libelleNom}`)}">
            <div class="creneau-horaire">${echapper(libelleHoraire(creneau))}</div>
            <div class="creneau-nom">${e === 'libre' ? '<span class="icone-libre" aria-hidden="true">+</span>' : ''}${echapper(libelleNom)}</div>
            ${e === 'libre' ? '<span class="creneau-indication" aria-hidden="true">Cliquez ici</span>' : ''}
        </article>`;
}

// Créneaux à pourvoir de la semaine affichée, encore à venir
function libresDeLaSemaine() {
    const maintenant = new Date();
    const fin = decalerJour(lundi, JOURS_SEMAINE);
    return creneaux.filter(c => {
        const jour = cleJour(c.debut);
        return jour >= lundi && jour < fin && estAPourvoir(c) && !estPasse(c);
    });
}

// Compteur de la semaine affichée ; « Semaine complète » quand tout est pourvu.
// Masqué quand la semaine n'a aucun créneau à venir.
function majProchainLibre() {
    const libres = libresDeLaSemaine();
    const fin = decalerJour(lundi, JOURS_SEMAINE);
    const aVenir = creneaux.some(c => cleJour(c.debut) >= lundi && cleJour(c.debut) < fin && !estPasse(c));
    const bouton = $('prochain-libre');
    bouton.hidden = !aVenir;
    bouton.disabled = libres.length === 0;
    bouton.classList.toggle('complet', libres.length === 0);
    bouton.textContent = libres.length
        ? `${libres.length} créneau${libres.length > 1 ? 'x' : ''} à pourvoir cette semaine`
        : '✓ Semaine complète';
}

// ---------- Interactions ----------

function brancherInterface() {
    $('semaine-precedente').addEventListener('click', () => changerSemaine(decalerJour(lundi, -JOURS_SEMAINE)));
    $('semaine-suivante').addEventListener('click', () => changerSemaine(decalerJour(lundi, JOURS_SEMAINE)));
    $('aujourdhui').addEventListener('click', () => changerSemaine(cleLundi(cleJour(new Date()))));

    // Va à la semaine du prochain créneau à pourvoir (le suivant à chaque clic) et ouvre la saisie
    // Ouvre le prochain créneau à pourvoir de la semaine (le suivant à chaque clic)
    $('prochain-libre').addEventListener('click', () => {
        const libres = libresDeLaSemaine();
        if (!libres.length) {
            return;
        }
        const courant = libres.findIndex(c => c.id === idSelectionne);
        const cible = libres[(courant + 1) % libres.length];
        ouvrirEdition(cible.id);
        document.querySelector(`.creneau[data-id="${cible.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });

    const semaine = $('semaine');
    semaine.addEventListener('click', e => {
        const carte = e.target.closest('.creneau');
        if (carte) {
            activerCarte(Number(carte.dataset.id));
        }
    });

    semaine.addEventListener('keydown', e => {
        const carte = e.target.classList?.contains('creneau') ? e.target : null;
        if (carte && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            activerCarte(Number(carte.dataset.id));
        }
    });

    // Fenêtre de saisie
    const fenetre = $('fenetre');
    $('fenetre-formulaire').addEventListener('submit', e => {
        e.preventDefault();
        enregistrer(idEdition, texte($('fenetre-nom').value));
    });
    $('fenetre-liberer').addEventListener('click', () => enregistrer(idEdition, ''));
    $('fenetre-annuler').addEventListener('click', () => fenetre.close());
    // Clic à côté de la fenêtre (sur le fond assombri) : fermeture
    fenetre.addEventListener('click', e => {
        if (e.target === fenetre && !enregistrementEnCours) {
            fenetre.close();
        }
    });
    // Échap pendant l'enregistrement : la fenêtre reste ouverte jusqu'à la fin
    fenetre.addEventListener('cancel', e => {
        if (enregistrementEnCours) {
            e.preventDefault();
        }
    });
    fenetre.addEventListener('close', () => {
        const id = idEdition;
        idEdition = null;
        document.querySelector(`.creneau[data-id="${id}"]`)?.focus({ preventScroll: true });
    });
}

function changerSemaine(nouveauLundi) {
    lundi = nouveauLundi;
    afficher();
}

function activerCarte(id) {
    const creneau = creneaux.find(c => c.id === id);
    if (!creneau) {
        return;
    }
    source.selectionner(id);
    ouvrirEdition(id);
}

// "Lundi 14 décembre 2026 · 08h30 – 12h30"
function libelleCreneauComplet(creneau) {
    const jour = formatJour(cleJour(creneau.debut), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return `${majuscule(jour)} · ${libelleHoraire(creneau)}`;
}

function majuscule(texte) {
    return texte.charAt(0).toUpperCase() + texte.slice(1);
}

function ouvrirEdition(id) {
    const creneau = creneaux.find(c => c.id === id);
    if (!creneau) {
        return;
    }
    idEdition = id;
    idSelectionne = id;
    afficher();

    const pris = Boolean(creneau.nom);
    $('fenetre-titre').textContent = pris ? 'Modifier la permanence' : 'S’inscrire à la permanence';
    $('fenetre-creneau').textContent = libelleCreneauComplet(creneau);
    $('fenetre-actuel').hidden = !pris;
    $('fenetre-actuel').textContent = pris ? `Inscrit·e : ${creneau.nom}` : '';
    $('fenetre-liberer').hidden = !pris;
    $('fenetre-valider').textContent = pris ? 'Enregistrer' : 'S’inscrire';
    const saisie = $('fenetre-nom');
    saisie.value = creneau.nom || lireNomMemorise();
    bloquerFenetre(false);

    const fenetre = $('fenetre');
    if (!fenetre.open) {
        fenetre.showModal();
    }
    saisie.focus();
    saisie.select();
}

function bloquerFenetre(bloquee) {
    ['fenetre-nom', 'fenetre-liberer', 'fenetre-annuler', 'fenetre-valider'].forEach(id => { $(id).disabled = bloquee; });
}

function fermerEdition() {
    if ($('fenetre').open) {
        $('fenetre').close();
    }
}

async function enregistrer(id, nom) {
    const creneau = creneaux.find(c => c.id === id);
    if (!creneau || enregistrementEnCours) {
        return;
    }
    if (nom === creneau.nom) {
        fermerEdition();
        return;
    }

    enregistrementEnCours = true;
    bloquerFenetre(true);
    try {
        // Le créneau a pu être pris ou libéré depuis l'affichage (autre utilisateur)
        const actuel = await source.lire(id);
        if (!actuel) {
            throw new Error('créneau introuvable');
        }
        if (actuel.nom !== creneau.nom) {
            terminer(actuel.nom ? `Ce créneau vient d’être pris par ${actuel.nom}.` : 'Ce créneau vient d’être libéré.');
            return;
        }
        if (nom) {
            memoriserNom(nom);
        }
        await source.enregistrerNom(id, nom);
        terminer(nom ? `${nom} inscrit·e.` : 'Créneau libéré.');
    } catch (e) {
        console.error('Enregistrement impossible :', e);
        // La fenêtre reste ouverte : la saisie n'est pas perdue
        enregistrementEnCours = false;
        bloquerFenetre(false);
        toast('Enregistrement impossible. Vérifiez que le widget a l’accès complet au document.');
    }

    function terminer(message) {
        enregistrementEnCours = false;
        fermerEdition();
        afficher();
        toast(message);
    }
}

function toast(message) {
    const el = $('toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(minuterieToast);
    minuterieToast = setTimeout(() => { el.hidden = true; }, 3500);
}
