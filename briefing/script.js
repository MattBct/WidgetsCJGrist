const FUSEAU = 'Europe/Paris';

const COLONNES = [
    { name: "id_rdv_clinique", title: "Identifiant du RDV", type: "Text", optional: false },
    { name: "Nom_patient", title: "Nom du patient", type: "Text", optional: false },
    { name: "Prenom_patient", title: "Prénom du patient", type: "Text", optional: false },
    { name: "Telephone_patient", title: "Téléphone du patient", type: "Text", optional: true },
    { name: "Mail_patient", title: "Mail du patient", type: "Text", optional: true },
    { name: "Motif_RDV", title: "Motif détaillé", type: "Text", optional: false, description: "Motif rédigé par le patient (affiché sur la feuille d'émargement)" },
    { name: "Motifs_standardises", title: "Motifs standardisés", type: "ChoiceList,Text", optional: true, description: "Motifs standardisés (colonne Choix multiples), affichés en pastilles" },
    { name: "Creneau_RDV_1", title: "Créneau RDV 1", type: "DateTime", optional: false, description: "Créneau horaire du premier rendez-vous" },
    { name: "Lieu_RDV_1", title: "Lieu RDV 1", type: "Ref,Text,Choice", optional: false, description: "Salle du premier rendez-vous (colonne Référence, ou colonne formule texte ex. $Lieu_RDV_1.Nom pour afficher le nom de la salle)" },
    { name: "Creneau_RDV_2", title: "Créneau RDV 2", type: "DateTime", optional: false, description: "Créneau horaire du deuxième rendez-vous" },
    { name: "Lieu_RDV_2", title: "Lieu RDV 2", type: "Ref,Text,Choice", optional: false, description: "Salle du deuxième rendez-vous (colonne Référence, ou colonne formule texte ex. $Lieu_RDV_2.Nom pour afficher le nom de la salle)" },
    { name: "Visioconference", title: "Visioconférence", type: "Bool", optional: true, description: "RDV en visioconférence (affiche une vignette Visio, le RDV reste dans sa salle)" },
    { name: "Cliniciens_briefing", title: "Cliniciens (briefing)", type: "Any,RefList,Text", optional: true, description: "Colonne formule donnant le label, le téléphone, le mail, le niveau (EA, L3, M1, M2) et la signature de la charte de déontologie (colonne booléenne obligatoire) de chaque clinicien : [[c.Label, c.Telephone, c.Mail, c.Niveau, c.Charte_signee] for c in $Cliniciens_affectes]" },
    { name: "Commentaires", title: "Commentaires", type: "Text", optional: true, description: "Commentaires affichés sur la feuille d'émargement" },
    { name: "Etudiant", title: "RDV étudiant (CVEC)", type: "Bool", optional: true, description: "Si coché, affiche le logo « Financé par la CVEC »" },
    { name: "Partenariat_Fragile_X", title: "RDV partenariat Fragile X France", type: "Bool", optional: true, description: "Si coché, affiche le logo Fragile X France" },
    { name: "Statut_RDV", title: "Statut de la demande", type: "Choice,Text", optional: true, description: "Les RDV « Créneaux proposés » (non confirmés par le patient) sont affichés en gris pointillé" },
];

// Statut écrit par le widget gestion_demandes_RDV : créneaux proposés au patient, pas encore confirmés
const STATUT_PROPOSE = 'Créneaux proposés';
const LIBELLE_PROPOSE = 'À confirmer';

// Charte de déontologie non signée : alerte affichée à côté du nom du clinicien
const LIBELLE_CHARTE = 'Charte non signée';
const TITRE_CHARTE = 'Charte de déontologie non signée';

// Nombre minimal de lignes clinicien par RDV : complété par des lignes vierges à remplir à la main
const NB_LIGNES_CLINICIENS_MIN = 5;

// Mêmes couleurs que le widget calendrier
const CRENEAUX_RDV = [
    { ordre: 1, date: "Creneau_RDV_1", lieu: "Lieu_RDV_1", badge: "RDV 1", label: "Premier RDV (initial)", classe: "rdv-1" },
    { ordre: 2, date: "Creneau_RDV_2", lieu: "Lieu_RDV_2", badge: "RDV 2", label: "Second RDV (restitution)", classe: "rdv-2" },
];

// Icône caméra (SVG inline : rendu identique à l'écran et à l'impression, contrairement aux emojis)
const ICONE_VISIO = '<svg class="icone-visio" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10.5 22 7v10l-6-3.5z"/></svg>';

