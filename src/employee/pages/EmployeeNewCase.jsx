import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UploadCloud } from 'lucide-react';
import StepProgress from '../components/StepProgress';
import ScanPreview3D from '../components/ScanPreview3D';
import { confirmDialog } from '../../components/ConfirmDialog';
import VendorSelect from './VendorSelect';
// PATHFINDER INTEGRATION: after Step 1 (New Case → Next), the scan-body
// alignment workflow ported from the standalone `pathfinder` app takes over.
import PathfinderWorkflow from '../pathfinder/PathfinderWorkflow';
import SuperimposeStep from '../pathfinder/SuperimposeStep';
import { useCaseStore } from '../../store/caseStore';
import api, { extractErrorMessage, notifyError, notifySuccess, getAlignmentState, RESOLVED_BASE_URL } from '../../Script/api';
import EmployeeCreditIndicator from '../components/EmployeeCreditIndicator';
import { cacheScanFile, getCachedScanFile, clearCachedScanFile } from '../utils/scanCache';
import { seedUploadedScan } from '../utils/meshCache';

const MB = 1024 * 1024;
const fileSizeInMb = (size) => `${(size / MB).toFixed(2)} MB`;

// ── Step 1 validation ─────────────────────────────────────────────────────────

const validatePatient = (p) => {
  const errors = {};
  if (!p.fullName.trim()) errors.fullName = 'Patient name is required';
  const age = parseInt(p.age, 10);
  if (!p.age.toString().trim()) errors.age = 'Age is required';
  else if (isNaN(age) || age < 1 || age > 120) errors.age = 'Enter a valid age (1–120)';
  if (!p.caseDate) errors.caseDate = 'Case date is required';
  return errors;
};

// ── Small shared UI pieces ────────────────────────────────────────────────────

const FieldError = ({ msg }) =>
  msg ? <p className="text-xs text-rose-600 mt-1">{msg}</p> : null;

const Spinner = () => (
  <span className="inline-block h-4 w-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
);

const AlertBanner = ({ msg, variant = 'amber' }) => {
  const colors =
    variant === 'red'
      ? 'border-rose-300 bg-rose-50 text-rose-700'
      : 'border-amber-300 bg-amber-50 text-amber-700';
  return (
    <div className={`text-xs rounded-xl border px-3 py-2 ${colors}`}>{msg}</div>
  );
};

// ── Main component ────────────────────────────────────────────────────────────

// The wizard is five steps:
//
//   1. Patient details -> validates locally and moves to scan upload
//   2. Scan upload      -> uploads the scan, which submits an alignment job
//                          server-side (the engine detects implants itself)
//   3. Vendor selection -> pick implant system(s)
//   4. Alignment review -> confirm the detected implant set (delete false
//                          positives, add missed instances), driven by
//                          PathfinderWorkflow
//   5. Angle Calculation -> select the teeth to compute, calculate angles for
//                          JUST those teeth, place correctors, assign tooth
//                          numbers, and download results (SuperimposeStep)

// (The older 5-step design — superimpose / results / download over a stubbed
// analysis endpoint — was removed; the review + angle calculation steps now
// cover all of it with real engine output.)

