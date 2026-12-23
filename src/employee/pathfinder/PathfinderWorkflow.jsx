import { useState, useCallback, useEffect, useRef } from 'react';
import {
  default as api,
  getAlignmentState, searchAroundPoint, placeInstanceManually, deleteInstance,
  extractErrorMessage, notifySuccess, notifyError,
} from '../../Script/api';
import {
  Box,
  Typography,
  Paper,
  Container,
  Stack,
  Fade,
  IconButton, Tooltip,
  FormControl, Select, MenuItem,
  Button, Card, CardContent, CircularProgress, Alert,
} from '@mui/material';
import { confirmDialog } from '../../components/ConfirmDialog';
import { ThemeProvider } from '@mui/material/styles';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import SearchIcon from '@mui/icons-material/Search';
import AlignmentAccuracy from './AlignmentAccuracy';
import JobDashboard from './JobDashboard';
import Viewer3D from './Viewer3D';
import ManualPlacementDemo from './ManualPlacementDemo';
import theme from './theme';

const READY_STATUSES = new Set(['completed', 'awaiting_review']);
const FAILED_STATUSES = new Set(['failed', 'error']);

// The job-level `status` and the engine's own `engine_status` aren't always in
// sync — a real /viewer response was seen with status: "aligning" while
// engine_status was already "awaiting_review", which left the poll below
// spinning forever even though the engine had finished. engine_status is
// already treated as authoritative for busy/idle elsewhere (the search-around-
// point poll checks `engine_status !== 'searching'`), so check both fields
// here too rather than trusting `status` alone.
const isJobReady = (state) => READY_STATUSES.has(state?.status) || READY_STATUSES.has(state?.engine_status);
const isJobFailed = (state) => FAILED_STATUSES.has(state?.status) || FAILED_STATUSES.has(state?.engine_status);