// Délai attendu entre le premier et le second RDV d'un même dossier
const DELAI_ATTENDU_JOURS = 14;

const SANS_SALLE = { cle: "__sans_salle", libelle: "Sans salle", ordre: 1 };

let dossiers = [];
let jourSelectionne = cleJour(new Date());
let rowIdSelectionne = null;
// Version minimisée (destinée à l'EDARA) : briefing réduit aux horaires, aux salles, aux identifiants
// de RDV et aux noms des patients et des cliniciens. Coordonnées, motifs, commentaires, partenariats,
// suivi inter-RDV et information sur les chartes de déontologie sont masqués, à l'écran comme dans le PDF.
let modeMinimise = false;

grist.ready({
    requiredAccess: 'read table',
    columns: COLONNES,
    allowSelectBy: true,
});

grist.onRecords((records) => {
    dossiers = grist.mapColumnNames(records) || [];
    afficherBriefing();
});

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

function heure(date) {
    return date.toLocaleTimeString('fr-FR', { timeZone: FUSEAU, hour: '2-digit', minute: '2-digit' }).replace(':', 'h');
}

function decalerJour(cle, nbJours) {
    const date = new Date(cle + 'T12:00:00Z');
    date.setUTCDate(date.getUTCDate() + nbJours);
    return date.toISOString().slice(0, 10);
}

// "mar. 13/10 à 14h00"
function libelleCreneauCourt(date) {
    const jour = date.toLocaleDateString('fr-FR', { timeZone: FUSEAU, weekday: 'short', day: '2-digit', month: '2-digit' });
    return `${jour} à ${heure(date)}`;
}

// Nombre de jours calendaires (à Paris) entre deux dates
function joursEntre(debut, fin) {
    return Math.round((new Date(cleJour(fin) + 'T12:00:00Z') - new Date(cleJour(debut) + 'T12:00:00Z')) / 86400000);
}

// Autre RDV du dossier (le second pour un premier RDV, et inversement) et alerte si le délai entre les deux
// n'est pas de deux semaines. Pas d'alerte quand l'autre RDV n'est pas encore programmé.
function getSuiviRdv(dossier, creneau) {
    const autre = CRENEAUX_RDV.find(c => c.ordre !== creneau.ordre);
    const debutAutre = versDate(dossier[autre.date]);
    const texte = debutAutre ? `${autre.badge} : ${libelleCreneauCourt(debutAutre)}` : `${autre.badge} : non programmé`;

    const rdv1 = versDate(dossier[CRENEAUX_RDV[0].date]);
    const rdv2 = versDate(dossier[CRENEAUX_RDV[1].date]);
    const alerte = rdv1 && rdv2 && joursEntre(rdv1, rdv2) !== DELAI_ATTENDU_JOURS ? 'RDV 2 décalé' : '';
    return { texte, alerte, programme: Boolean(debutAutre) };
}

// "Lundi 28 septembre 2026"
function libelleJour(cle) {
    const texte = new Date(cle + 'T12:00:00Z').toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return texte.charAt(0).toUpperCase() + texte.slice(1);
}

// ---------- Références (salles, cliniciens) ----------

// Une référence peut arriver sous forme d'identifiant, d'objet Reference ({tableId, rowId})
// ou d'enregistrement développé ; une colonne texte donne directement le libellé.
// Retourne { id, libelle } (libelle vide si Grist ne transmet que l'identifiant), ou null.
function lireReference(valeur) {
    if (valeur === null || valeur === undefined || valeur === '' || valeur === 0) {
        return null;
    }
    if (typeof valeur === 'number') {
        return { id: String(valeur), libelle: '' };
    }
    if (typeof valeur === 'object') {
        const id = valeur.rowId ?? valeur.id;
        if (!id) {
            return null;
        }
        const libelle = Object.entries(valeur).find(([cle, v]) => !['tableId', 'rowId', 'id'].includes(cle) && typeof v === 'string' && v.trim())?.[1];
        return { id: String(id), libelle: libelle || '' };
    }
    const texte = String(valeur).trim();
    return texte ? { id: texte, libelle: texte } : null;
}

function getSalle(valeur) {
    const reference = lireReference(valeur);
    if (!reference) {
        return SANS_SALLE;
    }
    return { cle: reference.id, libelle: reference.libelle || `Salle ${reference.id}`, ordre: 0 };
}

