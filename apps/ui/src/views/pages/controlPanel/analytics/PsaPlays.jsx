import { useState } from 'react';

import { useQuery } from '@apollo/client';
import { Alert, Skeleton, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow } from '@mui/material';
import moment from 'moment-timezone';
import PropTypes from 'prop-types';

import EmptyState from '../../../../ui-component/EmptyState';
import MainCard from '../../../../ui-component/cards/MainCard';
import { PSA_PLAYS } from '../../../../utils/graphql/controlPanel/queries';
import useAnalyticsFilters from './useAnalyticsFilters';

const PAGE_SIZE = 25;

const PsaPlayTable = ({ startDate, endDate, timezone }) => {
  const [page, setPage] = useState(0);
  const { data, loading, error } = useQuery(PSA_PLAYS, {
    context: { headers: { Route: 'Control-Panel' } },
    variables: { startDate, endDate, offset: page * PAGE_SIZE, limit: PAGE_SIZE },
    fetchPolicy: 'network-only',
    pollInterval: page === 0 ? 30000 : 0
  });

  if (error) return <Alert severity="error">Could not load PSA plays.</Alert>;
  if (loading && !data) return <Skeleton variant="rectangular" height={120} />;

  const { plays = [], total = 0 } = data?.psaPlays || {};
  if (total === 0) return <EmptyState title="No PSA plays reported in this date range" />;

  return (
    <>
      <TableContainer>
        <Table size="small" aria-label="PSA plays">
          <caption>Start times are recorded when Remote Falcon receives a playback report from FPP.</caption>
          <TableHead>
            <TableRow>
              <TableCell>PSA</TableCell>
              <TableCell>Start reported</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {plays.map(({ name, reportedAtMs }) => (
              <TableRow key={`${reportedAtMs}-${name}`}>
                <TableCell component="th" scope="row">{name}</TableCell>
                <TableCell>
                  <time dateTime={moment(reportedAtMs).toISOString()}>
                    {moment.tz(reportedAtMs, timezone).format('MMM D, YYYY, h:mm:ss A z')}
                  </time>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {total > PAGE_SIZE && (
        <TablePagination
          component="div"
          count={total}
          page={page}
          rowsPerPage={PAGE_SIZE}
          rowsPerPageOptions={[]}
          onPageChange={(_event, nextPage) => setPage(nextPage)}
        />
      )}
    </>
  );
};

PsaPlayTable.propTypes = {
  startDate: PropTypes.number.isRequired,
  endDate: PropTypes.number.isRequired,
  timezone: PropTypes.string.isRequired
};

const PsaPlays = () => {
  const { range, timezone } = useAnalyticsFilters();

  return (
    <MainCard title="PSA Plays">
      <PsaPlayTable
        key={`${range.start}:${range.end}`}
        startDate={range.start}
        endDate={range.end}
        timezone={timezone}
      />
    </MainCard>
  );
};

export default PsaPlays;
