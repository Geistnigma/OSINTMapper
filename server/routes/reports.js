/**
 * Rapports d'une enquête : liste, création, dépôt, téléchargement, suppression.
 *
 * Réservé aux rôles OWNER et ANALYST, consultation comprise : l'interface
 * retire déjà tout export aux lecteurs, et un rapport EST le dossier.
 */
import { Router } from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { PrismaClient } from '@prisma/client';
import { config } from '../config.js';
import { requireAuth } from '../middleware/auth.js';
import { requireCaseAccess, requireCaseRole } from '../middleware/caseAccess.js';
import {
  FORMATS, MAX_REPORT_SIZE, normaliserConfig, contenuConforme,
  reportDir, reportFileName, writeReportFile, deleteReportFile,
} from '../services/reports.js';

const router = Router();
const prisma = new PrismaClient();

const membre = [requireAuth, requireCaseAccess, requireCaseRole('OWNER', 'ANALYST')];

// Le quota par enquête borne le total ; ce limiteur borne le débit.
const depotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  keyGenerator: (req) => req.user.id,
  message: { code: 'too_many_reports', error: 'Trop de rapports déposés. Réessayez dans quelques minutes.' },
});

const recevoir = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_REPORT_SIZE, files: 1, fields: 0 },
}).single('file');

/** Traduit les erreurs de multer en réponses au format de l'API. */
function recevoirFichier(req, res, next) {
  recevoir(req, res, (e) => {
    if (!e) return next();
    if (e.code === 'LIMIT_FILE_SIZE') {
      const mo = MAX_REPORT_SIZE / (1024 * 1024);
      return res.status(413).json({ code: 'report_too_large', params: { mo }, error: `Rapport trop lourd (max ${mo} Mo)` });
    }
    res.status(400).json({ code: 'bad_report_file', error: 'Fichier de rapport invalide' });
  });
}

const enveloppe = (nom, fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    console.error(`Reports ${nom}:`, e.message);
    if (!res.headersSent) res.status(500).json({ code: 'server_error', error: 'Server error' });
  }
};

/**
 * Un rapport est en clair. L'archiver pour une enquête chiffrée laisserait sur
 * le disque une copie lisible de ce que le chiffrement protège : le client se
 * contente alors du téléchargement local.
 */
function refuserChiffree(req, res, next) {
  if (req.case.encrypted) {
    return res.status(409).json({ code: 'report_encrypted', error: "Les rapports d'une enquête chiffrée ne sont pas conservés sur le serveur." });
  }
  next();
}

/** Le rapport demandé, à condition qu'il appartienne bien à CETTE enquête. */
async function chargerRapport(req, res) {
  const r = await prisma.report.findFirst({ where: { id: req.params.reportId, caseId: req.case.id } });
  if (!r) res.status(404).json({ code: 'report_not_found', error: 'Rapport introuvable' });
  return r;
}

router.get('/:caseId/reports', ...membre, enveloppe('list', async (req, res) => {
  const rows = await prisma.report.findMany({
    where: { caseId: req.case.id, filePath: { not: null } },
    select: { id: true, title: true, format: true, fileSize: true, createdBy: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  });
  const auteurs = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map(r => r.createdBy))] } },
    select: { id: true, username: true, displayName: true },
  });
  const noms = new Map(auteurs.map(u => [u.id, u.displayName || u.username]));
  res.json(rows.map(r => ({ ...r, createdByName: noms.get(r.createdBy) || null })));
}));

router.post('/:caseId/reports', ...membre, refuserChiffree, enveloppe('create', async (req, res) => {
  const { title, config: brut, format = 'PDF' } = req.body || {};
  const titre = typeof title === 'string' ? title.trim().slice(0, 200) : '';
  if (!titre) return res.status(400).json({ code: 'title_required', error: 'Title required' });
  if (!Object.hasOwn(FORMATS, format)) return res.status(400).json({ code: 'bad_report_format', error: 'Format de rapport inconnu' });

  // Créations dont le dépôt n'a jamais abouti (onglet fermé, réseau coupé).
  await prisma.report.deleteMany({
    where: { caseId: req.case.id, filePath: null, createdAt: { lt: new Date(Date.now() - 60 * 60 * 1000) } },
  });

  const r = await prisma.report.create({
    data: {
      caseId: req.case.id, title: titre, format,
      config: JSON.stringify(normaliserConfig(brut)),
      createdBy: req.user.id,
    },
  });
  res.status(201).json({ id: r.id });
}));

