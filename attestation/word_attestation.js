// ---------- Attestation au format Word (.docx) ----------
// Vrai document Word (OOXML zippé avec JSZip), et non un HTML renommé : page A4 portrait aux marges
// de l'impression, logo, titre souligné, corps justifié, listes à puces, filigrane de la façade
// (image d'arrière-plan placée dans l'en-tête, donc présente sur chaque page) et signatures
// côte à côte (tableau sans bordures, avec l'espace laissé pour la signature manuscrite).
// Le contenu est repris du HTML produit par feuilleHtml() : même texte qu'à l'écran et à l'impression,
// variables remplacées, gras / italique, listes et texte personnalisé compris.
// Les variables sans valeur (.manquant) sont omises, comme à l'impression.

const WORD_TWIPS_MM = 1440 / 25.4;  // 1 pouce = 1440 twips = 25,4 mm
const WORD_EMU_MM = 36000;          // unité des images (DrawingML)

const wordTw = mm => Math.round(mm * WORD_TWIPS_MM);
const wordEmu = mm => Math.round(mm * WORD_EMU_MM);

// Mêmes dimensions que @page et .feuille dans main.css
const WORD_PAGE = {
    largeur: wordTw(210),
    hauteur: wordTw(297),
    margeVerticale: wordTw(16),
    margeHorizontale: wordTw(20),
};
const WORD_LARGEUR_UTILE = WORD_PAGE.largeur - 2 * WORD_PAGE.margeHorizontale;

const WORD_LOGO_MM = 52;            // .doc-logo
const WORD_FILIGRANE_MM = 144.5;    // .doc-facade : 150 mm plafonnés à 85 % de la largeur utile (170 mm)
const WORD_FILIGRANE_OPACITE = 0.17;  // .doc-facade

const WORD_POLICE = 'Montserrat';
const WORD_POLICE_TITRE = 'Zilla Slab';
const WORD_CORPS_PT2 = 21;          // 10,5 pt en demi-points
const WORD_TITRE_PT2 = 38;          // 19 pt
const WORD_QUALITE_PT2 = 18;        // 0,85 em
const WORD_COULEUR_TEXTE = '1D1D1D';
const WORD_COULEUR_CLINIQUE = 'C03737';
const WORD_COULEUR_TITRE = '8E2626';
const WORD_COULEUR_DOUX = '5F5F5F';

// Interlignes (240e de ligne) et espacements (twips), repris de main.css.
// Le corps est plus serré qu'à l'écran (1,55) : le texte reste aéré tout en tenant plus facilement sur une page
const WORD_INTERLIGNE = Math.round(1.15 * 240);
const WORD_INTERLIGNE_TITRE = Math.round(1.15 * 240);
const WORD_INTERLIGNE_QUALITE = Math.round(1.15 * 240);
const WORD_APRES_PARAGRAPHE = wordTw(3.5);
const WORD_APRES_PUCE = wordTw(1);
const WORD_ESPACE_SIGNATURE = wordTw(24);

const WORD_IMAGES = {
    logo: 'logoCJ.png',
    filigrane: 'facade_rouge.png',
};

let wordRessources = null; // images téléchargées une fois pour toutes

// ---------- Outils ----------

