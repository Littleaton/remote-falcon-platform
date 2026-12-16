import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing';
import { createTheme, ThemeProvider } from '@mui/material/styles';

import { PSA_PLAYS } from '../../../../../utils/graphql/controlPanel/queries';
import PsaPlays from '../PsaPlays';

const range = {
  start: Date.parse('2026-12-16T00:00:00Z'),
  end: Date.parse('2026-12-17T00:00:00Z')
};

vi.mock('../useAnalyticsFilters', () => ({
  default: () => ({ range, timezone: 'America/Denver' })
}));

describe('PSA Plays', () => {
  it('shows the date and time of the FPP report in the show timezone', async () => {
    const mocks = [{
      request: {
        query: PSA_PLAYS,
        variables: { startDate: range.start, endDate: range.end, offset: 0, limit: 25 }
      },
      result: { data: { psaPlays: {
        total: 1,
        plays: [{ name: 'Busy Car', reportedAtMs: Date.parse('2026-12-16T02:15:17Z') }]
      } } }
    }];

    render(
      <MockedProvider mocks={mocks} addTypename={false}>
        <ThemeProvider theme={createTheme()}>
          <PsaPlays />
        </ThemeProvider>
      </MockedProvider>
    );

    expect(await screen.findByText('Busy Car')).toBeInTheDocument();
    expect(screen.getByText('Dec 15, 2026, 7:15:17 PM MST')).toBeInTheDocument();
  });
});