router.post('/:caseId/reports/:reportId/upload', ...membre, refuserChiffree, depotLimiter, recevoirFichier, enveloppe('upload', async (req, res) => {
  const r = await chargerRapport(req, res);
  if (!r) return;
  // Un rapport déposé est figé, et seul son auteur le dépose.
  if (r.createdBy !== req.user.id) return res.status(403).json({ code: 'forbidden_case', error: 'Insufficient permissions on this case' });
  if (r.filePath) return res.status(409).json({ code: 'report_exists', error: 'Ce rapport a déjà été déposé' });

  const buffer = req.file?.buffer;
  if (!buffer || !contenuConforme(buffer, r.format)) {
    return res.status(400).json({ code: 'bad_report_file', error: 'Fichier de rapport invalide' });
  }

  // Disque plein = base SQLite en lecture seule : même plafond que les pièces jointes.
  const { _sum } = await prisma.report.aggregate({ where: { caseId: r.caseId }, _sum: { fileSize: true } });
  if ((_sum.fileSize || 0) + buffer.length > config.uploadQuotaPerCase) {
    const mo = Math.round(config.uploadQuotaPerCase / (1024 * 1024));
    return res.status(413).json({ code: 'report_quota', params: { mo }, error: `Quota de rapports atteint pour cette enquête (${mo} Mo)` });
  }

  const filePath = await writeReportFile(r.caseId, r.id, r.format, buffer);
  try {
    await prisma.report.update({ where: { id: r.id }, data: { filePath, fileSize: buffer.length } });
  } catch (e) {
    // Ligne disparue entre-temps (enquête supprimée) : pas de fichier orphelin.
    await deleteReportFile(r.caseId, r.id, r.format);
    throw e;
  }
  await prisma.auditLog.create({
    data: { action: 'case:report:create', userId: req.user.id, caseId: r.caseId, details: `${r.format} - ${r.title}` },
  });
  res.json({ ok: true, id: r.id, fileSize: buffer.length });
}));

router.get('/:caseId/reports/:reportId/download', ...membre, enveloppe('download', async (req, res) => {
  const r = await chargerRapport(req, res);
  if (!r) return;
  if (!r.filePath) return res.status(404).json({ code: 'report_not_found', error: 'Rapport introuvable' });

  const { ext, mime } = FORMATS[r.format];
  const nom = r.title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
  const jour = r.createdAt.toISOString().slice(0, 10);
  // `root` séparé : sans lui, un DATA_DIR sous un dossier caché (~/.local/…)
  // serait refusé par la règle dotfiles d'Express.
  res.sendFile(reportFileName(r.id, r.format), {
    root: reportDir(r.caseId),
    headers: {
      'Content-Type': mime,
      'Content-Disposition': `attachment; filename="${nom}_${jour}.${ext}"`,
      'Cache-Control': 'private, no-store',
      // Un rapport HTML contient du script et vient du client : jamais exécuté
      // sur l'origine de l'application, même affiché au lieu d'être téléchargé.
      'Content-Security-Policy': "sandbox; default-src 'none'",
    },
  }, (e) => {
    if (!e || res.headersSent) return;
    console.error('Reports download:', e.message);
    res.removeHeader('Content-Disposition');
    res.status(404).json({ code: 'report_not_found', error: 'Rapport introuvable' });
  });
}));

router.delete('/:caseId/reports/:reportId', requireAuth, requireCaseAccess, requireCaseRole('OWNER'), enveloppe('delete', async (req, res) => {
  const r = await chargerRapport(req, res);
  if (!r) return;
  await deleteReportFile(r.caseId, r.id, r.format);
  await prisma.report.delete({ where: { id: r.id } });
  await prisma.auditLog.create({
    data: { action: 'case:report:delete', userId: req.user.id, caseId: r.caseId, details: `${r.format} - ${r.title}` },
  });
  res.json({ ok: true });
}));

export default router;