function wordEchapper(valeur) {
    return String(valeur ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// Caractères interdits en XML, et sauts de ligne du HTML source (les vrais retours sont des <br>)
function wordNettoyer(valeur) {
    return String(valeur ?? '')
        .replace(/[\t\n\r]+/g, ' ')
        .replace(/[\u0000-\u001F\u007F]/g, '');
}

function wordNomFichier(nom) {
    return nom.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, '_').replace(/^_+|_+$/g, '') || 'Attestation';
}

// Dimensions d'un PNG, lues dans son en-tête IHDR
function wordTaillePng(octets) {
    const vue = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
    return { largeur: vue.getUint32(16), hauteur: vue.getUint32(20) };
}

async function wordChargerImages() {
    if (wordRessources) {
        return wordRessources;
    }
    const lire = async fichier => {
        const reponse = await fetch(fichier);
        if (!reponse.ok) {
            throw new Error(`image « ${fichier} » introuvable (${reponse.status})`);
        }
        const octets = new Uint8Array(await reponse.arrayBuffer());
        return { octets, ...wordTaillePng(octets) };
    };
    const [logo, facade] = await Promise.all([lire(WORD_IMAGES.logo), lire(WORD_IMAGES.filigrane)]);
    wordRessources = { logo, filigrane: await wordAttenuer(facade) };
    return wordRessources;
}

// Opacité et bords estompés appliqués à l'image elle-même : les effets d'image de Word ne sont pas
// rendus partout (Word antérieur à 2013, LibreOffice, Google Docs…). Repli sur l'atténuation par Word.
async function wordAttenuer(image) {
    try {
        const bitmap = await createImageBitmap(new Blob([image.octets], { type: 'image/png' }));
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        ctx.globalAlpha = WORD_FILIGRANE_OPACITE;
        ctx.drawImage(bitmap, 0, 0);

        // Mêmes bords estompés que le masque radial de .doc-facade dans main.css
        const rx = canvas.width / 2 * Math.SQRT2;
        const ry = canvas.height / 2 * Math.SQRT2;
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'destination-in';
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.scale(1, ry / rx);
        const degrade = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
        degrade.addColorStop(0.6, 'rgba(0, 0, 0, 1)');
        degrade.addColorStop(0.8, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = degrade;
        ctx.fillRect(-rx, -rx, 2 * rx, 2 * rx);

        const attenuee = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!attenuee) {
            throw new Error('canvas vide');
        }
        return { octets: new Uint8Array(await attenuee.arrayBuffer()), largeur: canvas.width, hauteur: canvas.height };
    } catch (e) {
        console.warn('Filigrane : atténuation laissée à Word.', e);
        return { ...image, attenuerParWord: true };
    }
}

// Taille d'affichage (EMU) d'une image dont on fixe la largeur en millimètres
function wordDimensions(image, largeurMm) {
    const cx = wordEmu(largeurMm);
    return { cx, cy: Math.round(cx * image.hauteur / image.largeur) };
}

// ---------- Conversion du HTML de l'attestation en paragraphes Word ----------

// Ordre des propriétés imposé par le schéma OOXML : rFonts, b, i, color, sz
function wordProprietesTexte({ gras, italique, police, couleur, taille } = {}) {
    const xml = (police ? `<w:rFonts w:ascii="${police}" w:hAnsi="${police}" w:cs="${police}"/>` : '')
        + (gras ? '<w:b/>' : '')
        + (italique ? '<w:i/>' : '')
        + (couleur ? `<w:color w:val="${couleur}"/>` : '')
        + (taille ? `<w:sz w:val="${taille}"/><w:szCs w:val="${taille}"/>` : '');
    return xml ? `<w:rPr>${xml}</w:rPr>` : '';
}

function wordTexte(valeur, format) {
    const contenu = wordNettoyer(valeur);
    return contenu ? `<w:r>${wordProprietesTexte(format)}<w:t xml:space="preserve">${wordEchapper(contenu)}</w:t></w:r>` : '';
}

// Contenu d'un élément HTML (texte, <strong>, <em>, <br>) en suite de « runs » Word
function wordRuns(element, format = {}) {
    let xml = '';
    for (const noeud of element.childNodes) {
        if (noeud.nodeType === Node.TEXT_NODE) {
            xml += wordTexte(noeud.nodeValue, format);
            continue;
        }
        if (noeud.nodeType !== Node.ELEMENT_NODE) {
            continue;
        }
        if (noeud.classList.contains('manquant')) {
            continue; // variable sans valeur : masquée à l'impression comme dans le document Word
        }
        if (noeud.tagName === 'BR') {
            xml += '<w:r><w:br/></w:r>';
        } else if (noeud.tagName === 'STRONG' || noeud.tagName === 'B') {
            xml += wordRuns(noeud, { ...format, gras: true });
        } else if (noeud.tagName === 'EM' || noeud.tagName === 'I') {
            xml += wordRuns(noeud, { ...format, italique: true });
        } else {
            xml += wordRuns(noeud, format);
        }
    }
    return xml;
}

// Ordre imposé par le schéma OOXML : pStyle, pageBreakBefore, numPr, spacing, jc
function wordParagraphe(style, runs, { sautDePage = false, puce = false, apres = null } = {}) {
    const proprietes = `<w:pStyle w:val="${style}"/>`
        + (sautDePage ? '<w:pageBreakBefore/>' : '')
        + (puce ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : '')
        + (apres === null ? '' : `<w:spacing w:after="${apres}"/>`);
    return `<w:p><w:pPr>${proprietes}</w:pPr>${runs}</w:p>`;
}

function wordImage(image, largeurMm, nom, idRelation, idObjet) {
    const { cx, cy } = wordDimensions(image, largeurMm);
    return `<w:r><w:drawing>
        <wp:inline distT="0" distB="0" distL="0" distR="0">
            <wp:extent cx="${cx}" cy="${cy}"/>
            <wp:effectExtent l="0" t="0" r="0" b="0"/>
            <wp:docPr id="${idObjet}" name="${nom}"/>
            <wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>
            <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
                <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
                    <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
                        <pic:nvPicPr><pic:cNvPr id="${idObjet}" name="${nom}"/><pic:cNvPicPr/></pic:nvPicPr>
                        <pic:blipFill><a:blip r:embed="${idRelation}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
                        <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
                            <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
                    </pic:pic>
                </a:graphicData>
            </a:graphic>
        </wp:inline>
    </w:drawing></w:r>`;
}

// Signatures côte à côte : tableau d'une ligne sans bordures, insécable
function wordSignatures(signataires) {
    const largeur = Math.floor(WORD_LARGEUR_UTILE / signataires.length);
    const bordures = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
        .map(c => `<w:${c} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`).join('');
    const cellules = signataires.map(signataire => {
        const nom = signataire.querySelector('.signataire-nom');
        const qualite = signataire.querySelector('.signataire-qualite');
        return `<w:tc><w:tcPr><w:tcW w:w="${largeur}" w:type="dxa"/></w:tcPr>`
            + wordParagraphe('AttSignataire', nom ? wordRuns(nom) : '')
            + wordParagraphe('AttQualite', qualite ? wordRuns(qualite) : '')
            + wordParagraphe('AttEspace', '')
            + '</w:tc>';
    }).join('');

    return `<w:tbl>
        <w:tblPr>
            <w:tblW w:w="${WORD_LARGEUR_UTILE}" w:type="dxa"/>
            <w:jc w:val="center"/>
            <w:tblBorders>${bordures}</w:tblBorders>
            <w:tblCellMar>
                <w:top w:w="0" w:type="dxa"/><w:left w:w="${wordTw(5)}" w:type="dxa"/>
                <w:bottom w:w="0" w:type="dxa"/><w:right w:w="${wordTw(5)}" w:type="dxa"/>
            </w:tblCellMar>
        </w:tblPr>
        <w:tblGrid>${`<w:gridCol w:w="${largeur}"/>`.repeat(signataires.length)}</w:tblGrid>
        <w:tr><w:trPr><w:cantSplit/></w:trPr>${cellules}</w:tr>
    </w:tbl>`
        // Un tableau ne peut pas terminer le document : paragraphe vide (invisible) à la suite
        + wordParagraphe('AttVide', '');
}

// Une attestation (élément .feuille) en corps de document Word.
// rang : position dans le lot — saut de page avant les suivantes, et identifiants d'objet uniques
function wordCorpsAttestation(feuille, ressources, rang) {
    let xml = wordParagraphe('AttLogo',
        wordImage(ressources.logo, WORD_LOGO_MM, 'Logo de la Clinique juridique', 'rId10', rang + 1),
        { sautDePage: rang > 0 });

    const titre = feuille.querySelector('.doc-titre');
    if (titre) {
        xml += wordParagraphe('AttTitre', wordRuns(titre));
    }

    for (const bloc of feuille.querySelector('.doc-corps').children) {
        if (bloc.tagName === 'UL') {
            const elements = [...bloc.children];
            xml += elements.map((li, i) => wordParagraphe('AttPuce', wordRuns(li), {
                puce: true,
                // Dernière puce : l'espace sous la liste, comme la marge basse du <ul>
                apres: i === elements.length - 1 ? WORD_APRES_PARAGRAPHE : null,
            })).join('');
            continue;
        }
        const runs = wordRuns(bloc);
        if (runs) { // paragraphe réduit à une variable sans valeur : rien à imprimer
            xml += wordParagraphe('AttCorps', runs);
        }
    }

    const signataires = [...feuille.querySelectorAll('.doc-signatures .signataire')];
    if (signataires.length) {
        xml += wordSignatures(signataires);
    }
    return xml;
}

// ---------- Parties du fichier .docx ----------

const WORD_ESPACES_NOMS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    + ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';

const WORD_ENTETE_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

function wordStyle(id, nom, { pBdr = '', spacing = '', ind = '', jc = '', rPr = '' } = {}) {
    return `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${nom}"/><w:basedOn w:val="Normal"/><w:qFormat/>`
        + `<w:pPr>${pBdr}${spacing}${ind}${jc}</w:pPr>${rPr}</w:style>`;
}

function wordStylesXml() {
    const police = `<w:rFonts w:ascii="${WORD_POLICE}" w:hAnsi="${WORD_POLICE}" w:cs="${WORD_POLICE}"/>`;
    return `${WORD_ENTETE_XML}
<w:styles ${WORD_ESPACES_NOMS}>
    <w:docDefaults>
        <w:rPrDefault><w:rPr>${police}<w:color w:val="${WORD_COULEUR_TEXTE}"/><w:sz w:val="${WORD_CORPS_PT2}"/><w:szCs w:val="${WORD_CORPS_PT2}"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault>
        <w:pPrDefault><w:pPr><w:spacing w:after="${WORD_APRES_PARAGRAPHE}" w:line="${WORD_INTERLIGNE}" w:lineRule="auto"/><w:jc w:val="both"/></w:pPr></w:pPrDefault>
    </w:docDefaults>
    <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
    <w:style w:type="table" w:default="1" w:styleId="TableauNormal"><w:name w:val="Normal Table"/>
        <w:tblPr><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr>
    </w:style>
    ${wordStyle('AttCorps', 'Attestation corps')}
    ${wordStyle('AttLogo', 'Attestation logo', {
        spacing: '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>',
        jc: '<w:jc w:val="center"/>',
    })}
    ${wordStyle('AttTitre', 'Attestation titre', {
        pBdr: `<w:pBdr><w:bottom w:val="single" w:sz="12" w:space="11" w:color="${WORD_COULEUR_CLINIQUE}"/></w:pBdr>`,
        spacing: `<w:spacing w:before="${wordTw(9)}" w:after="${wordTw(8)}" w:line="${WORD_INTERLIGNE_TITRE}" w:lineRule="auto"/>`,
        jc: '<w:jc w:val="center"/>',
        rPr: `<w:rPr><w:rFonts w:ascii="${WORD_POLICE_TITRE}" w:hAnsi="${WORD_POLICE_TITRE}" w:cs="${WORD_POLICE_TITRE}"/><w:b/><w:color w:val="${WORD_COULEUR_TITRE}"/><w:sz w:val="${WORD_TITRE_PT2}"/><w:szCs w:val="${WORD_TITRE_PT2}"/></w:rPr>`,
    })}
    ${wordStyle('AttPuce', 'Attestation puce', {
        spacing: `<w:spacing w:after="${WORD_APRES_PUCE}" w:line="${WORD_INTERLIGNE}" w:lineRule="auto"/>`,
        ind: `<w:ind w:left="${wordTw(8)}" w:hanging="${wordTw(4)}"/>`,
    })}
    ${wordStyle('AttSignataire', 'Attestation signataire', {
        spacing: `<w:spacing w:before="${wordTw(8)}" w:after="0" w:line="${WORD_INTERLIGNE}" w:lineRule="auto"/>`,
        jc: '<w:jc w:val="center"/>',
        rPr: '<w:rPr><w:b/></w:rPr>',
    })}
    ${wordStyle('AttQualite', 'Attestation qualité', {
        spacing: `<w:spacing w:after="0" w:line="${WORD_INTERLIGNE_QUALITE}" w:lineRule="auto"/>`,
        jc: '<w:jc w:val="center"/>',
        rPr: `<w:rPr><w:i/><w:color w:val="${WORD_COULEUR_DOUX}"/><w:sz w:val="${WORD_QUALITE_PT2}"/><w:szCs w:val="${WORD_QUALITE_PT2}"/></w:rPr>`,
    })}
    ${wordStyle('AttEspace', 'Attestation espace de signature', {
        spacing: `<w:spacing w:after="0" w:line="${WORD_ESPACE_SIGNATURE}" w:lineRule="exact"/>`,
        jc: '<w:jc w:val="center"/>',
        rPr: '<w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr>',
    })}
    ${wordStyle('AttVide', 'Attestation paragraphe technique', {
        spacing: '<w:spacing w:after="0" w:line="20" w:lineRule="exact"/>',
        rPr: '<w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr>',
    })}
</w:styles>`;
}

function wordNumberingXml() {
    return `${WORD_ENTETE_XML}
<w:numbering ${WORD_ESPACES_NOMS}>
    <w:abstractNum w:abstractNumId="0">
        <w:multiLevelType w:val="hybridMultilevel"/>
        <w:lvl w:ilvl="0">
            <w:start w:val="1"/>
            <w:numFmt w:val="bullet"/>
            <w:lvlText w:val="&#8226;"/>
            <w:lvlJc w:val="left"/>
            <w:pPr><w:ind w:left="${wordTw(8)}" w:hanging="${wordTw(4)}"/></w:pPr>
            <w:rPr><w:rFonts w:ascii="${WORD_POLICE}" w:hAnsi="${WORD_POLICE}" w:hint="default"/><w:color w:val="${WORD_COULEUR_CLINIQUE}"/></w:rPr>
        </w:lvl>
    </w:abstractNum>
    <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
</w:numbering>`;
}

// Filigrane : image ancrée au centre de la page, derrière le texte, répétée sur chaque page
function wordEnteteXml(ressources) {
    const { cx, cy } = wordDimensions(ressources.filigrane, WORD_FILIGRANE_MM);
    return `${WORD_ENTETE_XML}
<w:hdr ${WORD_ESPACES_NOMS}>
    <w:p>
        <w:pPr><w:pStyle w:val="AttVide"/></w:pPr>
        <w:r><w:drawing>
            <wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="1" locked="0" layoutInCell="0" allowOverlap="1">
                <wp:simplePos x="0" y="0"/>
                <wp:positionH relativeFrom="page"><wp:align>center</wp:align></wp:positionH>
                <wp:positionV relativeFrom="page"><wp:align>center</wp:align></wp:positionV>
                <wp:extent cx="${cx}" cy="${cy}"/>
                <wp:effectExtent l="0" t="0" r="0" b="0"/>
                <wp:wrapNone/>
                <wp:docPr id="20" name="Filigrane"/>
                <wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>
                <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
                    <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
                        <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
                            <pic:nvPicPr><pic:cNvPr id="20" name="Filigrane"/><pic:cNvPicPr/></pic:nvPicPr>
                            <pic:blipFill>
                                <a:blip r:embed="rId1">${ressources.filigrane.attenuerParWord ? `<a:alphaModFix amt="${Math.round(WORD_FILIGRANE_OPACITE * 100000)}"/>` : ''}</a:blip>
                                <a:stretch><a:fillRect/></a:stretch>
                            </pic:blipFill>
                            <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
                                <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
                        </pic:pic>
                    </a:graphicData>
                </a:graphic>
            </wp:anchor>
        </w:drawing></w:r>
    </w:p>
</w:hdr>`;
}

function wordDocumentXml(corps) {
    return `${WORD_ENTETE_XML}
<w:document ${WORD_ESPACES_NOMS}>
    <w:body>
        ${corps}
        <w:sectPr>
            <w:headerReference w:type="default" r:id="rId3"/>
            <w:pgSz w:w="${WORD_PAGE.largeur}" w:h="${WORD_PAGE.hauteur}" w:orient="portrait"/>
            <w:pgMar w:top="${WORD_PAGE.margeVerticale}" w:right="${WORD_PAGE.margeHorizontale}"
                w:bottom="${WORD_PAGE.margeVerticale}" w:left="${WORD_PAGE.margeHorizontale}"
                w:header="0" w:footer="0" w:gutter="0"/>
            <w:cols w:space="708"/>
            <w:docGrid w:linePitch="360"/>
        </w:sectPr>
    </w:body>
</w:document>`;
}

function wordProprietesXml(titre) {
    const maintenant = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    return `${WORD_ENTETE_XML}
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"
    xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
    <dc:title>${wordEchapper(titre)}</dc:title>
    <dc:creator>Clinique juridique de l'Université Jean Moulin Lyon 3</dc:creator>
    <cp:lastModifiedBy>Clinique juridique de l'Université Jean Moulin Lyon 3</cp:lastModifiedBy>
    <dcterms:created xsi:type="dcterms:W3CDTF">${maintenant}</dcterms:created>
    <dcterms:modified xsi:type="dcterms:W3CDTF">${maintenant}</dcterms:modified>
</cp:coreProperties>`;
}

// ---------- Assemblage et téléchargement ----------

// attestations : [{ d, modele }] — mêmes données que l'aperçu et l'impression
async function wordTelecharger(attestations, cfg, nomFichier) {
    if (typeof JSZip === 'undefined' || typeof saveAs === 'undefined') {
        throw new Error('bibliothèques JSZip / FileSaver non chargées');
    }
    if (!attestations.length) {
        throw new Error('aucune attestation à exporter');
    }

    const ressources = await wordChargerImages();

    // Le document Word est construit à partir du HTML de l'aperçu : même contenu, sans le dupliquer
    const gabarit = document.createElement('div');
    const corps = attestations.map(({ d, modele }, i) => {
        gabarit.innerHTML = feuilleHtml(d, modele, cfg);
        return wordCorpsAttestation(gabarit.querySelector('.feuille'), ressources, i);
    }).join('');

    const zip = new JSZip();
    // createFolders : un .docx ne contient que des fichiers, pas d'entrées de dossier
    const ajouter = (chemin, contenu) => zip.file(chemin, contenu, { createFolders: false });
    ajouter('[Content_Types].xml', `${WORD_ENTETE_XML}
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Default Extension="png" ContentType="image/png"/>
    <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
    <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
    <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
    <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
    <Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>
    <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`);

    ajouter('_rels/.rels', `${WORD_ENTETE_XML}
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
    <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`);

    ajouter('word/_rels/document.xml.rels', `${WORD_ENTETE_XML}
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
    <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
    <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>
    <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
    <Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/>
</Relationships>`);

    ajouter('word/_rels/header1.xml.rels', `${WORD_ENTETE_XML}
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/filigrane.png"/>
</Relationships>`);

    ajouter('word/settings.xml', `${WORD_ENTETE_XML}
<w:settings ${WORD_ESPACES_NOMS}>
    <w:zoom w:percent="100"/>
    <w:defaultTabStop w:val="708"/>
    <w:characterSpacingControl w:val="doNotCompress"/>
    <w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>
</w:settings>`);

    ajouter('docProps/core.xml', wordProprietesXml(attestations.length === 1
        ? `Attestation de participation — ${attestations[0].d.identite}`
        : `Attestations de participation (${attestations.length})`));
    ajouter('word/styles.xml', wordStylesXml());
    ajouter('word/numbering.xml', wordNumberingXml());
    ajouter('word/header1.xml', wordEnteteXml(ressources));
    ajouter('word/document.xml', wordDocumentXml(corps));
    ajouter('word/media/logo.png', ressources.logo.octets);
    ajouter('word/media/filigrane.png', ressources.filigrane.octets);

    const fichier = await zip.generateAsync({
        type: 'blob',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        compression: 'DEFLATE',
    });
    saveAs(fichier, `${wordNomFichier(nomFichier)}.docx`);
}