function texteSimple(valeur) {
    return String(valeur ?? '').trim();
}

// Vrai si la valeur booléenne (ou son équivalent textuel) vaut oui : la charte n'est signée que si
// la colonne le dit explicitement, un champ vide ou absent déclenche l'alerte.
function estVrai(valeur) {
    if (typeof valeur === 'boolean') {
        return valeur;
    }
    if (typeof valeur === 'number') {
        return valeur !== 0;
    }
    return ['true', 'vrai', 'oui', 'yes', 'signee', 'signée', '1', 'x'].includes(texteSimple(valeur).toLowerCase());
}

// Liste de cliniciens -> [{ label, telephone, mail, niveau, charte }]. Formats acceptés pour chaque clinicien :
// - liste [label, téléphone, mail, niveau, charte signée] (colonne formule conseillée : les champs restent liés à la bonne personne) ;
// - texte "Label | Téléphone | Mail | Niveau | Charte signée" (une ligne par clinicien) ou label seul ;
// - référence brute (RefList) : seul l'identifiant est connu.
function getCliniciens(valeur) {
    if (valeur === null || valeur === undefined || valeur === '') {
        return [];
    }
    const elements = Array.isArray(valeur) ? valeur : String(valeur).split(/[\n;]/);
    return elements.map(element => {
        const champs = Array.isArray(element) ? element
            : typeof element === 'string' ? element.split('|')
            : null;
        if (champs) {
            const [label, telephone, mail, niveau, charte] = champs;
            return {
                label: texteSimple(label), telephone: texteSimple(telephone), mail: texteSimple(mail),
                niveau: texteSimple(niveau).toUpperCase(), charte: estVrai(charte),
            };
        }
        const reference = lireReference(element);
        return reference ? { label: reference.libelle || `Clinicien n°${reference.id}`, telephone: '', mail: '', niveau: '', charte: false } : null;
    }).filter(clinicien => clinicien && clinicien.label);
}

// Liste de choix (ChoiceList décodée, liste encodée ['L', ...] ou texte séparé par virgules)
function lireListe(valeur) {
    if (Array.isArray(valeur)) {
        return (valeur[0] === 'L' ? valeur.slice(1) : valeur).map(v => String(v).trim()).filter(Boolean);
    }
    if (typeof valeur === 'string') {
        return valeur.split(/[,;\n]/).map(v => v.trim()).filter(Boolean);
    }
    return [];
}

function comparerSalles(a, b) {
    return a.ordre - b.ordre || a.libelle.localeCompare(b.libelle, 'fr', { numeric: true });
}

// ---------- Données du jour ----------

function getRdvDuJour(cle) {
    const rdvs = [];
    dossiers.forEach(dossier => {
        CRENEAUX_RDV.forEach(creneau => {
            const debut = versDate(dossier[creneau.date]);
            if (!debut || cleJour(debut) !== cle) {
                return;
            }
            rdvs.push({
                rowId: dossier.id,
                creneau: creneau,
                debut: debut,
                horaire: heure(debut),
                salle: getSalle(dossier[creneau.lieu]),
                identifiant: dossier.id_rdv_clinique || '',
                nom: String(dossier.Nom_patient || '').toUpperCase(),
                prenom: dossier.Prenom_patient || '',
                telephone: dossier.Telephone_patient || '',
                mail: dossier.Mail_patient || '',
                motif: String(dossier.Motif_RDV || '').trim(),
                motifsStandardises: lireListe(dossier.Motifs_standardises),
                visio: dossier.Visioconference === true,
                cvec: dossier.Etudiant === true,
                fragileX: dossier.Partenariat_Fragile_X === true,
                propose: String(dossier.Statut_RDV ?? '').trim() === STATUT_PROPOSE,
                cliniciens: getCliniciens(dossier.Cliniciens_briefing),
                commentaires: String(dossier.Commentaires || '').trim(),
                suivi: getSuiviRdv(dossier, creneau),
            });
        });
    });
    return rdvs.sort((a, b) => a.debut - b.debut || a.creneau.ordre - b.creneau.ordre);
}

// Nombre de cliniciens distincts mobilisés dans la journée (un clinicien peut tenir plusieurs RDV)
function compterCliniciens(rdvs) {
    return new Set(rdvs.flatMap(rdv => rdv.cliniciens.map(clinicien => clinicien.label.toLocaleLowerCase('fr')))).size;
}

