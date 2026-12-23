import { Box, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import { accuracyStatus } from './accuracy';

// Text label + colour, so the status never relies on colour alone.
const BADGE = {
  ok: { label: 'OK', color: 'success' },
  check: { label: 'Check', color: 'warning' },
};

// Information only — never blocks Continue. Clicking a row highlights that
// instance in the 3D viewer (same highlight as hovering elsewhere).
function AlignmentAccuracy({ instances = [], selected, onSelect }) {
  const toCheck = instances.filter((i) => accuracyStatus(i) === 'check').length;

  return (
    <Card elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 3 }}>
      <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack spacing={1.5}>
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>Alignment Check</Typography>
            <Typography variant="caption" color="text.secondary">
              {instances.length} scan bod{instances.length === 1 ? 'y' : 'ies'}
              {' · '}{toCheck ? `${toCheck} to check` : 'no issues flagged'}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              Always confirm each scan body against the scan in the 3D viewer.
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
                    #{inst.index} · {inst.vendor_name ?? inst.vendor_id ?? '—'}
                  </Typography>
                  <Chip size="small" label={badge.label} color={badge.color} sx={{ fontWeight: 700 }} />
                </Stack>
                {inst.warnings?.map((w, k) => (
                  <Typography key={k} variant="caption" color="warning.dark" sx={{ display: 'block', mt: 0.5 }}>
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
