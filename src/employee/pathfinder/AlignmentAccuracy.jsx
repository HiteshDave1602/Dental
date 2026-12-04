import { Box, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import { accuracyStatus } from './accuracy';

// Text label + colour, so the status never relies on colour alone.
const BADGE = {
  good: { label: 'Good', color: 'success' },
  review: { label: 'Review', color: 'warning' },
  poor: { label: 'Poor', color: 'error' },
  unknown: { label: 'No data', color: 'default' },
};

const pct = (f) => (typeof f === 'number' ? `${(f * 100).toFixed(1)}%` : '—');
const mm = (r) => (typeof r === 'number' ? `${r.toFixed(3)} mm` : '—');

// Information only — never blocks Continue. Clicking a row highlights that
// instance in the 3D viewer (same highlight as hovering elsewhere).
function AlignmentAccuracy({ instances = [], selected, onSelect }) {
  const fits = instances.map((i) => i.fitness).filter((v) => typeof v === 'number');
  const rmses = instances.map((i) => i.rmse).filter((v) => typeof v === 'number');

  return (
    <Card elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 3 }}>
      <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack spacing={1.5}>
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>Alignment Accuracy</Typography>
            <Typography variant="caption" color="text.secondary">
              {instances.length} scan bod{instances.length === 1 ? 'y' : 'ies'}
              {' · '}worst fitness {fits.length ? pct(Math.min(...fits)) : '—'}
              {' · '}worst RMSE {rmses.length ? mm(Math.max(...rmses)) : '—'}
            </Typography>
          </Box>

          {instances.map((inst) => {
            const badge = BADGE[accuracyStatus(inst)];
            const isSelected = selected === inst.index;
            return (
              <Box
                key={inst.index}
                component="button"
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelect?.(isSelected ? null : inst.index)}
                sx={{
                  all: 'unset',
                  cursor: 'pointer',
                  display: 'block',
                  px: 1.5,
                  py: 1,
                  borderRadius: 2,
                  border: '1px solid',
                  borderColor: isSelected ? 'primary.light' : 'divider',
                  bgcolor: isSelected ? 'action.hover' : 'background.default',
                  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
                }}
              >
                <Stack direction="row" alignItems="center" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600, flex: 1, minWidth: 0 }}>
                    #{inst.index} · {inst.vendor_id ?? '—'} · Fitness {pct(inst.fitness)} · RMSE {mm(inst.rmse)}
                  </Typography>
                  <Chip size="small" label={badge.label} color={badge.color} sx={{ fontWeight: 700 }} />
                </Stack>
                {inst.warnings?.map((w, k) => (
                  <Typography key={k} variant="caption" color="warning.dark" display="block" sx={{ mt: 0.5 }}>
                    ⚠ {w.message ?? w.code}
                  </Typography>
                ))}
              </Box>
            );
          })}
        </Stack>
      </CardContent>
    </Card>
  );
}

export default AlignmentAccuracy;
