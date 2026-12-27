import { jsPDF } from 'jspdf';
import { getLocale } from "../i18n";
import { getStrengthFromConfidence } from './constants.jsx';
import { traduireConstantes } from './constantesTraduites.js';
import { capturerGraphe } from './exportPng.js';
import { SECTIONS, filtrerGraphe } from './rapport.js';

/**
 * Rapport PDF d'une enquête.
 *
 * Extrait du monolithe : 300 lignes de mise en page qui ne partagent aucun état
 * avec le graphe, et qui y étaient indémêlables du reste. Ici, la fonction ne
 * reçoit que des données et un élément DOM à photographier - elle est lisible
 * seule, et modifiable sans toucher au canvas.
 *
 * @param {object}      p
 * @param {Array}       p.entities
 * @param {Array}       p.links
 * @param {Array}       p.stickers
 * @param {Array}       p.timeline
 * @param {object}      p.caseInfo   titre et description de l'enquête
 * @param {HTMLElement} p.canvasEl   conteneur du graphe, pour la capture d'écran
 * @param {object}      p.theme      palette courante (jetons de couleur)
 * @param {string}      p.titre      titre du rapport (défaut : celui de l'enquête)
 * @param {object|null} p.config     sections, présentation, filtres et notes (voir rapport.js) ;
 *                                   `null` produit le rapport complet
 * @param {Map}         p.photos     photos incorporables par URL (voir photos.js)
 * @returns {Promise<Blob>} le PDF ; l'appelant l'affiche, le télécharge ou l'archive
 *
 * @param tr fonction de traduction, fournie par l'appelant : ce module n'est
 *           pas un composant et ne peut pas lire le contexte React. Le repli
 *           rend la clé, visible donc corrigeable.
 */