// Salles occupées par les RDV du jour, triées par nom
function getSallesDuJour(rdvs) {
    const salles = [];
    rdvs.forEach(rdv => {
        if (!salles.find(s => s.cle === rdv.salle.cle)) {
            salles.push(rdv.salle);
        }
    });
    return salles.sort(comparerSalles);
}

// Ordre de la feuille d'émargement (HTML et PDF) : par heure, puis par salle
function trierRdvEmargement(rdvs, salles) {
    const ordreSalle = salle => salles.findIndex(s => s.cle === salle.cle);
    return [...rdvs].sort((a, b) => a.debut - b.debut || ordreSalle(a.salle) - ordreSalle(b.salle));
}

// ---------- Rendu ----------

function echapper(texte) {
    return String(texte ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function plur(n, singulier, pluriel) {
    return Math.abs(n) <= 1 ? singulier : (pluriel ?? singulier + 's');
}

function afficherBriefing() {
    document.getElementById('jour').value = jourSelectionne;
    afficherBandeDates();
    document.getElementById('titre-date').textContent = libelleJour(jourSelectionne);
    document.title = `Briefing RDV du jour${modeMinimise ? ' (version minimisée)' : ''} - ${libelleJour(jourSelectionne)}`;
    document.getElementById('mode-minimise').setAttribute('aria-pressed', String(modeMinimise));
    document.getElementById('bandeau-mention').hidden = !modeMinimise;
    document.getElementById('mention-minimisee').hidden = !modeMinimise;

    const rdvs = getRdvDuJour(jourSelectionne);
    const salles = getSallesDuJour(rdvs);
    document.getElementById('generer-pdf').disabled = rdvs.length === 0;
    const horaires = [...new Set(rdvs.map(rdv => rdv.horaire))];

    document.getElementById('synthese').innerHTML = renderSynthese(rdvs, salles, horaires);
    document.getElementById('cliniciens').innerHTML = rdvs.length > 0 ? renderAnnuaire(trierRdvEmargement(rdvs, salles)) : '';
    document.getElementById('occupation').innerHTML = rdvs.length > 0
        ? renderTableau(rdvs, salles, horaires)
        : `<div class="vide-journee">
                <img src="facade_rouge.png" alt="" class="vide-illustration">
                Aucun RDV prévu le ${echapper(libelleJour(jourSelectionne).toLowerCase())}.
            </div>`;
    document.getElementById('emargement').innerHTML = rdvs.length > 0
        ? renderEmargement(rdvs, salles)
        : '';
}

function renderSynthese(rdvs, salles, horaires) {
    const nbRdv1 = rdvs.filter(rdv => rdv.creneau.ordre === 1).length;
    const nbRdv2 = rdvs.filter(rdv => rdv.creneau.ordre === 2).length;
    const nbSalles = salles.filter(s => s !== SANS_SALLE).length;
    const nbVisio = rdvs.filter(rdv => rdv.visio).length;
    const nbProposes = rdvs.filter(rdv => rdv.propose).length;
    const nbCliniciens = compterCliniciens(rdvs);
    const plage = horaires.length > 0 ? `${horaires[0]} → ${horaires[horaires.length - 1]}` : '—';

    const legende = CRENEAUX_RDV.map(c => `<span class="legende-item"><span class="pastille ${c.classe}"></span>${echapper(c.label)}</span>`).join('')
        + (nbProposes > 0 ? `<span class="legende-item"><span class="pastille propose"></span>Créneaux proposés, ${LIBELLE_PROPOSE.toLowerCase()}</span>` : '');

    return `
        <div class="chiffres">
            <span class="chiffre"><strong>${rdvs.length}</strong> ${plur(rdvs.length, 'RDV', 'RDV')}</span>
            <span class="chiffre"><strong>${nbRdv1}</strong> ${plur(nbRdv1, 'premier', 'premiers')}</span>
            <span class="chiffre"><strong>${nbRdv2}</strong> ${plur(nbRdv2, 'second', 'seconds')}</span>
            <span class="chiffre"><strong>${nbSalles}</strong> ${plur(nbSalles, 'salle occupée', 'salles occupées')}</span>
            <span class="chiffre"><strong>${nbCliniciens}</strong> ${plur(nbCliniciens, 'clinicien')}</span>
            ${nbVisio > 0 ? `<span class="chiffre chiffre-visio">${ICONE_VISIO}<strong>${nbVisio}</strong> en visio</span>` : ''}
            ${nbProposes > 0 ? `<span class="chiffre chiffre-propose"><strong>${nbProposes}</strong> ${LIBELLE_PROPOSE.toLowerCase()}</span>` : ''}
            <span class="chiffre"><strong>${plage}</strong></span>
        </div>
        <div class="legende">${legende}</div>
    `;
}

function renderTableau(rdvs, salles, horaires) {
    const entetes = salles.map(salle => {
        const nb = rdvs.filter(rdv => rdv.salle.cle === salle.cle).length;
        return `<th>${echapper(salle.libelle)}<span class="compte">${nb} ${plur(nb, 'RDV', 'RDV')}</span></th>`;
    }).join('');

    const lignes = horaires.map(horaire => {
        const cellules = salles.map(salle => {
            const rdvsCellule = rdvs.filter(rdv => rdv.horaire === horaire && rdv.salle.cle === salle.cle);
            if (rdvsCellule.length === 0) {
                return '<td class="libre"></td>';
            }
            const conflit = rdvsCellule.length > 1 && salle !== SANS_SALLE
                ? `<div class="conflit">⚠ ${rdvsCellule.length} RDV sur ce créneau</div>`
                : '';
            return `<td>${conflit}${rdvsCellule.map(renderCarte).join('')}</td>`;
        }).join('');
        return `<tr><th class="horaire" scope="row">${horaire}</th>${cellules}</tr>`;
    }).join('');

    return `
        <table class="occupation">
            <colgroup><col class="col-horaire">${salles.map(() => '<col>').join('')}</colgroup>
            <thead><tr><th>Heure</th>${entetes}</tr></thead>
            <tbody>${lignes}</tbody>
        </table>
    `;
}

function renderCarte(rdv) {
    const contact = modeMinimise ? '' : [
        rdv.telephone ? `☎&nbsp;${echapper(rdv.telephone)}` : '',
        rdv.mail ? `✉&nbsp;${echapper(rdv.mail)}` : '',
    ].filter(Boolean).map(ligne => `<span class="carte-contact">${ligne}</span>`).join('');

    const selection = rdv.rowId === rowIdSelectionne ? ' selectionnee' : '';

    return `
        <div class="carte ${rdv.creneau.classe}${rdv.visio ? ' carte-visio' : ''}${rdv.propose ? ' carte-propose' : ''}${selection}" data-row-id="${rdv.rowId}">
            ${rdv.visio ? `<div class="bandeau-visio">${ICONE_VISIO}Visioconférence</div>` : ''}
            <div class="carte-entete">
                <span class="carte-id">${echapper(rdv.identifiant) || '—'}</span>
                <span class="badge">${rdv.creneau.badge}</span>
            </div>
            ${renderLogosPartenaires(rdv)}
            ${rdv.propose ? `<span class="badge badge-propose">${LIBELLE_PROPOSE}</span>` : ''}
            <span class="carte-patient">${echapper(rdv.nom)} ${echapper(rdv.prenom)}</span>
            ${contact}
            ${modeMinimise ? '' : renderSuiviRdv(rdv)}
            ${modeMinimise ? '' : `<div class="carte-motifs">${renderMotifsStandardises(rdv)}</div>`}
        </div>
    `;
}

function renderSuiviRdv(rdv) {
    const alerte = rdv.suivi.alerte
        ? `<span class="alerte-delai" title="Délai attendu : ${DELAI_ATTENDU_JOURS} jours">⚠ ${echapper(rdv.suivi.alerte)}</span>`
        : '';
    return `<span class="suivi-rdv${rdv.suivi.programme ? '' : ' non-programme'}">${echapper(rdv.suivi.texte)}</span>${alerte}`;
}

// Logos des RDV financés par la CVEC (étudiants) ou en partenariat avec Fragile X France
function renderLogosPartenaires(rdv) {
    if (modeMinimise) {
        return '';
    }
    const logos = [
        rdv.cvec ? '<img class="logo-partenaire logo-cvec" src="logo_CVEC_blanc.png" alt="Financé par la CVEC" title="RDV étudiant — financé par la CVEC">' : '',
        rdv.fragileX ? '<img class="logo-partenaire" src="logo_FragileX.png" alt="Fragile X France" title="RDV en partenariat avec Fragile X France">' : '',
    ].join('');
    return logos ? `<span class="logos-partenaires">${logos}</span>` : '';
}

function renderMotifsStandardises(rdv) {
    return rdv.motifsStandardises.length > 0
        ? rdv.motifsStandardises.map(motif => `<span class="motif-std">${echapper(motif)}</span>`).join('')
        : '<span class="motif-vide">Motif non qualifié</span>';
}

// ---------- Annuaire des cliniciens (fin de document) ----------

// Les coordonnées des cliniciens sont regroupées ici, RDV par RDV, plutôt que répétées dans le
// tableau d'émargement : celui-ci garde des cellules courtes et les mails tiennent sur une ligne.
function renderAnnuaire(rdvs) {
    const avecCliniciens = rdvs.filter(rdv => rdv.cliniciens.length > 0);
    if (modeMinimise || avecCliniciens.length === 0) {
        return '';
    }

    const blocs = avecCliniciens.map(rdv => `
        <div class="fiche-rdv ${rdv.creneau.classe}${rdv.propose ? ' fiche-propose' : ''}">
            <div class="fiche-rdv-entete">
                <span class="carte-id">${echapper(rdv.identifiant) || '—'}</span>
                <span class="badge">${rdv.creneau.badge}</span>
            </div>
            <span class="fiche-rdv-lieu">${echapper(rdv.horaire)} · ${echapper(rdv.salle.libelle)}</span>
            <ul class="fiche-cliniciens">
                ${rdv.cliniciens.map(renderFicheClinicien).join('')}
            </ul>
        </div>`).join('');

    const mails = [...new Set(avecCliniciens.flatMap(rdv => rdv.cliniciens.map(c => c.mail).filter(Boolean)))];
    const copierTout = mails.length > 0
        ? `<button type="button" class="copier-tout copiable no-print" data-copie="${echapper(mails.join('; '))}"
                title="Copier les ${mails.length} adresses, séparées par des points-virgules">Copier les ${mails.length} mails</button>`
        : '';

    return `
        <h2 class="titre-section titre-annuaire">
            <span>Contacts des cliniciens - RDV par RDV</span>
            ${copierTout}
        </h2>
        <div class="annuaire">${blocs}</div>
    `;
}

// Alerte « charte de déontologie non signée », affichée à côté du nom du clinicien
function renderAlerteCharte(clinicien) {
    return modeMinimise || clinicien.charte ? '' : `<span class="alerte-charte" title="${TITRE_CHARTE}">⚠ ${LIBELLE_CHARTE}</span>`;
}

// Le mail est un bouton : un clic le copie (voir copierTexte), et il s'imprime comme du texte simple
function renderFicheClinicien(clinicien) {
    const contact = clinicien.telephone || clinicien.mail
        ? `<span class="fiche-contact">
                ${clinicien.telephone ? `<span class="fiche-tel">☎&nbsp;${echapper(clinicien.telephone)}</span>` : ''}
                ${clinicien.mail ? `<button type="button" class="fiche-mail copiable" data-copie="${echapper(clinicien.mail)}"
                    title="Cliquer pour copier l'adresse">✉&nbsp;${echapper(clinicien.mail)}</button>` : ''}
            </span>`
        : '<span class="non-renseigne">Coordonnées non renseignées</span>';

    return `
        <li>
            <span class="fiche-identite">
                <span class="fiche-nom">${echapper(clinicien.label)}</span>
                ${clinicien.niveau ? `<span class="fiche-niveau">${echapper(clinicien.niveau)}</span>` : ''}
                ${renderAlerteCharte(clinicien)}
            </span>
            ${contact}
        </li>`;
}

// ---------- Feuille d'émargement (à remplir à la main) ----------

function renderEmargement(rdvs, salles) {
    const rdvsTries = trierRdvEmargement(rdvs, salles);

    return `
        <h2 class="titre-section">Émargement des RDV - ${echapper(libelleJour(jourSelectionne))}</h2>
        <table class="emargement">
            <colgroup>
                <col class="col-em-horaire"><col class="col-em-rdv"><col class="col-em-cliniciens"><col class="col-em-patient"><col>
            </colgroup>
            <thead>
                <tr>
                    <th>Heure / salle</th>
                    <th>RDV</th>
                    <th>Cliniciens présents</th>
                    <th>Patient</th>
                    ${modeMinimise ? '<th>Notes</th>' : '<th>Motifs, commentaires / notes</th>'}
                </tr>
            </thead>
            <tbody>${rdvsTries.map(renderLigneEmargement).join('')}</tbody>
        </table>
    `;
}

function renderLigneEmargement(rdv) {
    const nbLignesVierges = Math.max(0, NB_LIGNES_CLINICIENS_MIN - rdv.cliniciens.length);
    const cliniciens = (rdv.cliniciens.length > 0 ? '' : '<div class="non-renseigne">Non renseignés</div>')
        + rdv.cliniciens.map(clinicien => `
            <div class="a-cocher">
                <span class="case"></span>
                <span class="clinicien-nom">${echapper(clinicien.label)}${renderAlerteCharte(clinicien)}</span>
            </div>`).join('')
        + '<div class="a-cocher"><span class="case"></span><span class="ligne-ecriture"></span></div>'.repeat(nbLignesVierges);

    return `
        <tr>
            <td class="em-horaire">
                <strong>${rdv.horaire}</strong>
                <span>${echapper(rdv.salle.libelle)}</span>
            </td>
            <td class="em-rdv ${rdv.creneau.classe}${rdv.propose ? ' em-propose' : ''}">
                <span class="carte-id">${echapper(rdv.identifiant) || '—'}</span>
                <span class="em-badges">
                    <span class="badge">${rdv.creneau.badge}</span>
                    ${rdv.visio ? `<span class="badge badge-visio">${ICONE_VISIO}Visio</span>` : ''}
                    ${rdv.propose ? `<span class="badge badge-propose">${LIBELLE_PROPOSE}</span>` : ''}
                </span>
                ${renderLogosPartenaires(rdv)}
                <span class="carte-patient">${echapper(rdv.nom)} ${echapper(rdv.prenom)}</span>
            </td>
            <td class="em-cliniciens">${cliniciens}</td>
            <td class="em-patient">
                <div class="a-cocher"><span class="case"></span>Arrivé</div>
                <div class="a-cocher"><span class="case"></span>Absent</div>
                <div class="em-heure-arrivee">à <span class="ligne-ecriture courte"></span></div>
            </td>
            <td class="em-notes">
                ${modeMinimise ? '' : `
                <div class="em-motifs">${renderMotifsStandardises(rdv)}</div>
                <div class="em-bloc">
                    <span class="em-bloc-titre">Motif détaillé</span>
                    <span class="carte-motif${rdv.motif ? '' : ' vide'}">${rdv.motif ? echapper(rdv.motif) : 'Non renseigné'}</span>
                </div>
                ${rdv.commentaires ? `<div class="em-bloc"><span class="em-bloc-titre">Commentaire</span><span class="em-commentaire">${echapper(rdv.commentaires)}</span></div>` : ''}`}
                <span class="ligne-ecriture"></span>
                <span class="ligne-ecriture"></span>
                ${modeMinimise ? '<span class="ligne-ecriture"></span><span class="ligne-ecriture"></span>' : ''}
            </td>
        </tr>
    `;
}

// ---------- Bande des jours avec RDV ----------

// Map "AAAA-MM-JJ" -> nombre de RDV, triée par date
function getJoursAvecRdv() {
    const jours = new Map();
    dossiers.forEach(dossier => {
        CRENEAUX_RDV.forEach(creneau => {
            const debut = versDate(dossier[creneau.date]);
            if (debut) {
                const cle = cleJour(debut);
                jours.set(cle, (jours.get(cle) || 0) + 1);
            }
        });
    });
    return new Map([...jours.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

function afficherBandeDates() {
    const aujourdhui = cleJour(new Date());
    const format = (cle, options) => new Date(cle + 'T12:00:00Z').toLocaleDateString('fr-FR', { timeZone: 'UTC', ...options });

    const conteneur = document.getElementById('dates-rdv');
    const jours = getJoursAvecRdv();
    conteneur.innerHTML = jours.size === 0
        ? '<span class="dates-vide">Aucun RDV programmé</span>'
        : [...jours.entries()].map(([cle, nb]) => {
            const classes = [
                'date-rdv',
                cle === jourSelectionne ? 'active' : '',
                cle === aujourdhui ? 'aujourdhui' : '',
                cle < aujourdhui ? 'passee' : '',
            ].filter(Boolean).join(' ');
            return `
                <button type="button" class="${classes}" data-cle="${cle}" title="${echapper(libelleJour(cle))}">
                    <span class="date-semaine">${echapper(format(cle, { weekday: 'short' }))}</span>
                    <span class="date-rond">${format(cle, { day: 'numeric' })}</span>
                    <span class="date-mois">${echapper(format(cle, { month: 'short' }))}</span>
                    <span class="date-nb">${nb} RDV</span>
                </button>`;
        }).join('');

    // Centre la bande sur le jour affiché, ou à défaut sur le prochain jour avec RDV
    const cible = conteneur.querySelector('.date-rdv.active')
        || [...conteneur.querySelectorAll('.date-rdv')].find(bouton => bouton.dataset.cle > jourSelectionne)
        || conteneur.querySelector('.date-rdv:last-child');
    if (cible) {
        conteneur.scrollTo({ left: cible.offsetLeft - (conteneur.clientWidth - cible.offsetWidth) / 2, behavior: 'instant' });
    }
}

// ---------- Interactions ----------

function changerJour(cle) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cle)) {
        return;
    }
    jourSelectionne = cle;
    afficherBriefing();
}

document.getElementById('jour').addEventListener('change', e => changerJour(e.target.value));
document.getElementById('jour-precedent').addEventListener('click', () => changerJour(decalerJour(jourSelectionne, -1)));
document.getElementById('jour-suivant').addEventListener('click', () => changerJour(decalerJour(jourSelectionne, 1)));
document.getElementById('aujourdhui').addEventListener('click', () => changerJour(cleJour(new Date())));
document.getElementById('mode-minimise').addEventListener('click', () => {
    modeMinimise = !modeMinimise;
    afficherBriefing();
});

// Bande des dates : clic sur une date, flèches et molette pour défiler horizontalement
const bandeDates = document.getElementById('dates-rdv');
bandeDates.addEventListener('click', e => {
    const bouton = e.target.closest('.date-rdv');
    if (bouton) {
        changerJour(bouton.dataset.cle);
    }
});
bandeDates.addEventListener('wheel', e => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        bandeDates.scrollLeft += e.deltaY;
    }
}, { passive: false });
document.getElementById('dates-gauche').addEventListener('click', () => bandeDates.scrollBy({ left: -bandeDates.clientWidth * 0.8, behavior: 'smooth' }));
document.getElementById('dates-droite').addEventListener('click', () => bandeDates.scrollBy({ left: bandeDates.clientWidth * 0.8, behavior: 'smooth' }));
document.getElementById('generer-pdf').addEventListener('click', async e => {
    const bouton = e.currentTarget;
    const libelle = bouton.textContent;
    bouton.disabled = true;
    bouton.textContent = 'Génération…';
    try {
        await genererPdfBriefing();
    } catch (erreur) {
        console.error('Erreur de génération du PDF :', erreur);
        alert('Le PDF n\'a pas pu être généré.');
    } finally {
        bouton.textContent = libelle;
        bouton.disabled = false;
    }
});

