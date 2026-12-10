// Builds the "Download All Results" ZIP: the files from buildExportFiles plus
// the PDF angle report. Shared by the review step (gated, one download per
// version) and My Cases (free re-download).
import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import { assetUrl } from '../../Script/api';
import { fetchMesh } from '../utils/meshCache';
import { buildExportFiles } from './exportFiles';

// job: alignment viewer payload. toothInstanceMap: { instanceIndex: toothNumber }.
// libraryLabels: { toothNumber: label } for the PDF's Library column.
export async function buildResultsZip(job, toothInstanceMap, { caseLabel, patientName, libraryLabels = {} } = {}) {
  // Only the mapped teeth go out, whatever the stored results contain.
  const mapped = (i) => toothInstanceMap[i] !== undefined;
  const angles = (job.calculateAngles?.instance_results ?? []).filter((r) => mapped(r.instance_index));
  const correctors = job.placeCorrectors?.instance_correctors?.filter((c) => mapped(c.instance_index));
  job = {
    ...job,
    calculateAngles: job.calculateAngles && { ...job.calculateAngles, instance_results: angles },
    placeCorrectors: job.placeCorrectors && { ...job.placeCorrectors, instance_correctors: correctors },
  };

  const zip = new JSZip();
  const token = sessionStorage.getItem('employee_token');
  // Through the mesh cache: files the viewer already showed are not downloaded
  // again. Scan-body files rewritten under the same URL on a swap stay safe —
  // the server's content-hash ETag changes, so the stale copy is replaced.
  const fetchFile = (url) => fetchMesh(url, { headers: { Authorization: `Bearer ${token}` } });
  // Every file must arrive: a partial ZIP is worse than an error.
  for (const { zipPath, path } of buildExportFiles(job, toothInstanceMap)) {
    zip.file(zipPath, await fetchFile(assetUrl(path)));
  }

  const doc = new jsPDF();
  let y = 15;
  const lineH = 7;
  const pageH = 280;
  const checkPage = () => { if (y > pageH) { doc.addPage(); y = 15; } };
  const instanceOf = (idx) => job.summary?.instances?.find((i) => i.index === idx);

  doc.setFontSize(18);
  doc.text('Alignment Results Report', 105, y, { align: 'center' });
  y += lineH + 4;
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`Case: ${caseLabel || 'N/A'}`, 14, y);
  y += lineH;
  if (patientName) { doc.text(`Patient: ${patientName}`, 14, y); y += lineH; }
  doc.text(`Date: ${new Date().toLocaleDateString()}`, 14, y);
  y += lineH;
  doc.text(`Total Implants Detected: ${job.summary?.instances?.length ?? 0}`, 14, y);
  y += lineH + 4;
  doc.setTextColor(0);

  const table = (title, headers, rows) => {
    checkPage();
    doc.setFontSize(13);
    doc.text(title, 14, y);
    y += lineH + 2;
    doc.setFontSize(10);
    doc.setFont(undefined, 'bold');
    headers.forEach(([text, x]) => doc.text(text, x, y));
    doc.setFont(undefined, 'normal');
    y += lineH - 2;
    doc.line(14, y, 196, y);
    y += lineH;
    for (const row of rows) {
      checkPage();
      row.forEach((text, i) => doc.text(text, headers[i][1], y));
      y += lineH;
    }
    y += lineH;
  };

  if (Object.keys(toothInstanceMap).length > 0) {
    table('Tooth Assignments', [['Instance #', 14], ['Tooth #', 60], ['Library', 100], ['Angle', 150]],
      Object.entries(toothInstanceMap).map(([instIdx, toothNum]) => {
        const idx = Number(instIdx);
        const inst = instanceOf(idx);
        const r = angles.find((a) => a.instance_index === idx);
        // Falls back to the detected scan-body vendor when no library was picked.
        const lib = libraryLabels[toothNum] || inst?.vendor_name || inst?.vendor_id || '-';
        return [`#${idx}`, `#${toothNum}`, lib, r ? `${Number(r.angle).toFixed(2)}°` : '-'];
      }));
  }

  if (angles.length) {
    table('Deviation from Optimal Insertion Axis', [['Instance #', 14], ['Tooth', 60], ['Vendor', 85], ['Angle (°)', 140]],
      angles.map((r) => {
        const tooth = toothInstanceMap[r.instance_index];
        const inst = instanceOf(r.instance_index);
        return [`#${r.instance_index}`, tooth ? `#${tooth}` : '-', inst?.vendor_name || inst?.vendor_id || '-', `${Number(r.angle).toFixed(2)}°`];
      }));
  }

  if (correctors?.length) {
    table('Angle Correctors', [['Instance #', 14], ['Tooth', 60], ['Corrector #', 85], ['Angle (°)', 140]],
      correctors.map((c) => {
        const tooth = toothInstanceMap[c.instance_index];
        return [`#${c.instance_index}`, tooth ? `#${tooth}` : '-', String(c.corrector_index).padStart(2, '0'), `${Number(c.angle).toFixed(2)}°`];
      }));
  }

  zip.file('report/angles_labels_report.pdf', doc.output('blob'));
  return zip.generateAsync({ type: 'blob' });
}