export async function exporterPdf({
  entities: toutesEntites = [], links: tousLiens = [], stickers = [], timeline = [],
  caseInfo = {}, canvasEl = null, theme = {}, tr = (k) => k, titre = '', config = null,
  photos = new Map(),
}) {
  const t = theme;
  const { entities, links } = filtrerGraphe(toutesEntites, tousLiens, config?.filters);
  const inclure = (section) => !config || config.sections?.[section] === true;
  const notes = (config?.analystNotes || '').trim();
  const compact = config?.layout === 'compact';
  // Longueurs imprimées dans le tableau de synthèse. Les fiches omises en mode
  // compact en dépendent : on n'omet que ce que ce tableau montre en entier.
  const COL_LABEL = 28, COL_DESC = 35;
  const titreRapport = titre || caseInfo.title || '';
  // Le catalogue est de la donnée en français : sans cette vue traduite, un
  // rapport exporté depuis l'interface anglaise ou allemande affichait encore
  // « Téléphone » et « Propriétaire de » dans ses tableaux.
  const { CATEGORIES, ALL_ITEMS, LINK_TYPES } = traduireConstantes(tr);
  const pdf = new jsPDF({orientation:"portrait",unit:"mm",format:"a4"});
  const W=210, H=297, M=15, CW=W-2*M; // A4 dims + margins
  const now=new Date();
  const fmtD=d=>d?new Date(d).toLocaleDateString(getLocale(),{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}):"-";
  let y=0;

  // HELPERS
  const addPage=()=>{pdf.addPage();y=M;};
  const checkPage=(need)=>{if(y+need>H-M)addPage();};
  const setC=(hex)=>{const r=parseInt(hex.slice(1,3),16),g=parseInt(hex.slice(3,5),16),b=parseInt(hex.slice(5,7),16);pdf.setTextColor(r,g,b);return[r,g,b];};
  const setF=(hex)=>{const r=parseInt(hex.slice(1,3),16),g=parseInt(hex.slice(3,5),16),b=parseInt(hex.slice(5,7),16);pdf.setFillColor(r,g,b);};
  const gray=(v)=>pdf.setTextColor(v,v,v);
  const black=()=>pdf.setTextColor(30,30,30);
  const muted=()=>pdf.setTextColor(120,120,130);
  /**
   * Les polices standard de jsPDF sont encodées en **WinAnsi**. Un caractère
   * hors de ce jeu - un emoji - ressort en charabia (👤 devenait « Ø=Üd »),
   * sans erreur ni avertissement.
   *
   * On les retire donc au dernier moment, en enveloppant `pdf.text` : c'est
   * le SEUL point de passage, il couvre les quarante appels existants comme
   * ceux à venir, et surtout le texte saisi par l'enquêteur - un emoji dans
   * le nom d'une entité produisait exactement le même charabia.
   *
   * Le jeu conservé n'est PAS Latin-1 : WinAnsi lui ajoute une vingtaine de
   * signes typographiques entre 0x80 et 0x9F. Filtrer sur Latin-1 seul mangeait
   * le tiret cadratin, les apostrophes et guillemets typographiques, les points
   * de suspension et le symbole euro - dont le pied de page de cet export même
   * fait usage.
   */
  // En échappements \u, et en littéral : les caractères bruts avaient été
  // altérés (tirets demi-cadratin et cadratin devenus « -- »), ce qui formait un
  // intervalle décroissant et faisait lever « Range out of order in character
  // class » à chaque export.
  const HORS_WINANSI = /[^\n\x20-\xFF\u20AC\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u017D\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u017E\u0178]/g;
  const sansHorsLatin1 = (v) => typeof v === 'string'
    ? v.replace(HORS_WINANSI, '').replace(/[^\S\n]{2,}/g, ' ').trim()
    : v;
  const ecrireTexte = pdf.text.bind(pdf);
  pdf.text = (txt, ...reste) => ecrireTexte(Array.isArray(txt) ? txt.map(sansHorsLatin1) : sansHorsLatin1(txt), ...reste);

  // Même nettoyage avant la découpe : `splitTextToSize` mesure la largeur, et
  // mesurer une chaîne qui ne sera pas celle imprimée fausse les retours.
  const wrapText=(text,maxW,fontSize)=>{pdf.setFontSize(fontSize);return pdf.splitTextToSize(sansHorsLatin1(text||""),maxW);};
  // Footer on every page
  const addFooter=(pageNum)=>{pdf.setFontSize(7);muted();pdf.text(`OSINTMapper v0.1 - ${titreRapport||"Export"} - ${fmtD(now)}`,M,H-8);pdf.text(`${pageNum}`,W-M,H-8,{align:"right"});};

  // Le document naît avec une page vierge : la première section l'occupe au
  // lieu d'en ajouter une, quelles que soient les sections retenues.
  let pageVierge=true;
  const nouvellePage=()=>{if(pageVierge){pageVierge=false;y=M;}else addPage();};
  // Sections à la suite : une nouvelle page seulement s'il reste moins de `min` mm.
  const nouvelleSection=(min)=>{if(y+8+min>H-M)nouvellePage();else y+=8;};
  const libelleStatut=(st)=>({confirmed:tr("pdf.confirme"),unverified:tr("pdf.aVerifier"),denied:tr("pdf.infirme"),archived:tr("pdf.archive")}[st]||st);
  const pageCourante=()=>pdf.getCurrentPageInfo().pageNumber;
  const bandeau=(texte)=>{pdf.setFillColor(88,166,255);pdf.rect(M,y,CW,8,"F");pdf.setFont(undefined,"bold");pdf.setFontSize(12);pdf.setTextColor(255,255,255);pdf.text(texte,M+3,y+6);y+=14;pdf.setFont(undefined,"normal");};
  // Sections effectivement générées, avec leur page : alimente le sommaire.
  const sommaire=[];
  const inscrire=(cle)=>sommaire.push({cle,page:pageCourante(),haut:y});
  const cleSection=(id)=>SECTIONS.find(([s])=>s===id)[1];

  let capture=null;
  if(inclure("graphCapture")&&canvasEl){
    try{capture=await capturerGraphe(canvasEl,1.5);}catch(e){console.warn("Graph capture failed:",e);}
  }
  // Tient dans le cadre SANS déformer : la hauteur était plafonnée seule, un
  // graphe vertical sortait écrasé.
  const poserCapture=(haut,hauteurMax)=>{
    const f=Math.min(CW/capture.width,hauteurMax/capture.height);
    const w=capture.width*f,h=capture.height*f;
    pdf.addImage(capture.toDataURL("image/jpeg",0.85),"JPEG",(W-w)/2,haut,w,h);
    inscrire(cleSection("graphCapture"));
  };

  // ═══ PAGE DE GARDE ═══
  if(inclure("cover")){
    nouvellePage();
    pdf.setFillColor(13,17,23);pdf.rect(0,0,W,H,"F");
    pdf.setFontSize(28);pdf.setTextColor(88,166,255);
    pdf.text("OSINT",W/2-1,40,{align:"right"});pdf.setTextColor(226,228,237);pdf.text("Mapper",W/2,40);
    pdf.setFontSize(10);pdf.setTextColor(120,130,150);
    pdf.text(tr("pdf.titre"),W/2,50,{align:"center"});

    // Titres et description sont libres : tout s'empile à partir de leur
    // hauteur réelle, au lieu de positions fixes qui se chevauchaient.
    y=68;
    const centrer=(texte,taille,pas,max)=>{const l=wrapText(texte,CW,taille).slice(0,max);pdf.text(l,W/2,y,{align:"center"});y+=l.length*pas;};
    pdf.setTextColor(226,228,237);centrer(titreRapport||"Sans titre",18,8,3);
    if(caseInfo.title&&caseInfo.title!==titreRapport){pdf.setTextColor(140,150,168);centrer(caseInfo.title,11,6,2);}
    if(caseInfo.description){y+=2;pdf.setTextColor(140,150,168);centrer(caseInfo.description,10,4.5,8);}
    y+=4;
    pdf.setFontSize(9);pdf.setTextColor(100,110,130);
    pdf.text(`Date: ${fmtD(now)}`,W/2,y,{align:"center"});y+=6;
    pdf.text(`${entities.length} entites  |  ${links.length} liens  |  ${stickers.length} stickers`,W/2,y,{align:"center"});y+=8;
    inscrire(cleSection("cover"));
    if(capture)poserCapture(y,H-20-y);
  }else if(capture){
    nouvellePage();
    bandeau(tr(cleSection("graphCapture")).toUpperCase());
    poserCapture(y,H-20-y);
  }

  // ═══ SOMMAIRE ═══
  // La page est réservée ici et remplie à la fin, une fois les numéros connus.
  nouvellePage();
  const pageSommaire=pageCourante();
  // Une ligne par section au plus : la hauteur se connaît sans les numéros.
  y+=14+9*(SECTIONS.filter(([id])=>inclure(id)).length+(notes?1:0));

  // ═══ RESUME GLOBAL ═══
  if(inclure("summary")){
  nouvelleSection(60);inscrire(cleSection("summary"));
  bandeau(tr("pdf.resumeGlobal"));

  // Stats par categorie
  const catStats={};
  entities.forEach(e=>{const cat=CATEGORIES.find(c=>c.id===e.type);const label=cat?.label||e.type;catStats[label]=(catStats[label]||0)+1;});
  
  pdf.setFontSize(10);black();pdf.setFont(undefined,"bold");pdf.text(tr("pdf.entitesParCategorie"),M,y);y+=6;
  pdf.setFont(undefined,"normal");pdf.setFontSize(9);
  Object.entries(catStats).sort((a,b)=>b[1]-a[1]).forEach(([cat,n])=>{
    checkPage(5);
    const cat2=CATEGORIES.find(c=>c.label===cat);
    if(cat2){setF(cat2.color);pdf.rect(M,y-3,3,3,"F");}
    black();pdf.text(`${cat} : ${n}`,M+6,y);y+=5;
  });
  y+=6;

  // Link type stats
  const linkStats={};
  links.forEach(l=>{const lt=LINK_TYPES.find(t=>t.id===l.type)||LINK_TYPES[0];linkStats[lt.label]=(linkStats[lt.label]||0)+1;});
  checkPage(10);
  pdf.setFontSize(10);pdf.setFont(undefined,"bold");black();pdf.text(tr("pdf.liensParType"),M,y);y+=6;
  pdf.setFont(undefined,"normal");pdf.setFontSize(9);
  Object.entries(linkStats).sort((a,b)=>b[1]-a[1]).forEach(([type,n])=>{
    checkPage(5);black();pdf.text(`${type} : ${n}`,M+6,y);y+=5;
  });
  y+=6;

  // Confidence distribution
  const confBuckets={"90-100%":0,"70-89%":0,"40-69%":0,"< 40%":0};
  links.forEach(l=>{const c=l.confidence||0;if(c>=90)confBuckets["90-100%"]++;else if(c>=70)confBuckets["70-89%"]++;else if(c>=40)confBuckets["40-69%"]++;else confBuckets["< 40%"]++;});
  checkPage(10);
  pdf.setFontSize(10);pdf.setFont(undefined,"bold");black();pdf.text(tr("pdf.distributionConfiance"),M,y);y+=6;
  pdf.setFont(undefined,"normal");pdf.setFontSize(9);
  const confColors={"90-100%":t.success,"70-89%":"#3b82f6","40-69%":t.warning,"< 40%":t.danger};
  Object.entries(confBuckets).forEach(([range,n])=>{
    checkPage(5);setF(confColors[range]);pdf.rect(M,y-3,3,3,"F");black();pdf.text(`${range} : ${n} lien${n>1?"s":""}`,M+6,y);y+=5;
  });

  // Compact entity table
  y+=8;checkPage(20);
  pdf.setFontSize(10);pdf.setFont(undefined,"bold");black();pdf.text("Synthese des entites",M,y);y+=6;
  // Table header
  pdf.setFillColor(30,40,55);pdf.rect(M,y-4,CW,6,"F");
  pdf.setFontSize(7);pdf.setTextColor(200,210,230);pdf.setFont(undefined,"bold");
  pdf.text(tr("pdf.colType"),M+2,y);pdf.text(tr("pdf.colLabel"),M+30,y);pdf.text(tr("pdf.colDescription"),M+80,y);pdf.text(tr("pdf.colStatut"),M+128,y);pdf.text(tr("pdf.liens"),M+148,y);pdf.text(tr("pdf.colAuteur"),M+163,y);y+=4;

  pdf.setFont(undefined,"normal");
  entities.forEach((ent,i)=>{
    checkPage(6);
    if(i%2===0){pdf.setFillColor(243,245,248);pdf.rect(M,y-3.5,CW,5,"F");}
    const cat=CATEGORIES.find(c=>c.id===ent.type);
    const info=ALL_ITEMS[ent.subtype]||{};
    const lc=links.filter(l=>l.from===ent.id||l.to===ent.id).length;
    pdf.setFontSize(7);
    muted();pdf.text((cat?.label||ent.type).slice(0,12),M+2,y);
    black();pdf.text((ent.label||"-").slice(0,COL_LABEL),M+30,y);
    muted();pdf.text((ent.description||info.desc||"-").slice(0,COL_DESC),M+80,y);
    pdf.text(libelleStatut(ent.metadata?.status||"unverified"),M+128,y);
    black();pdf.text(String(lc),M+153,y);
    muted();pdf.text((ent.author||"-").slice(0,12),M+163,y);
    y+=5;
  });
  }

  // ═══ NOTES DE L'ANALYSTE ═══
  if(notes){
    nouvelleSection(30);inscrire("rapports.notesAnalyste");
    bandeau(tr("rapports.notesSection"));
    wrapText(notes,CW-4,10).forEach(line=>{checkPage(5);pdf.setFontSize(10);black();pdf.text(line,M+2,y);y+=5;});
  }

  // ═══ FICHES DETAILLEES PAR ENTITE ═══
  // Les fiches s'enchaînent : une page par entité donnait 229 pages, presque
  // vides, pour 216 entités. Chaque fiche est d'abord MESURÉE (une liste de
  // lignes `{h, tracer}`) : on ne change de page que si elle ne tient pas.
  const PHOTO_L=35, PHOTO_H=45, BAS=H-M;
  const tronquer=(texte,largeur)=>{
    let v=sansHorsLatin1(String(texte||""));
    if(pdf.getTextWidth(v)<=largeur)return v;
    while(v&&pdf.getTextWidth(v+"…")>largeur)v=v.slice(0,-1);
    return v+"…";
  };
  const nomNoeud=(id)=>noms.get(id)||(id?.startsWith("postit_")?"Post-it":"?");
  const noms=new Map(entities.map(e=>[e.id,e.label]));
  const liensDe=new Map(entities.map(e=>[e.id,{entrants:[],sortants:[]}]));
  links.forEach(l=>{liensDe.get(l.to)?.entrants.push(l);liensDe.get(l.from)?.sortants.push(l);});
  const metaDe=(ent)=>Object.entries(ent.metadata||{}).filter(([k,v])=>v&&!["status","photo"].includes(k)&&!(Array.isArray(v)&&!v.length));

  const composerFiche=(ent)=>{
    const lignes=[];let ry=0;
    const photo=ent.metadata?.photo?photos.get(ent.metadata.photo):null;
    const f=photo?Math.min(PHOTO_L/photo.w,PHOTO_H/photo.h):0;
    const basPhoto=photo?11+photo.h*f+2:0;
    // Le texte contourne la photo, puis reprend toute la largeur dessous.
    const largeur=()=>ry<basPhoto?CW-PHOTO_L-8:CW-4;
    const ligne=(h,tracer)=>{const l=largeur();lignes.push({h,tracer:()=>tracer(l)});ry+=h;};
    const espace=(h)=>ligne(h,()=>{});
    const intertitre=(texte)=>ligne(4.5,()=>{pdf.setFontSize(8.5);pdf.setFont(undefined,"bold");black();pdf.text(texte,M+2,y);pdf.setFont(undefined,"normal");});
    const paragraphe=(texte,taille,pas,ton)=>{
      const ecrire=(l)=>ligne(pas,()=>{pdf.setFontSize(taille);gray(ton);pdf.text(l,M+2,y);});
      pdf.setFont(undefined,"normal");
      for(const p of String(texte).split("\n")){
        let reste=sansHorsLatin1(p);
        while(reste&&ry<basPhoto){
          const l=wrapText(reste,largeur(),taille)[0];
          ecrire(l);
          const pos=reste.indexOf(l.trim());
          reste=reste.slice(Math.max(0,pos)+Math.max(1,l.trim().length)).trimStart();
        }
        if(reste)wrapText(reste,largeur(),taille).forEach(ecrire);
      }
    };

    // Bandeau
    const cat=CATEGORIES.find(c=>c.id===ent.type);
    const info=ALL_ITEMS[ent.subtype]||{};
    ligne(12,()=>{
      setF(ent.color||info.color||"#6366f1");pdf.rect(M,y-4,CW,8,"F");
      pdf.setTextColor(255,255,255);
      pdf.setFont(undefined,"normal");pdf.setFontSize(8);
      const genre=(cat?.label||ent.type)+" / "+(info.label||ent.subtype);
      pdf.text(genre,W-M-2,y+1.5,{align:"right"});
      const place=CW-pdf.getTextWidth(sansHorsLatin1(genre))-10;
      pdf.setFont(undefined,"bold");pdf.setFontSize(11);
      pdf.text(tronquer(ent.label,place),M+3,y+1.5);
      pdf.setFont(undefined,"normal");
    });
    const st=ent.metadata?.status||"unverified";
    paragraphe([libelleStatut(st),ent.author,ent.createdAt&&fmtD(ent.createdAt)].filter(Boolean).join("  |  "),8,4.5,110);
    if(ent.metadata?.photo&&!photo)paragraphe(tr("rapports.photoIndisponible"),8,4.5,140);

    if(ent.description){paragraphe(ent.description,8.5,4,60);espace(1.5);}
    if(ent.notes){intertitre(tr("pdf.notes"));paragraphe(ent.notes,8.5,4,60);espace(1.5);}
    const meta=metaDe(ent);
    if(meta.length){
      paragraphe(meta.map(([k,v])=>`${k} : ${Array.isArray(v)?v.join(", "):v}`).join("  |  "),8,4,60);
      espace(1.5);
    }

    const {entrants,sortants}=liensDe.get(ent.id);
    if(compact&&inclure("linksTable")){
      // Le tableau des liens les liste déjà : les répéter ici les ferait
      // apparaître trois fois dans le rapport.
      const n=entrants.length+sortants.length;
      if(n)paragraphe(tr("rapports.liensAuTableau",{n}),8,4,110);
    }else for(const [cle,liste] of [["pdf.liensEntrants",entrants],["pdf.liensSortants",sortants]]){
      if(!liste.length)continue;
      intertitre(`${tr(cle)} (${liste.length})`);
      liste.forEach(lk=>ligne(4.2,(l)=>{
        const type=LINK_TYPES.find(x=>x.id===lk.type)||LINK_TYPES[0];
        const conf=lk.confidence||0;
        setF(t[getStrengthFromConfidence(conf).tone]);pdf.rect(M+2,y-2.2,2,2,"F");
        pdf.setFontSize(8);black();
        pdf.text(tronquer(`${nomNoeud(lk.from)} ${type.label} ${nomNoeud(lk.to)}${lk.label?` (${lk.label})`:""}`,l-18),M+6,y);
        muted();pdf.text(`${conf}%`,M+l,y,{align:"right"});
      }));
      espace(1.5);
    }

    if(ent.comments?.length){
      intertitre(`${tr("pdf.commentaires")} (${ent.comments.length})`);
      ent.comments.forEach(c=>{
        paragraphe(`${c.author||"?"} - ${fmtD(c.date)}`,7.5,3.8,130);
        paragraphe(c.text||"",8,3.8,40);
        espace(1);
      });
    }
    return {lignes,hauteur:Math.max(ry,basPhoto),basPhoto,photo,f};
  };

  if(inclure("entitySheets")){
    // En compact, une entité que le tableau de synthèse décrit entièrement n'a
    // pas de fiche. Sans ce tableau, toutes en gardent une.
    const aDuContenu=(e)=>Boolean(e.notes||e.metadata?.photo||e.comments?.length||metaDe(e).length
      ||(e.description||"").length>COL_DESC||(e.label||"").length>COL_LABEL);
    const retenues=compact&&inclure("summary")?entities.filter(aDuContenu):entities;
    if(retenues.length){
      // Une fiche plus haute que la place disponible se coupe forcément : on
      // exige seulement que son début (bandeau, photo) tienne d'un bloc.
      const requisPour=({hauteur,basPhoto},dispo)=>hauteur<=dispo?hauteur:Math.max(40,basPhoto);
      // La première fiche est mesurée AVEC le bandeau de section (14 mm) : il
      // restait sinon seul en bas de page.
      const premiere=composerFiche(retenues[0]);
      const requisPremiere=requisPour(premiere,BAS-M-14);
      nouvelleSection(14+requisPremiere);inscrire(cleSection("entitySheets"));
      bandeau(`${tr(cleSection("entitySheets")).toUpperCase()} (${retenues.length})`);
      retenues.forEach((ent,i)=>{
        const fiche=i?composerFiche(ent):premiere;
        const {lignes,basPhoto,photo,f}=fiche;
        if(i&&y+requisPour(fiche,BAS-M-4)>BAS){addPage();y+=4;}
        if(photo){const w=photo.w*f;pdf.addImage(photo.data,"JPEG",W-M-w,y+6,w,photo.h*f);}
        const page0=pageCourante(),fin=y+basPhoto;
        lignes.forEach(({h,tracer})=>{if(y+h>BAS+3)addPage();tracer();y+=h;});
        if(pageCourante()===page0)y=Math.max(y,fin);
        y+=5;
      });
      const omises=entities.length-retenues.length;
      if(omises){checkPage(6);pdf.setFontSize(8);muted();pdf.text(tr("rapports.fichesOmises",{n:omises}),M,y);y+=5;}
    }
  }

  // ═══ TABLEAU RECAPITULATIF DES LIENS ═══
  if(inclure("linksTable")&&links.length>0){
    nouvelleSection(40);inscrire(cleSection("linksTable"));
    bandeau(`${tr(cleSection("linksTable")).toUpperCase()} (${links.length})`);

    // Table header
    pdf.setFillColor(30,40,55);pdf.rect(M,y-4,CW,6,"F");
    pdf.setFontSize(7);pdf.setTextColor(200,210,230);pdf.setFont(undefined,"bold");
    pdf.text(tr("pdf.colDe"),M+2,y);pdf.text(tr("pdf.colType"),M+50,y);pdf.text(tr("pdf.colVers"),M+90,y);pdf.text(tr("pdf.colConf"),M+140,y);pdf.text(tr("pdf.colLabel"),M+155,y);y+=4;

    pdf.setFont(undefined,"normal");
    links.forEach((lk,i)=>{
      checkPage(6);
      if(i%2===0){pdf.setFillColor(243,245,248);pdf.rect(M,y-3.5,CW,5,"F");}
      const fromEnt=entities.find(e=>e.id===lk.from);
      const toEnt=entities.find(e=>e.id===lk.to);
      const lt=LINK_TYPES.find(t=>t.id===lk.type)||LINK_TYPES[0];
      const conf=lk.confidence||0;
      const confCol=t[getStrengthFromConfidence(conf).tone]; // mêmes paliers que le graphe
      
      pdf.setFontSize(7);
      black();pdf.text((fromEnt?.label||"?").slice(0,25),M+2,y);
      muted();pdf.text((lt.icon+" "+lt.label).slice(0,20),M+50,y);
      black();pdf.text((toEnt?.label||"?").slice(0,25),M+90,y);
      setC(confCol);pdf.text(`${conf}%`,M+143,y);
      muted();pdf.text((lk.label||"").slice(0,28),M+155,y);
      y+=5;
    });
  }

  // ═══ TIMELINE ═══
  if(inclure("timeline")&&timeline.length>0){
    nouvelleSection(40);inscrire(cleSection("timeline"));
    bandeau(`${tr(cleSection("timeline")).toUpperCase()} (${Math.min(timeline.length,80)})`);

    pdf.setFont(undefined,"normal");
    timeline.slice(0,80).forEach((ev,i)=>{
      checkPage(6);
      if(i%2===0){pdf.setFillColor(243,245,248);pdf.rect(M,y-3.5,CW,5,"F");}
      pdf.setFontSize(7);
      muted();pdf.text(fmtD(ev.timestamp),M+2,y);
      black();pdf.text((ev.action||"-").slice(0,60),M+40,y);
      muted();pdf.text((ev.user||"-").slice(0,15),M+CW-20,y);
      y+=5;
    });
  }

  // Remplissage du sommaire : chaque ligne entière est un lien interne.
  pdf.setPage(pageSommaire);y=M;
  bandeau(tr("rapports.sommaire"));
  sommaire.forEach(({cle,page,haut})=>{
    pdf.setFontSize(11);black();pdf.text(tr(cle),M+2,y);
    muted();pdf.text(String(page),W-M-2,y,{align:"right"});
    pdf.setDrawColor(220,224,230);pdf.line(M,y+3,W-M,y+3);
    pdf.link(M,y-5,CW,8,{pageNumber:page,top:haut});
    y+=9;
  });

  // Pieds de page en dernier, sur TOUTES les pages : ils n'étaient posés qu'à la
  // fin de chaque section, et les pages de débordement n'étaient pas comptées -
  // les numéros imprimés étaient faux dès qu'un tableau dépassait une page.
  for(let p=1;p<=pdf.getNumberOfPages();p++){pdf.setPage(p);pdf.setFont(undefined,"normal");addFooter(p);}

  return pdf.output("blob");
}
