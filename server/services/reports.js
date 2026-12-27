/**
 * Fichiers de rapports, dans <DATA_DIR>/reports/<caseId>/<reportId>.<ext>.
 *
 * Le PDF, le PNG et le HTML sont produits par le client (lui seul sait dessiner le
 * graphe) puis déposés ici. Le serveur ne fait que vérifier, ranger et servir.
 */
import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import { config } from '../config.js';

const prisma = new PrismaClient();
const REPORTS_DIR = path.join(config.dataDir, 'reports');

/** Poids maximal d'un rapport déposé. */
export const MAX_REPORT_SIZE = 50 * 1024 * 1024;
export const FORMATS = {
  PDF: { ext: 'pdf', mime: 'application/pdf' },
  PNG: { ext: 'png', mime: 'image/png' },
  HTML: { ext: 'html', mime: 'text/html; charset=utf-8' },
};

const SECTIONS = ['cover', 'graphCapture', 'summary', 'entitySheets', 'linksTable', 'timeline'];
const MAX_NOTES = 20000;

/** Même défense en profondeur que caseFile.js : rien ne doit sortir du répertoire. */
function safeId(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('Identifiant invalide');
  return id;
}

export const reportDir = (caseId) => path.join(REPORTS_DIR, safeId(caseId));
export const reportFileName = (reportId, format) => `${safeId(reportId)}.${FORMATS[format].ext}`;

/** Ne conserve de la configuration reçue que les champs connus et bornés. */
export function normaliserConfig(brut) {
  const c = brut && typeof brut === 'object' ? brut : {};
  const ids = (v) => (Array.isArray(v) ? v : [])
    .filter(x => typeof x === 'string' && /^[a-z0-9_-]{1,64}$/i.test(x))
    .slice(0, 100);
  return {
    sections: Object.fromEntries(SECTIONS.map(s => [s, c.sections?.[s] !== false])),
    layout: c.layout === 'detailed' ? 'detailed' : 'compact',
    filters: { categories: ids(c.filters?.categories), statuses: ids(c.filters?.statuses) },
    analystNotes: typeof c.analystNotes === 'string' ? c.analystNotes.slice(0, MAX_NOTES) : '',
  };
}

/** Le contenu correspond-il au format annoncé ? Vérifié sur les octets, jamais sur l'en-tête. */
export function contenuConforme(buf, format) {
  if (format === 'PDF') return buf.subarray(0, 5).toString('latin1') === '%PDF-';
  if (format === 'PNG') return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (format === 'HTML') return buf.subarray(0, 15).toString('latin1') === '<!DOCTYPE html>';
  return false;
}

/** Écrit le fichier (tmp → rename) et renvoie son chemin relatif au dossier de l'enquête. */
export async function writeReportFile(caseId, reportId, format, buffer) {
  const dir = reportDir(caseId);
  fs.mkdirSync(dir, { recursive: true });
  const nom = reportFileName(reportId, format);
  const tmp = path.join(dir, `${nom}.tmp`);
  try {
    await fs.promises.writeFile(tmp, buffer);
    await fs.promises.rename(tmp, path.join(dir, nom));
  } catch (e) {
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
  return nom;
}

export async function deleteReportFile(caseId, reportId, format) {
  await fs.promises.rm(path.join(reportDir(caseId), reportFileName(reportId, format)), { force: true });
}

/**
 * Supprime tous les rapports d'une enquête, fichiers ET lignes.
 *
 * La suppression d'une enquête est logique (`status: 'DELETED'`) : la cascade
 * de la base ne se déclenche jamais, comme pour les instantanés.
 */
export async function deleteReports(caseId) {
  try {
    fs.rmSync(reportDir(caseId), { recursive: true, force: true });
  } catch (e) {
    console.error('  [reports] delete fichiers:', e.message);
  }
  try {
    await prisma.report.deleteMany({ where: { caseId } });
  } catch (e) {
    console.error('  [reports] delete lignes:', e.message);
  }
}