// Copie d'une adresse mail (ou de la liste complète) : navigator.clipboard est souvent refusé
// dans l'iframe du widget, d'où le repli sur une zone de texte cachée.
async function copierTexte(texte) {
    try {
        await navigator.clipboard.writeText(texte);
        return true;
    } catch (erreur) {
        const zone = document.createElement('textarea');
        zone.value = texte;
        zone.setAttribute('readonly', '');
        zone.style.cssText = 'position:fixed;top:-1000px;opacity:0';
        document.body.appendChild(zone);
        zone.select();
        const copie = document.execCommand('copy');
        zone.remove();
        return copie;
    }
}

// Confirmation visible sur le bouton lui-même, puis retour au libellé d'origine
function confirmerCopie(bouton, reussi) {
    if (bouton.dataset.libelle) {
        return;
    }
    bouton.dataset.libelle = bouton.textContent;
    bouton.classList.add(reussi ? 'copie' : 'echec');
    bouton.textContent = reussi ? '✓ Copié' : '⚠ Échec de la copie';
    setTimeout(() => {
        bouton.textContent = bouton.dataset.libelle;
        delete bouton.dataset.libelle;
        bouton.classList.remove('copie', 'echec');
    }, 1300);
}

document.getElementById('cliniciens').addEventListener('click', async e => {
    const bouton = e.target.closest('.copiable');
    if (bouton) {
        confirmerCopie(bouton, await copierTexte(bouton.dataset.copie));
    }
});

// Clic sur une carte : sélection de la ligne correspondante dans Grist
document.getElementById('occupation').addEventListener('click', e => {
    const carte = e.target.closest('.carte');
    if (!carte) {
        return;
    }
    rowIdSelectionne = Number(carte.dataset.rowId);
    grist.setCursorPos({ rowId: rowIdSelectionne });
    afficherBriefing();
});