const EmployeeNewCase = () => {
  const navigate = useNavigate();

  // ── Persistent case state ─────────────────────────────────────────────────
  const {
    currentStep,
    patientData,
    caseId,
    caseRef,
    selectedVendorIds,
    isResuming,
    setStep,
    setPatientData,
    setCaseCreated,
    setSelectedVendorIds,
    resetCase,
  } = useCaseStore();

  // ── Mount guard ────────────────────────────────────────────────────────────
  // The store is persisted to localStorage, so a direct visit or page refresh
  // on /new-case restores whatever step/caseId was left behind. A persisted
  // caseId means a case is in flight: restore it so the wizard picks up where
  // the user stopped instead of wiping it and forcing a re-upload (which would
  // re-submit the alignment job and re-charge credits). Only a fresh visit
  // with no draft case starts from a clean step-1 slate. An explicit "Start
  // Over" button inside the wizard covers the intentional fresh start.
  const [hydrated, setHydrated] = useState(false);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!isResuming && !caseId) {
      resetCase();
      setPatient({ fullName: '', age: '', caseDate: new Date().toISOString().split('T')[0], notes: '' });
    }
    setHydrated(true);
  }, []);

  // Clear the transient isResuming flag when leaving this page so the next
  // visit always starts fresh.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => { useCaseStore.setState({ isResuming: false }); }, []);

  // ── Local (non-persisted) state ───────────────────────────────────────────
  const [patient, setPatient] = useState(patientData);
  const [fieldErrors, setFieldErrors] = useState({});
  const [creatingCase, setCreatingCase] = useState(false);

  const [upload, setUpload] = useState(null);          // File object — can't persist
  const [scanUploadError, setScanUploadError] = useState('');
  const [savingStep2, setSavingStep2] = useState(false);
  const [scanAlreadyUploaded, setScanAlreadyUploaded] = useState(false);
  const [wireframeMode, setWireframeMode] = useState(false);
  const [orthographicMode, setOrthographicMode] = useState(false);

  // Restore the cached scan file when resuming a case (e.g. after a page
  // refresh). The File object can't survive a refresh on its own, but the cache
  // utility stashed it when the upload completed. The read is async, so it
  // lands after the initial commit either way; the cancelled flag keeps it from
  // setting state on an unmounted page. Mount-only by design: this restores the
  // scan once, and must not re-run and overwrite a file the user just picked.
  useEffect(() => {
    if (!caseId || upload) return undefined;
    let cancelled = false;
    getCachedScanFile(caseId).then((cached) => {
      if (!cancelled && cached) setUpload(cached);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [savingFinal, setSavingFinal] = useState(false);
  const [savedRef, setSavedRef] = useState(null);

  // Increment counter that lets the shared top navigation bar ask the current
  // step's child component (VendorSelect / PathfinderWorkflow) to run its own
  // "Continue" logic. Reset whenever the step changes so an old trigger never
  // fires against a newly mounted step.
  const [requestGo, setRequestGo] = useState(0);

  // ── Analysis (Steps 3–4) — ephemeral, not persisted in caseStore ─────────
  const [caseData, setCaseData] = useState(null);               // api.employee.cases.get(caseId) — for patient_scan_url
  const [analysisResult, setAnalysisResult] = useState(null);    // AnalysisDetailResponse.data
  const [analysisLoading, setAnalysisLoading] = useState(false); // true while calculate() runs
  const [analysisError, setAnalysisError] = useState('');
  const [meshVisibility, setMeshVisibility] = useState({ patientScan: true, scanBody: true, analog: true });
  const [activeResultTooth, setActiveResultTooth] = useState(null);

  // ── Derived state ─────────────────────────────────────────────────────────
  const step1Valid = useMemo(() => {
    const errors = validatePatient(patient);
    return Object.keys(errors).length === 0;
  }, [patient]);

  const canGoToStep3 = Boolean(upload || scanAlreadyUploaded);
  const step2NextTitle = !caseId
    ? 'Case will be created before upload'
    : !canGoToStep3
      ? 'Upload a scan to continue'
      : '';

  const patientScanUrl = caseData?.patient_scan_url
    ? `${RESOLVED_BASE_URL}${caseData.patient_scan_url}`
    : null;

  const avgFitnessPct = analysisResult?.results?.length
    ? Math.round(
      (analysisResult.results.reduce((sum, r) => sum + (r.fitness_score || 0), 0) / analysisResult.results.length) * 100
    )
    : null;

  const resultByTooth = useMemo(() => {
    const map = {};
    (analysisResult?.results || []).forEach((r) => { map[r.tooth_number] = r; });
    return map;
  }, [analysisResult]);

  // ── Handlers ──────────────────────────────────────────────────────────────

  const handlePatientChange = useCallback((field, value) => {
    setPatient((p) => ({ ...p, [field]: value }));
    setFieldErrors((e) => ({ ...e, [field]: undefined }));
  }, []);

  // Restore persisted patient data on first mount only
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setPatient(patientData); }, []);

  // Sync local patient state → store whenever it changes (avoids setState-in-render)
  useEffect(() => {
    setPatientData(patient);
  }, [patient, setPatientData]);

  // When the wizard lands on (or returns to) Step 2 for a case that already has
  // an alignment job, the scan File can't be restored from the store — so the
  // file picker would wrongly look empty and force a re-upload. Detect the
  // server-side job so the user can continue without re-picking a file, and so
  // a repeated upload never re-submits / re-charges an existing scan.
  useEffect(() => {
    let active = true;
    if (currentStep === 2 && caseId) {
      getAlignmentState(caseId)
        .then((state) => { if (active) setScanAlreadyUploaded(Boolean(state?.job_id)); })
        .catch(() => { if (active) setScanAlreadyUploaded(false); });
    } else {
      setScanAlreadyUploaded(false);
    }
    return () => { active = false; };
  }, [currentStep, caseId]);

  // All hooks declared — safe to early-return for hydration gate
  if (!hydrated) return null;

  const handleStep1Next = async () => {
    const errors = validatePatient(patient);
    if (Object.keys(errors).length) {
      setFieldErrors(errors);
      return;
    }

    if (caseId) {
      setStep(2);
      api.employee.cases.updateStep(caseId, 2).catch(() => { });
      return;
    }

    setCreatingCase(true);
    try {
      const res = await api.employee.cases.create({
        patient_name: patient.fullName.trim(),
        patient_age: parseInt(patient.age, 10),
        case_date: patient.caseDate,
        doctor_notes: patient.notes || null,
      });
      const data = res.data?.data || res.data;
      setCaseCreated(data.id, data.case_reference);
      await api.employee.cases.updateStep(data.id, 2).catch(() => { });
      setStep(2);
    } catch (err) {
      notifyError(extractErrorMessage(err, 'Failed to create case. Please try again.'));
    } finally {
      setCreatingCase(false);
    }
  };

  const onFilePicked = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!['stl', 'obj', 'ply'].includes(ext)) {
      notifyError('Only STL, OBJ, PLY files are supported');
      return;
    }
    if (file.size > 500 * MB) {
      notifyError('File exceeds 500 MB limit');
      return;
    }
    setUpload(file);
    setScanUploadError('');
  };

  const goToStep = (step) => {
    setStep(step);
    setRequestGo(0);
    if (caseId) {
      api.employee.cases.updateStep(caseId, step).catch(() => { });
    }
  };

  const handleNextFromStep2 = async () => {
    const errors = validatePatient(patient);
    if (!caseId && Object.keys(errors).length) {
      setFieldErrors(errors);
      notifyError('Complete patient details before continuing.');
      return;
    }

    setSavingStep2(true);
    setScanUploadError('');
    try {
      let activeCaseId = caseId;

      if (!activeCaseId) {
        const res = await api.employee.cases.create({
          patient_name: patient.fullName.trim(),
          patient_age: parseInt(patient.age, 10),
          case_date: patient.caseDate,
          doctor_notes: patient.notes || null,
        });
        const data = res.data?.data || res.data;
        activeCaseId = data.id;
        setCaseCreated(data.id, data.case_reference);
      }

      // Only submit the scan when this case has no alignment job yet. Re-uploading
      // the same scan would re-submit the job server-side and could hold credits
      // a second time, so skip it when the case already has a scan on file.
      const existing = await getAlignmentState(activeCaseId).catch(() => null);
      const hasJob = Boolean(existing?.job_id);

      if (!upload && !hasJob) {
        notifyError('Upload a scan file before continuing.');
        return;
      }

      // The alignment job is submitted server-side when the scan lands — the
      // engine detects implant instances itself, no tooth/library assignment
      // needs to be posted beforehand.
      if (upload && !hasJob) {
        await api.employee.cases.uploadScan(activeCaseId, upload);
      }
      // Cache whichever scan this case is working with, including when the job
      // already exists and the upload above was skipped — a refresh later in
      // the flow needs the File either way.
      if (upload) {
        cacheScanFile(activeCaseId, upload);
        // Also into the viewer's mesh cache, tagged with the content hash the
        // server uses: the review steps then get a 304 for the scan instead of
        // downloading back the file this browser just sent.
        seedUploadedScan(activeCaseId, upload);
      }
      await api.employee.cases.updateStep(activeCaseId, 3);
      setStep(3);
    } catch (err) {
      notifyError(extractErrorMessage(err, 'Failed to upload scan. Please try again.'));
    } finally {
      setSavingStep2(false);
    }
  };

  // The alignment vendor call is async: submitting a job just starts it
  // (status "aligning"/"queued"), and analysis.calculate needs it to reach
  // "awaiting_review" before it can run. On a brand-new case the first
  // calculate() call is what lazily submits the job, so that very call
  // reliably 409s with job_not_ready — poll status and retry once it's ready
  // instead of surfacing that as a hard failure.
  const isJobNotReady = (err) => err?.response?.data?.detail?.code === 'job_not_ready';

  const pollAlignmentUntilReady = async (id, { intervalMs = 2000, timeoutMs = 120000 } = {}) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
      const res = await api.employee.alignment.status(id);
      const status = (res.data?.data || res.data)?.status;
      if (status === 'awaiting_review') return;
      if (status === 'failed') throw new Error('Alignment job failed. Please re-upload the scan and try again.');
    }
    throw new Error('Alignment is taking longer than expected. Please try again shortly.');
  };

  const handleFinalSave = async () => {
    setSavingFinal(true);
    try {
      const activeCaseId = caseId;

      if (!activeCaseId) {
        // Fallback: create case + upload if user somehow skipped step 1 save
        const res = await api.employee.cases.create({
          patient_name: patient.fullName.trim(),
          patient_age: parseInt(patient.age, 10),
          case_date: patient.caseDate,
          doctor_notes: patient.notes || null,
        });
        const data = res.data?.data || res.data;
        setCaseCreated(data.id, data.case_reference);
        if (upload) {
          await api.employee.cases.uploadScan(data.id, upload).catch(() => { });
        }
      }

      const finalCaseId = caseId || activeCaseId;
      await api.employee.cases.updateStep(finalCaseId, 5).catch(() => { });
      setSavedRef(caseRef || 'N/A');
      notifySuccess('Case saved successfully!');
    } catch (err) {
      notifyError(extractErrorMessage(err, 'Failed to save case. Check your subscription limit.'));
    } finally {
      setSavingFinal(false);
    }
  };

  const handleStartNew = () => {
    clearCachedScanFile(caseId);
    resetCase();
    setPatient({ fullName: '', age: '', caseDate: new Date().toISOString().split('T')[0], notes: '' });
    setUpload(null);
    setWireframeMode(false);
    setOrthographicMode(false);
    setSavedRef(null);
    setCaseData(null);
    setAnalysisResult(null);
    setAnalysisError('');
    setActiveResultTooth(null);
    setMeshVisibility({ patientScan: true, scanBody: true, analog: true });
  };

  // Explicit "start fresh" — resumes never happen by accident, and discarding a
  // draft is always confirmed.
  const confirmStartNew = async () => {
    if (await confirmDialog({
      title: 'Start a new case?',
      message: 'This in-progress case will be discarded.',
      confirmLabel: 'Discard & Start New',
      tone: 'danger',
    })) {
      handleStartNew();
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  // ── Shared top navigation — back / continue for every step lives up here ──
  const backLabel =
    currentStep === 2 ? 'Back to Patient Details'
      : currentStep === 3 ? 'Back to Scan Upload'
        : currentStep === 4 ? 'Back to Vendor Selection'
          : currentStep === 5 ? 'Back to Alignment Review'
            : '';

  const continueLabel = currentStep >= 3 ? 'Continue' : 'Next Step';
  const isWorking = (currentStep === 1 && creatingCase) || (currentStep === 2 && savingStep2);
  const workingLabel = currentStep === 1 ? 'Creating...' : 'Saving...';

  const continueDisabled =
    (currentStep === 1 && (!step1Valid || creatingCase)) ||
    (currentStep === 2 && (!canGoToStep3 || savingStep2));

  const handleTopContinue = () => {
    if (currentStep === 1) return handleStep1Next();
    if (currentStep === 2) return handleNextFromStep2();
    if (currentStep === 3 || currentStep === 4) return setRequestGo((n) => n + 1);
    return null;
  };

  const topNav = (
    <div className={currentStep > 1 ? 'mt-4 mb-4 flex items-center justify-between gap-3' : 'mt-4 mb-4 flex items-center justify-end gap-3'}>
      {currentStep > 1 && (
        <button
          type="button"
          onClick={() => goToStep(currentStep - 1)}
          className="h-10 px-5 rounded-full border border-[#9cd5ff] text-[#12344D] hover:bg-[#c1e5ff]/40"
        >
          ← {backLabel}
        </button>
      )}
      <div className="flex items-center gap-4">
        {(caseId || currentStep > 1) && (
          <button
            type="button"
            onClick={confirmStartNew}
            className="text-xs font-semibold text-[#12344D]/45 hover:text-rose-600"
          >
            Start Over
          </button>
        )}
        <div className="text-sm text-[#12344D]/60">
          {caseRef ? <>Case <span className="text-[#12344D] font-semibold">{caseRef}</span></> : null}
          {patient.fullName ? <span className="ml-3">{patient.fullName}</span> : null}
        </div>
        {currentStep <= 4 && (
          <button
            type="button"
            disabled={continueDisabled}
            onClick={handleTopContinue}
            title={
              currentStep === 1
                ? !step1Valid ? 'Fill all mandatory fields to continue' : ''
                : currentStep === 2 ? step2NextTitle : ''
            }
            className="h-10 px-6 rounded-full bg-[#072ac8] text-white hover:bg-[#0a2472] disabled:opacity-70 disabled:cursor-not-allowed inline-flex items-center gap-2 font-semibold whitespace-nowrap"
          >
            {isWorking ? <Spinner /> : null}
            {isWorking ? workingLabel : `${continueLabel}${currentStep < 3 ? ' →' : ''}`}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="pb-20">
      <StepProgress activeStep={currentStep} />

      {topNav}

      {/* ── STEP 1 — Patient Details ─────────────────────────────────────── */}
      {currentStep === 1 && (
        <section className="glass-card p-5 space-y-4">
          <h2 className="employee-heading text-lg text-[#12344D]">Patient Details</h2>

          <div>
            <label className="block text-sm font-medium text-[#12344D] mb-1">Patient Full Name <span className="text-rose-500">*</span></label>
            <input
              className={`glass-input h-11 px-3 w-full ${fieldErrors.fullName ? 'border-rose-400/60' : ''}`}
              placeholder="Enter patient full name"
              value={patient.fullName || ''}
              onChange={(e) => handlePatientChange('fullName', e.target.value)}
            />
            <FieldError msg={fieldErrors.fullName} />
          </div>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-[#12344D] mb-1">Age <span className="text-rose-500">*</span></label>
              <input
                className={`glass-input h-11 px-3 w-full ${fieldErrors.age ? 'border-rose-400/60' : ''}`}
                type="number"
                min="1"
                max="120"
                placeholder="Enter patient age"
                value={patient.age || ''}
                onChange={(e) => handlePatientChange('age', e.target.value)}
              />
              <FieldError msg={fieldErrors.age} />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#12344D] mb-1">Case Date <span className="text-rose-500">*</span></label>
              <input
                className={`glass-input h-11 px-3 w-full ${fieldErrors.caseDate ? 'border-rose-400/60' : ''}`}
                type="date"
                value={patient.caseDate || ''}
                onChange={(e) => handlePatientChange('caseDate', e.target.value)}
              />
              <FieldError msg={fieldErrors.caseDate} />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-[#12344D] mb-1">Remarks</label>
            <textarea
              className="glass-input px-3 py-2 w-full min-h-28"
              value={patient.notes || ''}
              placeholder="Enter any remarks (optional)"
              onChange={(e) => handlePatientChange('notes', e.target.value)}
            />
          </div>
        </section>
      )}

      {/* ── STEPS 2–5 DISABLED (replaced by PathfinderWorkflow, see handoff above) ──
          Our original upload / library-assignment / superimpose / results /
          download steps are commented out via the `false &&` guards below.
          They are kept intact for reference / easy rollback. */}

      {/* ── STEP 2 — Upload Scan ──────────────────────────────────────────── */}
      {currentStep === 2 && (
        <section className="space-y-4">
          {/* Scan upload */}
          <article className="glass-card p-5">
            <h2 className="employee-heading text-lg text-[#12344D]">Upload Patient Scan Data</h2>
            <div className="mt-3">
              <EmployeeCreditIndicator />
            </div>
            {!upload && scanAlreadyUploaded ? (
              <div className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-700">
                ✓ A scan is already uploaded for this case — you can continue without uploading again.
              </div>
            ) : null}
            {!upload ? (
              <label className="block mt-4 rounded-2xl border-2 border-dashed border-[#6ab0e3]/60 p-8 text-center bg-[#f6fbfe] cursor-pointer hover:border-[#072ac8] transition-colors">
                <UploadCloud className="mx-auto mt-3 text-[#6ab0e3]" />
                <p className="employee-heading text-[#12344D] mt-3">Drop Your Patient Scan File Here</p>
                <p className="text-sm text-[#12344D]/60 mt-1">STL · PLY · OBJ supported — Max 500 MB</p>
                <span className="gradient-btn inline-flex mt-4 px-5 h-10 items-center text-white font-semibold">
                  Browse Files
                </span>
                <input className="hidden" type="file" accept=".stl,.obj,.ply" onChange={onFilePicked} />
              </label>
            ) : (
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between rounded-xl border border-emerald-300 bg-emerald-50 p-3">
                  <div className="text-sm text-emerald-700 flex items-center gap-2">
                    ✓ {upload.name} ({fileSizeInMb(upload.size)})
                  </div>
                  <button
                    type="button"
                    onClick={() => { setUpload(null); setWireframeMode(false); setOrthographicMode(false); }}
                    className="text-rose-600 text-sm hover:text-rose-700"
                  >
                    Remove
                  </button>
                </div>
                {scanUploadError && <AlertBanner msg={scanUploadError} variant="red" />}
                <div className="rounded-xl border border-[#9cd5ff]/70 bg-[#f6fbfe] h-[380px] relative">
                  <span className="absolute top-3 left-3 text-xs px-2 py-1 rounded-full border border-[#6ab0e3]/50 bg-[#c1e5ff] text-[#0a2472]">3D Scan Preview</span>
                  <div className="absolute right-3 top-3 z-10 flex gap-2 text-xs">
                    {/* {['Solid', 'Wireframe'].map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setWireframeMode(mode === 'Wireframe')}
                        className={`px-2 py-1 rounded-full ${wireframeMode === (mode === 'Wireframe') ? 'bg-[#072ac8] text-white' : 'border border-[#9cd5ff] text-[#12344D]/80'}`}
                      >
                        {mode}
                      </button>
                    ))} */}
                    {/* <span className="w-px bg-[#9cd5ff] mx-0.5" /> */}
                    {['Perspective', 'Orthographic'].map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setOrthographicMode(mode === 'Orthographic')}
                        className={`px-2 py-1 rounded-full ${orthographicMode === (mode === 'Orthographic') ? 'bg-[#072ac8] text-white' : 'border border-[#9cd5ff] text-[#12344D]/80'}`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                  <ScanPreview3D file={upload} wireframe={wireframeMode} orthographic={orthographicMode} />
                  <div className="absolute left-3 bottom-3 text-xs text-[#12344D]/80">🖱 Drag · Scroll · Right-click to pan</div>
                </div>
              </div>
            )}
          </article>
        </section>
      )}

      {/* ── STEP 3 — Vendor Selection ──────────────────────────────────────── */}
      {currentStep === 3 && (
        <VendorSelect
          onComplete={() => {
            goToStep(4);
          }}
          requestGo={requestGo}
        />
      )}

      {/* ── STEP 4 — Alignment review ──────────────────────────────────────── */}
      {/* The scan was uploaded in step 2, which submitted an alignment job for
          this case. The workflow reads that job rather than creating its own,
          so results are recorded against the case and a refresh resumes instead
          of restarting. Once the detection set is confirmed, it advances to the
          Angle Calculation step. */}
      {currentStep === 4 && (
        <div className="mt-4">
          <PathfinderWorkflow
            caseId={caseId}
            scanFile={upload}
            onComplete={() => goToStep(5)}
            requestGo={requestGo}
          />
        </div>
      )}

      {/* ── STEP 5 — Angle Calculation ─────────────────────────────────────── */}
      {/* The last stage of the new-case flow: a 3D viewer shows the scan body
          alongside the patient mesh; the user computes angles for the selected
          teeth, places correctors, assigns tooth numbers, and downloads results. */}
      {currentStep === 5 && (
        <div className="mt-4">
          <SuperimposeStep
            caseId={caseId}
            scanFile={upload}
            onComplete={() => {
              // Superimpose is done and the results are saved server-side, so
              // the cached scan has nothing left to resume — drop it.
              clearCachedScanFile(caseId);
              navigate('/dashboard');
              resetCase();
            }}
          />
        </div>
      )}
    </div>
  );
};

export default EmployeeNewCase;