// Step 4 of the wizard — the ALIGNMENT REVIEW.
//
// The scan has already been uploaded and its alignment job submitted (Step 2),
// and the implant system(s) selected (Step 3). This step is the "detection
// review": confirm the engine found every implant, delete false positives, add
// any it missed via seed-point search, and swap scan bodies if desired. Once
// the detection set is confirmed, the user moves on to Step 5 (Angle Calculation),
// which computes angles for the selected teeth.
function PathfinderApp({ caseId, scanFile, onComplete, requestGo = 0 }) {
  const [job, setJob] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [seedPoint, setSeedPoint] = useState(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchFailureReason, setSearchFailureReason] = useState(null);
  const scanUploadRetriedRef = useRef(false);

  const [visibleInstances, setVisibleInstances] = useState({ scene: true });
  const [hoveredInstance, setHoveredInstance] = useState(null);

  const loadState = useCallback(async () => {
    if (!caseId) return null;
    let state = await getAlignmentState(caseId);
    if (!state?.job_id && scanFile && !scanUploadRetriedRef.current) {
      scanUploadRetriedRef.current = true;
      await api.employee.cases.uploadScan(caseId, scanFile);
      await api.employee.cases.updateStep(caseId, 3);
      state = await getAlignmentState(caseId);
    }
    setJob(state);
    return state;
  }, [caseId, scanFile]);

  useEffect(() => {
    if (!caseId) return undefined;
    let cancelled = false;
    let timer;

    const tick = async () => {
      try {
        const state = await loadState();
        if (cancelled) return;
        if (state?.job_id && !isJobReady(state) && !isJobFailed(state)) {
          timer = setTimeout(tick, 4000);
        }
      } catch (e) {
        if (!cancelled) setError(extractErrorMessage(e, 'Could not load the alignment job'));
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    tick();

    return () => { cancelled = true; clearTimeout(timer); };
  }, [caseId, loadState]);

  // Whenever the job's instance list changes (alignment completes, search adds
  // one, delete removes one), make sure each instance index has an explicit
  // visibility entry so the sidebar checkbox state matches what the viewer
  // actually renders. Default each instance to visible. Don't clobber any
  // entry the user has explicitly toggled off — only seed missing ones.
  useEffect(() => {
    const indices = job?.summary?.instances?.map(i => i.index) ?? [];
    if (indices.length === 0) return;
    setVisibleInstances(prev => {
      const next = { ...prev };
      let changed = false;
      for (const idx of indices) {
        if (next[idx] === undefined) {
          next[idx] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [job?.summary?.instances]);

  // Unused while the Denture Scan toggle below is commented out — restore with it.
  // const handleVisibilityChange = (key) => {
  //   setVisibleInstances(prev => ({ ...prev, [key]: !prev[key] }));
  // };

  // Manual placement (last resort): while active, viewer clicks go here instead
  // of to the seed search — first the scan body's flat top, then its side wall.
  const [manualMode, setManualMode] = useState(false);
  const [manualTop, setManualTop] = useState(null);
  const [manualSide, setManualSide] = useState(null);
  const [isPlacing, setIsPlacing] = useState(false);
  const [manualError, setManualError] = useState(null);

  const resetManual = useCallback(() => {
    setManualMode(false);
    setManualTop(null);
    setManualSide(null);
    setManualError(null);
  }, []);

  const handleSeedSelected = useCallback((point) => {
    if (manualMode) {
      setManualError(null);
      if (!manualTop || manualSide) {
        setManualTop(point);
        setManualSide(null);
      } else {
        setManualSide(point);
      }
      return;
    }
    setSeedPoint(point);
    setSearchFailureReason(null);
  }, [manualMode, manualTop, manualSide]);

  const handleClearSeed = useCallback(() => {
    setSeedPoint(null);
    setSearchFailureReason(null);
  }, []);

  const handleSearchAroundPoint = useCallback(async (vendorId = null) => {
    if (!seedPoint || !caseId || isSearching) return;
    setError(null);
    setSearchFailureReason(null);
    setIsSearching(true);
    try {
      const before = job?.summary?.instances?.length ?? 0;
      await searchAroundPoint(caseId, seedPoint.x, seedPoint.y, seedPoint.z, null, vendorId);

      let state = null;
      for (let attempt = 0; attempt < 60; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        state = await getAlignmentState(caseId);
        if (state?.engine_status !== 'searching') break;
      }

      const after = state?.summary?.instances ?? [];
      if (after.length > before) {
        setJob({ ...state, calculateAngles: null, placeCorrectors: null });
        const added = after[after.length - 1];
        if (added?.index) setVisibleInstances(prev => ({ ...prev, [added.index]: true }));
        setSeedPoint(null);
      } else {
        if (state) setJob(prev => ({ ...state, calculateAngles: prev?.calculateAngles ?? null, placeCorrectors: prev?.placeCorrectors ?? null }));
        setSearchFailureReason('No implant was found at that location. Try clicking closer to the socket.');
      }
    } catch (e) {
      setError(extractErrorMessage(e, 'Targeted search failed'));
    } finally {
      setIsSearching(false);
    }
  }, [seedPoint, caseId, isSearching, job]);

  const handlePlaceManually = useCallback(async (vendorId = null) => {
    if (!manualTop || !manualSide || !caseId || isPlacing) return;
    setManualError(null);
    setIsPlacing(true);
    try {
      await placeInstanceManually(caseId, manualTop, manualSide, vendorId);
      const state = await getAlignmentState(caseId);
      setJob({ ...state, calculateAngles: null, placeCorrectors: null });
      const added = state?.summary?.instances?.[state.summary.instances.length - 1];
      if (added?.index) setVisibleInstances((prev) => ({ ...prev, [added.index]: true }));
      resetManual();
    } catch (e) {
      setManualError(extractErrorMessage(e, 'Manual placement failed'));
    } finally {
      setIsPlacing(false);
    }
  }, [manualTop, manualSide, caseId, isPlacing, resetManual]);

  const [searchVendorId, setSearchVendorId] = useState('');

  // Remove a false-positive instance. The engine drops any angle results, so
  // clear the cached ones along with it.
  const [deletingIndex, setDeletingIndex] = useState(null);
  const handleDeleteInstance = useCallback(async (index) => {
    if (!caseId || deletingIndex !== null) return;
    if (!(await confirmDialog({
      title: `Delete instance #${index}?`,
      message: 'This removes the instance from the alignment and clears any calculated angles. It cannot be undone.',
      confirmLabel: 'Delete',
      tone: 'danger',
    }))) return;
    setDeletingIndex(index);
    try {
      await deleteInstance(caseId, index);
      const state = await getAlignmentState(caseId);
      setJob({ ...state, calculateAngles: null, placeCorrectors: null });
      setHoveredInstance(null);
      notifySuccess(`Instance #${index} deleted`);
    } catch (e) {
      notifyError(extractErrorMessage(e, 'Could not delete the instance'));
    } finally {
      setDeletingIndex(null);
    }
  }, [caseId, deletingIndex]);

  // The shared top navigation bar's Continue button lands here: advance to the
  // Angle Calculation step, but only once the alignment job is ready for review.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (requestGo && isJobReady(job)) onComplete?.();
  }, [requestGo, job]);

  return (
    <ThemeProvider theme={theme}>
      <Box
        sx={{
          bgcolor: '#F0F9FF',
          border: '1px solid',
          borderColor: '#C1E5FF',
          borderRadius: 3,
          py: { xs: 3, sm: 4 },
          overflow: 'hidden',
        }}
      >
      <Container maxWidth="xl">
        <Stack spacing={{ xs: 3, sm: 4 }}>
          {error && (
            <Fade in timeout={300}>
              <Paper
                elevation={0}
                sx={{
                  p: { xs: 2, sm: 3 },
                  bgcolor: 'error.dark',
                  border: '1px solid',
                  borderColor: 'error.main',
                  borderRadius: 3,
                }}
              >
                <Typography color="error.light" sx={{ fontSize: { xs: '0.875rem', sm: '1rem' } }}>⚠️ {error}</Typography>
              </Paper>
            </Fade>
          )}

          {(isLoading || (job?.job_id && !isJobReady(job) && !isJobFailed(job))) && (
            <JobDashboard events={[{ type: 'status', stage: 'processing', message: 'Detecting implants in the scan' }]} />
          )}

          {isJobFailed(job) && (
            <Paper elevation={0} sx={{ p: 3, bgcolor: 'error.dark', border: '1px solid', borderColor: 'error.main', borderRadius: 3 }}>
              <Typography color="error.light">
                Alignment failed: {job.error || 'the compute service could not process this scan.'}
              </Typography>
            </Paper>
          )}

          {!isLoading && !job?.job_id && (
            <Paper elevation={0} sx={{ p: 3, border: '1px solid', borderColor: 'divider', borderRadius: 3 }}>
              <Typography color="text.secondary">
                No alignment job yet for this case. Upload a scan to start alignment.
              </Typography>
            </Paper>
          )}

          {/* Results Section */}
          {isJobReady(job) && job.summary && (
            <Fade in timeout={800}>
              <Box>
                {/* Main Viewer and Controls */}
                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', lg: '1fr 380px' },
                    gap: { xs: 2, sm: 3 },
                    minHeight: { xs: '400px', sm: '500px', md: '700px' },
                  }}
                >
                  {/* 3D Viewer */}
                  <Box sx={{ height: { xs: '400px', sm: '500px', md: '700px' } }}>
                    <Viewer3D
                      job={job}
                      visibleInstances={visibleInstances}
                      hoveredInstance={hoveredInstance}
                      seedPoint={manualMode ? null : seedPoint}
                      onSeedSelected={handleSeedSelected}
                      analogRotationDrafts={{}}
                      markers={manualMode ? [
                        { point: manualTop, color: '#00e676' },
                        { point: manualSide, color: '#ffd600' },
                      ] : []}
                    />
                  </Box>

                  {/* Sidebar */}
                  {/* flexShrink: 0 — a scrolling flex column still shrinks its
                      children by default, and Card's overflow: hidden then clips
                      the search button out of view. */}
                  <Stack spacing={{ xs: 2, sm: 3 }} sx={{ overflowY: 'auto', maxHeight: { xs: '500px', sm: '600px', md: '700px' }, pr: { xs: 0, sm: 1 }, '& > *': { flexShrink: 0 } }}>

                    {/* Per-instance OK / Check + engine warnings — information only, never blocks Continue */}
                    <AlignmentAccuracy
                      instances={job.summary.instances}
                      selected={hoveredInstance}
                      onSelect={setHoveredInstance}
                    />

                    {/* Search for a missed instance */}
                    <Card elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 3 }}>
                      <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
                        <Stack spacing={1.5}>
                          <Box>
                            <Typography variant="h6" sx={{ fontWeight: 700 }}>Add a Missed Instance</Typography>
                            <Typography variant="caption" color="text.secondary">
                              If alignment missed an instance, click that location in the 3D viewer, then search for it here.
                            </Typography>
                          </Box>

                          {seedPoint ? (
                            <Paper elevation={0} sx={{ p: 1.5, bgcolor: 'background.default', borderRadius: 2 }}>
                              <Typography variant="caption" color="text.secondary" display="block">Selected point</Typography>
                              <Typography variant="body2" sx={{ fontFamily: 'monospace', fontWeight: 600 }}>
                                ({seedPoint.x.toFixed(2)}, {seedPoint.y.toFixed(2)}, {seedPoint.z.toFixed(2)})
                              </Typography>
                            </Paper>
                          ) : (
                            <Typography variant="body2" color="text.secondary" sx={{ fontStyle: 'italic' }}>
                              Click an empty socket in the 3D viewer to set a search point.
                            </Typography>
                          )}

                          {(job.summary?.vendors?.length ?? 0) > 1 && (
                            <FormControl size="small" fullWidth>
                              <Select
                                value={searchVendorId}
                                displayEmpty
                                disabled={!!isSearching}
                                onChange={(e) => setSearchVendorId(e.target.value)}
                                inputProps={{ 'aria-label': 'Vendor to search' }}
                              >
                                <MenuItem value="">Auto (best fit across vendors)</MenuItem>
                                {job.summary.vendors.map((v) => (
                                  <MenuItem key={v.id} value={v.id}>{v.name}</MenuItem>
                                ))}
                              </Select>
                            </FormControl>
                          )}

                          <Stack direction="column" spacing={1}>
                            <Button
                              onClick={() => handleSearchAroundPoint(searchVendorId || null)}
                              variant="contained"
                              color="primary"
                              fullWidth
                              disabled={!seedPoint || !!isSearching}
                              startIcon={!isSearching ? <SearchIcon /> : null}
                              sx={{ py: { xs: 1, sm: 1.2 }, borderRadius: 2, fontWeight: 700 }}
                            >
                              {isSearching ? (
                                <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
                                  <CircularProgress size={18} color="inherit" /> Searching…
                                </Box>
                              ) : ('Search Around Point')}
                            </Button>
                            {seedPoint && (
                              <Button
                                onClick={handleClearSeed}
                                variant="outlined"
                                fullWidth
                                disabled={!!isSearching}
                                sx={{ py: { xs: 1, sm: 1.2 }, borderRadius: 2 }}
                              >
                                Clear Selection
                              </Button>
                            )}
                          </Stack>

                          {searchFailureReason && (
                            <Alert severity="warning" sx={{ fontSize: '0.85rem' }}>{searchFailureReason}</Alert>
                          )}
                        </Stack>
                      </CardContent>
                    </Card>

                    {/* Last resort: place a scan body by hand from two clicks */}
                    <Card elevation={0} sx={{ border: '1px solid', borderColor: manualMode ? 'warning.main' : 'divider', borderRadius: 3 }}>
                      <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
                        <Stack spacing={1.5}>
                          <Box>
                            <Typography variant="h6" sx={{ fontWeight: 700 }}>Place Manually</Typography>
                            <Typography variant="caption" color="text.secondary">
                              Last resort, if the search above can&apos;t find a scan body. It is placed without the
                              automatic quality checks and marked for checking.
                            </Typography>
                          </Box>

                          {!manualMode ? (
                            <Button
                              onClick={() => { setManualMode(true); setManualError(null); }}
                              variant="outlined"
                              color="warning"
                              fullWidth
                              sx={{ py: { xs: 1, sm: 1.2 }, borderRadius: 2, fontWeight: 700 }}
                            >
                              Start Manual Placement
                            </Button>
                          ) : (
                            <>
                              <ManualPlacementDemo />
                              <Stack spacing={1}>
                                <Box>
                                  <Typography variant="body2" sx={{ fontWeight: manualTop ? 400 : 700 }}>
                                    <Box component="span" sx={{ color: '#00e676' }}>●</Box>{' '}
                                    1. Click the flat <strong>top</strong> of the scan body {manualTop ? '✓' : ''}
                                  </Typography>
                                  <Typography variant="caption" color="text.secondary" component="div" sx={{ pl: 2 }}>
                                    Rotate the model so you look down onto the scan body. Click near the
                                    <strong> centre</strong> of the flat top surface, away from its rim. A green marker appears.
                                  </Typography>
                                </Box>
                                <Box>
                                  <Typography variant="body2" sx={{ fontWeight: manualTop && !manualSide ? 700 : 400 }}>
                                    <Box component="span" sx={{ color: '#ffd600' }}>●</Box>{' '}
                                    2. Click its <strong>side</strong> wall {manualSide ? '✓' : ''}
                                  </Typography>
                                  <Typography variant="caption" color="text.secondary" component="div" sx={{ pl: 2 }}>
                                    Rotate to a side view. Click the vertical wall of the <strong>same</strong> scan body,
                                    about <strong>halfway</strong> between the top and the gum. Avoid the gum, the top edge
                                    and neighbouring teeth. A yellow marker appears.
                                  </Typography>
                                </Box>
                                <Typography variant="caption" color="text.secondary">
                                  {manualTop && manualSide
                                    ? 'Both points set. Press Place Scan Body, or click the model again to start over from step 1.'
                                    : 'Use Cancel to clear the points and exit.'}
                                </Typography>
                              </Stack>
                              <Button
                                onClick={() => handlePlaceManually(searchVendorId || null)}
                                variant="contained"
                                color="warning"
                                fullWidth
                                disabled={!manualTop || !manualSide || !!isPlacing}
                                sx={{ py: { xs: 1, sm: 1.2 }, borderRadius: 2, fontWeight: 700 }}
                              >
                                {isPlacing ? (
                                  <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
                                    <CircularProgress size={18} color="inherit" /> Placing…
                                  </Box>
                                ) : ('Place Scan Body')}
                              </Button>
                              <Button
                                onClick={resetManual}
                                variant="outlined"
                                fullWidth
                                disabled={!!isPlacing}
                                sx={{ py: { xs: 1, sm: 1.2 }, borderRadius: 2 }}
                              >
                                Cancel
                              </Button>
                            </>
                          )}

                          {manualError && (
                            <Alert severity="warning" sx={{ fontSize: '0.85rem' }}>{manualError}</Alert>
                          )}
                        </Stack>
                      </CardContent>
                    </Card>

                    {/* Detected instances — hover to highlight in the viewer, delete false positives */}
                    <Card elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 3 }}>
                      <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
                        <Stack spacing={1.5}>
                          <Box>
                            <Typography variant="h6" sx={{ fontWeight: 700 }}>
                              Detected Instances ({job.summary?.instances?.length ?? 0})
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              Hover to highlight in the 3D viewer. Delete any that were placed by mistake.
                            </Typography>
                          </Box>

                          {(job.summary?.instances?.length ?? 0) === 0 ? (
                            <Typography variant="body2" color="text.secondary" sx={{ fontStyle: 'italic' }}>
                              No instances detected.
                            </Typography>
                          ) : (
                            <Stack spacing={1}>
                              {job.summary.instances.map((inst) => (
                                <Box
                                  key={inst.index}
                                  onMouseEnter={() => setHoveredInstance(inst.index)}
                                  onMouseLeave={() => setHoveredInstance(null)}
                                  sx={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 1.5,
                                    px: 1.5,
                                    py: 1,
                                    borderRadius: 2,
                                    border: '1px solid',
                                    borderColor: hoveredInstance === inst.index ? 'primary.light' : 'divider',
                                    bgcolor: hoveredInstance === inst.index ? 'action.hover' : 'background.default',
                                    transition: 'all 120ms',
                                  }}
                                >
                                  <Box sx={{ width: 30, height: 30, borderRadius: '50%', bgcolor: 'primary.main', color: '#fff', display: 'grid', placeItems: 'center', fontSize: '0.75rem', fontWeight: 700, flexShrink: 0 }}>
                                    {inst.index}
                                  </Box>
                                  <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <Typography variant="body2" sx={{ fontWeight: 600 }}>Instance #{inst.index}</Typography>
                                    {inst.vendor_name && (
                                      <Typography variant="caption" color="text.secondary" noWrap display="block">
                                        {inst.vendor_name}
                                      </Typography>
                                    )}
                                  </Box>
                                  <Tooltip title={`Delete instance #${inst.index}`}>
                                    <span>
                                      <IconButton
                                        size="small"
                                        color="error"
                                        aria-label={`Delete instance ${inst.index}`}
                                        onClick={() => handleDeleteInstance(inst.index)}
                                        disabled={deletingIndex !== null}
                                      >
                                        {deletingIndex === inst.index
                                          ? <CircularProgress size={18} color="inherit" />
                                          : <DeleteOutlineIcon fontSize="small" />}
                                      </IconButton>
                                    </span>
                                  </Tooltip>
                                </Box>
                              ))}
                            </Stack>
                          )}
                        </Stack>
                      </CardContent>
                    </Card>
                  </Stack>
                </Box>
              </Box>
            </Fade>
          )}
        </Stack>
      </Container>
      </Box>
    </ThemeProvider>
  );
}

export default PathfinderApp;
